import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query, queryDeTela, queryOne, withTransaction } from "@/db/client";
import {
  PCT_REEX_EFETIVO,
  PCT_REEX_PARCIAL_EFETIVO,
  PCT_VENDA_EFETIVO,
  type ColType,
} from "./columns-sql";
import { chaveDeValor, escapeLike, ParamBag, type FilterValue } from "./filter-sql";
import { decimalDoBanco } from "@/lib/decimal";
import { lerDecimal } from "@/lib/decimal-sql";
import { ehVersaoDaLinha, operandoNumericoCabe, zDecimalDaColuna } from "./regras-gravacao";
import { ordemDaLinha, codificarLinha, type PaginaConexos } from "./pagina";
import { exigirAutenticado, exigirPermissao, exigirTambem, ErroHttp } from "@/lib/auth/sessao";
import {
  COLUNAS_DE_DOCUMENTO,
  consultaSemDocumentos,
  podeVerDocumentos,
} from "./colunas-documento";

/** Maior página da grade para quem não tem `conexos.exportar` (1.4.28). */
const PAGINA_SEM_EXPORTAR = 500;

/**
 * Maior lote de linhas que uma gravação da grade aceita (1.4.31): é o teto do
 * colar/desfazer (`updateConexoFieldsLote`) e o da exclusão. Antes a exclusão
 * não tinha teto nenhum.
 */
const MAX_LINHAS_POR_GRAVACAO = 20_000;

/** Colar como novas linhas: o teto da tela (`MAX_COLAR_NOVAS`, 500). */
const MAX_COPIAS = 500;

/** Geração de conexos de um produto: elenco × reexibições numa chamada. */
const MAX_LINHAS_GERADAS = 50_000;
import { sinalDaRequisicao } from "@/lib/requisicao";
import type { AuditSelectRow } from "./conexos-servidor";

// ─── Schemas Zod ─────────────────────────────────────────────────────────────

/**
 * Campo numérico: `number` (o que se leu do banco e volta sem mudar, ou uma
 * conta) ou TEXTO decimal exato (o que a pessoa digitou na grade). As colunas
 * são DECIMAL(28,10) e o texto é o único caminho que chega inteiro — ver
 * `@/lib/decimal` e `atribuirDecimal`. Desde a 1.4.31 o valor precisa CABER na
 * coluna (18 dígitos antes da vírgula): `1e40` virava "erro inesperado" no
 * `CAST` do banco, e agora é recusado com 400 (`problemaDecimal`).
 */
const zDecimal = zDecimalDaColuna;

/**
 * Operando de filtro numérico (1.4.31): texto livre, mas um número que não
 * caiba no `DECIMAL(38,10)` da comparação (`filter-sql.ts`) — 28 dígitos
 * antes da vírgula — é recusado com 400, em vez de estourar no `CAST`.
 */
const zOperandoNumerico = z
  .string()
  .max(100)
  .refine(operandoNumericoCabe, "Filtro: número fora do intervalo.");

/** Operando de filtro de data: até o tamanho da coluna (NVARCHAR(100)). */
const zOperandoData = z.string().max(100);

/** Id de registro: os ids da casa são NVARCHAR(150). */
const zIdRegistro = z.string().max(150);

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

const AGREGADO = z.enum(["soma", "media", "min", "max", "preenchidos", "vazios"]);
export type Agregado = z.infer<typeof AGREGADO>;

const filterExprSchema = z.union([
  z.object({ kind: z.literal("text"), op: z.string().max(40), value: z.string().max(20_000) }),
  z.object({
    kind: z.literal("number"),
    op: z.string().max(40),
    a: zOperandoNumerico,
    b: zOperandoNumerico,
  }),
  z.object({
    kind: z.literal("date"),
    op: z.string().max(40),
    a: zOperandoData,
    b: zOperandoData,
  }),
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
      // Teto (1.4.31): `page * pageSize` vira o OFFSET do SQL, e uma página
      // de 1e300 estourava lá ("erro inesperado") em vez de voltar vazia.
      page: z.number().int().min(0).max(10_000_000),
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
    await cancelarExportacao(sessao.userId, data.id);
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

// `reserveConexoIds` saiu na 1.4.31: cópia, estorno, rateio e geração reservam
// os números no servidor, e o server function aberto só servia para queimar a
// numeração por chamada direta (o número reservado não volta).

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
      conexoId: zIdRegistro,
      herdeiros: z
        .array(
          z.object({
            pessoaId: zIdRegistro.min(1),
            // 0 a 100 (1.4.31): `validarRateio` confere as casas e a soma;
            // `1e40` chegava lá e virava conta com BigInt de 40 dígitos.
            percentual: z.number().finite().min(0).max(100),
          }),
        )
        .min(1)
        .max(50),
    }),
  )
  .handler(async ({ data }) => {
    const {
      conexoToRow,
      insertConexosChunked,
      registrarAuditoria,
      reservarIds,
      lerConexoCompleto,
      conexoEstaPago,
    } = await import("./conexos-servidor");
    const sessao = await exigirPermissao("conexos.editar");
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
    const pessoas = await query<{ id: string; nome: string; tipo: string; status: string }>(
      `select id, nome, tipo_cadastro as tipo, status from pessoas where id in (${pessoaIds.map((_, i) => `@p${i}`).join(", ")})`,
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
    // Cada herdeiro é um vínculo NOVO (uma linha nova): só pessoa ativa
    // (1.4.31), como em `trocarParteDoConexo`. A lista da tela já só trazia
    // as ativas; a chamada direta gravava um herdeiro inativado.
    const statusDe = new Map(pessoas.map((pessoa) => [pessoa.id, pessoa.status]));
    if (data.herdeiros.some((herdeiro) => statusDe.get(herdeiro.pessoaId) !== "ATIVO")) {
      throw new ErroHttp(400, "Pessoa inativa não pode ser escolhida como herdeiro.");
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
      // INSERT, não upsert (1.4.31): os ids acabaram de ser reservados, e
      // nada por aqui pode sobrescrever um conexo que já existe.
      await insertConexosChunked(rows, tx.execute);
      // A Auditoria é escrita aqui, com os ids gravados (1.4.31) — até a
      // 1.4.30 o navegador a mandava depois, por um server function aberto.
      await registrarAuditoria(
        sessao,
        {
          produtoId: original.produtoId,
          origem: original.origem,
          quantidade: ids.length,
          detalhes: `Rateio do conexo ${original.id} para ${ids.length} herdeiro(s) — novos IDs: ${ids.join(", ")}`,
          tipo: "COMPLEMENTO",
        },
        tx.execute,
      );
    });
    const { recalcularConexos } = await import("./recalculo");
    await recalcularConexos({ tipo: "conexos", ids });
    return { ids, produtoId: original.produtoId, origem: original.origem };
  });

export const gravacaoConexoSchema = z.object({
  id: zIdRegistro,
  /**
   * Os campos a gravar. O formato de cada um é o de `conexoSchema`, mas só os
   * da lista branca `CAMPOS_EDITAVEIS_NA_GRADE` passam (1.4.31) — o resto é
   * recusado com 400 em `validarGravacoesDaGrade`. `passthrough` para que um
   * campo desconhecido também chegue lá e seja RECUSADO, e não descartado em
   * silêncio.
   */
  patch: conexoSchema.partial().passthrough(),
  /**
   * A versão (`atualizado_em`) que quem editou tinha na tela.
   *
   * Opcional porque nem todo chamador edita "o que estava vendo": a
   * duplicação, o rateio e o estorno montam a linha a partir de dados que
   * acabaram de ler no mesmo passo. Quem NÃO manda abre mão da arbitragem
   * e volta ao comportamento antigo — por isso a edição de célula, que é
   * onde duas pessoas se encontram, manda sempre.
   */
  versao: z.string().max(40).refine(ehVersaoDaLinha, "Versão inválida.").optional(),
  /**
   * Qual CÉLULA da grade está sendo gravada (`totalPagoElenco`, `papel`…).
   *
   * Serve só para a trava de presença. Opcional porque quem grava fora da
   * grade — formulário, rateio, estorno — não tem célula nenhuma.
   */
  celula: z.string().max(200).optional(),
  /**
   * Só no Ctrl+Z (1.4.31): o valor que a edição desfeita tinha SOBRESCRITO, no
   * formato do `patch` (`customFields` só com as chaves restauradas). O campo
   * que volta a esse valor passa sem a regra de valor e sem a de cadastro
   * ativo — ver `valorRestaurado` em `regras-gravacao.ts`, que documenta o
   * buraco aceito para chamadas diretas.
   */
  antes: z.record(z.string().max(200), z.unknown()).optional(),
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
    const { gravarCamposConexo, validarGravacoesDaGrade } = await import("./conexos-servidor");
    const sessao = await exigirPermissao("conexos.editar");
    // As regras da grade, no servidor (1.4.31): lista branca, valor de cada
    // campo, vínculo novo só com cadastro ativo, colunas de usuário.
    await validarGravacoesDaGrade([data]);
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
  .validator(z.object({ itens: z.array(gravacaoConexoSchema).min(1).max(MAX_LINHAS_POR_GRAVACAO) }))
  .handler(async ({ data }) => {
    const { chunks, gravarCamposConexo, validarGravacoesDaGrade, definicoesDeColunasUsuario } =
      await import("./conexos-servidor");
    const sessao = await exigirPermissao("conexos.editar");
    // Tudo conferido ANTES de gravar a primeira linha (1.4.31): um item fora
    // da regra recusa o lote inteiro com 400, e nada fica pela metade.
    await validarGravacoesDaGrade(data.itens);
    const definicoes = data.itens.some((item) => item.patch.customFields !== undefined)
      ? await definicoesDeColunasUsuario()
      : undefined;
    const gravados: string[] = [];
    const conflitos: { id: string; mensagem: string }[] = [];
    for (const item of data.itens) {
      try {
        await gravarCamposConexo(sessao.userId, item, false, definicoes);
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

// `upsertConexo`, `upsertConexosBatch`, `bulkInsertConexos`, `bulkInsertAudit`
// e `upsertConexoAudit` saíram na 1.4.31. Os dois primeiros gravavam o conexo
// INTEIRO que o navegador mandasse — inclusive por cima de um que já existia,
// com qualquer participante, obra ou valor —, e eram o caminho da cópia e do
// estorno, montados na tela. Os dois `bulk*` não tinham mais quem chamasse
// (a importação grava no servidor desde a 1.1). O último deixava a Auditoria
// escrita pelo navegador. Cópia e estorno agora são `duplicarConexosServidor`
// e `gerarEstornoServidor`, abaixo, e cada ação registra a própria auditoria.

/**
 * Colar como novas linhas (1.1.11; no servidor desde a 1.4.31): recebe só os
 * IDs copiados. O servidor lê as linhas, monta as cópias (`montarCopia`: o que
 * é do pagamento fica em branco), reserva os números, insere, recalcula e
 * registra a Auditoria. Devolve os ids novos na ordem dos copiados.
 */
export const duplicarConexosServidor = createServerFn({ method: "POST" })
  .validator(z.object({ ids: z.array(z.string().max(150)).min(1).max(MAX_COPIAS) }))
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("conexos.editar");
    const {
      conexoToRow,
      insertConexosChunked,
      lerConexosCompletos,
      registrarAuditoria,
      reservarIds,
    } = await import("./conexos-servidor");
    const { montarCopia } = await import("./regras-gravacao");
    const lidos = await lerConexosCompletos(data.ids);
    // Na ordem em que foram copiados; os que sumiram depois da cópia ficam fora.
    const originais = [...new Set(data.ids)]
      .map((id) => lidos.get(id))
      .filter((conexo): conexo is NonNullable<typeof conexo> => !!conexo);
    if (!originais.length) {
      const { mensagemDeConflito } = await import("./conflito");
      throw new ErroHttp(
        409,
        mensagemDeConflito(
          "As linhas copiadas não existem mais — foram excluídas depois da cópia.",
        ),
      );
    }
    const ids = await reservarIds(originais.length);
    const agora = new Date().toISOString();
    const rows = originais.map((original, i) =>
      conexoToRow(conexoSchema.parse(montarCopia(original, ids[i], agora))),
    );
    await withTransaction(async (tx) => {
      await insertConexosChunked(rows, tx.execute);
      await registrarAuditoria(
        sessao,
        {
          produtoId: originais[0].produtoId,
          origem: originais[0].origem,
          quantidade: ids.length,
          detalhes: `Cópia de ${ids.length} conexo(s) — novos IDs: ${ids.join(", ")}`,
          tipo: "GERACAO",
        },
        tx.execute,
      );
    });
    // Colunas `calc_*` são materializadas — conexo novo nasce sem elas.
    const { recalcularConexos } = await import("./recalculo");
    await recalcularConexos({ tipo: "conexos", ids });
    return {
      ids,
      copiados: originais.map((original) => original.id),
      produtoId: originais[0].produtoId,
      origem: originais[0].origem,
    };
  });

/**
 * Estorno de um conexo (no servidor desde a 1.4.31). A tela manda o ID e o
 * motivo que a pessoa escreveu; a inversão de sinal, o vínculo de complemento
 * e os campos em branco são de `montarEstorno`.
 */
export const gerarEstornoServidor = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: z.string().min(1).max(150),
      motivo: z.string().trim().max(500, "Motivo: máximo de 500 caracteres.").optional(),
    }),
  )
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("conexos.editar");
    const {
      conexoToRow,
      insertConexosChunked,
      lerConexoCompleto,
      registrarAuditoria,
      reservarIds,
    } = await import("./conexos-servidor");
    const { montarEstorno } = await import("./regras-gravacao");
    const original = await lerConexoCompleto(data.id);
    if (!original) {
      const { mensagemDeConflito } = await import("./conflito");
      throw new ErroHttp(409, mensagemDeConflito(`O conexo ${data.id} não existe mais.`));
    }
    const [id] = await reservarIds(1);
    const estorno = montarEstorno(original, id, new Date().toISOString(), data.motivo || undefined);
    await withTransaction(async (tx) => {
      await insertConexosChunked([conexoToRow(conexoSchema.parse(estorno))], tx.execute);
      await registrarAuditoria(
        sessao,
        {
          produtoId: original.produtoId,
          origem: original.origem,
          quantidade: 1,
          detalhes: `Estorno gerado para conexo ${original.id} (novo ID ${id})`,
          tipo: "COMPLEMENTO",
        },
        tx.execute,
      );
    });
    const { recalcularConexos } = await import("./recalculo");
    await recalcularConexos({ tipo: "conexos", ids: [id] });
    return { id };
  });

/** Texto da Auditoria para o que o Ctrl+Z/Ctrl+Y fez com linhas inteiras (1.1.11). */
const linhasNaAuditoria = (oQue: string, ids: readonly string[]) =>
  `${oQue} — ${ids.length} conexo(s). IDs: ${ids.join(", ")}`;

export const deleteConexosByIds = createServerFn({ method: "POST" })
  .validator(
    z.object({
      ids: z.array(z.string().max(150)).max(MAX_LINHAS_POR_GRAVACAO),
      /**
       * De onde veio a exclusão, só para o texto da Auditoria (1.4.31): o
       * botão Excluir, ou o Ctrl+Y que refaz uma exclusão desfeita.
       */
      contexto: z.enum(["exclusao", "refazer"]).default("exclusao"),
    }),
  )
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("conexos.editar");
    if (data.ids.length === 0) return { lote: "", excluidos: [] as string[] };
    const { obraDosConexos, registrarAuditoria } = await import("./conexos-servidor");
    const obra = await obraDosConexos(data.ids);
    // O id de um conexo EXCLUÍDO não volta a ser usado (regra da 1.1.7): ele
    // fica em `conexos_excluidos`, e a numeração da importação o conta como
    // ocupado. Desde a 1.1.11 a linha vai junto, INTEIRA, para o Ctrl+Z poder
    // restaurá-la (`restaurarConexosExcluidos`). Ver `exclusao-conexos.ts`.
    const { excluirComCopia } = await import("./exclusao-conexos");
    const resultado = await excluirComCopia(data.ids, sessao.userId, "EXCLUSAO");
    if (obra && resultado.excluidos.length) {
      const ids = resultado.excluidos;
      await registrarAuditoria(sessao, {
        ...obra,
        quantidade: ids.length,
        detalhes:
          data.contexto === "refazer"
            ? linhasNaAuditoria("Exclusão refeita (Ctrl+Y)", ids)
            : `${ids.length} conexo(s) excluído(s). IDs: ${ids.join(", ")}`,
        tipo: "ATUALIZACAO",
      });
    }
    return resultado;
  });

/**
 * Ctrl+Z de uma exclusão, e Ctrl+Y de uma inclusão desfeita (1.1.11): põe de
 * volta, com os mesmos IDs e todos os campos, os conexos que um lote apagou.
 */
export const restaurarConexosExcluidos = createServerFn({ method: "POST" })
  .validator(
    z.object({
      lote: z.string().min(1).max(40),
      /** Só para o texto da Auditoria (1.4.31). */
      contexto: z.enum(["exclusao_desfeita", "inclusao_refeita"]).default("exclusao_desfeita"),
    }),
  )
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("conexos.editar");
    const { restaurarLote } = await import("./exclusao-conexos");
    const resultado = await restaurarLote(data.lote);
    // As `calc_*` voltaram como estavam no dia da exclusão; um cadastro
    // (contrato, produto) pode ter mudado desde então.
    if (resultado.restaurados.length) {
      const { recalcularConexos } = await import("./recalculo");
      await recalcularConexos({ tipo: "conexos", ids: resultado.restaurados });
      const { obraDosConexos, registrarAuditoria } = await import("./conexos-servidor");
      const obra = await obraDosConexos(resultado.restaurados);
      if (obra) {
        await registrarAuditoria(sessao, {
          ...obra,
          quantidade: resultado.restaurados.length,
          detalhes: linhasNaAuditoria(
            data.contexto === "inclusao_refeita"
              ? "Inclusão refeita (Ctrl+Y)"
              : "Exclusão desfeita (Ctrl+Z)",
            resultado.restaurados,
          ),
          tipo: "ATUALIZACAO",
        });
      }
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
    const { obraDosConexos, registrarAuditoria } = await import("./conexos-servidor");
    const obra = await obraDosConexos(alvo);
    const resultado = await excluirComCopia(alvo, sessao.userId, "INCLUSAO_DESFEITA");
    if (obra && resultado.excluidos.length) {
      await registrarAuditoria(sessao, {
        ...obra,
        quantidade: resultado.excluidos.length,
        detalhes: linhasNaAuditoria("Inclusão desfeita (Ctrl+Z)", resultado.excluidos),
        tipo: "ATUALIZACAO",
      });
    }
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
 *
 * 1.4.31: o SERVIDOR monta as linhas, a partir do elenco e do licenciamento /
 * das reexibições GRAVADOS (`montarLinhasGeradas`); o navegador manda só os
 * ids. Até a 1.4.30 ele mandava as linhas prontas, com ids e auditoria, e o
 * servidor gravava o que viesse; no começo da 1.4.31 o servidor passou a
 * conferir aquelas linhas contra o banco, e qualquer diferença de detalhe (o
 * papel aparado no banco) virava 409. Os números e a Auditoria também são
 * daqui. A tela grava o produto e ESPERA a confirmação antes de pedir a
 * geração (`produto-form.tsx`).
 */
export const substituirConexos = createServerFn({ method: "POST" })
  .validator(
    z.object({
      produtoId: z.string().max(150),
      origem: z.enum(["VENDA", "REEXIBICAO"]),
      /**
       * Venda: o licenciamento que serve de ponto de partida (orçamento,
       * ordem, data base, observações) e fica ligado aos conexos — na tela, o
       * primeiro com contrato. Sem ele, os conexos nascem sem licenciamento.
       */
      licenciamentoId: z.string().max(150).optional().nullable(),
      /** Reexibição: só esta; sem ela, todas as reexibições da obra. */
      reexibicaoId: z.string().max(150).optional().nullable(),
    }),
  )
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("conexos.editar");
    const { escolherOrigemDespesa, montarLinhasGeradas } = await import("./regras-gravacao");
    const { conexoToRow, insertConexosChunked, registrarAuditoria, reservarIds } =
      await import("./conexos-servidor");
    const produto = await queryOne<{ titulo: string; dataInicioGravacao: string | null }>(
      `select titulo, data_inicio_gravacao as dataInicioGravacao from produtos where id = @p0`,
      [data.produtoId],
    );
    if (!produto) throw new ErroHttp(404, "O produto não existe mais.");
    const venda = data.origem === "VENDA";
    const reexibicaoId = venda ? null : (data.reexibicaoId ?? null);
    const licenciamentoId = venda ? (data.licenciamentoId ?? null) : null;
    if (venda && data.reexibicaoId) {
      throw new ErroHttp(400, "Dados inválidos. Conexo de venda não tem reexibição.");
    }
    if (!venda && data.licenciamentoId) {
      throw new ErroHttp(400, "Dados inválidos. Conexo de reexibição não tem licenciamento.");
    }

    type Fonte = {
      id: string;
      orcamentoId: string | null;
      ordem: string | null;
      dataBase: string | null;
      observacoes: string | null;
    };
    const COLUNAS_FONTE = `id, orcamento_id as orcamentoId, ordem, data_base as [dataBase], observacoes`;
    // `order by id`: a mesma ordem em que `getProdutoById` entrega elenco e
    // reexibições à tela (pelo índice de produto_id), que era a da geração.
    const [elenco, fontes, origensAtivas] = await Promise.all([
      query<{
        id: string;
        contratoId: string | null;
        pessoaId: string | null;
        funcaoId: string | null;
        papel: string | null;
      }>(
        `select id, contrato_id as contratoId, pessoa_id as pessoaId, funcao_id as funcaoId, papel
           from elenco_items where produto_id = @p0 order by id`,
        [data.produtoId],
      ),
      venda
        ? licenciamentoId
          ? query<Fonte>(
              `select ${COLUNAS_FONTE} from licenciamentos where id = @p0 and produto_id = @p1`,
              [licenciamentoId, data.produtoId],
            )
          : Promise.resolve([] as Fonte[])
        : reexibicaoId
          ? query<Fonte>(
              `select ${COLUNAS_FONTE} from reexibicoes where id = @p0 and produto_id = @p1`,
              [reexibicaoId, data.produtoId],
            )
          : query<Fonte>(
              `select ${COLUNAS_FONTE} from reexibicoes where produto_id = @p0 order by id`,
              [data.produtoId],
            ),
      query<{ id: string; nome: string }>(
        `select id, nome from origem_despesa where status = 'ATIVO' order by codigo, id`,
      ),
    ]);
    if (licenciamentoId && !fontes.length) {
      throw new ErroHttp(400, "Dados inválidos. Licenciamento que não é desta obra.");
    }
    if (reexibicaoId && !fontes.length) {
      throw new ErroHttp(400, "Dados inválidos. Reexibição que não é desta obra.");
    }

    // Orçamento do licenciamento/da reexibição: é vínculo NOVO de cada conexo
    // gerado, e vínculo novo só com cadastro ativo (decisão de 26/11/2026).
    // Pertencer ao licenciamento/à reexibição é por construção: vem da linha
    // gravada dele.
    const orcamentoIds = [
      ...new Set(fontes.map((fonte) => fonte.orcamentoId).filter((id): id is string => !!id)),
    ];
    if (orcamentoIds.length) {
      const orcamentos = await query<{ id: string; nome: string; status: string }>(
        `select id, nome, status from orcamento where id in (select value from openjson(@p0))`,
        [JSON.stringify(orcamentoIds)],
      );
      const inativo = orcamentos.find((orcamento) => orcamento.status !== "ATIVO");
      if (inativo) {
        throw new ErroHttp(
          400,
          `Dados inválidos. O orçamento "${inativo.nome}" ${venda ? "do licenciamento" : "da reexibição"} ` +
            "está inativo: escolha outro no produto antes de gerar os conexos.",
        );
      }
    }

    const linhas = montarLinhasGeradas({
      produtoId: data.produtoId,
      origem: data.origem,
      elenco,
      fontes,
      // Entre os ATIVOS, escolhido aqui (até a 1.4.30, pela tela, na lista inteira).
      origemDespesaId: escolherOrigemDespesa(origensAtivas, venda ? "venda" : "reexib"),
    });
    if (linhas.length > MAX_LINHAS_GERADAS) {
      throw new ErroHttp(
        400,
        `A geração daria ${linhas.length.toLocaleString("pt-BR")} conexos; o máximo por vez é ` +
          `${MAX_LINHAS_GERADAS.toLocaleString("pt-BR")}. Gere uma reexibição por vez.`,
      );
    }

    const ids = await reservarIds(linhas.length);
    const agora = new Date().toISOString();
    const gerados = linhas.map((linha, i) =>
      conexoSchema.parse({
        ...linha,
        id: ids[i],
        criadoEm: agora,
        // Do produto gravado, não da tela.
        dataInicioGravacao: produto.dataInicioGravacao,
      }),
    );
    const totalRx = new Set(gerados.map((novo) => novo.reexibicaoId)).size;
    const detalhes =
      data.origem === "VENDA"
        ? `Gerados ${gerados.length} conexos de venda para "${produto.titulo}"`
        : reexibicaoId
          ? `Gerados ${gerados.length} conexos de reexibição (1 reexibição) para "${produto.titulo}"`
          : `Gerados ${gerados.length} conexos de reexibição (${totalRx} reexibições) para "${produto.titulo}"`;

    const { registrarExcluidos } = await import("./sequencia-ids");
    const { atributosEmVigor, chaveRegeracao, trocasEmVigor, reaplicarTrocas } =
      await import("./troca-participante");
    const auditoria = await withTransaction(async (tx) => {
      // Participante trocado (1.3.0) no conexo que vai sair: o conexo novo
      // equivalente recebe a troca de volta — e as regras de conexos futuros da
      // obra valem para os demais. Lido ANTES do DELETE.
      const antigas = await trocasEmVigor(tx, data.produtoId, data.origem, reexibicaoId);
      const antigasContratado = await trocasEmVigor(
        tx,
        data.produtoId,
        data.origem,
        reexibicaoId,
        "CONTRATADO",
      );
      // Observações, Ordem, Data base e Orçamento são do conexo (1.4.13): o que
      // foi editado no antigo volta no equivalente novo.
      const atributos = await atributosEmVigor(tx, data.produtoId, data.origem, reexibicaoId);
      const novos = gerados.map((novo) => {
        const atributosDoNovo = atributos.get(
          chaveRegeracao(novo.elencoItemId ?? null, novo.origem, novo.reexibicaoId ?? null),
        );
        return atributosDoNovo ? { ...novo, ...atributosDoNovo } : novo;
      });
      const delBag = new ParamBag();
      let cond = `produto_id = ${delBag.add(data.produtoId)} and origem = ${delBag.add(data.origem)}`;
      if (reexibicaoId) cond += ` and reexibicao_id = ${delBag.add(reexibicaoId)}`;
      // Os conexos antigos SAEM e os novos nascem com outros ids: os antigos
      // contam como excluídos e o número deles não volta (ver `sequencia-ids.ts`).
      const saida = registrarExcluidos(delBag.add(sessao.userId), delBag.add("REGERACAO"));
      await tx.execute(`delete from conexos ${saida} where ${cond}`, delBag.params);

      if (novos.length > 0) {
        await insertConexosChunked(novos.map(conexoToRow), tx.execute);
      }

      const entrada = await registrarAuditoria(
        sessao,
        {
          produtoId: data.produtoId,
          origem: data.origem,
          quantidade: gerados.length,
          detalhes,
          tipo: "GERACAO",
        },
        tx.execute,
      );
      // O recálculo logo abaixo cobre todos os novos, trocados inclusive.
      const quem = { login: sessao.login, nome: sessao.nome || sessao.login };
      await reaplicarTrocas(tx, data.produtoId, gerados, antigas, quem);
      await reaplicarTrocas(tx, data.produtoId, gerados, antigasContratado, quem, "CONTRATADO");
      return entrada;
    });

    // Colunas `calc_*` (e `calc_busca`) são materializadas: o conexo recém-gerado
    // nasce sem elas. Sem este recálculo ele soma zero nos totalizadores e fica
    // invisível para a busca até outra operação disparar a materialização.
    if (gerados.length > 0) {
      const { recalcularConexos } = await import("./recalculo");
      await recalcularConexos({ tipo: "conexos", ids });
    }
    return { criados: gerados.length, audit: auditoria };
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
