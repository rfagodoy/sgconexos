// Mapa único coluna→SQL (T-SQL / SQL Server) para a grade de Conexos server-side.
//
// Espelha `buildRow` (derive.ts): cada coluna da grade corresponde a uma
// expressão SQL sobre o JOIN montado em `listConexosPage` (actions.ts).
// As expressões são CONSTANTES (apenas alias.coluna / SQL fixo) — portanto
// seguras para interpolar no texto. Todo operando de filtro vai por bind param.
//
// Aliases de tabela usados pela query (ver actions.ts):
//   c=conexos  p=produtos  tob=tipos_obra  csa=contratos(SA: c.contrato_id)
//   pe=pessoas  fn=funcoes  rx=reexibicoes(c.reexibicao_id)
//   lic=licenciamentos(c.licenciamento_id)  cv=contratos(venda: lic.contrato_id)
//   ocl=orcamento(lic.orcamento_id)  ocr=orcamento(rx.orcamento_id)
//   sp=situacoes_pagamento  od=origem_despesa
//   msa/psa/isa=moeda/pais/indice do contrato SA (csa)
//   mcv/pcv/icv=moeda/pais/indice do contrato de venda (cv)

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
  (SELECT TOP 1 o2.nome FROM origem_despesa o2
     WHERE lower(o2.nome) LIKE CASE c.origem
       WHEN 'VENDA' THEN '%venda%'
       WHEN 'REEXIBICAO' THEN '%reexib%'
       ELSE '%importa%' END
     ORDER BY LEN(o2.nome)),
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
const PERCENT = (expr: string, totalizer = false): ColMeta => ({
  expr,
  type: "percent",
  sortable: true,
  filterable: true,
  ...(totalizer ? { totalizer } : {}),
});

// Rótulo do tipo de contrato (VENDA/SERVICOS_ARTISTICOS → texto exibido).
const TIPO_CONTRATO = (alias: string) =>
  `(case ${alias}.tipo_contrato when 'VENDA' then 'Venda' ` +
  `when 'SERVICOS_ARTISTICOS' then 'Serviços artísticos' else ${alias}.tipo_contrato end)`;

// Nome da pessoa de uma parte do contrato por papel (Contratante/Contratada/
// Interveniente). `alias` e `papel` são CONSTANTES no código — sem entrada do
// usuário —, portanto seguras para sql.raw. Reaproveita aliases internos
// (cp_/pe_) pois cada subquery tem escopo próprio.
const PARTE = (alias: string, papel: "CONTRATANTE" | "CONTRATADA" | "INTERVENIENTE") =>
  `(select top 1 pe_${alias}.nome from contrato_partes cp_${alias} ` +
  `join pessoas pe_${alias} on pe_${alias}.id = cp_${alias}.pessoa_id ` +
  `where cp_${alias}.contrato_id = ${alias}.id and cp_${alias}.papel = '${papel}' ` +
  `order by cp_${alias}.id)`;

// Parte unificada: contrato de Venda (cv) tem precedência; se ausente, cai no
// contrato de Serviços Artísticos (csa). Mesma regra do "cliente" em derive.ts.
const PARTE_UNIFICADA = (papel: "CONTRATANTE" | "CONTRATADA" | "INTERVENIENTE") =>
  `COALESCE(${PARTE("cv", papel)}, ${PARTE("csa", papel)})`;

// Rótulo do tipo de cadastro da pessoa (PF/PJ, BR/Estrangeira).
const TIPO_CADASTRO = (alias: string) =>
  `(case ${alias}.tipo_cadastro ` +
  `when 'PF_BRASILEIRA' then 'PF Brasileira' ` +
  `when 'PJ_BRASILEIRA' then 'PJ Brasileira' ` +
  `when 'PF_ESTRANGEIRA' then 'PF Estrangeira' ` +
  `when 'PJ_ESTRANGEIRA' then 'PJ Estrangeira' else ${alias}.tipo_cadastro end)`;

// Telefones são arrays JSON em NVARCHAR(MAX); converte para texto legível
// (remove colchetes/aspas; vírgula → ", "). Compatível com SQL Server 2016.
const TEL = (col: string) =>
  `replace(replace(replace(replace(${col}, '"', ''), '[', ''), ']', ''), ',', ', ')`;

// Conjunto de colunas do cadastro de uma pessoa (alias da tabela `pessoas`),
// com prefixo no id da coluna. Usado para participante (pe) e empresa contratada (ec).
function pessoaCols(alias: string, prefix: string): Record<string, ColMeta> {
  return {
    [`${prefix}TipoCadastro`]: ENUM(TIPO_CADASTRO(alias)),
    [`${prefix}Cnpj`]: T(`${alias}.cnpj`),
    [`${prefix}Cpf`]: T(`${alias}.cpf`),
    [`${prefix}NumeroIdentificacao`]: T(`${alias}.numero_identificacao`),
    [`${prefix}CodigoSap`]: T(`${alias}.codigo_sap`),
    [`${prefix}Email`]: T(`${alias}.email`),
    [`${prefix}DataNascimento`]: DATE(`${alias}.data_nascimento`),
    [`${prefix}Falecido`]: T(`${alias}.participante_falecido`),
    [`${prefix}TelefoneCelular`]: T(TEL(`${alias}.telefones_celular`)),
    [`${prefix}TelefoneFixo`]: T(TEL(`${alias}.telefones_fixo`)),
  };
}

export const CONEXO_COLUMNS: Record<string, ColMeta> = {
  id: {
    expr: "c.id",
    type: "text",
    sortable: true,
    filterable: true,
    // Ordena pelo valor numérico do id (são inteiros em texto). TRY_CAST
    // devolve NULL para ids não numéricos (ficam por último no order by).
    sortExpr: "TRY_CAST(c.id AS BIGINT)",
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
  // Partes do contrato — UNIFICADAS entre Venda e SA (Venda tem precedência).
  contratante: T(PARTE_UNIFICADA("CONTRATANTE")),
  contratada: T(PARTE_UNIFICADA("CONTRATADA")),
  interveniente: T(PARTE_UNIFICADA("INTERVENIENTE")),
  contratoSaTipo: ENUM(TIPO_CONTRATO("csa")),
  contratoSaInicioVigencia: DATE("csa.inicio_vigencia"),
  contratoSaTerminoVigencia: DATE("csa.termino_vigencia"),
  contratoSaDataAssinatura: DATE("csa.data_assinatura"),
  contratoSaMoeda: ENUM("msa.nome"),
  contratoSaIndice: ENUM("isa.nome"),
  contratoSaPais: ENUM("psa.nome"),
  contratoSaPercReexibicao: PERCENT("csa.percentual_sobre_reexibicao"),
  contratoSaPercReexibicaoParcial: PERCENT("csa.percentual_sobre_reexibicao_parcial"),
  contratoSaObservacoes: T("csa.observacoes"),

  // Pessoa / elenco (PARTICIPANTE = pessoas via c.pessoa_id, alias pe)
  participante: T("pe.nome"),
  ...pessoaCols("pe", "participante"),
  funcao: ENUM("fn.nome"),
  considerarFuncao: ENUM(
    `(case JSON_VALUE(fn.extra, '$.considerar') ` +
      `when 'ELENCO_ARTISTICO' then 'Elenco artístico' ` +
      `when 'DIRECAO_CRIACAO' then 'Direção/criação' ` +
      `when 'DIRECAO_CRIACAO_BASE_ELENCO' then 'Direção/criação – Base elenco' else '' end)`,
  ),
  papel: T("c.papel"),

  // Empresa contratada (pessoas via c.empresa_contratada_id, alias ec)
  empresaContratada: T("ec.nome"),
  ...pessoaCols("ec", "empresaContratada"),

  // Contrato de venda
  contratoVendaInstrumento: T("cv.instrumento_licenciamento"),
  contratoVendaNumeroSUse: T("cv.numero_contrato_suse_licenciamento"),
  contratoVendaTipo: ENUM(TIPO_CONTRATO("cv")),
  contratoVendaInicioVigencia: DATE("cv.inicio_vigencia"),
  contratoVendaTerminoVigencia: DATE("cv.termino_vigencia"),
  contratoVendaDataAssinatura: DATE("cv.data_assinatura"),
  contratoVendaMoeda: ENUM("mcv.nome"),
  contratoVendaIndice: ENUM("icv.nome"),
  contratoVendaPais: ENUM("pcv.nome"),
  contratoVendaVendaBruta: MONEY("cv.venda_bruta", true),
  contratoVendaTaxaConversao: NUM("cv.taxa_conversao"),
  contratoVendaDeducoes: MONEY("cv.deducoes", true),
  contratoVendaValorBruto: MONEY("cv.valor_bruto_contrato", true),
  contratoVendaValorLiquido: MONEY("cv.valor_liquido_repasse", true),
  contratoVendaPercVenda: PERCENT("cv.percentual_sobre_venda"),
  contratoVendaPercVendaParcial: PERCENT("cv.percentual_sobre_venda_parcial"),
  contratoVendaObservacoes: T("cv.observacoes"),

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

  // Conexo / manutenção (lookups do próprio conexo)
  situacao: ENUM("sp.nome"),
  tipoSolicitacao: ENUM("ts.nome"),

  // Conexo / financeiro (informado na manutenção)
  totalMediaAplicacaoPeriodo: MONEY("c.total_media_aplicacao_periodo", true),
};

/** Coluna "bloqueado" (derivada) — usada como flag, não filtrável pelo usuário.
 *  Bloqueio é APENAS o flag explícito do conexo; a situação de pagamento
 *  ("pago") não trava mais o registro. */
export const BLOQUEADO_EXPR = "CONVERT(bit, COALESCE(c.bloqueado, 0))";

export type ResolvedCol =
  | { kind: "native"; meta: ColMeta }
  | { kind: "custom"; name: string; type: ColType }
  | null;

/**
 * Resolve um id de coluna da grade. Colunas customizadas têm id `cf:<tech>` e
 * são lidas de conexos.custom_fields (JSON em NVARCHAR(MAX)) via JSON_VALUE; o
 * `tech` é validado por whitelist (ver colExprFor em actions.ts).
 */
export function resolveColMeta(colId: string, customType: ColType = "text"): ResolvedCol {
  if (colId.startsWith("cf:")) {
    return { kind: "custom", name: colId.slice(3), type: customType };
  }
  const meta = CONEXO_COLUMNS[colId];
  return meta ? { kind: "native", meta } : null;
}
