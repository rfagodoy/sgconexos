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

// ─── RF007: expressões calculadas (espelham calculados.ts) ───────────────────
// Compostas por substituição de string p/ preservar o contrato "1 coluna = 1
// expr standalone" (sort/filtro/totalizador) apesar das dependências. Qualquer
// mudança aqui deve casar com computeCalculados() — paridade checada por teste.
const NZ = (e: string) => `COALESCE(${e}, 0)`;
const PCT = (e: string) => `(${NZ(e)} / 100.0)`; // 15 → 0,15
const R2 = (e: string) => `ROUND(${e}, 2)`;
const UEQ = (e: string, lit: string) => `UPPER(${e}) = UPPER(N'${lit}')`;

// Nome efetivo da Origem da Despesa (enxuto; sem a subquery do display).
const OD_NOME = `COALESCE(od.nome, CASE c.origem WHEN 'VENDA' THEN N'Venda' WHEN 'REEXIBICAO' THEN N'Reexibição' ELSE N'Importação' END)`;
const IS_VENDA = UEQ(OD_NOME, "Venda");
const IS_PARCIAL = UEQ(OD_NOME, "Reexibição Parcial - Cláusula");
const IS_PAGO = UEQ("COALESCE(sp.nome, '')", "Pago");
const IS_ELENCO = `JSON_VALUE(fn.extra, '$.considerar') = 'ELENCO_ARTISTICO'`;
const IS_BASE_ELENCO = `JSON_VALUE(fn.extra, '$.considerar') = 'DIRECAO_CRIACAO_BASE_ELENCO'`;
const PSV = PCT("cv.percentual_sobre_venda");

// "Total Pago - Elenco": override do conexo, senão valor do produto.
const TPE = `COALESCE(c.total_pago_aplicacao_elenco, p.total_pago_elenco)`;

// Bases do repasse.
const RF_VALOR_BRUTO = R2(`(${NZ("cv.venda_bruta")} * ${NZ("cv.taxa_conversao")})`);
const RF_VALOR_LIQUIDO = R2(`(${RF_VALOR_BRUTO} - ${NZ("cv.deducoes")})`);
const PERC_CALC = `(CASE WHEN ${NZ(TPE)} = 0 THEN 0 ELSE ${NZ("c.total_media_aplicacao_periodo")} / ${NZ(TPE)} END)`;

// Venda.
const VENDA_ELENCO = R2(
  `CASE WHEN ${IS_ELENCO} THEN ${PSV} * ${PERC_CALC} * ${RF_VALOR_LIQUIDO} ELSE 0 END`,
);
const VENDA_DIR = R2(
  `CASE WHEN ${IS_BASE_ELENCO} THEN ${PSV} * ${PERC_CALC} * ${RF_VALOR_LIQUIDO} ` +
    `WHEN ${IS_ELENCO} THEN 0 ELSE ${PSV} * ${RF_VALOR_LIQUIDO} END`,
);

// Reexibição (zera quando origem = Venda).
const PSR = PCT("csa.percentual_sobre_reexibicao");
const PSRP = PCT("csa.percentual_sobre_reexibicao_parcial");
const REEX = R2(
  `CASE WHEN ${IS_VENDA} THEN 0 ELSE ${PSR} * ${NZ("c.total_media_aplicacao_periodo")} END`,
);
const REEX_MEDIA = R2(`CASE WHEN ${IS_VENDA} THEN 0 ELSE ${PSR} * ${NZ("c.media_ultimas_12")} END`);
const REEX_PARCIAL = R2(
  `CASE WHEN ${IS_PARCIAL} THEN ${PSRP} * ${NZ("c.valor_retribuicao_mensal")} ` +
    `ELSE (CASE WHEN ${NZ("p.numero_capitulos")} = 0 THEN 0 ELSE ` +
    `(${NZ("c.total_media_aplicacao_periodo")} / ${NZ("p.numero_capitulos")}) * ${NZ("rx.capitulos_reexibidos")} * ${PSRP} END) END`,
);

// Totais, variação, atualizados.
const TOTAL_REEX = R2(`${REEX_MEDIA} + ${REEX_PARCIAL} + ${REEX}`);
const TOTAL_VENDA = R2(`${VENDA_DIR} + ${VENDA_ELENCO}`);
// `variacao` é armazenada como FATOR/FRAÇÃO (0,20711189 = 20,71%), aplicado
// direto ao total — convenção do cliente. Espelha calculados.ts (valorVariacao*).
const VAR_REEX = R2(`${NZ("c.variacao")} * ${TOTAL_REEX}`);
const VAR_VENDA = R2(`${NZ("c.variacao")} * ${TOTAL_VENDA}`);
const ATU_REEX = R2(`${TOTAL_REEX} + ${VAR_REEX}`);
const ATU_VENDA = R2(`${TOTAL_VENDA} + ${VAR_VENDA}`);
const DC_ORIGINAL = R2(`${TOTAL_REEX} + ${TOTAL_VENDA}`);
const DC_ABERTO = `(CASE WHEN ${IS_PAGO} THEN 0 ELSE ${R2(`${TOTAL_REEX} + ${TOTAL_VENDA}`)} END)`;
const DC_PAGOS = `(CASE WHEN ${IS_PAGO} THEN ${R2(`${ATU_REEX} + ${ATU_VENDA}`)} ELSE 0 END)`;

// Origem Unificada (concatenação conforme RF007).
const OBRA = `COALESCE(NULLIF(p.titulo, ''), N'—')`;
const DATA_REEX_FMT = `ISNULL(FORMAT(TRY_CONVERT(date, rx.data), 'dd/MM/yyyy'), '')`;
const ORIGEM_UNIFICADA =
  `(CASE WHEN ${IS_VENDA} THEN ${OD_NOME} + N' de ' + ${OBRA} + N' para ' + ` +
  `COALESCE(NULLIF(${PARTE_UNIFICADA("CONTRATANTE")}, ''), N'—') + N', Ctr. ' + ` +
  `COALESCE(NULLIF(cv.instrumento_licenciamento, ''), N's/n') ` +
  `ELSE ${OD_NOME} + N' de ' + ${OBRA} + N' em ' + ${DATA_REEX_FMT} END)`;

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
  // Território de exibição (país do próprio conexo via c.territorio_exibicao_id).
  territorioExibicao: ENUM("ptr.nome"),
  // Data base de atualização (informada no conexo).
  dataBaseAtualizacao: DATE("c.data_base_atualizacao"),

  // Conexo / financeiro (informado na manutenção)
  totalMediaAplicacaoPeriodo: MONEY("c.total_media_aplicacao_periodo", true),
  aplicacaoInicio: MONEY("c.aplicacao_inicio", true),
  aplicacaoTermino: MONEY("c.aplicacao_termino", true),
  // Variação: armazenada como fração (0,20711189). Exibida como percentual
  // (× 100 → 20,71%). No cálculo usa a fração direta (VAR_REEX/VAR_VENDA).
  variacao: PERCENT("c.variacao * 100"),
  // Média das últimas 12 retribuições e retribuição mensal (informados).
  mediaUltimas12: MONEY("c.media_ultimas_12", true),
  valorRetribuicaoMensal: MONEY("c.valor_retribuicao_mensal", true),

  // ── RF007: colunas calculadas (read-only; espelham calculados.ts) ─────────
  origemUnificada: T(ORIGEM_UNIFICADA),
  tipoParticipacao: T(`(CASE WHEN ${IS_ELENCO} THEN N'Elenco' ELSE N'Direção' END)`),
  valorBrutoReais: MONEY(RF_VALOR_BRUTO, true),
  valorLiquidoRepasse: MONEY(RF_VALOR_LIQUIDO, true),
  percCalculado: NUM(PERC_CALC),
  valorPagarVendaElenco: MONEY(VENDA_ELENCO, true),
  valorPagarVendaDirCriacao: MONEY(VENDA_DIR, true),
  valorPagarReexibicao: MONEY(REEX, true),
  valorPagarReexibicaoMedia: MONEY(REEX_MEDIA, true),
  valorPagarReexibicaoParcial: MONEY(REEX_PARCIAL, true),
  totalPagarReexibicao: MONEY(TOTAL_REEX, true),
  totalPagarVenda: MONEY(TOTAL_VENDA, true),
  valorVariacaoReexibicao: MONEY(VAR_REEX, true),
  valorVariacaoVenda: MONEY(VAR_VENDA, true),
  valorAtualizadoReexibicao: MONEY(ATU_REEX, true),
  valorAtualizadoVenda: MONEY(ATU_VENDA, true),
  dcOriginal: MONEY(DC_ORIGINAL, true),
  dcEmAberto: MONEY(DC_ABERTO, true),
  dcPagos: MONEY(DC_PAGOS, true),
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
