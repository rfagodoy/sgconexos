/**
 * Importação de conexos — a parte que só roda no SERVIDOR (1.4.25).
 *
 * Estas funções moravam em `import-actions.ts`, junto dos server functions. O
 * problema: aquele arquivo também é lido pelo navegador (é por ele que a tela
 * chama o servidor), e tudo o que não está DENTRO de um handler ia junto para
 * o pacote da tela — 82 KB de lógica de servidor, com os textos das consultas
 * SQL, carregados com a grade de Conexos. Aqui o código é o mesmo, movido sem
 * alteração; os handlers o carregam por `import()`, que só existe no servidor.
 *
 * ⚠️ Não importe este arquivo de um componente nem do topo de um
 * `*-actions.ts`: é o que o faria voltar para o pacote da tela.
 */
import { pastaTemporaria } from "@/lib/pasta-temporaria";
import { query, queryOne, execute } from "@/db/client";
import { mensagemDoErro } from "@/db/erros-banco";
import { registrar, registrarErro } from "@/lib/log";
import { ErroHttp } from "@/lib/auth/sessao";
import { verificarAntesDeAplicar } from "./import-preflight";
import { sqlParticipantePJ } from "./import-xlsx";
import { ETAPAS_APLICACAO } from "./etapas-importacao";
import { aplicacoesEmCurso } from "./aplicacoes-em-curso";
import { instancia, nomeInstancia } from "@/lib/instancia";
import { iniciarPulso, sqlDonoVivo, sqlTomarPosse, type Posse } from "@/lib/trava-com-dono";
import { avisar } from "@/lib/aviso";
import type {
  AndamentoAplicacao,
  EstadoImportacao,
  ResultadoAplicacao,
  ResumoImportacao,
} from "./import-actions";

/** Quanto vale uma trava renovável — o tempo que a pausa humana pode durar. */
export const TRAVA_MINUTOS = 15;

/**
 * Prazo que não expira, para os estados de risco (APLICANDO em diante).
 * É uma data em vez de um NULL com significado especial para que a condição de
 * "está travado" continue sendo uma só, sem exceção por status.
 */
export const TRAVA_SEM_FIM = "9999-12-31T00:00:00.000Z";

/**
 * A condição de trava viva. Uma só, e usada em todos os lugares.
 *
 * A carga APLICANDO segura o sistema mesmo com o prazo VENCIDO (1.4.33): é a
 * do roteiro de linha de comando que parou de renovar a trava. Até a varredura
 * reconhecê-la como interrompida (e devolver a ela a trava sem fim), ninguém
 * grava nem importa por cima do que ela deixou pela metade. A que um
 * administrador liberou (`trava_ate` nulo) continua liberada.
 */
export const TRAVA_VIVA = `(trava_ate is not null
    and (trava_ate > sysdatetimeoffset() or status = 'APLICANDO'))`;

/**
 * Retomar a conferência (@p0 = carga, @p1 = login): renova a trava da PRÓPRIA
 * carga PRONTA. Se o prazo já tinha vencido, só retoma se ninguém mais tomou o
 * sistema — mesma aquisição atômica do envio. Exportado para
 * `verificar-trava-importacao` testar o SQL de verdade.
 */
export const SQL_RETOMAR_TRAVA = `update conexos_import
    set trava_ate = dateadd(minute, ${TRAVA_MINUTOS}, sysdatetimeoffset())
  where id = @p0 and usuario = @p1 and status = 'PRONTA'
    and not exists (
        select 1 from conexos_import with (updlock, holdlock)
         where id <> @p0 and ${TRAVA_VIVA})
    -- Zerar os dados da carga também segura a importação (1.4.33: o envio já
    -- conferia; retomar e aplicar, não).
    and not exists (
        select 1 from tarefas_avulsas with (updlock, holdlock)
         where status = N'EXECUTANDO')`;

/**
 * Quem está segurando a trava agora — `{ travada: false }` se ninguém.
 * Com `login`, diz também se a trava é dessa pessoa (`minha`).
 */
export async function lerTrava(login?: string): Promise<EstadoImportacao> {
  const importacao = await queryOne<{
    id: string;
    usuario: string | null;
    usuario_nome: string | null;
    status: string;
    criado_em: Date;
    trava_ate: Date;
    mensagem: string | null;
  }>(
    `select top (1) id, usuario, usuario_nome, status, criado_em, trava_ate, mensagem
       from conexos_import
      where ${TRAVA_VIVA}
      order by criado_em desc`,
  );
  if (!importacao) return { travada: false };
  // Carga sendo DESFEITA (1.4.33): quem segura o sistema é quem pediu o
  // desfazer, desde a hora do pedido (gravados por `tomarDesfazer`).
  const pedido =
    importacao.status === "DESFAZENDO"
      ? /^Desfazer pedido por (.+) em (\d{4}-\d{2}-\d{2}T[0-9:.]+Z)$/.exec(
          importacao.mensagem ?? "",
        )
      : null;
  return {
    travada: true,
    porQuem: pedido
      ? `${pedido[1]} (desfazendo uma carga)`
      : (importacao.usuario_nome ?? importacao.usuario ?? "outro usuário"),
    desde: pedido ? pedido[2] : new Date(importacao.criado_em).toISOString(),
    status: await reconhecerInterrompida(importacao.id, importacao.status),
    importId: importacao.id,
    // Um ano à frente já é, com folga, "não expira": o prazo renovável é de
    // minutos.
    semFim: new Date(importacao.trava_ate).getTime() > Date.now() + 365 * 24 * 3600 * 1000,
    minha: login !== undefined && importacao.usuario === login,
  };
}

/**
 * Quem está aplicando cada carga (1.4.2; dono no banco desde a 1.4.36).
 *
 * O status APLICANDO só sai pelo fim de `executarAplicacao` — se o processo
 * morre no meio (serviço reiniciado, máquina desligada) ou se nem o `catch`
 * consegue gravar (log de transações cheio, 26/10/2026), a carga fica
 * APLICANDO para sempre: o Desfazer recusa, e o "Liberar" da Administração só
 * solta a trava. Até a 1.4.35 o servidor era UM processo, e a carga APLICANDO
 * que não estava em `aplicacoesEmCurso` era tida como órfã.
 *
 * Com duas máquinas no mesmo banco (1.4.36), a carga que B não tem na memória
 * pode ser a que A está aplicando agora. Quem aplica passou a ficar no banco:
 * `dono` e `vivo_ate` (ver `trava-com-dono.ts`), renovados a cada minuto. O
 * `Set` continua só como atalho local: "é minha, nem pergunto ao banco".
 */

/**
 * Trava atômica PRONTA → APLICANDO, com a carga já registrada como deste
 * processo (1.4.4) e, na mesma instrução, com a posse no banco (1.4.36). O
 * registro vem ANTES do UPDATE de propósito: na 1.4.3 ele vinha depois da
 * Auditoria e da cópia da planilha, e uma requisição qualquer nesses segundos
 * fazia a varredura (`import-recuperacao`) ver APLICANDO sem
 * processo, marcar ERRO_APLICACAO e desfazer a carga antes de ela começar.
 *
 * Só toma se nenhuma OUTRA carga estiver viva e os dados não estiverem sendo
 * zerados (1.4.33). Até a 1.4.32 bastava o status PRONTA: quem deixava a
 * conferência parada por mais de 15 minutos perdia a trava, outra pessoa
 * enviava e aplicava a carga dela, e a primeira ainda conseguia clicar em
 * Importar — duas aplicações ao mesmo tempo, com cadastros duplicados e a
 * numeração de uma recuando para dentro da faixa da outra.
 *
 * `null` = a carga não estava PRONTA, ou outra carga tomou o sistema (ou já é
 * deste processo); nada mudou.
 *
 * Quem recebe a posse a entrega a `executarAplicacao` (que a solta no fim) e
 * chama `soltarAplicacao` quando a aplicação terminar. A trava continua sem
 * fim (1.4.36 não mexe nela): é a POSSE que diz se alguém ainda aplica, e o
 * pulso a renova enquanto a aplicação roda.
 */
export async function tomarAplicacao(importId: string): Promise<Posse | null> {
  if (aplicacoesEmCurso.has(importId)) return null;
  aplicacoesEmCurso.add(importId);
  try {
    // Lido ANTES do update: a desistência local conta daqui (ver `iniciarPulso`).
    const tomadaEm = Date.now();
    const alteradas = await execute(
      `update conexos_import
          set status = 'APLICANDO', trava_ate = @p1, ${sqlTomarPosse("@p2")}
        where id = @p0 and status = 'PRONTA'
          and not exists (
              select 1 from conexos_import with (updlock, holdlock)
               where id <> @p0 and ${TRAVA_VIVA})
          and not exists (
              select 1 from tarefas_avulsas with (updlock, holdlock)
               where status = N'EXECUTANDO')`,
      [importId, TRAVA_SEM_FIM, instancia()],
    );
    if (alteradas === 0) {
      aplicacoesEmCurso.delete(importId);
      return null;
    }
    return iniciarPulso("conexos_import", "id", importId, tomadaEm);
  } catch (erro) {
    aplicacoesEmCurso.delete(importId);
    throw erro;
  }
}

/** A carga deixa de ser deste processo: terminou, ou caiu antes de começar. */
export function soltarAplicacao(importId: string): void {
  aplicacoesEmCurso.delete(importId);
}

/**
 * Se a carga está APLICANDO mas nenhum processo a está aplicando, marca-a como
 * interrompida (ERRO_APLICACAO) — exatamente o que o `catch` de
 * `executarAplicacao` teria feito — e devolve o status atual.
 *
 * "Nenhum processo" é decidido pelo BANCO desde a 1.4.36: a carga não tem dono
 * vivo (`sqlDonoVivo`). Até a 1.4.35 bastava não estar no `Set` deste
 * processo, e com duas máquinas B marcava (e desfazia) a carga que A ainda
 * aplicava. Linha sem dono (anterior à 1.4.36, ou já solta por quem a
 * aplicava) conta como sem dono vivo.
 *
 * A trava continua sem fim: dado parcial segue protegido até o Desfazer e a
 * liberação do administrador, como em qualquer ERRO_APLICACAO.
 */
export async function reconhecerInterrompida(importId: string, status: string): Promise<string> {
  if (status !== "APLICANDO" || aplicacoesEmCurso.has(importId)) return status;
  const msg =
    "O processo que aplicava esta carga parou antes de terminar (servidor reiniciado ou " +
    "falha ao registrar o erro).";
  // Outro PROCESSO pode estar aplicando (1.4.33): o roteiro de linha de comando
  // (`scripts/importar-planilha.ts`) segura a carga com uma trava de prazo
  // curto que ele mesmo renova. Enquanto esse prazo está vivo, a carga não é
  // órfã — até a 1.4.32 o servidor a marcava como interrompida e a desfazia
  // com o roteiro ainda gravando. Órfã é a que tem a trava sem fim (a do
  // próprio servidor, que morreu) ou a que deixou o prazo vencer.
  const alteradas = await execute(
    `update conexos_import
        set status = 'ERRO_APLICACAO', mensagem = @p1,
            -- A trava de prazo curto que venceu vira a sem fim, como a de
            -- qualquer carga interrompida; a que o administrador liberou
            -- (nula) continua liberada.
            trava_ate = case when trava_ate is not null and trava_ate <= sysdatetimeoffset()
                             then @p2 else trava_ate end,
            -- (1.4.36) A posse do processo morto sai junto: quem desfizer a
            -- carga toma a posse de novo, sem esbarrar num prazo que ainda
            -- não venceu (o dono desta máquina com outro pid, por exemplo).
            dono = null, vivo_ate = null
      where id = @p0 and status = 'APLICANDO'
        and (trava_ate is null
             or trava_ate <= sysdatetimeoffset()
             or trava_ate > dateadd(year, 1, sysdatetimeoffset()))
        -- (1.4.36) E ninguém, em máquina nenhuma, segura a posse.
        and not ${sqlDonoVivo("@p3", "@p4")}`,
    [importId, msg, TRAVA_SEM_FIM, instancia(), nomeInstancia()],
  );
  if (alteradas === 0) {
    const atual = await queryOne<{ status: string }>(
      `select status from conexos_import where id = @p0`,
      [importId],
    );
    return atual?.status ?? status;
  }
  if (alteradas > 0) {
    await execute(
      `update conexos_audit
          set detalhes = 'Importação INTERROMPIDA: ' + @p1 + ' ' + @p2
                         + coalesce(' — planilha "' + arquivo_nome + '"', '')
        where import_id = @p0 and desfeito_em is null and detalhes like 'Importação em andamento%'`,
      [importId, msg, DESFAZ_SOZINHO],
    );
    registrar("aviso", "importacao.aplicacao_orfa", { importId });
    await avisarImportacaoMudou();
  }
  return "ERRO_APLICACAO";
}

/**
 * O que a Auditoria diz de uma carga interrompida desde a 1.4.3: quem desfaz é
 * o sistema (`import-recuperacao`), não mais o usuário pelo botão.
 */
export const DESFAZ_SOZINHO =
  "O sistema desfaz sozinho o que entrou, assim que o banco responder, e libera a importação.";

/** Avisa as telas abertas que a trava mudou de mão (ou foi solta). */
export async function avisarImportacaoMudou() {
  try {
    const { publicarParaTodos, EVENTO_IMPORTACAO } = await import("@/lib/eventos/hub");
    publicarParaTodos(EVENTO_IMPORTACAO);
  } catch (erro) {
    avisar("eventos.aviso_nao_publicado", erro, { aviso: "importação" });
  }
}

/**
 * Frase pronta para a tela, a partir de quem segura a trava.
 *
 * Fica aqui, e não no cliente, porque ela é usada nos DOIS lugares: no aviso
 * preventivo (botão desabilitado) e na recusa de quem perdeu a corrida por
 * milissegundos e chegou até o servidor.
 */
export function textoDaTrava(trava: EstadoImportacao): string {
  if (!trava.travada) return "";
  const hora = trava.desde
    ? new Date(trava.desde).toLocaleString("pt-BR", { hour: "2-digit", minute: "2-digit" })
    : "";
  const quando = hora ? `, iniciada às ${hora}` : "";
  if (trava.status === "APLICANDO") {
    return `${trava.porQuem} está aplicando uma importação agora${quando}. Aguarde a conclusão.`;
  }
  if (trava.status === "DESFAZENDO") {
    return "Uma importação está sendo desfeita agora. Aguarde a conclusão.";
  }
  if (trava.status === "ERRO_APLICACAO") {
    return (
      `Uma importação de ${trava.porQuem} falhou no meio da aplicação${quando}. O sistema está ` +
      `desfazendo o que ela gravou e libera a importação sozinho ao terminar. Se a trava ` +
      `continuar por muito tempo, veja a Auditoria e Administração › Erros.`
    );
  }
  return `Importação em andamento por ${trava.porQuem}${quando}. Aguarde a conclusão para importar.`;
}

/**
 * Remove a máscara de um documento. Os cadastros guardam CPF/CNPJ FORMATADOS
 * ("013.981.917-79"), enquanto a chave de dedup usa só dígitos — sem isso o
 * casamento por documento nunca acontece. T-SQL não tem regex, então os
 * separadores saem por REPLACE aninhado.
 */
export const SO_DIGITOS = (col: string) =>
  `replace(replace(replace(replace(${col}, '.', ''), '-', ''), '/', ''), ' ', '')`;

/**
 * Todas as chaves sob as quais uma pessoa JÁ CADASTRADA pode ser encontrada.
 * Espelha `existingKeys` de import-xlsx.ts — cliente e servidor precisam casar
 * pessoa exatamente do mesmo jeito.
 */
export const CHAVES_PESSOA_SQL = [
  `'nome:' + lower(ltrim(rtrim(pe.nome)))`,
  `case when pe.tipo_cadastro = 'PJ_BRASILEIRA' and pe.cnpj is not null
        then 'PJ_BRASILEIRA:' + ${SO_DIGITOS("pe.cnpj")} end`,
  `case when pe.tipo_cadastro = 'PF_BRASILEIRA' and pe.cpf is not null
        then 'PF_BRASILEIRA:' + ${SO_DIGITOS("pe.cpf")} end`,
  `case when pe.tipo_cadastro in ('PF_ESTRANGEIRA', 'PJ_ESTRANGEIRA')
             and pe.numero_identificacao is not null
        then pe.tipo_cadastro + ':' + lower(ltrim(rtrim(pe.numero_identificacao))) end`,
].join(", ");

/** Id curto e ordenável por tempo, no mesmo formato dos demais ids do sistema. */
export function novoImportId(): string {
  return `imp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Resumo sem nada dentro, base das respostas que só carregam um `erro`. */
export const RESUMO_VAZIO: ResumoImportacao = {
  importId: "",
  totalLinhas: 0,
  inclusoes: 0,
  atualizacoes: 0,
  inclusoesComId: 0,
  ficaDeFora: 0,
  produtosNovos: 0,
  pessoasNovas: 0,
  pendencias: [],
  totalPendencias: 0,
  atualizacoesPedidas: 0,
  previa: [],
  layout: null,
  bloqueios: [],
  avisos: [],
  inconsistencias: [],
};

/**
 * O corpo do envio, comum ao server function acima e à rota
 * `CAMINHO_ENVIO_PLANILHA` (1.1.15), que é por onde a tela envia desde então:
 * um server function não deixa o navegador medir quanto do arquivo já subiu, e
 * 35 MB levam tempo suficiente para a pessoa achar que travou.
 */
export async function receberPlanilha(
  sessao: { login: string; nome?: string | null },
  nome: string,
  bytes: Buffer,
): Promise<ResumoImportacao> {
  const { writeFile, unlink, mkdtemp } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { createHash } = await import("node:crypto");
  const { lerPlanilhaParaStaging } = await import("./import-streaming");

  const hash = createHash("sha256").update(bytes).digest("hex");

  const importId = novoImportId();

  // ── AQUISIÇÃO DA TRAVA ────────────────────────────────────────────────
  //
  // Numa instrução só, e não "consultar e depois inserir": dois envios
  // simultâneos passariam juntos pelo SELECT e ambos inseririam. O
  // `NOT EXISTS` com `UPDLOCK, HOLDLOCK` faz o SQL Server segurar a faixa
  // conferida até o fim da instrução, então o segundo espera o primeiro e
  // encontra a trava já tomada. Zero linhas inseridas = perdeu a corrida.
  //
  // `usuario`/`usuario_nome` saem da SESSÃO, não do cliente: é o nome que a
  // tela dos outros vai exibir, e identidade vinda do navegador não serve
  // para isso.
  const tomou = await execute(
    `insert into conexos_import
         (id, arquivo_nome, arquivo_tamanho, arquivo_hash, status, usuario, usuario_nome, trava_ate)
       select @p0, @p1, @p2, @p3, 'LENDO', @p4, @p5,
              dateadd(minute, ${TRAVA_MINUTOS}, sysdatetimeoffset())
        where not exists (
              select 1 from conexos_import with (updlock, holdlock)
               where ${TRAVA_VIVA})
          -- Zerar os dados da carga (1.4.7) também segura a importação.
          and not exists (
              select 1 from tarefas_avulsas with (updlock, holdlock)
               where status = N'EXECUTANDO')`,
    [importId, nome.slice(0, 400), bytes.length, hash, sessao.login, sessao.nome],
  );
  if (tomou === 0) {
    const zerando = await queryOne<{ n: number }>(
      `select count(*) as n from tarefas_avulsas where status = N'EXECUTANDO'`,
    );
    if (Number(zerando?.n ?? 0) > 0)
      return {
        ...RESUMO_VAZIO,
        importId: "",
        erro: "Os dados da carga estão sendo zerados em Administração › Importação. Aguarde terminar.",
      };
    // Perdeu a corrida. Devolve a recusa como `erro` — o mesmo campo que a
    // tela já sabe mostrar — com `importId` vazio, porque nenhuma carga
    // chegou a existir e não há staging para cancelar.
    return { ...RESUMO_VAZIO, importId: "", erro: textoDaTrava(await lerTrava()) };
  }
  await avisarImportacaoMudou();

  // Quem toma a trava sabe que nenhuma outra carga está viva: as que não
  // passaram da conferência foram abandonadas, e a planilha guardada delas
  // (migração 030, dezenas de MB cada) não vai para Auditoria nenhuma.
  await execute(
    `delete a from conexos_import_arquivo a
       join conexos_import i on i.id = a.import_id
      where i.id <> @p0 and i.status in ('LENDO', 'PRONTA', 'ERRO')`,
    [importId],
  ).catch((erro) => avisar("importacao.limpeza_de_planilhas_falhou", erro));

  // O ExcelJS em streaming lê de um caminho no disco; gravar o temporário
  // evita manter o arquivo inteiro em memória durante toda a leitura.
  const dir = await mkdtemp(join(pastaTemporaria(), "sgconexos-import-"));
  const caminho = join(dir, "carga.xlsx");
  await writeFile(caminho, bytes);

  const tLeitura = Date.now();
  try {
    const resultado = await lerPlanilhaParaStaging(caminho, importId);
    if (resultado.erro) {
      // Solta a trava: a leitura nem chegou ao staging, nada foi gravado, e
      // segurar o sistema por causa de uma planilha fora do formato seria
      // castigo sem motivo.
      await execute(
        `update conexos_import set status = 'ERRO', mensagem = @p1, trava_ate = null
          where id = @p0 and status <> 'CANCELANDO'`,
        [importId, resultado.erro.slice(0, 400)],
      );
      await avisarImportacaoMudou();
      return {
        importId,
        totalLinhas: 0,
        inclusoes: 0,
        atualizacoes: 0,
        inclusoesComId: 0,
        ficaDeFora: 0,
        produtosNovos: 0,
        pessoasNovas: 0,
        pendencias: [],
        totalPendencias: 0,
        atualizacoesPedidas: 0,
        previa: [],
        layout: null,
        // A leitura nem chegou ao staging: não há o que conferir, e o `erro`
        // acima já é a mensagem que a tela mostra.
        bloqueios: [],
        avisos: [],
        inconsistencias: [],
        erro: resultado.erro,
      };
    }
    // A duração da LEITURA fica guardada para a aplicação somá-la depois. O
    // tempo entre as duas fases é do usuário revisando o diálogo e não entra.
    // A planilha fica guardada pelo SERVIDOR (1.1.15, migração 030), com os
    // bytes que já chegaram: até a 1.1.14 o navegador a reenviava no fim da
    // aplicação, só até 25 MB e só se a aba continuasse aberta. Ela passa
    // para a Auditoria quando a aplicação começa (`aplicarImportacao`).
    await guardarPlanilhaDaCarga(importId, bytes);
    // Só de LENDO (1.4.24): se a pessoa cancelou enquanto a leitura corria, a
    // carga está em CANCELANDO, com as linhas saindo em lotes. Voltá-la a
    // PRONTA deixaria uma carga pela metade pronta para aplicar.
    const ficouPronta = await execute(
      `update conexos_import set status = 'PRONTA', leitura_ms = @p1, andamento = null
          where id = @p0 and status = 'LENDO'`,
      [importId, Date.now() - tLeitura],
    );
    if (!ficouPronta) throw new ErroHttp(409, "A importação foi cancelada.");
    return await montarResumo(importId);
  } catch (err) {
    // Idem: a leitura estourou, nada foi gravado, a trava sai junto.
    await execute(
      `update conexos_import set status = 'ERRO', mensagem = @p1, trava_ate = null
        where id = @p0 and status <> 'CANCELANDO'`,
      [importId, mensagemDoErro(err).slice(0, 400)],
    );
    await avisarImportacaoMudou();
    throw err;
  } finally {
    await unlink(caminho).catch(() => {});
  }
}

/** Grava os bytes da planilha ligados à carga (ver migração 030). */
export async function guardarPlanilhaDaCarga(importId: string, bytes: Buffer): Promise<void> {
  const { getPool, sql } = await import("@/db/client");
  const pool = await getPool();
  await pool
    .request()
    .input("id", sql.NVarChar(40), importId)
    .input("conteudo", sql.VarBinary(sql.MAX), bytes)
    .query(
      `insert into conexos_import_arquivo (import_id, conteudo)
       select @id, @conteudo
        where not exists (select 1 from conexos_import_arquivo where import_id = @id)`,
    );
}

/**
 * Monta o resumo a partir do staging — tudo por agregação em SQL, sem trazer
 * linha nenhuma para a memória do servidor.
 */
export async function montarResumo(importId: string): Promise<ResumoImportacao> {
  const cab = await queryOne<{ total_linhas: number }>(
    `select total_linhas from conexos_import where id = @p0`,
    [importId],
  );

  // Conferência prévia: é o que permite a tela avisar (ou barrar) ANTES de a
  // carga começar a gravar cadastro. Ver `import-preflight.ts` e F6.2. Vem
  // primeiro porque as contagens abaixo descontam as linhas que ficam de fora.
  const pf = await verificarAntesDeAplicar(importId);

  // Três destinos, não dois. Id preenchido que não existe no banco deixou de ser
  // erro: vira inclusão COM aquele id (carga histórica preserva a numeração do
  // sistema legado). Ver `aplicarConexos`. As linhas que ficam de fora não
  // entram em nenhum dos três.
  const cont = await queryOne<{
    inclusoes: number;
    atualizacoes: number;
    inclusoes_com_id: number;
  }>(
    `select
       sum(case when l.conexo_id is null then 1 else 0 end) as inclusoes,
       sum(case when l.conexo_id is not null and c.id is not null then 1 else 0 end) as atualizacoes,
       sum(case when l.conexo_id is not null and c.id is null then 1 else 0 end) as inclusoes_com_id
     from conexos_import_linhas l
     left join conexos c on c.id = l.conexo_id
     where l.import_id = @p0
       and l.linha not in (select cast(value as int) from openjson(@p1))`,
    [importId, JSON.stringify(pf.linhasRecusadas)],
  );

  // Produtos e pessoas que ainda não existem — casamento por nome/chave, os
  // mesmos critérios da importação atual, agora resolvidos pelo banco.
  const novos = await queryOne<{ produtos_novos: number; pessoas_novas: number }>(
    `select
       (select count(*) from (
          select distinct l.produto from conexos_import_linhas l
          where l.import_id = @p0 and l.produto is not null
            and not exists (select 1 from produtos p where lower(p.titulo) = lower(l.produto))
        ) x) as produtos_novos,
       (select count(*) from (
          select distinct k.chave from (
            select l.participante_chave as chave from conexos_import_linhas l
              where l.import_id = @p0 and l.participante_chave is not null
                and not ${sqlParticipantePJ("l")}
            union
            select l.empresa_chave from conexos_import_linhas l
              where l.import_id = @p0 and l.empresa_chave is not null
          ) k
          where not exists (
            select 1 from pessoas pe where k.chave in (${CHAVES_PESSOA_SQL})
          )
        ) y) as pessoas_novas`,
    [importId],
  );

  const pend = await query<{ linha: number; campo: string | null; mensagem: string }>(
    `select top 50 linha, campo, mensagem from conexos_import_pendencias
     where import_id = @p0 order by linha`,
    [importId],
  );
  const totalPend = await queryOne<{ n: number }>(
    `select count(*) as n from conexos_import_pendencias where import_id = @p0`,
    [importId],
  );

  const previa = await query<{
    linha: number;
    produto: string | null;
    participante: string | null;
    origem_despesa: string | null;
  }>(
    `select top 20 linha, produto, participante, origem_despesa
     from conexos_import_linhas where import_id = @p0 order by linha`,
    [importId],
  );

  return {
    importId,
    totalLinhas: Number(cab?.total_linhas ?? 0),
    inclusoes: Number(cont?.inclusoes ?? 0),
    atualizacoes: Number(cont?.atualizacoes ?? 0),
    atualizacoesPedidas: Number(cont?.atualizacoes ?? 0),
    inclusoesComId: Number(cont?.inclusoes_com_id ?? 0),
    ficaDeFora: pf.linhasRecusadas.length,
    // Com a análise, a contagem já inclui as obras DESDOBRADAS (mesmo título,
    // valores diferentes); a consulta por título fica de reserva.
    produtosNovos: pf.novos?.produto ?? Number(novos?.produtos_novos ?? 0),
    pessoasNovas: Number(novos?.pessoas_novas ?? 0),
    pendencias: pend.map((pendencia) => ({
      linha: pendencia.linha,
      campo: pendencia.campo ?? undefined,
      mensagem: pendencia.mensagem,
    })),
    totalPendencias: Number(totalPend?.n ?? 0),
    previa: previa.map((item) => ({
      linha: item.linha,
      produto: item.produto ?? "",
      participante: item.participante ?? "",
      origem: item.origem_despesa ?? "",
    })),
    bloqueios: pf.bloqueios,
    avisos: pf.avisos,
    layout: pf.layout,
    inconsistencias: pf.inconsistencias,
  };
}

export async function gravarAndamento(importId: string, andamento: AndamentoAplicacao) {
  await execute(`update conexos_import set andamento = @p1 where id = @p0`, [
    importId,
    JSON.stringify(andamento),
  ]);
}

/**
 * O corpo da aplicação: primeiro as INCLUSÕES, depois as ATUALIZAÇÕES (linhas
 * com ID de conexo preenchido).
 *
 * As atualizações vão por último de propósito — as inclusões já criaram
 * produtos, contratos e lookups que uma linha de atualização pode citar. Cada
 * campo alterado deixa rastro em `conexos_import_alteracoes`, que é o que
 * permite reverter depois.
 *
 * `posse` é a que `tomarAplicacao` devolveu (1.4.36). Se ela se perde no meio
 * (o banco ficou fora mais que o prazo e outra máquina pode ter assumido, ou
 * outro processo tomou a carga), a aplicação para no próximo ponto de
 * checagem — entre uma etapa e outra e entre os lotes — e termina SEM gravar
 * status nenhum: a carga já não é dela, e quem a tem decide. A posse é solta
 * no fim, aconteça o que acontecer.
 */
export async function executarAplicacao(
  importId: string,
  auditId: string,
  cab: { arquivo_nome: string | null; leitura_ms: number | null },
  tAplicacao: number,
  posse: Posse,
): Promise<void> {
  const planilha = cab.arquivo_nome ? ` — planilha "${cab.arquivo_nome}"` : "";
  const eu = instancia();
  let fase = "Preparando";
  const etapa = async (andamento: AndamentoAplicacao) => {
    // Toda etapa e todo lote passam por aqui: é o ponto de parar (1.4.36).
    posse.sinal.throwIfAborted();
    fase = andamento.fase;
    await gravarAndamento(importId, andamento);
  };
  try {
    const { aplicarPessoas, aplicarLookups } = await import("./import-apply");
    const { aplicarContratos } = await import("./import-contratos");
    const { aplicarProdutos } = await import("./import-produtos");
    const { aplicarConexos } = await import("./import-conexos");
    const { aplicarAtualizacoes } = await import("./import-atualizacao");
    const { atualizarEstatisticasDaCarga } = await import("./import-estatisticas");

    await etapa({ fase: ETAPAS_APLICACAO.cadastrosAuxiliares });
    // O staging acabou de receber a planilha inteira (1.4.17).
    await atualizarEstatisticasDaCarga("início da aplicação");
    const lookups = await aplicarLookups(importId);
    // Rede de segurança: desde a 1.1.7 a conferência (`verificarAntesDeAplicar`)
    // já barra a função nova sem "Considerar" e a lista inteira na tela. Isto
    // só dispara se algo mudar entre a conferência e a aplicação.
    if (lookups.funcoesSemConsiderar.length) {
      throw new ErroHttp(
        409,
        `Informe "Considerar função" (Elenco artístico / Direção-criação / Direção-criação – Base elenco) ` +
          `para a(s) função(ões) nova(s): ${lookups.funcoesSemConsiderar.join(", ")}.`,
      );
    }

    await etapa({ fase: ETAPAS_APLICACAO.pessoas });
    const pessoas = await aplicarPessoas(importId);
    await etapa({ fase: ETAPAS_APLICACAO.contratos });
    const contratos = await aplicarContratos(importId);
    await etapa({ fase: ETAPAS_APLICACAO.obras });
    const produtos = await aplicarProdutos(importId);
    await etapa({ fase: ETAPAS_APLICACAO.criandoConexos, feitas: 0 });
    const conexos = await aplicarConexos(importId, (feitas, total) =>
      etapa({ fase: ETAPAS_APLICACAO.criandoConexos, feitas, total }),
    );
    await etapa({ fase: ETAPAS_APLICACAO.atualizandoConexos, feitas: 0 });
    // O mapa ganhou um `conexoNovo` por linha incluída: é nele que a etapa
    // seguinte separa inclusão de atualização (1.4.17).
    await atualizarEstatisticasDaCarga("antes das atualizações");
    const atualizacao = await aplicarAtualizacoes(importId, (feitas) =>
      etapa({ fase: ETAPAS_APLICACAO.atualizandoConexos, feitas }),
    );

    // As colunas `calc_*` são materializadas: o que a carga criou nasce com elas
    // vazias, e o que ela ATUALIZOU pode ter mudado insumo de conexos que nem
    // estavam na planilha (um contrato, um produto, uma função). O escopo sai do
    // rastro da própria carga — ver `recalcularPorImportacao`.
    await etapa({ fase: ETAPAS_APLICACAO.recalculando });
    const { recalcularPorImportacao } = await import("./recalculo");
    await recalcularPorImportacao(importId);

    await etapa({ fase: ETAPAS_APLICACAO.concluindo });
    // Auditoria: uma linha por carga. Registra também a carga que SÓ atualiza —
    // antes o log só existia quando havia conexo criado, e uma planilha inteira
    // de atualizações passava sem deixar rastro na auditoria. Carga que não
    // aplicou nada não deixa linha (a criada no início sai).
    const aplicou = conexos.criados > 0 || atualizacao.linhas > 0;
    // (1.4.36) A Auditoria só é escrita com a carga ainda desta aplicação: se
    // a posse se perdeu depois da última checagem, quem a tomou já pode ter
    // gravado ali que ela foi INTERROMPIDA, e o texto de sucesso apagaria isso.
    const aindaMinha = (pId: string, pEu: string) =>
      `exists (select 1 from conexos_import
                where id = ${pId} and status = 'APLICANDO' and dono = ${pEu})`;
    if (aplicou) {
      const cc = atualizacao.cadastrosCompartilhados;
      const partes: string[] = [];
      if (conexos.criados > 0) partes.push(`${conexos.criados} conexo(s) criado(s)`);
      if (atualizacao.linhasAlteradas > 0)
        partes.push(
          `${atualizacao.linhasAlteradas} conexo(s) atualizado(s) em ${atualizacao.camposAplicados} campo(s)`,
        );
      // Linha com ID que a planilha trouxe igual ao banco (1.2.2): não entra
      // no rastro, mas a carga diz quantas foram, para não parecer que sumiram.
      const iguais = atualizacao.linhas - atualizacao.linhasAlteradas;
      if (iguais > 0) partes.push(`${iguais} conexo(s) sem mudança`);
      if (cc.produtos || cc.pessoas || cc.funcoes)
        partes.push(
          `cadastro compartilhado alterado: ${cc.produtos} produto(s), ` +
            `${cc.pessoas} pessoa(s), ${cc.funcoes} função(ões)`,
        );
      if (atualizacao.idsDesconhecidos > 0)
        partes.push(
          `${atualizacao.idsDesconhecidos} linha(s) com ID novo ficaram de fora (motivo nas pendências)`,
        );
      await execute(
        `update conexos_audit
            set quantidade = @p1, detalhes = @p2, tipo = @p3, erros = @p4, duracao_ms = @p5
          where id = @p0 and ${aindaMinha("@p6", "@p7")}`,
        [
          auditId,
          // Conexos AFETADOS (criados + atualizados) — senão uma carga só de
          // atualização apareceria como zero na grade de auditoria.
          conexos.criados + atualizacao.linhasAlteradas,
          `Importação em massa: ${partes.join("; ")}` + planilha,
          conexos.criados > 0 ? "IMPORTACAO" : "ATUALIZACAO",
          conexos.problemas + atualizacao.camposSemAlvo + atualizacao.camposInvalidos,
          // Leitura + aplicação. O intervalo entre as duas (usuário revisando o
          // diálogo) fica de fora: incluí-lo faria o número medir a hesitação
          // do usuário, não o sistema. Ver migration 007.
          (cab.leitura_ms ?? 0) + (Date.now() - tAplicacao),
          importId,
          eu,
        ],
      );
    } else {
      await execute(`delete from conexos_audit where id = @p0 and ${aindaMinha("@p1", "@p2")}`, [
        auditId,
        importId,
        eu,
      ]);
    }

    const resultado: ResultadoAplicacao = {
      ok: true,
      auditId: aplicou ? auditId : undefined,
      conexos: conexos.criados,
      pessoas: pessoas.criadas,
      contratos: contratos.criados,
      produtos: produtos.criados,
      ignorados: conexos.ignorados,
      pendencias: conexos.problemas + atualizacao.camposSemAlvo + atualizacao.camposInvalidos,
      atualizados: atualizacao.linhasAlteradas,
      semMudanca: atualizacao.linhas - atualizacao.linhasAlteradas,
      camposAtualizados: atualizacao.camposAplicados,
      produtosAlterados: atualizacao.cadastrosCompartilhados.produtos,
      pessoasAlteradas: atualizacao.cadastrosCompartilhados.pessoas,
      funcoesAlteradas: atualizacao.cadastrosCompartilhados.funcoes,
      idsDesconhecidos: atualizacao.idsDesconhecidos,
    };

    // Terminou bem: solta a trava e avisa as telas, que reabilitam o botao
    // na hora, sem ninguem precisar de F5.
    //
    // Só se a carga ainda é desta aplicação (1.4.36): se a posse se perdeu
    // depois da última checagem, outra máquina pode já tê-la marcado como
    // interrompida e estar desfazendo — APLICADA por cima disso mentiria.
    const concluiu = await execute(
      `update conexos_import
          set status = 'APLICADA', trava_ate = null, andamento = null, resultado = @p1
        where id = @p0 and status = 'APLICANDO' and dono = @p2`,
      [importId, JSON.stringify(resultado), eu],
    );
    if (!concluiu) {
      registrar("aviso", "importacao.aplicacao_sem_posse", { importId, fase });
      return;
    }
    // APLICADA: a posse sai já (1.4.36), e não só no `finally`. A limpeza do
    // staging abaixo leva segundos numa carga grande, e com a posse na mão o
    // Desfazer clicado logo depois era recusado como "já está sendo desfeita".
    // A limpeza não precisa dela: só apaga linhas de trabalho desta carga.
    await posse.soltar();
    await avisarImportacaoMudou();

    // O staging (a planilha inteira, em JSON) não serve mais: o Desfazer usa
    // só o mapa e o rastro de alterações. Ficava para sempre — ~15 MB a cada
    // 10 mil linhas, carga após carga (1.1.13; a migração 027 limpa o que já
    // estava lá). Em blocos, para não inchar o log de transações. Falhar aqui
    // não desfaz o sucesso: a carga já está APLICADA.
    try {
      while (
        (await execute(`delete top (20000) from conexos_import_linhas where import_id = @p0`, [
          importId,
        ])) > 0
      );
    } catch (erro) {
      registrar("aviso", "importacao.staging_nao_limpo", { importId, mensagem: String(erro) });
    }
  } catch (erro) {
    // Perdeu a posse (1.4.36): parou de propósito. Não grava status nem
    // desfaz — a carga é de quem a tomou, e esse é quem decide o que fazer
    // com ela.
    if (posse.sinal.aborted) {
      registrar("aviso", "importacao.aplicacao_parada_sem_posse", { importId, fase });
      return;
    }
    // A aplicação NÃO é atômica (fases commitam em separado). Uma queda no
    // meio deixa dado parcial; marcamos 'ERRO_APLICACAO' para barrar a
    // reaplicação cega e sinalizar à tela que o caminho de recuperação é o
    // "Desfazer" da carga, não repetir.
    // Vai para Administração › Erros: é a falha que deixa dado PARCIAL.
    await registrarErro("Importação › aplicar", erro, { contexto: { importId, fase } });
    const msg = mensagemDoErro(erro).slice(0, 500);
    let marcou = false;
    try {
      // Só com a posse na mão (1.4.36), e soltando-a na mesma instrução: o
      // desfazer automático, daqui ou da outra máquina, toma a carga em
      // seguida sem esperar prazo nenhum.
      marcou =
        (await execute(
          `update conexos_import
              set status = 'ERRO_APLICACAO', mensagem = @p1, dono = null, vivo_ate = null
            where id = @p0 and dono = @p2`,
          [importId, `Fase "${fase}": ${msg}`, eu],
        )) > 0;
      if (marcou) {
        await execute(`update conexos_audit set detalhes = @p1 where id = @p0`, [
          auditId,
          `Importação INTERROMPIDA na fase "${fase}": ${msg} ${DESFAZ_SOZINHO}` + planilha,
        ]);
        await avisarImportacaoMudou();
      }
    } catch (e2) {
      await registrarErro("Importação › registrar a falha", e2, { contexto: { importId } });
    }
    // Não marcou: ou a carga já não é desta aplicação (outro processo a
    // tomou), e quem desfaz não é ela; ou o banco não
    // respondeu, e o desfazer não acharia a carga ERRO_APLICACAO de qualquer
    // jeito. Nos dois casos a posse sai no `finally`, e a varredura reconhece
    // a carga interrompida e a desfaz.
    if (!marcou) return;
    // Desfaz o que entrou pela metade e solta a trava (1.4.3). Se não der agora,
    // a varredura do servidor tenta de novo. A posse sai antes: o desfazer a
    // toma por conta própria.
    await posse.soltar();
    const { desfazerCargaInterrompida } = await import("./import-recuperacao");
    await desfazerCargaInterrompida(importId);
  } finally {
    await posse.soltar();
  }
}
