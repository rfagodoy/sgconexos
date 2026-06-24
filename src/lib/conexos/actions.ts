import { createServerFn } from "@tanstack/react-start";
import { and, desc, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { conexos as conexosTable, conexosAudit as auditTable } from "@/db/schema";
import type { Conexo, ConexoAudit, OrigemConexo } from "./types";
import type { BaseCalculoTipo } from "./calc";
import type { ConexoRow } from "./derive";
import { CONEXO_COLUMNS, BLOQUEADO_EXPR, resolveColMeta, type ColType } from "./columns-sql";
import { buildColumnFilter, escapeLike, type FilterValue } from "./filter-sql";

// ─── Schemas Zod ─────────────────────────────────────────────────────────────

const conexoSchema = z.object({
  id: z.string(),
  produtoId: z.string(),
  contratoId: z.string().optional().nullable(),
  elencoItemId: z.string().optional().nullable(),
  pessoaId: z.string().optional().nullable(),
  funcaoId: z.string().optional().nullable(),
  papel: z.string().optional().nullable(),
  origem: z.enum(["VENDA", "REEXIBICAO", "IMPORTACAO"]),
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
  cnpjCpf: z.string().optional().nullable(),
  numeroAP: z.string().optional().nullable(),
  dataSolicitacao: z.string().optional().nullable(),
  dataBaseAtualizacao: z.string().optional().nullable(),
  observacoes: z.string().optional().nullable(),
  formaParticipacao: z.string().optional().nullable(),
  ordem: z.string().optional().nullable(),
  baseCalculoTipo: z.string().optional().nullable(),
  baseCalculo: z.number().optional().nullable(),
  mediaCriacaoDirecao: z.number().optional().nullable(),
  percSobreVenda: z.number().optional().nullable(),
  percSobreReexibicao: z.number().optional().nullable(),
  percSobreReexibicaoParcial: z.number().optional().nullable(),
  percCalculado: z.number().optional().nullable(),
  mediaUltimas12: z.number().optional().nullable(),
  valorRetribuicaoMensal: z.number().optional().nullable(),
  totalPagoAplicacao: z.number().optional().nullable(),
  totalPagoAplicacaoElenco: z.number().optional().nullable(),
  totalPagarReexibicao: z.number().optional().nullable(),
  totalPagarVenda: z.number().optional().nullable(),
  valorPagarReexibicaoDirCriacao: z.number().optional().nullable(),
  valorPagarReexibicaoElenco: z.number().optional().nullable(),
  valorPagarVendaDirCriacao: z.number().optional().nullable(),
  valorPagarVendaElenco: z.number().optional().nullable(),
  valorPago: z.number().optional().nullable(),
  valorAtualizadoReexibicao: z.number().optional().nullable(),
  valorAtualizadoReexibicaoMesCorrente: z.number().optional().nullable(),
  valorAtualizadoVenda: z.number().optional().nullable(),
  valorVariacaoReexibicao: z.number().optional().nullable(),
  valorVariacaoVenda: z.number().optional().nullable(),
  variacao: z.number().optional().nullable(),
  dcBruto: z.number().optional().nullable(),
  dcAbertoAte: z.string().optional().nullable(),
  dcAberto: z.number().optional().nullable(),
  dcPagos: z.number().optional().nullable(),
  customFields: z
    .record(z.union([z.string(), z.number(), z.boolean(), z.null()]))
    .optional()
    .nullable(),
});

const auditSchema = z.object({
  id: z.string(),
  produtoId: z.string(),
  origem: z.enum(["VENDA", "REEXIBICAO", "IMPORTACAO"]),
  quantidade: z.number().int(),
  detalhes: z.string().optional().nullable(),
  criadoEm: z.string(),
  usuario: z.string().optional().nullable(),
  usuarioNome: z.string().optional().nullable(),
  tipo: z.enum(["GERACAO", "IMPORTACAO", "COMPLEMENTO", "ATUALIZACAO"]).optional().nullable(),
  arquivoNome: z.string().optional().nullable(),
  erros: z.number().int().optional().nullable(),
  avisos: z.number().int().optional().nullable(),
});

// ─── Helpers ─────────────────────────────────────────────────────────────────

function mapConexo(row: typeof conexosTable.$inferSelect): Conexo {
  return {
    id: row.id,
    produtoId: row.produtoId,
    contratoId: row.contratoId ?? "",
    elencoItemId: row.elencoItemId ?? "",
    pessoaId: row.pessoaId ?? "",
    funcaoId: row.funcaoId ?? "",
    papel: row.papel ?? "",
    origem: row.origem as OrigemConexo,
    licenciamentoId: row.licenciamentoId ?? undefined,
    reexibicaoId: row.reexibicaoId ?? undefined,
    criadoEm: row.criadoEm instanceof Date ? row.criadoEm.toISOString() : String(row.criadoEm),
    bloqueado: row.bloqueado ?? undefined,
    complementoDeId: row.complementoDeId ?? undefined,
    motivoComplemento: row.motivoComplemento ?? undefined,
    dataInicioGravacao: row.dataInicioGravacao ?? undefined,
    orcamentoId: row.orcamentoId ?? undefined,
    origemDespesaId: row.origemDespesaId ?? undefined,
    tipoSolicitacaoId: row.tipoSolicitacaoId ?? undefined,
    situacaoPagamentoId: row.situacaoPagamentoId ?? undefined,
    indiceReajusteId: row.indiceReajusteId ?? undefined,
    empresaContratadaId: row.empresaContratadaId ?? undefined,
    cnpjCpf: row.cnpjCpf ?? undefined,
    numeroAP: row.numeroAP ?? undefined,
    dataSolicitacao: row.dataSolicitacao ?? undefined,
    dataBaseAtualizacao: row.dataBaseAtualizacao ?? undefined,
    observacoes: row.observacoes ?? undefined,
    formaParticipacao: row.formaParticipacao ?? undefined,
    ordem: row.ordem ?? undefined,
    baseCalculoTipo: (row.baseCalculoTipo as BaseCalculoTipo) ?? undefined,
    baseCalculo: row.baseCalculo ?? undefined,
    mediaCriacaoDirecao: row.mediaCriacaoDirecao ?? undefined,
    percSobreVenda: row.percSobreVenda ?? undefined,
    percSobreReexibicao: row.percSobreReexibicao ?? undefined,
    percSobreReexibicaoParcial: row.percSobreReexibicaoParcial ?? undefined,
    percCalculado: row.percCalculado ?? undefined,
    mediaUltimas12: row.mediaUltimas12 ?? undefined,
    valorRetribuicaoMensal: row.valorRetribuicaoMensal ?? undefined,
    totalPagoAplicacao: row.totalPagoAplicacao ?? undefined,
    totalPagoAplicacaoElenco: row.totalPagoAplicacaoElenco ?? undefined,
    totalPagarReexibicao: row.totalPagarReexibicao ?? undefined,
    totalPagarVenda: row.totalPagarVenda ?? undefined,
    valorPagarReexibicaoDirCriacao: row.valorPagarReexibicaoDirCriacao ?? undefined,
    valorPagarReexibicaoElenco: row.valorPagarReexibicaoElenco ?? undefined,
    valorPagarVendaDirCriacao: row.valorPagarVendaDirCriacao ?? undefined,
    valorPagarVendaElenco: row.valorPagarVendaElenco ?? undefined,
    valorPago: row.valorPago ?? undefined,
    valorAtualizadoReexibicao: row.valorAtualizadoReexibicao ?? undefined,
    valorAtualizadoReexibicaoMesCorrente: row.valorAtualizadoReexibicaoMesCorrente ?? undefined,
    valorAtualizadoVenda: row.valorAtualizadoVenda ?? undefined,
    valorVariacaoReexibicao: row.valorVariacaoReexibicao ?? undefined,
    valorVariacaoVenda: row.valorVariacaoVenda ?? undefined,
    variacao: row.variacao ?? undefined,
    dcBruto: row.dcBruto ?? undefined,
    dcAbertoAte: row.dcAbertoAte ?? undefined,
    dcAberto: row.dcAberto ?? undefined,
    dcPagos: row.dcPagos ?? undefined,
    customFields:
      (row.customFields as Record<string, string | number | boolean | null>) ?? undefined,
  };
}

function mapAudit(row: typeof auditTable.$inferSelect): ConexoAudit {
  return {
    id: row.id,
    produtoId: row.produtoId,
    origem: row.origem as OrigemConexo,
    quantidade: row.quantidade,
    detalhes: row.detalhes ?? undefined,
    criadoEm: row.criadoEm instanceof Date ? row.criadoEm.toISOString() : String(row.criadoEm),
    usuario: row.usuario ?? undefined,
    usuarioNome: row.usuarioNome ?? undefined,
    tipo: (row.tipo as ConexoAudit["tipo"]) ?? undefined,
    arquivoNome: row.arquivoNome ?? undefined,
    erros: row.erros ?? undefined,
    avisos: row.avisos ?? undefined,
  };
}

function conexoToRow(c: z.infer<typeof conexoSchema>) {
  return {
    id: c.id,
    produtoId: c.produtoId,
    contratoId: c.contratoId || null,
    elencoItemId: c.elencoItemId || null,
    pessoaId: c.pessoaId || null,
    funcaoId: c.funcaoId || null,
    papel: c.papel || null,
    origem: c.origem,
    licenciamentoId: c.licenciamentoId ?? null,
    reexibicaoId: c.reexibicaoId ?? null,
    criadoEm: new Date(c.criadoEm),
    bloqueado: c.bloqueado ?? null,
    complementoDeId: c.complementoDeId ?? null,
    motivoComplemento: c.motivoComplemento ?? null,
    dataInicioGravacao: c.dataInicioGravacao ?? null,
    orcamentoId: c.orcamentoId ?? null,
    origemDespesaId: c.origemDespesaId ?? null,
    tipoSolicitacaoId: c.tipoSolicitacaoId ?? null,
    situacaoPagamentoId: c.situacaoPagamentoId ?? null,
    indiceReajusteId: c.indiceReajusteId ?? null,
    empresaContratadaId: c.empresaContratadaId ?? null,
    cnpjCpf: c.cnpjCpf ?? null,
    numeroAP: c.numeroAP ?? null,
    dataSolicitacao: c.dataSolicitacao ?? null,
    dataBaseAtualizacao: c.dataBaseAtualizacao ?? null,
    observacoes: c.observacoes ?? null,
    formaParticipacao: c.formaParticipacao ?? null,
    ordem: c.ordem ?? null,
    baseCalculoTipo: c.baseCalculoTipo ?? null,
    baseCalculo: c.baseCalculo ?? null,
    mediaCriacaoDirecao: c.mediaCriacaoDirecao ?? null,
    percSobreVenda: c.percSobreVenda ?? null,
    percSobreReexibicao: c.percSobreReexibicao ?? null,
    percSobreReexibicaoParcial: c.percSobreReexibicaoParcial ?? null,
    percCalculado: c.percCalculado ?? null,
    mediaUltimas12: c.mediaUltimas12 ?? null,
    valorRetribuicaoMensal: c.valorRetribuicaoMensal ?? null,
    totalPagoAplicacao: c.totalPagoAplicacao ?? null,
    totalPagoAplicacaoElenco: c.totalPagoAplicacaoElenco ?? null,
    totalPagarReexibicao: c.totalPagarReexibicao ?? null,
    totalPagarVenda: c.totalPagarVenda ?? null,
    valorPagarReexibicaoDirCriacao: c.valorPagarReexibicaoDirCriacao ?? null,
    valorPagarReexibicaoElenco: c.valorPagarReexibicaoElenco ?? null,
    valorPagarVendaDirCriacao: c.valorPagarVendaDirCriacao ?? null,
    valorPagarVendaElenco: c.valorPagarVendaElenco ?? null,
    valorPago: c.valorPago ?? null,
    valorAtualizadoReexibicao: c.valorAtualizadoReexibicao ?? null,
    valorAtualizadoReexibicaoMesCorrente: c.valorAtualizadoReexibicaoMesCorrente ?? null,
    valorAtualizadoVenda: c.valorAtualizadoVenda ?? null,
    valorVariacaoReexibicao: c.valorVariacaoReexibicao ?? null,
    valorVariacaoVenda: c.valorVariacaoVenda ?? null,
    variacao: c.variacao ?? null,
    dcBruto: c.dcBruto ?? null,
    dcAbertoAte: c.dcAbertoAte ?? null,
    dcAberto: c.dcAberto ?? null,
    dcPagos: c.dcPagos ?? null,
    customFields: c.customFields ?? null,
  };
}

// Colunas que podem ser atualizadas no upsert (exclui id e criadoEm)
const CONEXO_UPDATE_SET = {
  produtoId: sql`excluded.produto_id`,
  contratoId: sql`excluded.contrato_id`,
  elencoItemId: sql`excluded.elenco_item_id`,
  pessoaId: sql`excluded.pessoa_id`,
  funcaoId: sql`excluded.funcao_id`,
  papel: sql`excluded.papel`,
  origem: sql`excluded.origem`,
  licenciamentoId: sql`excluded.licenciamento_id`,
  reexibicaoId: sql`excluded.reexibicao_id`,
  bloqueado: sql`excluded.bloqueado`,
  complementoDeId: sql`excluded.complemento_de_id`,
  motivoComplemento: sql`excluded.motivo_complemento`,
  dataInicioGravacao: sql`excluded.data_inicio_gravacao`,
  orcamentoId: sql`excluded.orcamento_id`,
  origemDespesaId: sql`excluded.origem_despesa_id`,
  tipoSolicitacaoId: sql`excluded.tipo_solicitacao_id`,
  situacaoPagamentoId: sql`excluded.situacao_pagamento_id`,
  indiceReajusteId: sql`excluded.indice_reajuste_id`,
  empresaContratadaId: sql`excluded.empresa_contratada_id`,
  cnpjCpf: sql`excluded.cnpj_cpf`,
  numeroAP: sql`excluded.numero_ap`,
  dataSolicitacao: sql`excluded.data_solicitacao`,
  dataBaseAtualizacao: sql`excluded.data_base_atualizacao`,
  observacoes: sql`excluded.observacoes`,
  formaParticipacao: sql`excluded.forma_participacao`,
  ordem: sql`excluded.ordem`,
  baseCalculoTipo: sql`excluded.base_calculo_tipo`,
  baseCalculo: sql`excluded.base_calculo`,
  mediaCriacaoDirecao: sql`excluded.media_criacao_direcao`,
  percSobreVenda: sql`excluded.perc_sobre_venda`,
  percSobreReexibicao: sql`excluded.perc_sobre_reexibicao`,
  percSobreReexibicaoParcial: sql`excluded.perc_sobre_reexibicao_parcial`,
  percCalculado: sql`excluded.perc_calculado`,
  mediaUltimas12: sql`excluded.media_ultimas_12`,
  valorRetribuicaoMensal: sql`excluded.valor_retribuicao_mensal`,
  totalPagoAplicacao: sql`excluded.total_pago_aplicacao`,
  totalPagoAplicacaoElenco: sql`excluded.total_pago_aplicacao_elenco`,
  totalPagarReexibicao: sql`excluded.total_pagar_reexibicao`,
  totalPagarVenda: sql`excluded.total_pagar_venda`,
  valorPagarReexibicaoDirCriacao: sql`excluded.valor_pagar_reexibicao_dir_criacao`,
  valorPagarReexibicaoElenco: sql`excluded.valor_pagar_reexibicao_elenco`,
  valorPagarVendaDirCriacao: sql`excluded.valor_pagar_venda_dir_criacao`,
  valorPagarVendaElenco: sql`excluded.valor_pagar_venda_elenco`,
  valorPago: sql`excluded.valor_pago`,
  valorAtualizadoReexibicao: sql`excluded.valor_atualizado_reexibicao`,
  valorAtualizadoReexibicaoMesCorrente: sql`excluded.valor_atualizado_reexibicao_mes_corrente`,
  valorAtualizadoVenda: sql`excluded.valor_atualizado_venda`,
  valorVariacaoReexibicao: sql`excluded.valor_variacao_reexibicao`,
  valorVariacaoVenda: sql`excluded.valor_variacao_venda`,
  variacao: sql`excluded.variacao`,
  dcBruto: sql`excluded.dc_bruto`,
  dcAbertoAte: sql`excluded.dc_aberto_ate`,
  dcAberto: sql`excluded.dc_aberto`,
  dcPagos: sql`excluded.dc_pagos`,
  customFields: sql`excluded.custom_fields`,
};

function chunks<T>(arr: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < arr.length; i += size) result.push(arr.slice(i, i + size));
  return result;
}

// ─── Server functions ─────────────────────────────────────────────────────────

export const listConexos = createServerFn({ method: "GET" }).handler(async () => {
  // Ordena por ID numérico (os IDs são inteiros sequenciais em texto): ordena
  // por comprimento e depois pelo valor, evitando ordem lexicográfica (1,10,2…).
  const rows = await db
    .select()
    .from(conexosTable)
    .orderBy(sql`length(${conexosTable.id}), ${conexosTable.id}`);
  return rows.map(mapConexo);
});

// ─── Grade server-side (paginação/filtro/ordenação/totais/export) ──────────────

// JOIN que reproduz buildRow (derive.ts). Aliases fixos batem com columns-sql.ts.
const CONEXO_FROM = sql.raw(`
  from conexos c
  join produtos p on p.id = c.produto_id
  left join tipos_obra tob on tob.id = p.tipo_obra_id
  left join contratos csa on csa.id = c.contrato_id
  left join pessoas pe on pe.id = c.pessoa_id
  left join funcoes fn on fn.id = c.funcao_id
  left join reexibicoes rx on rx.id = c.reexibicao_id
  left join licenciamentos lic on lic.id = c.licenciamento_id
  left join contratos cv on cv.id = lic.contrato_id
  left join orcamento ocl on ocl.id = lic.orcamento_id
  left join orcamento ocr on ocr.id = rx.orcamento_id
  left join situacoes_pagamento sp on sp.id = c.situacao_pagamento_id
  left join tipos_solicitacao ts on ts.id = c.tipo_solicitacao_id
  left join origem_despesa od on od.id = c.origem_despesa_id
  left join moedas msa on msa.id = csa.moeda_id
  left join paises psa on psa.id = csa.pais_origem_id
  left join indices_reajuste isa on isa.id = csa.indice_reajuste_id
  left join moedas mcv on mcv.id = cv.moeda_id
  left join paises pcv on pcv.id = cv.pais_origem_id
  left join indices_reajuste icv on icv.id = cv.indice_reajuste_id
`);

// Linhas ENXUTAS: em vez do conexo inteiro (~57 campos) no _raw, trazemos só o
// necessário para a grade — campos exibidos + ids para roteamento de edição +
// customFields (colunas do usuário). Os campos completos (financeiros etc.) são
// buscados sob demanda (getConexoById) só quando se edita/estorna/rateia/duplica.
// Isso reduz payload e memória do navegador no "Todos" com centenas de milhares.
const LEAN_RAW: Record<string, string> = {
  _produtoId: "produto_id",
  _contratoId: "contrato_id",
  _pessoaId: "pessoa_id",
  _funcaoId: "funcao_id",
  _elencoItemId: "elenco_item_id",
  _licenciamentoId: "licenciamento_id",
  _reexibicaoId: "reexibicao_id",
  _origem: "origem",
  _customFields: "custom_fields",
};
const SELECT_LIST = sql.join(
  [
    ...Object.entries(LEAN_RAW).map(
      ([alias, col]) => sql`${sql.raw(`c.${col}`)} as ${sql.raw(`"${alias}"`)}`,
    ),
    ...Object.entries(CONEXO_COLUMNS).map(
      ([colId, meta]) => sql`${sql.raw(meta.expr)} as ${sql.raw(`"${colId}"`)}`,
    ),
    sql`${sql.raw(BLOQUEADO_EXPR)} as "_bloqueado"`,
  ],
  sql`, `,
);

const ORIGEM_LABEL = (o: OrigemConexo) =>
  o === "VENDA" ? "Venda" : o === "REEXIBICAO" ? "Reexibição" : "Importação";

function mapPageRow(row: Record<string, unknown>): ConexoRow {
  const origem = row._origem as OrigemConexo;
  // _raw enxuto: ids + customFields. Suficiente para roteamento de edição e
  // exibição de colunas customizadas; o restante vem via getConexoById.
  const raw = {
    id: row.id as string,
    produtoId: (row._produtoId as string | null) ?? "",
    contratoId: (row._contratoId as string | null) ?? "",
    elencoItemId: (row._elencoItemId as string | null) ?? "",
    pessoaId: (row._pessoaId as string | null) ?? "",
    funcaoId: (row._funcaoId as string | null) ?? "",
    papel: (row.papel as string | null) ?? "",
    origem,
    licenciamentoId: (row._licenciamentoId as string | null) ?? undefined,
    reexibicaoId: (row._reexibicaoId as string | null) ?? undefined,
    criadoEm: "",
    customFields: (row._customFields as Record<string, unknown> | null) ?? {},
  } as unknown as Conexo;
  const out: Record<string, unknown> = {
    origem,
    origemLabel: ORIGEM_LABEL(origem),
    origemUnificada: "",
    bloqueado: row._bloqueado === true,
    _raw: raw,
  };
  for (const [colId, meta] of Object.entries(CONEXO_COLUMNS)) {
    const v = row[colId];
    const numericOrDate =
      meta.type === "number" ||
      meta.type === "money" ||
      meta.type === "percent" ||
      meta.type === "date";
    out[colId] = v ?? (numericOrDate ? null : "");
  }
  return out as unknown as ConexoRow;
}

/** Constrói a expressão SQL de uma coluna (nativa ou custom) já no formato do tipo. */
function colExprFor(
  colId: string,
  customColTypes?: Record<string, ColType>,
): { sql: SQL; type: ColType } | null {
  const r = resolveColMeta(colId, customColTypes?.[colId]);
  if (!r) return null;
  if (r.kind === "native") return { sql: sql.raw(r.meta.expr), type: r.meta.type };
  const numeric = r.type === "number" || r.type === "money" || r.type === "percent";
  const expr = numeric
    ? sql`(case when (c.custom_fields ->> ${r.name}) ~ '^-?[0-9]+(\.[0-9]+)?$' then (c.custom_fields ->> ${r.name})::numeric end)`
    : sql`(c.custom_fields ->> ${r.name})`;
  return { sql: expr, type: r.type };
}

const SEARCH_COLS = [
  "produto",
  "participante",
  "numeroContrato",
  "papel",
  "funcao",
  "tipoObra",
  "origemDespesa",
  "id",
];

function buildWhere(
  search: string,
  filters: Record<string, FilterValue>,
  customColTypes?: Record<string, ColType>,
): SQL | undefined {
  const conds: SQL[] = [];
  const q = (search ?? "").trim();
  if (q) {
    const pat = `%${escapeLike(q.toLowerCase())}%`;
    const parts = SEARCH_COLS.map(
      (id) => sql`lower(coalesce(${sql.raw(CONEXO_COLUMNS[id].expr)}, '')) like ${pat}`,
    );
    const search = or(...parts);
    if (search) conds.push(search);
  }
  for (const [colId, fv] of Object.entries(filters ?? {})) {
    if (!fv) continue;
    const ce = colExprFor(colId, customColTypes);
    if (!ce) continue;
    const cond = buildColumnFilter(ce.sql, ce.type, fv);
    if (cond) conds.push(cond);
  }
  return conds.length ? and(...conds) : undefined;
}

function buildOrder(
  sort: { id: string; dir: "asc" | "desc" } | null,
  customColTypes?: Record<string, ColType>,
): SQL {
  if (sort?.id) {
    const r = resolveColMeta(sort.id, customColTypes?.[sort.id]);
    if (r) {
      const dir = sql.raw(sort.dir === "desc" ? "desc" : "asc");
      if (r.kind === "native") {
        return sql`order by ${sql.raw(r.meta.sortExpr ?? r.meta.expr)} ${dir} nulls last`;
      }
      const ce = colExprFor(sort.id, customColTypes)!;
      return sql`order by ${ce.sql} ${dir} nulls last`;
    }
  }
  return sql.raw("order by length(c.id), c.id");
}

const filterExprSchema = z.union([
  z.object({ kind: z.literal("text"), op: z.string(), value: z.string() }),
  z.object({ kind: z.literal("number"), op: z.string(), a: z.string(), b: z.string() }),
  z.object({ kind: z.literal("date"), op: z.string(), a: z.string(), b: z.string() }),
  z.object({ kind: z.literal("enum"), selected: z.array(z.string()) }),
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
  filters: z.record(filterValueSchema).default({}),
  customColTypes: z.record(z.string()).default({}),
};

export const listConexosPage = createServerFn({ method: "POST" })
  .validator(
    z.object({
      page: z.number().int().min(0),
      pageSize: z.number().int().min(1).max(1_000_000),
      totalizerCols: z.array(z.string()).default([]),
      // Total + somas só na 1ª requisição do "Todos" (chunks seguintes reusam).
      withMeta: z.boolean().default(true),
      ...queryBaseSchema,
    }),
  )
  .handler(async ({ data }) => {
    const types = data.customColTypes as Record<string, ColType>;
    const filters = data.filters as Record<string, FilterValue>;
    const where = buildWhere(data.search, filters, types);
    const whereFrag = where ? sql` where ${where}` : sql``;
    const orderFrag = buildOrder(data.sort, types);
    const offset = data.page * data.pageSize;

    const rowsRes = await db.execute(
      sql`select ${SELECT_LIST} ${CONEXO_FROM}${whereFrag} ${orderFrag} limit ${data.pageSize} offset ${offset}`,
    );

    let total = 0;
    const totals: Record<string, number> = {};
    if (data.withMeta) {
      const totalRes = await db.execute(sql`select count(*)::int as n ${CONEXO_FROM}${whereFrag}`);
      total = Number((totalRes.rows[0] as Record<string, unknown>).n);

      const totCols = data.totalizerCols.filter((id) => {
        const ce = colExprFor(id, types);
        return ce && (ce.type === "money" || ce.type === "number" || ce.type === "percent");
      });
      if (totCols.length) {
        const sums = totCols.map(
          (id) => sql`coalesce(sum(${colExprFor(id, types)!.sql}), 0) as ${sql.raw(`"${id}"`)}`,
        );
        const sumRes = await db.execute(
          sql`select ${sql.join(sums, sql`, `)} ${CONEXO_FROM}${whereFrag}`,
        );
        const srow = sumRes.rows[0] as Record<string, unknown>;
        for (const id of totCols) totals[id] = Number(srow[id] ?? 0);
      }
    }

    return {
      rows: (rowsRes.rows as Record<string, unknown>[]).map(mapPageRow),
      total,
      totals,
    };
  });

export const exportConexosRows = createServerFn({ method: "POST" })
  .validator(z.object(queryBaseSchema))
  .handler(async ({ data }) => {
    const types = data.customColTypes as Record<string, ColType>;
    const filters = data.filters as Record<string, FilterValue>;
    const where = buildWhere(data.search, filters, types);
    const whereFrag = where ? sql` where ${where}` : sql``;
    const orderFrag = buildOrder(data.sort, types);
    const res = await db.execute(
      sql`select ${SELECT_LIST} ${CONEXO_FROM}${whereFrag} ${orderFrag}`,
    );
    return (res.rows as Record<string, unknown>[]).map(mapPageRow);
  });

// Reserva ids sequenciais via SEQUENCE conexos_id_seq (substitui o nextConexoId
// baseado no array em memória — que não existe mais no modo server-side).
export const reserveConexoIds = createServerFn({ method: "POST" })
  .validator(z.object({ count: z.number().int().min(1).max(1_000_000) }))
  .handler(async ({ data }) => {
    const res = await db.execute(
      sql`select nextval('conexos_id_seq') as id from generate_series(1, ${data.count})`,
    );
    return (res.rows as Record<string, unknown>[]).map((r) => String(r.id));
  });

export const getConexoById = createServerFn({ method: "GET" })
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data }) => {
    const [row] = await db.select().from(conexosTable).where(eq(conexosTable.id, data.id));
    return row ? mapConexo(row) : null;
  });

export const fetchConexosByProduto = createServerFn({ method: "GET" })
  .validator(z.object({ produtoId: z.string() }))
  .handler(async ({ data }) => {
    const rows = await db
      .select()
      .from(conexosTable)
      .where(eq(conexosTable.produtoId, data.produtoId));
    return rows.map(mapConexo);
  });

/**
 * Atualização PARCIAL de um conexo (só os campos informados). Usado pela edição
 * inline de campos do conexo (papel/função/origem) — não precisa do conexo
 * completo (linhas enxutas). `undefined` é ignorado; `null` limpa o campo.
 */
export const updateConexoFields = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string(), patch: conexoSchema.partial() }))
  .handler(async ({ data }) => {
    const set: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(data.patch)) {
      if (k !== "id" && v !== undefined) set[k] = v;
    }
    if (Object.keys(set).length) {
      await db
        .update(conexosTable)
        .set(set as Partial<typeof conexosTable.$inferInsert>)
        .where(eq(conexosTable.id, data.id));
    }
  });

/** Há outro conexo (≠ excludingId) usando este elenco_item? (poda de elenco no delete) */
export const isElencoItemStillUsed = createServerFn({ method: "GET" })
  .validator(z.object({ elencoItemId: z.string(), excludingId: z.string().optional() }))
  .handler(async ({ data }) => {
    const conds = [eq(conexosTable.elencoItemId, data.elencoItemId)];
    if (data.excludingId) conds.push(sql`${conexosTable.id} <> ${data.excludingId}`);
    const [row] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(conexosTable)
      .where(and(...conds));
    return (row?.n ?? 0) > 0;
  });

export const listConexosAudit = createServerFn({ method: "GET" })
  .validator(z.object({ limit: z.number().int().positive().max(5000).optional() }))
  .handler(async ({ data }) => {
    // Mais recentes primeiro, limitado (auditoria cresce sem limite). O
    // histórico além do limite fica para a paginação server-side (Entrega 2).
    const rows = await db
      .select()
      .from(auditTable)
      .orderBy(desc(auditTable.criadoEm))
      .limit(data.limit ?? 1000);
    return rows.map(mapAudit);
  });

export const upsertConexo = createServerFn({ method: "POST" })
  .validator(conexoSchema)
  .handler(async ({ data }) => {
    const row = conexoToRow(data);
    await db.insert(conexosTable).values(row).onConflictDoUpdate({
      target: conexosTable.id,
      set: CONEXO_UPDATE_SET,
    });
  });

export const upsertConexosBatch = createServerFn({ method: "POST" })
  .validator(z.array(conexoSchema))
  .handler(async ({ data }) => {
    if (data.length === 0) return;
    const rows = data.map(conexoToRow);
    // ~57 colunas → 1000 linhas/insert ≈ 57k params (< 65.535 do Postgres).
    for (const chunk of chunks(rows, 1000)) {
      await db.insert(conexosTable).values(chunk).onConflictDoUpdate({
        target: conexosTable.id,
        set: CONEXO_UPDATE_SET,
      });
    }
  });

export const deleteConexoById = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data }) => {
    await db.delete(conexosTable).where(eq(conexosTable.id, data.id));
  });

/** Inserção em massa de registros de auditoria (importação). */
export const bulkInsertAudit = createServerFn({ method: "POST" })
  .validator(z.array(auditSchema))
  .handler(async ({ data }) => {
    if (data.length === 0) return;
    const rows = data.map((a) => ({
      id: a.id,
      produtoId: a.produtoId,
      origem: a.origem,
      quantidade: a.quantidade,
      detalhes: a.detalhes ?? null,
      criadoEm: new Date(a.criadoEm),
      usuario: a.usuario ?? null,
      usuarioNome: a.usuarioNome ?? null,
      tipo: a.tipo ?? null,
      arquivoNome: a.arquivoNome ?? null,
      erros: a.erros ?? null,
      avisos: a.avisos ?? null,
    }));
    for (const chunk of chunks(rows, 4000)) {
      await db.insert(auditTable).values(chunk).onConflictDoNothing();
    }
  });

export const deleteConexosByIds = createServerFn({ method: "POST" })
  .validator(z.object({ ids: z.array(z.string()) }))
  .handler(async ({ data }) => {
    if (data.ids.length === 0) return;
    for (const chunk of chunks(data.ids, 500)) {
      await db.delete(conexosTable).where(inArray(conexosTable.id, chunk));
    }
  });

/**
 * Remove conexos de um produto por origem (e opcionalmente por reexibicaoId)
 * e insere os novos — tudo em uma única transação para garantir atomicidade.
 */
export const substituirConexos = createServerFn({ method: "POST" })
  .validator(
    z.object({
      produtoId: z.string(),
      origem: z.enum(["VENDA", "REEXIBICAO", "IMPORTACAO"]),
      reexibicaoId: z.string().optional().nullable(),
      novos: z.array(conexoSchema),
      auditEntry: auditSchema,
    }),
  )
  .handler(async ({ data }) => {
    await db.transaction(async (tx) => {
      const cond = data.reexibicaoId
        ? and(
            eq(conexosTable.produtoId, data.produtoId),
            eq(conexosTable.origem, data.origem),
            eq(conexosTable.reexibicaoId, data.reexibicaoId),
          )
        : and(eq(conexosTable.produtoId, data.produtoId), eq(conexosTable.origem, data.origem));

      await tx.delete(conexosTable).where(cond);

      if (data.novos.length > 0) {
        const rows = data.novos.map(conexoToRow);
        for (const chunk of chunks(rows, 200)) {
          await tx.insert(conexosTable).values(chunk);
        }
      }

      await tx.insert(auditTable).values({
        id: data.auditEntry.id,
        produtoId: data.auditEntry.produtoId,
        origem: data.auditEntry.origem,
        quantidade: data.auditEntry.quantidade,
        detalhes: data.auditEntry.detalhes ?? null,
        criadoEm: new Date(data.auditEntry.criadoEm),
        usuario: data.auditEntry.usuario ?? null,
        usuarioNome: data.auditEntry.usuarioNome ?? null,
        tipo: data.auditEntry.tipo ?? null,
        arquivoNome: data.auditEntry.arquivoNome ?? null,
        erros: data.auditEntry.erros ?? null,
        avisos: data.auditEntry.avisos ?? null,
      });
    });
  });

export const upsertConexoAudit = createServerFn({ method: "POST" })
  .validator(auditSchema)
  .handler(async ({ data }) => {
    await db
      .insert(auditTable)
      .values({
        id: data.id,
        produtoId: data.produtoId,
        origem: data.origem,
        quantidade: data.quantidade,
        detalhes: data.detalhes ?? null,
        criadoEm: new Date(data.criadoEm),
        usuario: data.usuario ?? null,
        usuarioNome: data.usuarioNome ?? null,
        tipo: data.tipo ?? null,
        arquivoNome: data.arquivoNome ?? null,
        erros: data.erros ?? null,
        avisos: data.avisos ?? null,
      })
      .onConflictDoNothing();
  });
