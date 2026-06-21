// Mapa único coluna→SQL para a grade de Conexos server-side.
//
// Espelha `buildRow` (derive.ts): cada coluna da grade corresponde a uma
// expressão SQL sobre o JOIN montado em `listConexosPage` (actions.ts).
// As expressões são CONSTANTES (apenas alias.coluna / SQL fixo) — portanto
// seguras para `sql.raw`. Todo operando de filtro vai por bind param.
//
// Aliases de tabela usados pela query (ver actions.ts):
//   c=conexos  p=produtos  tob=tipos_obra  csa=contratos(SA: c.contrato_id)
//   pe=pessoas  fn=funcoes  rx=reexibicoes(c.reexibicao_id)
//   lic=licenciamentos(c.licenciamento_id)  cv=contratos(venda: lic.contrato_id)
//   ocl=orcamento(lic.orcamento_id)  ocr=orcamento(rx.orcamento_id)
//   sp=situacoes_pagamento  od=origem_despesa

export type ColType = "text" | "number" | "money" | "percent" | "date" | "enum";

export interface ColMeta {
  /** Expressão SQL constante (sem entrada do usuário). */
  expr: string;
  type: ColType;
  sortable: boolean;
  filterable: boolean;
  /** Expressão de ordenação alternativa (ex.: id por valor numérico). */
  sortExpr?: string;
  totalizer?: boolean;
}

// Coluna "Origem" (origem_despesa) reproduzindo resolveOrigemDespesa:
// vínculo explícito → match parcial por termo → rótulo padrão.
const ORIGEM_DESPESA_EXPR = `COALESCE(
  od.nome,
  (SELECT o2.nome FROM origem_despesa o2
     WHERE lower(o2.nome) LIKE CASE c.origem
       WHEN 'VENDA' THEN '%venda%'
       WHEN 'REEXIBICAO' THEN '%reexib%'
       ELSE '%importa%' END
     ORDER BY length(o2.nome) LIMIT 1),
  CASE c.origem
    WHEN 'VENDA' THEN 'Venda'
    WHEN 'REEXIBICAO' THEN 'Reexibição'
    ELSE 'Importação' END
)`;

const T = (expr: string, totalizer = false): ColMeta => ({
  expr,
  type: "text",
  sortable: true,
  filterable: true,
  ...(totalizer ? { totalizer } : {}),
});
const NUM = (expr: string, totalizer = false): ColMeta => ({
  expr,
  type: "number",
  sortable: true,
  filterable: true,
  ...(totalizer ? { totalizer } : {}),
});
const MONEY = (expr: string, totalizer = false): ColMeta => ({
  expr,
  type: "money",
  sortable: true,
  filterable: true,
  ...(totalizer ? { totalizer } : {}),
});
const DATE = (expr: string): ColMeta => ({ expr, type: "date", sortable: true, filterable: true });
const ENUM = (expr: string): ColMeta => ({ expr, type: "enum", sortable: true, filterable: true });

export const CONEXO_COLUMNS: Record<string, ColMeta> = {
  id: {
    expr: "c.id",
    type: "text",
    sortable: true,
    filterable: true,
    // Ordena pelo valor numérico do id (são inteiros em texto). O cast é
    // guardado por regex para tolerar ids não numéricos (ficam por último).
    sortExpr: "(case when c.id ~ '^[0-9]+$' then c.id::bigint else null end)",
  },
  origemDespesa: T(ORIGEM_DESPESA_EXPR),

  // Produto
  tipoObra: ENUM("tob.nome"),
  produto: T("p.titulo"),
  numeroCapitulos: NUM("p.numero_capitulos"),
  totalPagoElenco: MONEY("p.total_pago_elenco", true),
  dataInicioGravacao: DATE("COALESCE(c.data_inicio_gravacao, p.data_inicio_gravacao)"),
  dataFimGravacao: DATE("p.data_fim_gravacao"),
  dataInicioExibicao: DATE("p.data_inicio_exibicao"),
  dataFimExibicao: DATE("p.data_fim_exibicao"),

  // Contrato SA
  numeroContrato: T("csa.numero_contrato"),
  numeroContratoSUse: T("csa.numero_contrato_suse"),

  // Pessoa / elenco
  participante: T("pe.nome"),
  funcao: ENUM("fn.nome"),
  papel: T("c.papel"),

  // Contrato de venda
  contratoVendaInstrumento: T("cv.instrumento_licenciamento"),
  contratoVendaNumeroSUse: T("cv.numero_contrato_suse_licenciamento"),

  // Licenciamento
  licenciamentoOrcamento: ENUM("ocl.nome"),
  licenciamentoOrdem: T("lic.ordem"),
  licenciamentoDataBase: DATE("lic.data_base"),
  licenciamentoObservacoes: T("lic.observacoes"),

  // Reexibição
  dataReexibicao: DATE("rx.data"),
  reexibicaoDataBase: DATE("rx.data_base"),
  reexibicaoOrcamento: ENUM("ocr.nome"),
  reexibicaoOrdem: T("rx.ordem"),
  capitulosReexibidos: NUM("rx.capitulos_reexibidos"),
  reexibicaoObservacoes: T("rx.observacoes"),
};

/** Coluna "bloqueado" (derivada) — usada como flag, não filtrável pelo usuário. */
export const BLOQUEADO_EXPR =
  "(COALESCE(c.bloqueado, false) OR COALESCE(lower(sp.nome) LIKE '%pago%', false))";

export type ResolvedCol =
  | { kind: "native"; meta: ColMeta }
  | { kind: "custom"; name: string; type: ColType }
  | null;

/**
 * Resolve um id de coluna da grade. Colunas customizadas têm id `cf:<tech>` e
 * são lidas de conexos.custom_fields (JSONB); o `tech` SEMPRE vai por bind param.
 */
export function resolveColMeta(colId: string, customType: ColType = "text"): ResolvedCol {
  if (colId.startsWith("cf:")) {
    return { kind: "custom", name: colId.slice(3), type: customType };
  }
  const meta = CONEXO_COLUMNS[colId];
  return meta ? { kind: "native", meta } : null;
}
