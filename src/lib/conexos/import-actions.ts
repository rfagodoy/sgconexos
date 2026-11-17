/**
 * Server functions da importação de conexos (fase de LEITURA).
 *
 * Fluxo: o navegador envia o arquivo → o servidor grava num temporário →
 * lê em streaming para a área de staging (`conexos_import*`) → devolve apenas
 * um RESUMO (contagens, primeiras pendências, prévia). O resultado completo
 * NUNCA trafega: para 200 mil linhas ele daria ~0,44 GB de JSON, encostando no
 * limite de string do V8 e estourando a memória da aba.
 *
 * A fase de APLICAR consome o staging direto no banco (ver import-apply).
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query, queryOne, execute, comPacienciaDeConexao } from "@/db/client";
import { mensagemDoErro } from "@/db/erros-banco";
import { registrar, registrarErro } from "@/lib/log";
import { exigirPermissao, exigirSessao, ErroHttp } from "@/lib/auth/sessao";
import { verificarAntesDeAplicar } from "./import-preflight";
import { sqlParticipantePJ } from "./import-xlsx";
import { ETAPAS_APLICACAO } from "./etapas-importacao";
import { aplicacoesEmCurso } from "./aplicacoes-em-curso";
import type { AnaliseLayout } from "./layout-planilha";
import type { Inconsistencia } from "./import-inconsistencias";
import { avisar } from "@/lib/aviso";

// ── TRAVA GLOBAL: uma importação de cada vez ────────────────────────────────
//
// A trava mora em `conexos_import.trava_ate` (migração 016, que explica o
// desenho inteiro). Aqui ficam só as duas constantes e a leitura de quem a
// está segurando; a AQUISIÇÃO é o INSERT condicional de
// `enviarPlanilhaImportacao`, que precisa ser uma instrução só.

/** Quanto vale uma trava renovável — o tempo que a pausa humana pode durar. */
export const TRAVA_MINUTOS = 15;

/**
 * Prazo que não expira, para os estados de risco (APLICANDO em diante).
 * É uma data em vez de um NULL com significado especial para que a condição de
 * "está travado" continue sendo uma só, sem exceção por status.
 */
const TRAVA_SEM_FIM = "9999-12-31T00:00:00.000Z";

/** A condição de trava viva. Uma só, e usada em todos os lugares. */
const TRAVA_VIVA = `trava_ate is not null and trava_ate > sysdatetimeoffset()`;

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
         where id <> @p0 and ${TRAVA_VIVA})`;

/**
 * Cancelar, passo 1 (@p0 = carga, @p1 = login): MARCA a carga como em
 * cancelamento e solta a trava, numa instrução só. Só a PRÓPRIA carga, e só
 * antes de aplicar. APLICANDO/ERRO_APLICACAO ficam de fora: soltar a trava
 * deles desprotegeria dado possivelmente parcial.
 *
 * Até a 1.4.23 o cancelamento era um DELETE do cabeçalho, e a cascata apagava
 * de uma vez as linhas de trabalho — centenas de milhares numa carga grande,
 * num comando só, segurando as tabelas e inflando o log. Agora as linhas saem
 * em lotes (`cancelarCarga`), e para isso a carga precisa de um estado em que
 * ela JÁ não pode ser aplicada nem retomada mas AINDA existe: `CANCELANDO`.
 * Aplicar e retomar exigem `PRONTA`, então quem chega aqui primeiro vence.
 */
export const SQL_MARCAR_CANCELAMENTO = `update conexos_import
    set status = 'CANCELANDO', trava_ate = null
  where id = @p0 and usuario = @p1 and status in ('LENDO', 'PRONTA', 'ERRO')`;

/** Cancelamentos que ESTE processo está terminando: a varredura não mexe neles. */
const cancelando = new Set<string>();

/** Passo 2: apaga as linhas de trabalho em lotes e, por fim, o cabeçalho. */
export async function terminarCancelamento(importId: string): Promise<void> {
  if (cancelando.has(importId)) return;
  cancelando.add(importId);
  try {
    const { apagarStagingDaCarga } = await import("./import-desfazer");
    await apagarStagingDaCarga(importId);
    // Só o que continua marcado: é a mesma guarda do passo 1, vista de cá.
    await execute(`delete from conexos_import where id = @p0 and status = 'CANCELANDO'`, [
      importId,
    ]);
  } finally {
    cancelando.delete(importId);
  }
}

/**
 * Cancela a carga de `login`. `false` = não havia o que cancelar (não é dele,
 * já foi aplicada ou está aplicando).
 */
export async function cancelarCarga(importId: string, login: string): Promise<boolean> {
  const marcou = await execute(SQL_MARCAR_CANCELAMENTO, [importId, login]);
  if (!marcou) return false;
  await terminarCancelamento(importId);
  return true;
}

/**
 * Cancelamentos que um processo anterior deixou pela metade (o serviço parou
 * entre o passo 1 e o fim do passo 2): termina. A carga já estava sem trava e
 * sem poder ser aplicada; sobravam as linhas de trabalho ocupando o banco.
 */
export async function terminarCancelamentosPendentes(): Promise<number> {
  const pendentes = await query<{ id: string }>(
    `select id from conexos_import where status = 'CANCELANDO'`,
  );
  let n = 0;
  for (const p of pendentes) {
    if (cancelando.has(p.id)) continue;
    await terminarCancelamento(p.id);
    n++;
  }
  return n;
}

export interface EstadoImportacao {
  /** Há uma importação em andamento agora? */
  travada: boolean;
  /** Nome de quem a está fazendo (ou o login, se o nome não foi gravado). */
  porQuem?: string;
  /** Quando ela começou — o que a tela mostra como "iniciada às 14:32". */
  desde?: string;
  /** Status da carga que segura a trava, para a tela da Administração. */
  status?: string;
  /** Id da carga, necessário para o administrador liberá-la. */
  importId?: string;
  /**
   * `true` quando a trava não expira sozinha (APLICANDO / ERRO_APLICACAO): só
   * sai quando a aplicação terminar ou um administrador liberar.
   */
  semFim?: boolean;
  /**
   * A trava é de QUEM PERGUNTOU. É o que oferece "Retomar conferência" e
   * "Descartar" a quem fechou a tela, deu F5 ou perdeu a aba no meio.
   * Só vem preenchido em `estadoImportacao`, que sabe quem é a sessão.
   */
  minha?: boolean;
}

/**
 * Quem está segurando a trava agora — `{ travada: false }` se ninguém.
 * Com `login`, diz também se a trava é dessa pessoa (`minha`).
 */
async function lerTrava(login?: string): Promise<EstadoImportacao> {
  const r = await queryOne<{
    id: string;
    usuario: string | null;
    usuario_nome: string | null;
    status: string;
    criado_em: Date;
    trava_ate: Date;
  }>(
    `select top (1) id, usuario, usuario_nome, status, criado_em, trava_ate
       from conexos_import
      where ${TRAVA_VIVA}
      order by criado_em desc`,
  );
  if (!r) return { travada: false };
  return {
    travada: true,
    porQuem: r.usuario_nome ?? r.usuario ?? "outro usuário",
    desde: new Date(r.criado_em).toISOString(),
    status: await reconhecerInterrompida(r.id, r.status),
    importId: r.id,
    // Um ano à frente já é, com folga, "não expira": o prazo renovável é de
    // minutos.
    semFim: new Date(r.trava_ate).getTime() > Date.now() + 365 * 24 * 3600 * 1000,
    minha: login !== undefined && r.usuario === login,
  };
}

/**
 * As cargas que ESTE processo está aplicando agora (1.4.2).
 *
 * O status APLICANDO só sai pelo fim de `executarAplicacao` — se o processo
 * morre no meio (serviço reiniciado, máquina desligada) ou se nem o `catch`
 * consegue gravar (log de transações cheio, 26/10/2026), a carga fica
 * APLICANDO para sempre: o Desfazer recusa, e o "Liberar" da Administração só
 * solta a trava. O servidor é UM processo (start-server.mjs), então uma carga
 * APLICANDO que não está em `aplicacoesEmCurso` não está rodando em lugar
 * nenhum. O registro mora em `./aplicacoes-em-curso` (1.4.5): aqui ele era
 * duplicado pelo build.
 */

/**
 * Trava atômica PRONTA → APLICANDO, com a carga já registrada como deste
 * processo (1.4.4). O registro vem ANTES do UPDATE de propósito: na 1.4.3 ele
 * vinha depois da Auditoria e da cópia da planilha, e uma requisição qualquer
 * nesses segundos fazia a varredura (`import-recuperacao`) ver APLICANDO sem
 * processo, marcar ERRO_APLICACAO e desfazer a carga antes de ela começar.
 *
 * `false` = a carga não estava PRONTA (ou já é deste processo); nada mudou.
 * Quem recebe `true` chama `soltarAplicacao` quando a aplicação terminar.
 */
export async function tomarAplicacao(importId: string): Promise<boolean> {
  if (aplicacoesEmCurso.has(importId)) return false;
  aplicacoesEmCurso.add(importId);
  try {
    const n = await execute(
      `update conexos_import
          set status = 'APLICANDO', trava_ate = @p1
        where id = @p0 and status = 'PRONTA'`,
      [importId, TRAVA_SEM_FIM],
    );
    if (n === 0) aplicacoesEmCurso.delete(importId);
    return n > 0;
  } catch (e) {
    aplicacoesEmCurso.delete(importId);
    throw e;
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
 * A trava continua sem fim: dado parcial segue protegido até o Desfazer e a
 * liberação do administrador, como em qualquer ERRO_APLICACAO.
 */
export async function reconhecerInterrompida(importId: string, status: string): Promise<string> {
  if (status !== "APLICANDO" || aplicacoesEmCurso.has(importId)) return status;
  const msg =
    "O processo que aplicava esta carga parou antes de terminar (servidor reiniciado ou " +
    "falha ao registrar o erro).";
  const n = await execute(
    `update conexos_import set status = 'ERRO_APLICACAO', mensagem = @p1
      where id = @p0 and status = 'APLICANDO'`,
    [importId, msg],
  );
  if (n > 0) {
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
const DESFAZ_SOZINHO =
  "O sistema desfaz sozinho o que entrou, assim que o banco responder, e libera a importação.";

/** Avisa as telas abertas que a trava mudou de mão (ou foi solta). */
export async function avisarImportacaoMudou() {
  try {
    const { publicarParaTodos, EVENTO_IMPORTACAO } = await import("@/lib/eventos/hub");
    publicarParaTodos(EVENTO_IMPORTACAO);
  } catch (e) {
    avisar("eventos.aviso_nao_publicado", e, { aviso: "importação" });
  }
}

/**
 * Frase pronta para a tela, a partir de quem segura a trava.
 *
 * Fica aqui, e não no cliente, porque ela é usada nos DOIS lugares: no aviso
 * preventivo (botão desabilitado) e na recusa de quem perdeu a corrida por
 * milissegundos e chegou até o servidor.
 */
export function textoDaTrava(t: EstadoImportacao): string {
  if (!t.travada) return "";
  const hora = t.desde
    ? new Date(t.desde).toLocaleString("pt-BR", { hour: "2-digit", minute: "2-digit" })
    : "";
  const quando = hora ? `, iniciada às ${hora}` : "";
  if (t.status === "APLICANDO") {
    return `${t.porQuem} está aplicando uma importação agora${quando}. Aguarde a conclusão.`;
  }
  if (t.status === "ERRO_APLICACAO") {
    return (
      `Uma importação de ${t.porQuem} falhou no meio da aplicação${quando}. O sistema está ` +
      `desfazendo o que ela gravou e libera a importação sozinho ao terminar. Se a trava ` +
      `continuar por muito tempo, veja a Auditoria e Administração › Erros.`
    );
  }
  return `Importação em andamento por ${t.porQuem}${quando}. Aguarde a conclusão para importar.`;
}

/**
 * Remove a máscara de um documento. Os cadastros guardam CPF/CNPJ FORMATADOS
 * ("013.981.917-79"), enquanto a chave de dedup usa só dígitos — sem isso o
 * casamento por documento nunca acontece. T-SQL não tem regex, então os
 * separadores saem por REPLACE aninhado.
 */
const SO_DIGITOS = (col: string) =>
  `replace(replace(replace(replace(${col}, '.', ''), '-', ''), '/', ''), ' ', '')`;

/**
 * Todas as chaves sob as quais uma pessoa JÁ CADASTRADA pode ser encontrada.
 * Espelha `existingKeys` de import-xlsx.ts — cliente e servidor precisam casar
 * pessoa exatamente do mesmo jeito.
 */
const CHAVES_PESSOA_SQL = [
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
function novoImportId(): string {
  return `imp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export interface ResumoImportacao {
  importId: string;
  totalLinhas: number;
  /** Linhas sem ID → inclusão com id da sequence. */
  inclusoes: number;
  /** Linhas com ID que JÁ existe → atualização. */
  atualizacoes: number;
  /** Linhas com ID que NÃO existe → inclusão preservando o id informado. */
  inclusoesComId: number;
  /**
   * Linhas que ficam de fora (ID de conexo excluído, Origem desconhecida…).
   * JÁ descontadas das três contagens acima (1.1.12): até a 1.1.11 a tela
   * dizia "19.128 inclusões" com uma linha recusada.
   */
  ficaDeFora: number;
  /** Entidades que a carga vai criar (contagens distintas). */
  produtosNovos: number;
  pessoasNovas: number;
  /** Primeiras pendências, para exibição. */
  pendencias: Array<{ linha: number; campo?: string; mensagem: string }>;
  totalPendencias: number;
  /**
   * Linhas que vão ALTERAR dado existente. É o número que a tela usa no aviso, e
   * hoje é igual a `atualizacoes`: id inexistente virou inclusão e não altera
   * nada. O campo continua separado porque o aviso fala de risco, não de
   * roteamento — se amanhã outra situação passar a alterar registro, ela entra
   * aqui sem mexer na contagem de atualizações.
   */
  atualizacoesPedidas: number;
  /** Prévia das primeiras linhas. */
  previa: Array<{ linha: number; produto: string; participante: string; origem: string }>;
  /**
   * Conferência feita ANTES de aplicar (ver `import-preflight.ts`). `bloqueios`
   * não vazio significa que a carga não deve nem começar — a tela desabilita o
   * botão, e `aplicarImportacao` recusa mesmo se for chamada.
   */
  bloqueios: string[];
  avisos: string[];
  /** O assistente de layout (1.1.14), para a etapa "Layout da planilha". */
  layout: AnaliseLayout | null;
  /**
   * Inconsistências estruturadas (1.1.6): o que difere, o que acontece ao
   * confirmar e em quais linhas. Ver `import-inconsistencias.ts`.
   */
  inconsistencias: Inconsistencia[];
  erro?: string;
}

/** Resumo sem nada dentro, base das respostas que só carregam um `erro`. */
const RESUMO_VAZIO: ResumoImportacao = {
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
 * Recebe a planilha, lê para o staging e devolve o resumo.
 *
 * O corpo chega como FormData para o arquivo subir como binário — mandar o
 * conteúdo em JSON/base64 inflaria em ~33% e obrigaria a materializar a string
 * inteira dos dois lados.
 */
export const enviarPlanilhaImportacao = createServerFn({ method: "POST" })
  .validator((data: FormData) => {
    if (!(data instanceof FormData)) throw new ErroHttp(400, "Envio inválido: esperado FormData.");
    return data;
  })
  .handler(async ({ data }): Promise<ResumoImportacao> => {
    const s = await exigirPermissao("conexos.importar");
    const arquivo = data.get("arquivo");
    if (!arquivo || typeof arquivo === "string") {
      throw new ErroHttp(400, "Arquivo não recebido.");
    }
    const nome = (arquivo as File).name || "carga.xlsx";
    const bytes = Buffer.from(await arquivo.arrayBuffer());
    const { recusaPorTamanho } = await import("./protocolo-planilha");
    const grande = recusaPorTamanho(nome, bytes);
    if (grande) throw new ErroHttp(grande.status, grande.mensagem);
    return receberPlanilha(s, nome, bytes);
  });

/**
 * O corpo do envio, comum ao server function acima e à rota
 * `CAMINHO_ENVIO_PLANILHA` (1.1.15), que é por onde a tela envia desde então:
 * um server function não deixa o navegador medir quanto do arquivo já subiu, e
 * 35 MB levam tempo suficiente para a pessoa achar que travou.
 */
export async function receberPlanilha(
  s: { login: string; nome?: string | null },
  nome: string,
  bytes: Buffer,
): Promise<ResumoImportacao> {
  const { writeFile, unlink, mkdtemp } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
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
    [importId, nome.slice(0, 400), bytes.length, hash, s.login, s.nome],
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
  ).catch((e) => avisar("importacao.limpeza_de_planilhas_falhou", e));

  // O ExcelJS em streaming lê de um caminho no disco; gravar o temporário
  // evita manter o arquivo inteiro em memória durante toda a leitura.
  const dir = await mkdtemp(join(tmpdir(), "sgconexos-import-"));
  const caminho = join(dir, "carga.xlsx");
  await writeFile(caminho, bytes);

  const tLeitura = Date.now();
  try {
    const r = await lerPlanilhaParaStaging(caminho, importId);
    if (r.erro) {
      // Solta a trava: a leitura nem chegou ao staging, nada foi gravado, e
      // segurar o sistema por causa de uma planilha fora do formato seria
      // castigo sem motivo.
      await execute(
        `update conexos_import set status = 'ERRO', mensagem = @p1, trava_ate = null
          where id = @p0 and status <> 'CANCELANDO'`,
        [importId, r.erro.slice(0, 400)],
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
        erro: r.erro,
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
async function guardarPlanilhaDaCarga(importId: string, bytes: Buffer): Promise<void> {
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
    pendencias: pend.map((p) => ({
      linha: p.linha,
      campo: p.campo ?? undefined,
      mensagem: p.mensagem,
    })),
    totalPendencias: Number(totalPend?.n ?? 0),
    previa: previa.map((p) => ({
      linha: p.linha,
      produto: p.produto ?? "",
      participante: p.participante ?? "",
      origem: p.origem_despesa ?? "",
    })),
    bloqueios: pf.bloqueios,
    avisos: pf.avisos,
    layout: pf.layout,
    inconsistencias: pf.inconsistencias,
  };
}

export interface ResultadoAplicacao {
  ok: boolean;
  /** Id do log de auditoria criado (a planilha já vai junto, desde a 1.1.15). */
  auditId?: string;
  conexos: number;
  pessoas: number;
  contratos: number;
  produtos: number;
  ignorados: number;
  pendencias: number;
  /** Conexos ATUALIZADOS (linhas com ID que mudaram algo) e campos alterados. */
  atualizados: number;
  /** Linhas com ID que a planilha trouxe iguais ao banco (1.2.2). */
  semMudanca: number;
  camposAtualizados: number;
  /** Registros de cadastro COMPARTILHADO alterados por atualização. */
  produtosAlterados: number;
  pessoasAlteradas: number;
  funcoesAlteradas: number;
  /** Linhas de atualização cujo ID não existe — não aplicadas. */
  idsDesconhecidos: number;
  /** Preenchido quando a carga é recusada; nada foi gravado. */
  recusa?: string;
  /**
   * A carga foi aceita e está sendo aplicada em segundo plano (1.1.13): os
   * números chegam por `andamentoImportacao`, não nesta resposta.
   */
  emAndamento?: boolean;
}

/**
 * Aplica uma importação já lida para o staging: primeiro as INCLUSÕES, depois
 * as ATUALIZAÇÕES (linhas com ID de conexo preenchido).
 *
 * As atualizações vão por último de propósito — as inclusões já criaram
 * produtos, contratos e lookups que uma linha de atualização pode citar. Cada
 * campo alterado deixa rastro em `conexos_import_alteracoes`, que é o que
 * permite reverter depois.
 */
export const aplicarImportacao = createServerFn({ method: "POST" })
  .validator(
    z.object({
      importId: z.string(),
    }),
  )
  .handler(async ({ data }): Promise<ResultadoAplicacao> => {
    // Quem importou sai da SESSÃO (1.1.12). Até a 1.1.11 vinha do navegador.
    const sessao = await exigirPermissao("conexos.importar");
    const tAplicacao = Date.now();

    const vazio = {
      ok: false,
      conexos: 0,
      pessoas: 0,
      contratos: 0,
      produtos: 0,
      ignorados: 0,
      pendencias: 0,
      atualizados: 0,
      semMudanca: 0,
      camposAtualizados: 0,
      produtosAlterados: 0,
      pessoasAlteradas: 0,
      funcoesAlteradas: 0,
      idsDesconhecidos: 0,
    };

    const cab = await queryOne<{
      status: string;
      arquivo_nome: string | null;
      arquivo_tamanho: number | null;
      arquivo_hash: string | null;
      leitura_ms: number | null;
    }>(
      `select status, arquivo_nome, arquivo_tamanho, arquivo_hash, leitura_ms
         from conexos_import where id = @p0`,
      [data.importId],
    );
    if (!cab) return { ...vazio, recusa: "Importação não encontrada." };

    // Recusa ANTES de gravar qualquer cadastro e ANTES de travar (é leitura). A
    // tela já mostra isto no diálogo e desabilita o botão, mas a checagem vive
    // aqui também: a decisão de gravar é do servidor, e o cliente não é a última
    // palavra sobre nada.
    const pf = await verificarAntesDeAplicar(data.importId, { inconsistencias: false });
    if (pf.bloqueios.length) return { ...vazio, recusa: pf.bloqueios.join(" ") };

    // Trava atômica PRONTA → APLICANDO. Sem ela, duas aplicações simultâneas da
    // mesma carga (duas abas, ou clique + retry de rede) passavam ambas pela
    // checagem de status e gravavam tudo em DOBRO. A segunda agora encontra
    // status ≠ 'PRONTA' e é recusada. Se a aplicação cair no meio, o status fica
    // 'ERRO_APLICACAO' (ou 'APLICANDO'), o que BARRA a reaplicação cega — quem
    // recupera é o "Desfazer" da carga parcial, não repetir a importação.
    //
    // A mesma instrucao PROMOVE a trava global para o prazo que nao expira: da
    // aplicacao em diante, uma queda no meio nao pode liberar o sistema para
    // outra carga gravar por cima de dado parcial. Como o prazo e gravado aqui
    // e nunca mais mexido, a aplicacao tambem nao precisa renovar nada enquanto
    // roda — o que importa numa carga de 200 mil linhas, que leva ~27 minutos.
    if (!(await tomarAplicacao(data.importId))) {
      const cur = await queryOne<{ status: string }>(
        `select status from conexos_import where id = @p0`,
        [data.importId],
      );
      const st = cur?.status;
      const recusa =
        st === "APLICADA"
          ? "Esta importação já foi aplicada."
          : st === "APLICANDO"
            ? "Esta importação já está sendo aplicada. Aguarde a conclusão."
            : st === "ERRO_APLICACAO"
              ? "Uma tentativa anterior de aplicar esta carga falhou no meio. Verifique a auditoria antes de repetir."
              : st === "ERRO"
                ? "Esta importação teve erro na leitura e não pode ser aplicada."
                : "Esta importação não está pronta para ser aplicada.";
      return { ...vazio, recusa };
    }

    // A linha da Auditoria nasce AGORA (1.1.13), antes de gravar qualquer
    // coisa: até a 1.1.12 ela só era gravada no fim, e uma carga que caía no
    // meio deixava dado parcial sem linha na Auditoria — e sem o "Desfazer"
    // que a tela de Administração manda usar. O desfazer é recusado enquanto
    // a carga está APLICANDO (`desfazerImportacao`).
    const auditId = `au-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    // Se a Auditoria não grava, a carga não começa: solta, ela vira órfã e a
    // varredura a desfaz (não há o que desfazer) e libera a importação.
    await execute(
      `insert into conexos_audit
       (id, produto_id, origem, quantidade, detalhes, criado_em, usuario, usuario_nome,
        tipo, arquivo_nome, arquivo_tamanho, arquivo_hash, erros, avisos, duracao_ms,
        import_id)
     values (@p0, '', 'IMPORTACAO', 0, @p1, sysdatetimeoffset(), @p2, @p3,
             'IMPORTACAO', @p4, @p5, @p6, 0, 0, null, @p7)`,
      [
        auditId,
        `Importação em andamento` + (cab.arquivo_nome ? ` — planilha "${cab.arquivo_nome}"` : ""),
        sessao.login,
        sessao.nome || sessao.login,
        cab.arquivo_nome,
        cab.arquivo_tamanho,
        cab.arquivo_hash,
        data.importId,
      ],
    ).catch((e) => {
      soltarAplicacao(data.importId);
      throw e;
    });

    // A planilha guardada no envio passa para a Auditoria AGORA (1.1.15), e
    // o link de download existe enquanto a carga ainda roda — e continua lá se
    // ela cair no meio. Falhar aqui não impede a carga: perde-se o anexo, não
    // o dado.
    try {
      await execute(
        `insert into conexos_audit_arquivo (audit_id, conteudo)
         select @p0, conteudo from conexos_import_arquivo
          where import_id = @p1
            and not exists (select 1 from conexos_audit_arquivo where audit_id = @p0);
         delete from conexos_import_arquivo where import_id = @p1;`,
        [auditId, data.importId],
      );
    } catch (e) {
      avisar("importacao.planilha_nao_anexada", e, { importId: data.importId });
    }

    // Em SEGUNDO PLANO (1.1.13): o botão só dispara, e a tela acompanha por
    // `andamentoImportacao`. Até a 1.1.12 a aplicação inteira cabia nesta
    // requisição — 150 mil linhas são ~20 min com a tela parada, e uma carga
    // de atualização desse tamanho passava do `proxy_read_timeout` de 1 h do
    // nginx: a gravação seguia, mas a tela recebia 504 e dizia que falhou.
    // `executarAplicacao` nunca rejeita: o erro vira ERRO_APLICACAO no banco.
    //
    // Com paciência de conexão (1.4.3): se o banco some por alguns minutos
    // entre duas instruções, a carga espera e segue, em vez de cair.
    const { PACIENCIA_SEGUNDO_PLANO_MS } = await import("./import-recuperacao").catch((e) => {
      soltarAplicacao(data.importId);
      throw e;
    });
    void comPacienciaDeConexao(PACIENCIA_SEGUNDO_PLANO_MS, () =>
      executarAplicacao(data.importId, auditId, cab, tAplicacao),
    ).finally(() => soltarAplicacao(data.importId));
    return { ...vazio, ok: true, emAndamento: true, auditId };
  });

/** O andamento gravado em `conexos_import.andamento` (JSON). */
export interface AndamentoAplicacao {
  fase: string;
  feitas?: number;
  total?: number;
}

async function gravarAndamento(importId: string, a: AndamentoAplicacao) {
  await execute(`update conexos_import set andamento = @p1 where id = @p0`, [
    importId,
    JSON.stringify(a),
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
 */
async function executarAplicacao(
  importId: string,
  auditId: string,
  cab: { arquivo_nome: string | null; leitura_ms: number | null },
  tAplicacao: number,
): Promise<void> {
  const planilha = cab.arquivo_nome ? ` — planilha "${cab.arquivo_nome}"` : "";
  let fase = "Preparando";
  const etapa = async (a: AndamentoAplicacao) => {
    fase = a.fase;
    await gravarAndamento(importId, a);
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
          where id = @p0`,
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
        ],
      );
    } else {
      await execute(`delete from conexos_audit where id = @p0`, [auditId]);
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
    await execute(
      `update conexos_import
          set status = 'APLICADA', trava_ate = null, andamento = null, resultado = @p1
        where id = @p0`,
      [importId, JSON.stringify(resultado)],
    );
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
    } catch (e) {
      registrar("aviso", "importacao.staging_nao_limpo", { importId, mensagem: String(e) });
    }
  } catch (e) {
    // A aplicação NÃO é atômica (fases commitam em separado). Uma queda no
    // meio deixa dado parcial; marcamos 'ERRO_APLICACAO' para barrar a
    // reaplicação cega e sinalizar à tela que o caminho de recuperação é o
    // "Desfazer" da carga, não repetir.
    // Vai para Administração › Erros: é a falha que deixa dado PARCIAL.
    await registrarErro("Importação › aplicar", e, { contexto: { importId, fase } });
    const msg = mensagemDoErro(e).slice(0, 500);
    try {
      await execute(
        `update conexos_import set status = 'ERRO_APLICACAO', mensagem = @p1 where id = @p0`,
        [importId, `Fase "${fase}": ${msg}`],
      );
      await execute(`update conexos_audit set detalhes = @p1 where id = @p0`, [
        auditId,
        `Importação INTERROMPIDA na fase "${fase}": ${msg} ${DESFAZ_SOZINHO}` + planilha,
      ]);
      await avisarImportacaoMudou();
    } catch (e2) {
      await registrarErro("Importação › registrar a falha", e2, { contexto: { importId } });
    }
    // Desfaz o que entrou pela metade e solta a trava (1.4.3). Se não der agora,
    // a varredura do servidor tenta de novo.
    const { desfazerCargaInterrompida } = await import("./import-recuperacao");
    await desfazerCargaInterrompida(importId);
  }
}

/**
 * Em que pé está a aplicação de uma carga (1.1.13). A tela consulta a cada
 * poucos segundos depois de clicar em Importar; quando o status deixa de ser
 * APLICANDO, `resultado` (APLICADA) ou `mensagem` (ERRO_APLICACAO) dizem como
 * terminou.
 */
export const andamentoImportacao = createServerFn({ method: "POST" })
  .validator(z.object({ importId: z.string().min(1) }))
  .handler(
    async ({
      data,
    }): Promise<{
      status: string | null;
      andamento: AndamentoAplicacao | null;
      resultado: ResultadoAplicacao | null;
      mensagem: string | null;
    }> => {
      await exigirPermissao("conexos.importar");
      const r = await queryOne<{
        status: string;
        andamento: string | null;
        resultado: string | null;
        mensagem: string | null;
      }>(`select status, andamento, resultado, mensagem from conexos_import where id = @p0`, [
        data.importId,
      ]);
      function ler<T>(t: string | null | undefined): T | null {
        try {
          return t ? (JSON.parse(t) as T) : null;
        } catch {
          return null;
        }
      }
      if (!r) return { status: null, andamento: null, resultado: null, mensagem: null };
      const status = await reconhecerInterrompida(data.importId, r.status);
      if (status !== r.status) {
        const r2 = await queryOne<{ mensagem: string | null }>(
          `select mensagem from conexos_import where id = @p0`,
          [data.importId],
        );
        r.mensagem = r2?.mensagem ?? null;
      }
      return {
        status,
        andamento: ler<AndamentoAplicacao>(r.andamento),
        resultado: ler<ResultadoAplicacao>(r.resultado),
        mensagem: r.mensagem,
      };
    },
  );

export interface ResultadoDesfazerImportacao {
  ok: boolean;
  /** Preenchido quando a operação NÃO acontece — é o texto exibido ao usuário. */
  recusa?: string;
  conexos: number;
  produtos: number;
  contratos: number;
  pessoas: number;
  camposRestaurados: number;
}

/**
 * Desfaz uma carga a partir da linha da AUDITORIA.
 *
 * As três recusas são verificadas aqui, no servidor, e não só escondendo o
 * botão: a tela pode estar com dado velho, e esta é uma operação destrutiva sem
 * volta. O log NÃO é apagado — recebe o carimbo `desfeito_em`, que é o que
 * barra um segundo desfazer sobre um rastro que já não existe.
 */
export const desfazerImportacao = createServerFn({ method: "POST" })
  .validator(z.object({ auditId: z.string().min(1) }))
  .handler(async ({ data }): Promise<ResultadoDesfazerImportacao> => {
    const sessao = await exigirPermissao("conexos.importar");
    const vazio = { conexos: 0, produtos: 0, contratos: 0, pessoas: 0, camposRestaurados: 0 };

    const log = await queryOne<{ import_id: string | null; desfeito_em: Date | null }>(
      `select import_id, desfeito_em from conexos_audit where id = @p0`,
      [data.auditId],
    );
    if (!log) return { ...vazio, ok: false, recusa: "Registro de auditoria não encontrado." };
    if (log.desfeito_em) return { ...vazio, ok: false, recusa: "Esta carga já foi desfeita." };
    if (!log.import_id)
      return {
        ...vazio,
        ok: false,
        recusa:
          "Esta carga é anterior ao registro do vínculo com a importação e não pode ser desfeita pela tela.",
      };

    // A linha da Auditoria existe desde o INÍCIO da aplicação (1.1.13).
    // Desfazer uma carga que ainda está gravando apagaria lotes enquanto
    // outros entram. A que ficou APLICANDO sem processo vira interrompida aqui.
    const st = await queryOne<{ status: string }>(
      `select status from conexos_import where id = @p0`,
      [log.import_id],
    );
    if (st && (await reconhecerInterrompida(log.import_id, st.status)) === "APLICANDO")
      return {
        ...vazio,
        ok: false,
        recusa: "Esta carga ainda está sendo aplicada. Aguarde terminar para desfazer.",
      };

    const {
      podeDesfazer,
      conflitoDesfazer,
      desfazerImportacaoCompleta,
      estaSendoDesfeita,
      seNinguemDesfaz,
    } = await import("./import-desfazer");
    // O sistema pode já estar desfazendo esta carga sozinho (1.4.3), ou outro
    // clique no mesmo botão. Duas ao mesmo tempo, não.
    const jaDesfazendo = {
      ...vazio,
      ok: false,
      recusa:
        "Esta carga já está sendo desfeita (pelo sistema, depois da queda, ou por outro " +
        "clique). Aguarde: a Auditoria mostra quando terminar.",
    };
    if (estaSendoDesfeita(log.import_id)) return jaDesfazendo;
    if (!(await podeDesfazer(log.import_id)))
      return {
        ...vazio,
        ok: false,
        recusa:
          "O rastro desta carga não existe mais (o staging da importação foi limpo). " +
          "Sem ele não há como saber o que a carga criou.",
      };

    // Recusa ANTES de apagar qualquer coisa se houver dependência criada fora da
    // carga — senão o desfazer quebraria numa FK no meio, deixando estado parcial.
    const conflito = await conflitoDesfazer(log.import_id);
    if (conflito) return { ...vazio, ok: false, recusa: conflito };

    const importId = log.import_id;
    const r = await seNinguemDesfaz(importId, () => desfazerImportacaoCompleta(importId));
    if (!r) return jaDesfazendo;
    await execute(
      `update conexos_audit
          set desfeito_em = sysdatetimeoffset(), desfeito_por = @p1, desfeito_por_nome = @p2
        where id = @p0`,
      [data.auditId, sessao.login, sessao.nome || sessao.login],
    );

    return {
      ok: true,
      conexos: r.conexos,
      produtos: r.produtos,
      contratos: r.contratos,
      pessoas: r.pessoas,
      camposRestaurados: r.camposRestaurados,
    };
  });

/**
 * Quem está importando agora — é o que desabilita o botão na tela dos outros.
 *
 * Só exige sessão: saber que "alguém está importando" não é dado sensível, e a
 * tela de quem não pode importar nem chega a perguntar.
 */
export const estadoImportacao = createServerFn({ method: "GET" }).handler(
  async (): Promise<EstadoImportacao & { texto: string }> => {
    const s = await exigirSessao();
    const t = await lerTrava(s.login);
    return { ...t, texto: textoDaTrava(t) };
  },
);

/**
 * Renova a trava enquanto o diálogo de conferência está aberto.
 *
 * É o que faz o prazo de 15 minutos não atrapalhar quem está realmente
 * conferindo uma carga grande, e ainda assim liberar o sistema quando a aba
 * morre: quem não renova, perde.
 *
 * Só renova a PRÓPRIA carga e só nos estados renováveis. Depois de APLICANDO o
 * prazo já é o que não expira, e mexer nele aqui seria justamente desfazer a
 * proteção contra a aplicação que caiu no meio.
 */
export const renovarImportacao = createServerFn({ method: "POST" })
  .validator(z.object({ importId: z.string().min(1) }))
  .handler(async ({ data }): Promise<{ ok: boolean }> => {
    const s = await exigirPermissao("conexos.importar");
    const n = await execute(
      `update conexos_import
          set trava_ate = dateadd(minute, ${TRAVA_MINUTOS}, sysdatetimeoffset())
        where id = @p0 and usuario = @p1 and status in ('LENDO', 'PRONTA')`,
      [data.importId, s.login],
    );
    return { ok: n > 0 };
  });

/**
 * Libera uma importação presa, sem esperar o prazo.
 *
 * Existe para os dois casos que a trava NÃO solta sozinha: a aplicação que caiu
 * no meio (ERRO_APLICACAO) e o APLICANDO de um servidor que morreu. Nos dois a
 * carga pode ter gravado dado PARCIAL — liberar não conserta isso, só devolve o
 * sistema a quem precisa importar. O conserto é o "Desfazer" na Auditoria, e é
 * por isso que esta ação é de administrador.
 */
export const liberarImportacao = createServerFn({ method: "POST" })
  .validator(z.object({ importId: z.string().min(1) }))
  .handler(async ({ data }): Promise<{ ok: boolean }> => {
    await exigirPermissao("administracao.acessar");
    const n = await execute(`update conexos_import set trava_ate = null where id = @p0`, [
      data.importId,
    ]);
    await avisarImportacaoMudou();
    return { ok: n > 0 };
  });

/**
 * Retoma a conferência de uma carga já lida — a PRÓPRIA, e ainda PRONTA.
 *
 * Existe porque fechar a tela (ou dar F5, ou a aba cair) não pode deixar o
 * sistema preso a uma carga que ninguém consegue mais confirmar: foi o que
 * aconteceu na homologação da 1.1.2. O staging continua no banco, então o
 * resumo é remontado dele, sem reenviar a planilha.
 *
 * A trava é renovada na mesma instrução. Se o prazo já tinha vencido, só
 * retoma se ninguém mais tomou o sistema nesse meio-tempo — mesma aquisição
 * atômica do envio (`updlock, holdlock`), senão duas cargas conviveriam.
 */
export const retomarImportacao = createServerFn({ method: "POST" })
  .validator(z.object({ importId: z.string().min(1) }))
  .handler(async ({ data }): Promise<ResumoImportacao> => {
    const s = await exigirPermissao("conexos.importar");
    const n = await execute(SQL_RETOMAR_TRAVA, [data.importId, s.login]);
    if (n === 0) {
      const t = await lerTrava(s.login);
      const erro =
        t.travada && !t.minha
          ? textoDaTrava(t)
          : "Esta conferência não pode mais ser retomada: a carga foi cancelada, aplicada " +
            "ou liberada por um administrador. Envie a planilha de novo.";
      return { ...RESUMO_VAZIO, erro };
    }
    await avisarImportacaoMudou();
    return await montarResumo(data.importId);
  });

/**
 * Descarta o staging de uma importação não aplicada, e com ele a trava.
 *
 * Só a PRÓPRIA carga, e só antes de aplicar. APLICANDO e ERRO_APLICACAO ficam
 * de fora de propósito: apagar a linha soltaria a trava que protege um dado
 * possivelmente parcial — esse caminho é o Desfazer e a liberação do
 * administrador. `ok: false` = não havia o que cancelar.
 */
export const cancelarImportacao = createServerFn({ method: "POST" })
  .validator(z.object({ importId: z.string() }))
  .handler(async ({ data }): Promise<{ ok: boolean }> => {
    const s = await exigirPermissao("conexos.importar");
    // Marca e solta a trava; avisa quem estava esperando; e só então apaga as
    // linhas de trabalho, em lotes (1.4.24, ver `SQL_MARCAR_CANCELAMENTO`).
    const marcou = await execute(SQL_MARCAR_CANCELAMENTO, [data.importId, s.login]);
    if (!marcou) return { ok: false };
    await avisarImportacaoMudou();
    await terminarCancelamento(data.importId);
    return { ok: true };
  });

export interface PlanilhaDeInconsistencias {
  arquivo: string;
  /** Layout do arquivo enviado: colunas na ordem, com o rótulo e o tipo. */
  colunas: Array<{ id: string; rotulo: string; tipo: string }>;
  /** Só as linhas marcadas, na ordem da planilha original. */
  linhas: Array<{
    linha: number;
    celulas: Record<string, string>;
    destacar: string[];
    /** O que está errado na linha, um por item (1.1.12). */
    problemas: string[];
    /** O que fazer, na mesma ordem de `problemas`. */
    fazer: string[];
  }>;
  itens: Inconsistencia[];
}
