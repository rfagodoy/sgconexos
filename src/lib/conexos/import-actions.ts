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
import { query, queryOne, execute } from "@/db/client";
import { exigirPermissao } from "@/lib/auth/sessao";
import { verificarAntesDeAplicar } from "./import-preflight";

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
  erro?: string;
}

/**
 * Recebe a planilha, lê para o staging e devolve o resumo.
 *
 * O corpo chega como FormData para o arquivo subir como binário — mandar o
 * conteúdo em JSON/base64 inflaria em ~33% e obrigaria a materializar a string
 * inteira dos dois lados.
 */
export const enviarPlanilhaImportacao = createServerFn({ method: "POST" })
  .validator((data: FormData) => {
    if (!(data instanceof FormData)) throw new Error("Envio inválido: esperado FormData.");
    return data;
  })
  .handler(async ({ data }): Promise<ResumoImportacao> => {
    await exigirPermissao("conexos.importar");
    const { writeFile, unlink, mkdtemp } = await import("node:fs/promises");
    const { join } = await import("node:path");
    const { tmpdir } = await import("node:os");
    const { createHash } = await import("node:crypto");
    const { lerPlanilhaParaStaging } = await import("./import-streaming");

    const arquivo = data.get("arquivo");
    if (!arquivo || typeof arquivo === "string") {
      throw new Error("Arquivo não recebido.");
    }
    const bytes = Buffer.from(await arquivo.arrayBuffer());
    const nome = (arquivo as File).name || "carga.xlsx";
    const hash = createHash("sha256").update(bytes).digest("hex");

    const importId = novoImportId();
    await execute(
      `insert into conexos_import (id, arquivo_nome, arquivo_tamanho, arquivo_hash, status)
       values (@p0, @p1, @p2, @p3, 'LENDO')`,
      [importId, nome.slice(0, 400), bytes.length, hash],
    );

    // O ExcelJS em streaming lê de um caminho no disco; gravar o temporário
    // evita manter o arquivo inteiro em memória durante toda a leitura.
    const dir = await mkdtemp(join(tmpdir(), "sgconexos-import-"));
    const caminho = join(dir, "carga.xlsx");
    await writeFile(caminho, bytes);

    const tLeitura = Date.now();
    try {
      const r = await lerPlanilhaParaStaging(caminho, importId);
      if (r.erro) {
        await execute(`update conexos_import set status = 'ERRO', mensagem = @p1 where id = @p0`, [
          importId,
          r.erro.slice(0, 400),
        ]);
        return {
          importId,
          totalLinhas: 0,
          inclusoes: 0,
          atualizacoes: 0,
          inclusoesComId: 0,
          produtosNovos: 0,
          pessoasNovas: 0,
          pendencias: [],
          totalPendencias: 0,
          atualizacoesPedidas: 0,
          previa: [],
          // A leitura nem chegou ao staging: não há o que conferir, e o `erro`
          // acima já é a mensagem que a tela mostra.
          bloqueios: [],
          avisos: [],
          erro: r.erro,
        };
      }
      // A duração da LEITURA fica guardada para a aplicação somá-la depois. O
      // tempo entre as duas fases é do usuário revisando o diálogo e não entra.
      await execute(
        `update conexos_import set status = 'PRONTA', leitura_ms = @p1 where id = @p0`,
        [importId, Date.now() - tLeitura],
      );
      return await montarResumo(importId);
    } catch (err) {
      await execute(`update conexos_import set status = 'ERRO', mensagem = @p1 where id = @p0`, [
        importId,
        String((err as Error).message ?? err).slice(0, 400),
      ]);
      throw err;
    } finally {
      await unlink(caminho).catch(() => {});
    }
  });

/**
 * Monta o resumo a partir do staging — tudo por agregação em SQL, sem trazer
 * linha nenhuma para a memória do servidor.
 */
export async function montarResumo(importId: string): Promise<ResumoImportacao> {
  const cab = await queryOne<{ total_linhas: number }>(
    `select total_linhas from conexos_import where id = @p0`,
    [importId],
  );

  // Três destinos, não dois. Id preenchido que não existe no banco deixou de ser
  // erro: vira inclusão COM aquele id (carga histórica preserva a numeração do
  // sistema legado). Ver `aplicarConexos`.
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
     where l.import_id = @p0`,
    [importId],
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

  // Conferência prévia: é o que permite a tela avisar (ou barrar) ANTES de a
  // carga começar a gravar cadastro. Ver `import-preflight.ts` e F6.2.
  const pf = await verificarAntesDeAplicar(importId);

  return {
    importId,
    totalLinhas: Number(cab?.total_linhas ?? 0),
    inclusoes: Number(cont?.inclusoes ?? 0),
    atualizacoes: Number(cont?.atualizacoes ?? 0),
    atualizacoesPedidas: Number(cont?.atualizacoes ?? 0),
    inclusoesComId: Number(cont?.inclusoes_com_id ?? 0),
    produtosNovos: Number(novos?.produtos_novos ?? 0),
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
  };
}

export interface ResultadoAplicacao {
  ok: boolean;
  /** Id do log de auditoria criado (para anexar a planilha depois). */
  auditId?: string;
  conexos: number;
  pessoas: number;
  contratos: number;
  produtos: number;
  ignorados: number;
  pendencias: number;
  /** Conexos ATUALIZADOS (linhas com ID preenchido) e campos gravados. */
  atualizados: number;
  camposAtualizados: number;
  /** Registros de cadastro COMPARTILHADO alterados por atualização. */
  produtosAlterados: number;
  pessoasAlteradas: number;
  funcoesAlteradas: number;
  /** Linhas de atualização cujo ID não existe — não aplicadas. */
  idsDesconhecidos: number;
  /** Preenchido quando a carga é recusada; nada foi gravado. */
  recusa?: string;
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
      usuario: z.string().optional(),
      usuarioNome: z.string().optional(),
    }),
  )
  .handler(async ({ data }): Promise<ResultadoAplicacao> => {
    await exigirPermissao("conexos.importar");
    const tAplicacao = Date.now();
    const { aplicarPessoas, aplicarLookups } = await import("./import-apply");
    const { aplicarContratos } = await import("./import-contratos");
    const { aplicarProdutos } = await import("./import-produtos");
    const { aplicarConexos } = await import("./import-conexos");
    const { aplicarAtualizacoes } = await import("./import-atualizacao");

    const vazio = {
      ok: false,
      conexos: 0,
      pessoas: 0,
      contratos: 0,
      produtos: 0,
      ignorados: 0,
      pendencias: 0,
      atualizados: 0,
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
    const pf = await verificarAntesDeAplicar(data.importId);
    if (pf.bloqueios.length) return { ...vazio, recusa: pf.bloqueios.join(" ") };

    // Trava atômica PRONTA → APLICANDO. Sem ela, duas aplicações simultâneas da
    // mesma carga (duas abas, ou clique + retry de rede) passavam ambas pela
    // checagem de status e gravavam tudo em DOBRO. A segunda agora encontra
    // status ≠ 'PRONTA' e é recusada. Se a aplicação cair no meio, o status fica
    // 'ERRO_APLICACAO' (ou 'APLICANDO'), o que BARRA a reaplicação cega — quem
    // recupera é o "Desfazer" da carga parcial, não repetir a importação.
    const travou = await execute(
      `update conexos_import set status = 'APLICANDO' where id = @p0 and status = 'PRONTA'`,
      [data.importId],
    );
    if (travou === 0) {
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

    try {
      const lookups = await aplicarLookups(data.importId);
      if (lookups.funcoesSemConsiderar.length) {
        // Recusa após travar e após aplicar lookups: destrava para o usuário
        // corrigir e repetir.
        await execute(`update conexos_import set status = 'PRONTA' where id = @p0`, [
          data.importId,
        ]);
        return {
          ...vazio,
          recusa:
            `Informe "Considerar função" (Elenco artístico / Direção-criação / Direção-criação – Base elenco) ` +
            `para a(s) função(ões) nova(s): ${lookups.funcoesSemConsiderar.slice(0, 10).join(", ")}.`,
        };
      }

      const pessoas = await aplicarPessoas(data.importId);
      const contratos = await aplicarContratos(data.importId);
      const produtos = await aplicarProdutos(data.importId);
      const conexos = await aplicarConexos(data.importId);
      const atualizacao = await aplicarAtualizacoes(data.importId);

      // As colunas `calc_*` são materializadas: o que a carga criou nasce com elas
      // vazias, e o que ela ATUALIZOU pode ter mudado insumo de conexos que nem
      // estavam na planilha (um contrato, um produto, uma função). O escopo sai do
      // rastro da própria carga — ver `recalcularPorImportacao`.
      const { recalcularPorImportacao } = await import("./recalculo");
      await recalcularPorImportacao(data.importId);

      // Auditoria: uma linha por carga. Registra também a carga que SÓ atualiza —
      // antes o log só existia quando havia conexo criado, e uma planilha inteira
      // de atualizações passava sem deixar rastro na auditoria.
      let auditId: string | undefined;
      if (conexos.criados > 0 || atualizacao.linhas > 0) {
        const cc = atualizacao.cadastrosCompartilhados;
        const partes: string[] = [];
        if (conexos.criados > 0) partes.push(`${conexos.criados} conexo(s) criado(s)`);
        if (atualizacao.linhas > 0)
          partes.push(
            `${atualizacao.linhas} conexo(s) atualizado(s) em ${atualizacao.camposAplicados} campo(s)`,
          );
        if (cc.produtos || cc.pessoas || cc.funcoes)
          partes.push(
            `cadastro compartilhado alterado: ${cc.produtos} produto(s), ` +
              `${cc.pessoas} pessoa(s), ${cc.funcoes} função(ões)`,
          );
        if (atualizacao.idsDesconhecidos > 0)
          partes.push(
            `${atualizacao.idsDesconhecidos} linha(s) com ID inexistente que não puderam ser criadas`,
          );

        auditId = `au-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
        await execute(
          `insert into conexos_audit
           (id, produto_id, origem, quantidade, detalhes, criado_em, usuario, usuario_nome,
            tipo, arquivo_nome, arquivo_tamanho, arquivo_hash, erros, avisos, duracao_ms,
            import_id)
         values (@p0, '', 'IMPORTACAO', @p1, @p2, sysdatetimeoffset(), @p3, @p4,
                 @p5, @p6, @p7, @p8, 0, @p9, @p10, @p11)`,
          [
            auditId,
            // Conexos AFETADOS (criados + atualizados) — senão uma carga só de
            // atualização apareceria como zero na grade de auditoria.
            conexos.criados + atualizacao.linhas,
            `Importação em massa: ${partes.join("; ")}` +
              (cab.arquivo_nome ? ` — planilha "${cab.arquivo_nome}"` : ""),
            data.usuario ?? null,
            data.usuarioNome ?? null,
            conexos.criados > 0 ? "IMPORTACAO" : "ATUALIZACAO",
            cab.arquivo_nome,
            cab.arquivo_tamanho,
            cab.arquivo_hash,
            conexos.problemas + atualizacao.camposSemAlvo + atualizacao.camposInvalidos,
            // Leitura + aplicação. O intervalo entre as duas (usuário revisando o
            // diálogo) fica de fora: incluí-lo faria o número medir a hesitação
            // do usuário, não o sistema. Ver migration 007.
            (cab.leitura_ms ?? 0) + (Date.now() - tAplicacao),
            // Vínculo com a carga: é por ele que o botão "Desfazer" da Auditoria
            // encontra o rastro. Casar por hash do arquivo seria ambíguo — a mesma
            // planilha importada duas vezes gera duas cargas com o mesmo hash.
            data.importId,
          ],
        );
      }

      await execute(`update conexos_import set status = 'APLICADA' where id = @p0`, [
        data.importId,
      ]);

      return {
        ok: true,
        auditId,
        conexos: conexos.criados,
        pessoas: pessoas.criadas,
        contratos: contratos.criados,
        produtos: produtos.criados,
        ignorados: conexos.ignorados,
        pendencias: conexos.problemas + atualizacao.camposSemAlvo + atualizacao.camposInvalidos,
        atualizados: atualizacao.linhas,
        camposAtualizados: atualizacao.camposAplicados,
        produtosAlterados: atualizacao.cadastrosCompartilhados.produtos,
        pessoasAlteradas: atualizacao.cadastrosCompartilhados.pessoas,
        funcoesAlteradas: atualizacao.cadastrosCompartilhados.funcoes,
        idsDesconhecidos: atualizacao.idsDesconhecidos,
      };
    } catch (e) {
      // A aplicação NÃO é atômica (fases commitam em separado). Uma queda no
      // meio deixa dado parcial; marcamos 'ERRO_APLICACAO' para barrar a
      // reaplicação cega e sinalizar à tela que o caminho de recuperação é o
      // "Desfazer" da carga, não repetir.
      await execute(
        `update conexos_import set status = 'ERRO_APLICACAO', mensagem = @p1 where id = @p0`,
        [data.importId, String((e as Error)?.message ?? e).slice(0, 500)],
      );
      throw e;
    }
  });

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
    await exigirPermissao("conexos.importar");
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

    const { podeDesfazer, conflitoDesfazer, desfazerImportacaoCompleta } =
      await import("./import-desfazer");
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

    const r = await desfazerImportacaoCompleta(log.import_id);
    await execute(`update conexos_audit set desfeito_em = sysdatetimeoffset() where id = @p0`, [
      data.auditId,
    ]);

    return {
      ok: true,
      conexos: r.conexos,
      produtos: r.produtos,
      contratos: r.contratos,
      pessoas: r.pessoas,
      camposRestaurados: r.camposRestaurados,
    };
  });

/** Descarta o staging de uma importação não aplicada. */
export const cancelarImportacao = createServerFn({ method: "POST" })
  .validator(z.object({ importId: z.string() }))
  .handler(async ({ data }) => {
    await exigirPermissao("conexos.importar");
    // As linhas e pendências saem por ON DELETE CASCADE.
    await execute(`delete from conexos_import where id = @p0 and status <> 'APLICADA'`, [
      data.importId,
    ]);
    return { ok: true };
  });
