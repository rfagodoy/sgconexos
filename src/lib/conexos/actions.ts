import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query, queryDeTela, queryOne, execute, withTransaction, bulkInsert } from "@/db/client";
import {
  PCT_REEX_EFETIVO,
  PCT_REEX_PARCIAL_EFETIVO,
  PCT_VENDA_EFETIVO,
  type ColType,
} from "./columns-sql";
import { chaveDeValor, escapeLike, ParamBag, type FilterValue } from "./filter-sql";
import { decimalDoBanco } from "@/lib/decimal";
import { lerDecimal } from "@/lib/decimal-sql";
import { ordemDaLinha, codificarLinha, type PaginaConexos } from "./pagina";
import { exigirAutenticado, exigirPermissao, exigirTambem, ErroHttp } from "@/lib/auth/sessao";
import {
  COLUNAS_DE_DOCUMENTO,
  consultaSemDocumentos,
  podeVerDocumentos,
} from "./colunas-documento";

/** Maior página da grade para quem não tem `conexos.exportar` (1.4.28). */
const PAGINA_SEM_EXPORTAR = 500;
import { sinalDaRequisicao } from "@/lib/requisicao";
import type { AuditSelectRow } from "./conexos-servidor";

// ─── Schemas Zod ─────────────────────────────────────────────────────────────

/**
 * Campo numérico: `number` (o que se leu do banco e volta sem mudar, ou uma
 * conta) ou TEXTO decimal exato (o que a pessoa digitou na grade). As colunas
 * são DECIMAL(28,10) e o texto é o único caminho que chega inteiro — ver
 * `@/lib/decimal` e `atribuirDecimal`.
 */
const zDecimal = z.union([
  z.number(),
  z.string().refine((texto) => decimalDoBanco(texto) !== null, "Valor não é um número."),
]);

export const conexoSchema = z.object({
  id: z.string(),
  produtoId: z.string(),
  contratoId: z.string().optional().nullable(),
  elencoItemId: z.string().optional().nullable(),
  pessoaId: z.string().optional().nullable(),
  funcaoId: z.string().optional().nullable(),
  papel: z.string().optional().nullable(),
  origem: z.enum(["VENDA", "REEXIBICAO"]),
  licenciamentoId: z.string().optional().nullable(),
  reexibicaoId: z.string().optional().nullable(),
  criadoEm: z.string(),
  bloqueado: z.boolean().optional().nullable(),
  complementoDeId: z.string().optional().nullable(),
  motivoComplemento: z.string().optional().nullable(),
  dataInicioGravacao: z.string().optional().nullable(),
  orcamentoId: z.string().optional().nullable(),
  origemDespesaId: z.string().optional().nullable(),
  tipoSolicitacaoId: z.string().optional().nullable(),
  situacaoPagamentoId: z.string().optional().nullable(),
  indiceReajusteId: z.string().optional().nullable(),
  empresaContratadaId: z.string().optional().nullable(),
  favorecidoPessoaId: z.string().optional().nullable(),
  dataBase: z.string().optional().nullable(),
  cnpjCpf: z.string().optional().nullable(),
  numeroAP: z.string().optional().nullable(),
  dataSolicitacao: z.string().optional().nullable(),
  dataBaseAtualizacao: z.string().optional().nullable(),
  territorioExibicaoId: z.string().optional().nullable(),
  observacoes: z.string().optional().nullable(),
  formaParticipacao: z.string().optional().nullable(),
  ordem: z.string().optional().nullable(),
  baseCalculoTipo: z.string().optional().nullable(),
  baseCalculo: zDecimal.optional().nullable(),
  mediaCriacaoDirecao: zDecimal.optional().nullable(),
  percSobreVenda: zDecimal.optional().nullable(),
  percSobreReexibicao: zDecimal.optional().nullable(),
  percSobreReexibicaoParcial: zDecimal.optional().nullable(),
  percCalculado: zDecimal.optional().nullable(),
  mediaUltimas12: zDecimal.optional().nullable(),
  valorRetribuicaoMensal: zDecimal.optional().nullable(),
  totalPagoAplicacao: zDecimal.optional().nullable(),
  totalPagoAplicacaoElenco: zDecimal.optional().nullable(),
  vendaBruta: zDecimal.optional().nullable(),
  taxaConversao: zDecimal.optional().nullable(),
  deducoes: zDecimal.optional().nullable(),
  capitulosReexibidos: zDecimal.optional().nullable(),
  totalMediaAplicacaoPeriodo: zDecimal.optional().nullable(),
  aplicacaoInicio: z.string().optional().nullable(),
  aplicacaoTermino: z.string().optional().nullable(),
  totalPagarReexibicao: zDecimal.optional().nullable(),
  totalPagarVenda: zDecimal.optional().nullable(),
  valorPagarReexibicaoDirCriacao: zDecimal.optional().nullable(),
  valorPagarReexibicaoElenco: zDecimal.optional().nullable(),
  valorPagarVendaDirCriacao: zDecimal.optional().nullable(),
  valorPagarVendaElenco: zDecimal.optional().nullable(),
  valorPago: zDecimal.optional().nullable(),
  valorAtualizadoReexibicao: zDecimal.optional().nullable(),
  valorAtualizadoReexibicaoMesCorrente: zDecimal.optional().nullable(),
  valorAtualizadoVenda: zDecimal.optional().nullable(),
  valorVariacaoReexibicao: zDecimal.optional().nullable(),
  valorVariacaoVenda: zDecimal.optional().nullable(),
  variacao: zDecimal.optional().nullable(),
  dcBruto: zDecimal.optional().nullable(),
  dcAbertoAte: z.string().optional().nullable(),
  dcAberto: zDecimal.optional().nullable(),
  dcPagos: zDecimal.optional().nullable(),
  customFields: z
    .record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]))
    .optional()
    .nullable(),
});

export const auditSchema = z.object({
  id: z.string(),
  produtoId: z.string(),
  // Vocabulário da AUDITORIA (ver OrigemAuditoria): o lote de importação afeta
  // conexos dos dois lados e não tem origem de conexo.
  origem: z.enum(["VENDA", "REEXIBICAO", "IMPORTACAO", "ADMINISTRACAO"]),
  quantidade: z.number().int(),
  detalhes: z.string().optional().nullable(),
  criadoEm: z.string(),
  usuario: z.string().optional().nullable(),
  usuarioNome: z.string().optional().nullable(),
  tipo: z
    .enum(["GERACAO", "IMPORTACAO", "COMPLEMENTO", "ATUALIZACAO", "NUMERACAO"])
    .optional()
    .nullable(),
  arquivoNome: z.string().optional().nullable(),
  arquivoTamanho: z.number().int().optional().nullable(),
  arquivoHash: z.string().optional().nullable(),
  erros: z.number().int().optional().nullable(),
  avisos: z.number().int().optional().nullable(),
});

const AGREGADO = z.enum(["soma", "media", "min", "max", "preenchidos", "vazios"]);
export type Agregado = z.infer<typeof AGREGADO>;

const filterExprSchema = z.union([
  z.object({ kind: z.literal("text"), op: z.string(), value: z.string() }),
  z.object({ kind: z.literal("number"), op: z.string(), a: z.string(), b: z.string() }),
  z.object({ kind: z.literal("date"), op: z.string(), a: z.string(), b: z.string() }),
  z.object({ kind: z.literal("enum"), selected: z.array(z.string()) }),
  // Lista de valores do filtro (1.1.7). Teto alto de propósito: "Selecionar
  // tudo" numa coluna de mil valores manda mil chaves, num parâmetro só.
  z.object({
    kind: z.literal("valores"),
    valores: z.array(z.string()).max(20_000),
    vazias: z.boolean(),
    exceto: z.boolean().optional(),
  }),
]);
const filterValueSchema = z.union([
  filterExprSchema,
  z.object({
    kind: z.literal("compound"),
    logic: z.enum(["AND", "OR"]),
    exprs: z.array(filterExprSchema),
  }),
]);

const queryBaseSchema = {
  search: z.string().default(""),
  sort: z
    .object({ id: z.string(), dir: z.enum(["asc", "desc"]) })
    .nullable()
    .default(null),
  filters: z.record(z.string(), filterValueSchema).default({}),
  customColTypes: z.record(z.string(), z.string()).default({}),
};

export const listConexosPage = createServerFn({ method: "POST" })
  .validator(
    z.object({
      page: z.number().int().min(0),
      /**
       * Até 20 mil (1.4.1): é o maior bloco que a tela pede (`LOAD_ALL_CHUNK`
       * na exportação; o "Todos" vem em janelas de 500). Antes o servidor
       * aceitava 1 milhão, e as 218 mil linhas da base do cliente numa resposta
       * só passariam do limite de texto do Node ("Invalid string length").
       */
      pageSize: z.number().int().min(1).max(20_000),
      /** colId → agregado exibido no rodapé. Ver `AGREGADOS` na DataTable. */
      totalizadores: z.record(z.string(), AGREGADO).default({}),
      withMeta: z.boolean().default(true),
      /** Colunas visíveis na grade. Vazio = todas (compatibilidade). */
      cols: z.array(z.string()).default([]),
      /**
       * Linhas pedidas pelo ID, IGNORANDO busca e filtros (1.1.8). É como a
       * grade alcança uma linha que saiu do filtro depois de editada — o Ctrl+Z
       * precisa dela para regravar, e ela já não está na página.
       */
      ids: z.array(z.string()).max(2000).optional(),
      ...queryBaseSchema,
    }),
  )
  .handler(async ({ data: pedido }) => {
    const {
      resolveCols,
      selectListFor,
      fromFor,
      fromPaginado,
      ordemSoDaBase,
      colExprFor,
      agregadoCabe,
      sqlDoAgregado,
      totalEmTexto,
      mantemTipo,
      buildWhere,
      buildOrder,
    } = await import("./conexos-servidor");
    const sessao = await exigirPermissao("conexos.visualizar");
    // Página grande só para quem pode exportar (1.4.28): a grade pede blocos de
    // até 500 linhas, inclusive no "Todos"; acima disso é extração em massa.
    // Pedido por ID (até 2.000) é o Ctrl+Z da grade, não extração.
    if (pedido.pageSize > PAGINA_SEM_EXPORTAR && !pedido.ids?.length)
      exigirTambem(sessao, "conexos.exportar");
    const verDocs = podeVerDocumentos(sessao.permissoes);
    const data = verDocs ? pedido : consultaSemDocumentos(pedido);
    const types = data.customColTypes as Record<string, ColType>;
    const filters = (data.ids?.length ? {} : data.filters) as Record<string, FilterValue>;
    const colIds = verDocs
      ? resolveCols(data.cols)
      : resolveCols(data.cols).filter((colId) => !COLUNAS_DE_DOCUMENTO.has(colId));

    // WHERE construído uma vez; seus params são reusados por página/contagem/totais.
    const bag = new ParamBag();
    const whereText = data.ids?.length
      ? `c.id in (${data.ids.map((id) => bag.add(id)).join(", ")})`
      : buildWhere(data.search, filters, bag, types);
    const whereParams = bag.params.slice();
    const whereFrag = whereText ? ` where ${whereText}` : "";
    const orderFrag = buildOrder(data.sort, types);
    const offset = data.page * data.pageSize;

    // Filtro, busca e ordenação também referenciam APPLYs — precisam entrar no
    // FROM mesmo quando a coluna correspondente não está visível.
    // A busca não entra aqui: virou coluna da própria `conexos`, sem APPLY.
    const whereCols = Object.keys(filters ?? {});
    const sortCols = data.sort?.id ? [data.sort.id] : [];

    // Página: os params de offset/fetch vêm DEPOIS dos params do WHERE.
    const pOffset = `@p${whereParams.length}`;
    const pFetch = `@p${whereParams.length + 1}`;

    // Sem filtro e com ordem que sai só de `conexos`, a página é escolhida ANTES
    // dos JOINs — é o caso de navegação comum, e o que evita juntar/calcular 200
    // mil linhas para mostrar 50. Havendo filtro ou ordenação por coluna de
    // outra tabela, cai no caminho de sempre.
    const ordemBase = whereFrag ? null : ordemSoDaBase(data.sort, types);
    // Consultas de TELA (1.4.24): tempo máximo de 120 s e canceladas no banco
    // quando o navegador desiste da requisição — ver `queryDeTela`.
    const sinal = sinalDaRequisicao();
    const rows = await queryDeTela<Record<string, unknown>>(
      ordemBase
        ? // A ordem EXTERNA repete a interna (inclusive o desempate por `c.id`):
          // as 50 linhas voltam do join sem ordem garantida, e usar `orderFrag`
          // aqui deixaria empates em ordem diferente da que definiu a página.
          `select ${selectListFor(colIds)} ` +
            `${fromPaginado(colIds, ordemBase, pOffset, pFetch)} ${ordemBase}`
        : `select ${selectListFor(colIds)} ${fromFor([...colIds, ...whereCols, ...sortCols])}` +
            `${whereFrag} ${orderFrag} ` +
            `offset ${pOffset} rows fetch next ${pFetch} rows only`,
      [...whereParams, offset, data.pageSize],
      sinal,
    );

    let total = 0;
    const totals: Record<string, number | string> = {};
    if (data.withMeta) {
      // A contagem não seleciona colunas: só precisa dos APPLYs do filtro.
      const [totalRow] = await queryDeTela<{ n: number }>(
        `select count(*) as n ${fromFor(whereCols)}${whereFrag}`,
        whereParams,
        sinal,
      );
      total = Number(totalRow?.n ?? 0);

      // Um agregado por coluna, todos na MESMA consulta: N colunas
      // totalizadas custam N expressões numa passagem, não N passagens.
      const pedidos = Object.entries(data.totalizadores).filter(([id, ag]) => {
        const ce = colExprFor(id, types);
        return ce && agregadoCabe(ag, ce.type);
      });
      if (pedidos.length) {
        // A expressão de cada coluna sai numa tabela derivada e o agregado é
        // feito por fora (1.4.1): coluna que é subconsulta (Participante
        // original) não pode ficar DENTRO de um sum/min/max.
        const colunas = pedidos.map(([id], i) => `${colExprFor(id, types)!.sql} as [a${i}]`);
        const exprs = pedidos.map(([id, ag], i) => {
          const ce = { sql: `x.[a${i}]`, type: colExprFor(id, types)!.type };
          // `id` é chave livre do cliente: dobra o `]` para não escapar do alias.
          const alias = `[${id.replace(/]/g, "]]")}]`;
          // Soma/média/mín/máx de coluna nativa numérica sai em TEXTO exato,
          // como a própria coluna (ver `selectListFor`). A de usuário (`cf:*`)
          // é FLOAT (`TRY_CAST … AS FLOAT`) e em texto viraria "1.23457e+006".
          return totalEmTexto(id, ag)
            ? `${lerDecimal(sqlDoAgregado(ag, ce))} as ${alias}`
            : `${sqlDoAgregado(ag, ce)} as ${alias}`;
        });
        const [srow] = await queryDeTela<Record<string, unknown>>(
          `select ${exprs.join(", ")} from (select ${colunas.join(", ")} ` +
            `${fromFor([...pedidos.map(([id]) => id), ...whereCols])}${whereFrag}) x`,
          whereParams,
          sinal,
        );
        for (const [id, ag] of pedidos) {
          const valor = srow?.[id];
          // Mín/máx de DATA volta como texto e é assim que segue para a tela;
          // o resto é número. Converter a data para Number daria NaN.
          totals[id] = totalEmTexto(id, ag)
            ? valor == null
              ? ag === "soma"
                ? "0"
                : "" // média/mín/máx sem valor: a tela mostra "—"
              : String(valor)
            : ag === "min" || ag === "max"
              ? mantemTipo(valor)
              : Number(valor ?? 0);
        }
      }
    }

    // Linha como ARRAY (ver pagina.ts): os ~120 nomes de campo iam repetidos em
    // cada uma das 200 mil linhas. O cliente remonta com `decodificarLinha`.
    const ordem = ordemDaLinha(colIds);
    return {
      cols: colIds,
      rows: rows.map((linha) => codificarLinha(linha, ordem)),
      total,
      totals,
    } satisfies PaginaConexos;
  });

// ─── Exportação no servidor, em segundo plano (1.4.27) ──────────────────────

/**
 * Pede a planilha de Conexos ao servidor. Volta na hora, com a tarefa na fila:
 * a geração roda em segundo plano (`exportacao-tarefas.ts`) e a tela acompanha
 * por `listarExportacoesConexos`.
 *
 * As colunas vêm da tela — rótulo, tipo, se é editável ou calculada —, que é
 * quem as conhece. O `id` de cada uma só seleciona coluna do catálogo
 * (`resolveCols`); filtro, busca e ordem passam pelos mesmos `buildWhere` e
 * `buildOrder` da grade.
 */
export const iniciarExportacaoConexos = createServerFn({ method: "POST" })
  .validator(
    z.object({
      colunas: z
        .array(
          z.object({
            id: z.string().min(1).max(200),
            header: z.string().max(300),
            editable: z.boolean().optional(),
            computed: z.boolean().optional(),
            type: z.enum(["text", "number", "money", "percent", "date", "enum"]).optional(),
          }),
        )
        .min(1)
        .max(500),
      ...queryBaseSchema,
    }),
  )
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("conexos.exportar");
    exigirTambem(sessao, "conexos.visualizar");
    const { iniciarExportacao } = await import("./exportacao-tarefas");
    if (podeVerDocumentos(sessao.permissoes)) return iniciarExportacao(sessao, data);
    const semDocs = consultaSemDocumentos(data);
    const colunas = data.colunas.filter((coluna) => !COLUNAS_DE_DOCUMENTO.has(coluna.id));
    if (!colunas.length) throw new ErroHttp(400, "Nenhuma coluna para exportar.");
    return iniciarExportacao(sessao, { ...semDocs, colunas });
  });

/** As exportações de quem pergunta: em andamento, prontas e as que falharam. */
export const listarExportacoesConexos = createServerFn({ method: "GET" }).handler(async () => {
  const sessao = await exigirAutenticado();
  const { listarExportacoes } = await import("./exportacao-tarefas");
  return listarExportacoes(sessao.userId);
});

export const cancelarExportacaoConexos = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().min(1).max(64) }))
  .handler(async ({ data }) => {
    const sessao = await exigirAutenticado();
    const { cancelarExportacao } = await import("./exportacao-tarefas");
    cancelarExportacao(sessao.userId, data.id);
    return { ok: true };
  });

/**
 * Valores por página da lista do filtro. Ao rolar até o fim, a tela pede a
 * próxima (`offset`, 1.4.7); até a 1.4.6 a lista parava aqui.
 */
const LIMITE_VALORES = 1000;

/**
 * Valores DISTINTOS de uma coluna, com quantas linhas têm cada um — a lista de
 * marcar do filtro, como a do Excel (1.1.7).
 *
 * Respeita a busca e os filtros das OUTRAS colunas, mas não o da própria: é o
 * que deixa reabrir o filtro e marcar de novo um valor que se tinha tirado. O
 * Excel faz igual.
 *
 * `busca` filtra a LISTA, não a grade: é o campo de pesquisa do painel. Chega
 * como o usuário digita — "1.234,5" num número, "05/2024" numa data — e é
 * comparada com o valor ESCRITO do jeito que a lista o mostra.
 */
export const listarValoresColuna = createServerFn({ method: "POST" })
  .validator(
    z.object({
      colId: z.string(),
      busca: z.string().max(200).default(""),
      /**
       * PRÉVIA das expressões ainda não aplicadas (1.1.8): em "Filtros de
       * texto", o painel mostra os valores que atendem enquanto se digita. Com
       * ela, `busca` é ignorada e a resposta traz também o total de linhas.
       */
      previa: filterValueSchema.optional(),
      /** Quantos valores a tela já tem: a resposta começa no seguinte (1.4.7). */
      offset: z.number().int().min(0).max(10_000_000).default(0),
      ...queryBaseSchema,
    }),
  )
  .handler(async ({ data }) => {
    const { fromFor, colExprFor, buildWhere } = await import("./conexos-servidor");
    const sessao = await exigirPermissao("conexos.visualizar");
    if (!podeVerDocumentos(sessao.permissoes)) {
      if (COLUNAS_DE_DOCUMENTO.has(data.colId))
        return { itens: [] as { v: string | null; n: number }[], truncado: false, linhas: 0 };
      data = consultaSemDocumentos(data);
    }
    const types = data.customColTypes as Record<string, ColType>;
    const ce = colExprFor(data.colId, types);
    if (!ce) return { itens: [] as { v: string | null; n: number }[], truncado: false, linhas: 0 };

    const outros = { ...(data.filters as Record<string, FilterValue>) };
    delete outros[data.colId];
    const bag = new ParamBag();
    const conds: string[] = [];
    const where = buildWhere(data.search, outros, bag, types);
    if (where) conds.push(where);
    if (data.previa) {
      // A MESMA tradução que o Aplicar vai usar — a prévia não pode prometer
      // um resultado diferente do que a grade vai mostrar.
      const condPrevia = buildWhere("", { [data.colId]: data.previa as FilterValue }, bag, types);
      if (condPrevia) conds.push(condPrevia);
    }

    const chave = chaveDeValor(ce.sql, ce.type);
    const numerica = ce.type === "number" || ce.type === "money" || ce.type === "percent";
    const busca = data.previa ? "" : data.busca.trim();
    if (busca) {
      if (numerica) {
        // "1.234,5" → "1234.5": compara com o decimal escrito com ponto.
        const buscaDecimal = busca.replace(/\./g, "").replace(",", ".");
        conds.push(
          `${lerDecimal(chave)} like ${bag.add(`%${escapeLike(buscaDecimal)}%`)} escape '\\'`,
        );
      } else if (ce.type === "date") {
        // A lista mostra DD/MM/AAAA; a chave é AAAA-MM-DD.
        const dmy = `substring(${chave}, 9, 2) + '/' + substring(${chave}, 6, 2) + '/' + left(${chave}, 4)`;
        conds.push(`${dmy} like ${bag.add(`%${escapeLike(busca)}%`)} escape '\\'`);
      } else {
        conds.push(
          `lower(${chave}) like ${bag.add(`%${escapeLike(busca.toLowerCase())}%`)} escape '\\'`,
        );
      }
    }

    const whereCols = Object.keys(outros);
    // Agrupa sobre a tabela derivada, e não sobre a expressão (1.4.1): coluna
    // que é subconsulta (Participante original, 1.3.0) não pode ir no GROUP BY
    // — "Cannot use an aggregate or a subquery in an expression used for the
    // group by list", visto na base do cliente em 21/10/2026.
    const linhas = await query<{ v: unknown; n: number }>(
      `select ${numerica ? lerDecimal("x.k") : "x.k"} as v, count(*) as n ` +
        `from (select ${chave} as k ${fromFor([data.colId, ...whereCols])}` +
        `${conds.length ? ` where ${conds.join(" and ")}` : ""}) x ` +
        // Vazias primeiro, como o "(Vazias)" no topo da lista do Excel.
        `group by x.k order by case when x.k is null then 0 else 1 end, x.k ` +
        // Um a mais que a página: é o que diz se há uma próxima.
        `offset ${data.offset} rows fetch next ${LIMITE_VALORES + 1} rows only`,
      bag.params,
    );
    const truncado = linhas.length > LIMITE_VALORES;
    // Total de linhas da prévia: somar `n` da lista erra quando ela é cortada.
    let totalLinhas: number | undefined;
    if (data.previa) {
      const contagem = await queryOne<{ n: number }>(
        `select count(*) as n ${fromFor([data.colId, ...whereCols])}` +
          `${conds.length ? ` where ${conds.join(" and ")}` : ""}`,
        bag.params,
      );
      totalLinhas = Number(contagem?.n ?? 0);
    }
    return {
      linhas: totalLinhas,
      itens: linhas.slice(0, LIMITE_VALORES).map((linha) => ({
        v:
          linha.v == null
            ? null
            : numerica
              ? (decimalDoBanco(linha.v) ?? String(linha.v))
              : linha.v instanceof Date
                ? linha.v.toISOString().slice(0, 10)
                : String(linha.v),
        n: Number(linha.n),
      })),
      truncado,
    };
  });

export const reserveConexoIds = createServerFn({ method: "POST" })
  .validator(z.object({ count: z.number().int().min(1).max(1_000_000) }))
  .handler(async ({ data }) => {
    const { reservarIds } = await import("./conexos-servidor");
    await exigirPermissao("conexos.editar");
    return reservarIds(data.count);
  });

export const getConexoById = createServerFn({ method: "GET" })
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data }) => {
    const { lerConexoCompleto } = await import("./conexos-servidor");
    await exigirPermissao("conexos.visualizar");
    return lerConexoCompleto(data.id);
  });

/**
 * Rateio de um conexo entre herdeiros (1.4.11). As regras e a conta estão em
 * `rateio.ts`; aqui só se lê, confere e grava — tudo no servidor, para que a
 * trava de conexo pago e a soma de 100% não dependam da tela.
 */
export const gerarRateioHerdeirosServidor = createServerFn({ method: "POST" })
  .validator(
    z.object({
      conexoId: z.string(),
      herdeiros: z
        .array(z.object({ pessoaId: z.string().min(1), percentual: z.number() }))
        .min(1)
        .max(50),
    }),
  )
  .handler(async ({ data }) => {
    const { conexoToRow, buildConexoUpsert, reservarIds, lerConexoCompleto, conexoEstaPago } =
      await import("./conexos-servidor");
    await exigirPermissao("conexos.editar");
    const { validarRateio, montarRateio } = await import("./rateio");

    const original = await lerConexoCompleto(data.conexoId);
    if (!original) throw new ErroHttp(404, `O conexo ${data.conexoId} não existe mais.`);

    const erros = validarRateio(data.herdeiros, {
      pessoaOriginalId: original.pessoaId,
      originalPago: await conexoEstaPago(original.situacaoPagamentoId),
    });
    if (erros.length) throw new ErroHttp(400, erros.join(" "));

    const pessoaIds = [
      ...new Set([original.pessoaId, ...data.herdeiros.map((herdeiro) => herdeiro.pessoaId)]),
    ].filter((pessoaId): pessoaId is string => !!pessoaId);
    const pessoas = await query<{ id: string; nome: string; tipo: string }>(
      `select id, nome, tipo_cadastro as tipo from pessoas where id in (${pessoaIds.map((_, i) => `@p${i}`).join(", ")})`,
      pessoaIds,
    );
    const nomeDe = new Map(pessoas.map((pessoa) => [pessoa.id, pessoa.nome]));
    const faltando = data.herdeiros.filter((herdeiro) => !nomeDe.has(herdeiro.pessoaId));
    if (faltando.length) {
      throw new ErroHttp(400, "Um dos herdeiros não está mais no cadastro de pessoas.");
    }
    // A tela só oferece pessoa física (1.4.13); quem decide é o servidor.
    const tipoDe = new Map(pessoas.map((pessoa) => [pessoa.id, pessoa.tipo]));
    if (data.herdeiros.some((herdeiro) => tipoDe.get(herdeiro.pessoaId)?.startsWith("PJ_"))) {
      throw new ErroHttp(400, "Herdeiro precisa ser pessoa física.");
    }

    // A linha do herdeiro nasce "Em aberto" (1.4.19). Pelo nome, como o "Pago"
    // acima: o id é o de cada instalação.
    const emAberto = await queryOne<{ id: string }>(
      `select top (1) id from situacoes_pagamento
        where upper(ltrim(rtrim(nome))) = upper(N'Em aberto')
        order by case when status = 'ATIVO' then 0 else 1 end, id`,
    );
    if (!emAberto) {
      throw new ErroHttp(
        400,
        'A Situação do pagamento "Em aberto" não está cadastrada. Cadastre-a em ' +
          "Cadastros › Situações de pagamento antes de gerar o rateio.",
      );
    }

    const ids = await reservarIds(data.herdeiros.length);
    const linhas = montarRateio(
      original,
      data.herdeiros.map((herdeiro) => ({
        ...herdeiro,
        nome: nomeDe.get(herdeiro.pessoaId) ?? "",
      })),
      ids,
      {
        agora: new Date().toISOString(),
        nomeOriginal: (original.pessoaId && nomeDe.get(original.pessoaId)) || "(sem participante)",
        situacaoEmAbertoId: emAberto.id,
      },
    );
    const rows = linhas.map((linha) => conexoToRow(conexoSchema.parse(linha)));
    await withTransaction(async (tx) => {
      for (const row of rows) {
        const { text, params } = buildConexoUpsert(row);
        await tx.execute(text, params);
      }
    });
    const { recalcularConexos } = await import("./recalculo");
    await recalcularConexos({ tipo: "conexos", ids });
    return { ids, produtoId: original.produtoId, origem: original.origem };
  });

export const gravacaoConexoSchema = z.object({
  id: z.string(),
  patch: conexoSchema.partial(),
  /**
   * A versão (`atualizado_em`) que quem editou tinha na tela.
   *
   * Opcional porque nem todo chamador edita "o que estava vendo": a
   * duplicação, o rateio e o estorno montam a linha a partir de dados que
   * acabaram de ler no mesmo passo. Quem NÃO manda abre mão da arbitragem
   * e volta ao comportamento antigo — por isso a edição de célula, que é
   * onde duas pessoas se encontram, manda sempre.
   */
  versao: z.string().optional(),
  /**
   * Qual CÉLULA da grade está sendo gravada (`totalPagoElenco`, `papel`…).
   *
   * Serve só para a trava de presença. Opcional porque quem grava fora da
   * grade — formulário, rateio, estorno — não tem célula nenhuma.
   */
  celula: z.string().max(200).optional(),
});

/**
 * Atualização PARCIAL de um conexo (só os campos informados). `undefined` é
 * ignorado; `null` limpa o campo.
 *
 * NOTA (`conexos.bloqueado`): a coluna existe (`BIT DEFAULT 0`) mas está
 * DORMENTE — nada no sistema a marca `true` e não há tela de bloquear/desbloquear.
 * Por isso não há guarda de "não editar bloqueado" aqui. Quando a trava for
 * ligada, é neste handler (e em `deleteConexosByIds`) que ela entra: recusar o
 * UPDATE/DELETE quando `coalesce(bloqueado,0)=1`, isentando o próprio toggle.
 */
export const updateConexoFields = createServerFn({ method: "POST" })
  .validator(gravacaoConexoSchema)
  .handler(async ({ data }) => {
    const { gravarCamposConexo } = await import("./conexos-servidor");
    const sessao = await exigirPermissao("conexos.editar");
    return gravarCamposConexo(sessao.userId, data);
  });

/**
 * Várias células de vários conexos numa ida só (1.1.7): colar um bloco, colar
 * uma coluna inteira, desfazer uma colagem.
 *
 * Cada linha continua com a SUA versão e a sua trava, como na edição de uma
 * célula: um conflito numa linha não derruba as outras — volta na lista de
 * conflitos, e a tela diz quais ficaram de fora. O recálculo das `calc_*` é
 * um só, sobre todas as linhas gravadas: recalcular linha a linha custaria
 * uma ida ao banco por célula colada.
 */
export const updateConexoFieldsLote = createServerFn({ method: "POST" })
  .validator(z.object({ itens: z.array(gravacaoConexoSchema).min(1).max(20_000) }))
  .handler(async ({ data }) => {
    const { chunks, gravarCamposConexo } = await import("./conexos-servidor");
    const sessao = await exigirPermissao("conexos.editar");
    const gravados: string[] = [];
    const conflitos: { id: string; mensagem: string }[] = [];
    for (const item of data.itens) {
      try {
        await gravarCamposConexo(sessao.userId, item, false);
        gravados.push(item.id);
      } catch (erro) {
        if (erro instanceof ErroHttp && erro.statusCode === 409) {
          conflitos.push({ id: item.id, mensagem: erro.message });
          continue;
        }
        throw erro;
      }
    }
    const versoes: Record<string, string> = {};
    if (gravados.length) {
      const { recalcularConexos } = await import("./recalculo");
      await recalcularConexos({ tipo: "conexos", ids: gravados });
      for (const lote of chunks(gravados, 1000)) {
        const rows = await query<{ id: string; v: string }>(
          `select id, convert(varchar(33), atualizado_em, 127) as v from conexos ` +
            `where id in (select value from openjson(@p0))`,
          [JSON.stringify(lote)],
        );
        for (const linha of rows) versoes[linha.id] = linha.v;
      }
    }
    return { versoes, conflitos };
  });

/** Há outro conexo (≠ excludingId) usando este elenco_item? (poda no delete) */
export const isElencoItemStillUsed = createServerFn({ method: "GET" })
  .validator(z.object({ elencoItemId: z.string(), excludingId: z.string().optional() }))
  .handler(async ({ data }) => {
    await exigirPermissao("conexos.visualizar");
    const bag = new ParamBag();
    let text = `select count(*) as n from conexos where elenco_item_id = ${bag.add(data.elencoItemId)}`;
    if (data.excludingId) text += ` and id <> ${bag.add(data.excludingId)}`;
    const row = await queryOne<{ n: number }>(text, bag.params);
    return (row?.n ?? 0) > 0;
  });

export const listConexosAudit = createServerFn({ method: "GET" })
  .validator(z.object({ limit: z.number().int().positive().max(5000).optional() }))
  .handler(async ({ data }) => {
    const { AUDIT_SELECT_ALL, mapAudit } = await import("./conexos-servidor");
    await exigirPermissao("conexos.visualizar");
    const rows = await query<AuditSelectRow>(
      `select top (@p0) ${AUDIT_SELECT_ALL},
              case when exists (select 1 from conexos_audit_arquivo f where f.audit_id = conexos_audit.id)
                   then 1 else 0 end as [temArquivo]
         from conexos_audit order by criado_em desc`,
      [data.limit ?? 1000],
    );
    return rows.map(mapAudit);
  });

// A planilha guardada de cada carga entra pelo SERVIDOR, no envio, e sai pela
// rota `CAMINHO_PLANILHA_AUDITORIA` (`rota-planilha.ts`, 1.1.15). Os dois
// server functions que havia aqui — o navegador reenviando o arquivo em base64
// no fim da carga, e o download em base64 dentro de JSON — saíram.

export const upsertConexo = createServerFn({ method: "POST" })
  .validator(conexoSchema)
  .handler(async ({ data }) => {
    const { conexoToRow, buildConexoUpsert } = await import("./conexos-servidor");
    await exigirPermissao("conexos.editar");
    const { text, params } = buildConexoUpsert(conexoToRow(data));
    await execute(text, params);
    // Colunas `calc_*` são materializadas — conexo novo/alterado nasce sem elas.
    const { recalcularConexos } = await import("./recalculo");
    await recalcularConexos({ tipo: "conexos", ids: [data.id] });
  });

export const upsertConexosBatch = createServerFn({ method: "POST" })
  .validator(z.array(conexoSchema))
  .handler(async ({ data }) => {
    const { conexoToRow, buildConexoUpsert } = await import("./conexos-servidor");
    await exigirPermissao("conexos.editar");
    if (data.length === 0) return;
    const rows = data.map(conexoToRow);
    await withTransaction(async (tx) => {
      for (const row of rows) {
        const { text, params } = buildConexoUpsert(row);
        await tx.execute(text, params);
      }
    });
    // Colunas `calc_*` são materializadas — conexo novo/alterado nasce sem elas.
    const { recalcularConexos } = await import("./recalculo");
    await recalcularConexos({ tipo: "conexos", ids: data.map((conexo) => conexo.id) });
  });

/**
 * Inserção em massa de conexos NOVOS via bulk copy (TDS) — ~10× mais rápido que
 * INSERTs e sem o teto de 2100 parâmetros. Só insere (ids devem ser inéditos,
 * ex.: reservados por reserveConexoIds). É o caminho da importação de 200k.
 */
export const bulkInsertConexos = createServerFn({ method: "POST" })
  .validator(z.array(conexoSchema))
  .handler(async ({ data }) => {
    const { CONEXO_BULK_COLUMNS, conexoToRow, conexoToBulkRow } =
      await import("./conexos-servidor");
    await exigirPermissao("conexos.importar");
    if (data.length === 0) return;
    const rows = data.map((conexo) => conexoToBulkRow(conexoToRow(conexo)));
    await bulkInsert("conexos", CONEXO_BULK_COLUMNS, rows);
    // Colunas `calc_*` são materializadas — conexo novo/alterado nasce sem elas.
    const { recalcularConexos } = await import("./recalculo");
    await recalcularConexos({ tipo: "conexos", ids: data.map((conexo) => conexo.id) });
  });

/** Inserção em massa de registros de auditoria (importação). */
export const bulkInsertAudit = createServerFn({ method: "POST" })
  .validator(z.array(auditSchema))
  .handler(async ({ data }) => {
    const { auditToRow, insertAuditIgnore } = await import("./conexos-servidor");
    const sessao = await exigirPermissao("conexos.importar");
    if (data.length === 0) return;
    await insertAuditIgnore(
      data.map((auditoria) => auditToRow(auditoria, sessao)),
      execute,
    );
  });

export const deleteConexosByIds = createServerFn({ method: "POST" })
  .validator(z.object({ ids: z.array(z.string()) }))
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("conexos.editar");
    if (data.ids.length === 0) return { lote: "", excluidos: [] as string[] };
    // O id de um conexo EXCLUÍDO não volta a ser usado (regra da 1.1.7): ele
    // fica em `conexos_excluidos`, e a numeração da importação o conta como
    // ocupado. Desde a 1.1.11 a linha vai junto, INTEIRA, para o Ctrl+Z poder
    // restaurá-la (`restaurarConexosExcluidos`). Ver `exclusao-conexos.ts`.
    const { excluirComCopia } = await import("./exclusao-conexos");
    return excluirComCopia(data.ids, sessao.userId, "EXCLUSAO");
  });

/**
 * Ctrl+Z de uma exclusão, e Ctrl+Y de uma inclusão desfeita (1.1.11): põe de
 * volta, com os mesmos IDs e todos os campos, os conexos que um lote apagou.
 */
export const restaurarConexosExcluidos = createServerFn({ method: "POST" })
  .validator(z.object({ lote: z.string().min(1).max(40) }))
  .handler(async ({ data }) => {
    await exigirPermissao("conexos.editar");
    const { restaurarLote } = await import("./exclusao-conexos");
    const resultado = await restaurarLote(data.lote);
    // As `calc_*` voltaram como estavam no dia da exclusão; um cadastro
    // (contrato, produto) pode ter mudado desde então.
    if (resultado.restaurados.length) {
      const { recalcularConexos } = await import("./recalculo");
      await recalcularConexos({ tipo: "conexos", ids: resultado.restaurados });
    }
    return resultado;
  });

/** Impressão digital do conteúdo dos conexos — ver `assinaturas` em `exclusao-conexos.ts`. */
export const assinaturaConexos = createServerFn({ method: "POST" })
  .validator(z.object({ ids: z.array(z.string()).max(20_000) }))
  .handler(async ({ data }) => {
    await exigirPermissao("conexos.editar");
    const { assinaturas } = await import("./exclusao-conexos");
    return assinaturas(data.ids);
  });

/**
 * Ctrl+Z de uma inclusão (colar como novas linhas, 1.1.11).
 *
 * `modo`:
 *  - "conferir": se alguma linha nova mudou depois da inclusão (a assinatura
 *    não bate — foi outra pessoa, ou outra ação fora da pilha), NÃO apaga
 *    nada e devolve quais mudaram, para a tela perguntar;
 *  - "todos": apaga todas, mudadas ou não;
 *  - "naoAlterados": apaga só as que continuam como foram incluídas.
 *
 * Os números voltam a ficar livres (desfazer não é excluir); a cópia fica para
 * o Ctrl+Y recriar as linhas.
 */
export const desfazerInclusaoConexos = createServerFn({ method: "POST" })
  .validator(
    z.object({
      itens: z.array(z.object({ id: z.string(), assinatura: z.string() })).max(20_000),
      modo: z.enum(["conferir", "todos", "naoAlterados"]),
    }),
  )
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("conexos.editar");
    const { assinaturas, excluirComCopia } = await import("./exclusao-conexos");
    const atuais = await assinaturas(data.itens.map((i) => i.id));
    const alterados = data.itens
      .filter((i) => atuais[i.id] !== undefined && atuais[i.id] !== i.assinatura)
      .map((i) => i.id);
    if (alterados.length && data.modo === "conferir") {
      return { alterados, lote: "", desfeitos: [] as string[] };
    }
    const fora = new Set(data.modo === "naoAlterados" ? alterados : []);
    const alvo = data.itens
      .map((i) => i.id)
      .filter((id) => atuais[id] !== undefined && !fora.has(id));
    if (!alvo.length) return { alterados, lote: "", desfeitos: [] as string[] };
    const resultado = await excluirComCopia(alvo, sessao.userId, "INCLUSAO_DESFEITA");
    // Devolve os números: se ninguém reservou outro depois destes, a próxima
    // inclusão continua do último ID que existe + 1, como se a inclusão não
    // tivesse acontecido. Se reservou (outra inclusão, uma carga), a sequence
    // fica onde está — recuá-la daria a dois o mesmo número.
    // `reduce`, não `Math.max(...)`: com milhares de excluídos o spread estoura a pilha.
    const maior = resultado.excluidos
      .map(Number)
      .filter(Number.isSafeInteger)
      .reduce((maiorAteAqui, id) => Math.max(maiorAteAqui, id), -Infinity);
    if (Number.isFinite(maior)) {
      const atual = await queryOne<{ v: number | string | null }>(
        `select convert(bigint, current_value) as v from sys.sequences where name = 'conexos_id_seq'`,
      );
      if (Number(atual?.v) === maior) {
        const { alinharSequenceDeConexos } = await import("./sequencia-ids");
        await alinharSequenceDeConexos();
      }
    }
    return { alterados, lote: resultado.lote, desfeitos: resultado.excluidos };
  });

/**
 * Remove conexos de um produto por origem (e opcionalmente por reexibicaoId) e
 * insere os novos — tudo em uma transação para garantir atomicidade.
 */
export const substituirConexos = createServerFn({ method: "POST" })
  .validator(
    z.object({
      produtoId: z.string(),
      origem: z.enum(["VENDA", "REEXIBICAO"]),
      reexibicaoId: z.string().optional().nullable(),
      novos: z.array(conexoSchema),
      auditEntry: auditSchema,
    }),
  )
  .handler(async ({ data }) => {
    const { conexoToRow, auditToRow, insertConexosChunked, insertAuditIgnore } =
      await import("./conexos-servidor");
    const sessao = await exigirPermissao("conexos.editar");
    const { registrarExcluidos } = await import("./sequencia-ids");
    const { atributosEmVigor, chaveRegeracao, trocasEmVigor, reaplicarTrocas } =
      await import("./troca-participante");
    await withTransaction(async (tx) => {
      // Participante trocado (1.3.0) no conexo que vai sair: o conexo novo
      // equivalente recebe a troca de volta — e as regras de conexos futuros da
      // obra valem para os demais. Lido ANTES do DELETE.
      const antigas = await trocasEmVigor(
        tx,
        data.produtoId,
        data.origem,
        data.reexibicaoId ?? null,
      );
      const antigasContratado = await trocasEmVigor(
        tx,
        data.produtoId,
        data.origem,
        data.reexibicaoId ?? null,
        "CONTRATADO",
      );
      // Observações, Ordem, Data base e Orçamento são do conexo (1.4.13): o que
      // foi editado no antigo volta no equivalente novo.
      const atributos = await atributosEmVigor(
        tx,
        data.produtoId,
        data.origem,
        data.reexibicaoId ?? null,
      );
      const novos = data.novos.map((novo) => {
        const atributosDoNovo = atributos.get(
          chaveRegeracao(novo.elencoItemId ?? null, novo.origem, novo.reexibicaoId ?? null),
        );
        return atributosDoNovo ? { ...novo, ...atributosDoNovo } : novo;
      });
      const delBag = new ParamBag();
      let cond = `produto_id = ${delBag.add(data.produtoId)} and origem = ${delBag.add(data.origem)}`;
      if (data.reexibicaoId) cond += ` and reexibicao_id = ${delBag.add(data.reexibicaoId)}`;
      // Os conexos antigos SAEM e os novos nascem com outros ids: os antigos
      // contam como excluídos e o número deles não volta (ver `sequencia-ids.ts`).
      const saida = registrarExcluidos(delBag.add(sessao.userId), delBag.add("REGERACAO"));
      await tx.execute(`delete from conexos ${saida} where ${cond}`, delBag.params);

      if (novos.length > 0) {
        await insertConexosChunked(novos.map(conexoToRow), tx.execute);
      }

      await insertAuditIgnore([auditToRow(data.auditEntry, sessao)], tx.execute);
      // O recálculo logo abaixo cobre todos os novos, trocados inclusive.
      const quem = { login: sessao.login, nome: sessao.nome || sessao.login };
      await reaplicarTrocas(tx, data.produtoId, data.novos, antigas, quem);
      await reaplicarTrocas(tx, data.produtoId, data.novos, antigasContratado, quem, "CONTRATADO");
    });

    // Colunas `calc_*` (e `calc_busca`) são materializadas: o conexo recém-gerado
    // nasce sem elas. Sem este recálculo ele soma zero nos totalizadores e fica
    // invisível para a busca até outra operação disparar a materialização.
    if (data.novos.length > 0) {
      const { recalcularConexos } = await import("./recalculo");
      await recalcularConexos({ tipo: "conexos", ids: data.novos.map((conexo) => conexo.id) });
    }
  });

export const upsertConexoAudit = createServerFn({ method: "POST" })
  .validator(auditSchema)
  .handler(async ({ data }) => {
    const { auditToRow, insertAuditIgnore } = await import("./conexos-servidor");
    const sessao = await exigirPermissao("conexos.editar");
    await insertAuditIgnore([auditToRow(data, sessao)], execute);
  });

// ─── Memória de cálculo (RF007) ───────────────────────────────────────────────
//
// Insumos de UMA linha, para o painel que explica o cálculo com os números
// reais. Traz os operandos CRUS — não as expressões calculadas — porque quem
// calcula é `computeCalculados` no cliente, o mesmo motor da grade. Assim o
// painel não vira uma terceira implementação da fórmula.
//
// Os aliases (c, p, csa, cv, lic, rx, fn, sp, od) e o COALESCE do cliente
// espelham FROM_CALC de recalculo.ts e PARTE_UNIFICADA de columns-sql.ts.

export const getInsumosCalculo = createServerFn({ method: "GET" })
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data }) => {
    await exigirPermissao("conexos.visualizar");
    const row = await queryOne<{
      origemDespesaNome: string | null;
      situacaoNome: string | null;
      considerar: string | null;
      funcao: string | null;
      obra: string | null;
      cliente: string | null;
      instrumentoLicenciamento: string | null;
      dataReexibicao: string | null;
      vendaBruta: number | null;
      taxaConversao: number | null;
      deducoes: number | null;
      percSobreVenda: number | null;
      percSobreReexibicao: number | null;
      percSobreReexibicaoParcial: number | null;
      totalMediaAplicacaoPeriodo: number | null;
      totalPagoElenco: number | null;
      mediaUltimas12: number | null;
      valorRetribuicaoMensal: number | null;
      numeroCapitulos: number | null;
      capitulosReexibidos: number | null;
      variacao: number | null;
      origem: string | null;
    }>(
      `select top 1
         od.nome                                as origemDespesaNome,
         sp.nome                                as situacaoNome,
         JSON_VALUE(fn.extra, '$.considerar')   as considerar,
         fn.nome                                as funcao,
         p.titulo                               as obra,
         COALESCE(pv_ctt.nome, ps_ctt.nome)     as cliente,
         cv.instrumento_licenciamento           as instrumentoLicenciamento,
         rx.data                                as dataReexibicao,
         c.venda_bruta                          as vendaBruta,
         c.taxa_conversao                       as taxaConversao,
         c.deducoes                             as deducoes,
         ${PCT_VENDA_EFETIVO}                   as percSobreVenda,
         ${PCT_REEX_EFETIVO}                    as percSobreReexibicao,
         ${PCT_REEX_PARCIAL_EFETIVO}            as percSobreReexibicaoParcial,
         c.total_media_aplicacao_periodo        as totalMediaAplicacaoPeriodo,
         c.total_pago_aplicacao_elenco          as totalPagoElenco,
         c.media_ultimas_12                     as mediaUltimas12,
         c.valor_retribuicao_mensal             as valorRetribuicaoMensal,
         p.numero_capitulos                     as numeroCapitulos,
         c.capitulos_reexibidos                 as capitulosReexibidos,
         c.variacao                             as variacao,
         c.origem                               as origem
       from conexos c
       join produtos p on p.id = c.produto_id
       left join contratos csa on csa.id = c.contrato_id
       left join funcoes fn on fn.id = c.funcao_id
       left join reexibicoes rx on rx.id = c.reexibicao_id
       left join licenciamentos lic on lic.id = c.licenciamento_id
       left join contratos cv on cv.id = lic.contrato_id
       left join situacoes_pagamento sp on sp.id = c.situacao_pagamento_id
       left join origem_despesa od on od.id = c.origem_despesa_id
       outer apply (select top 1 pe1.nome as nome from contrato_partes cp1
                    join pessoas pe1 on pe1.id = cp1.pessoa_id
                    where cp1.contrato_id = cv.id and cp1.papel = 'CONTRATANTE'
                    order by cp1.id) pv_ctt
       outer apply (select top 1 pe2.nome as nome from contrato_partes cp2
                    join pessoas pe2 on pe2.id = cp2.pessoa_id
                    where cp2.contrato_id = csa.id and cp2.papel = 'CONTRATANTE'
                    order by cp2.id) ps_ctt
       where c.id = @p0`,
      [data.id],
    );
    if (!row) return null;

    // Origem da despesa pode não estar vinculada: cai no rótulo da origem
    // técnica do conexo, como resolveOrigemDespesa faz em derive.ts.
    const fallback = row.origem === "VENDA" ? "Venda" : "Reexibição";

    return {
      origemDespesaNome: row.origemDespesaNome || fallback,
      situacaoNome: row.situacaoNome ?? "",
      considerar: row.considerar ?? undefined,
      funcao: row.funcao ?? "",
      obra: row.obra ?? "",
      cliente: row.cliente ?? "",
      instrumentoLicenciamento: row.instrumentoLicenciamento ?? "",
      dataReexibicao: row.dataReexibicao ?? null,
      vendaBruta: row.vendaBruta,
      taxaConversao: row.taxaConversao,
      deducoes: row.deducoes,
      percSobreVenda: row.percSobreVenda,
      percSobreReexibicao: row.percSobreReexibicao,
      percSobreReexibicaoParcial: row.percSobreReexibicaoParcial,
      totalMediaAplicacaoPeriodo: row.totalMediaAplicacaoPeriodo,
      totalPagoElenco: row.totalPagoElenco,
      mediaUltimas12: row.mediaUltimas12,
      valorRetribuicaoMensal: row.valorRetribuicaoMensal,
      numeroCapitulos: row.numeroCapitulos,
      capitulosReexibidos: row.capitulosReexibidos,
      variacao: row.variacao,
    };
  });
