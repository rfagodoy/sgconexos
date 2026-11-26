// Mapa único coluna→SQL (T-SQL / SQL Server) para a grade de Conexos server-side.
//
// Espelha `buildRow` (derive.ts): cada coluna da grade corresponde a uma
// expressão SQL sobre o JOIN montado em `listConexosPage` (actions.ts).
// As expressões são CONSTANTES (apenas alias.coluna / SQL fixo) — portanto
// seguras para interpolar no texto. Todo operando de filtro vai por bind param.
//
// Aliases de tabela usados pela query (ver actions.ts):
//   c=conexos  p=produtos  tob=tipos_obra  csa=contratos(SA: c.contrato_id)
//   pe=pessoas(participante)  fn=funcoes  rx=reexibicoes(c.reexibicao_id)
//   lic=licenciamentos(c.licenciamento_id)  cv=contratos(venda: lic.contrato_id)
//   oc=orcamento(c.orcamento_id)
//   sp=situacoes_pagamento  od=origem_despesa
//   msa/psa/isa=moeda/pais/indice do contrato SA (csa)
//   mcv/pcv=moeda/pais do contrato de venda (cv) — venda não tem índice

import { DIRETOR_BASE_ELENCO } from "./calculados";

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
  /**
   * Ids dos blocos APPLY dos quais a expressão depende (ver CONEXO_APPLIES).
   * O FROM é montado sob demanda: só entram os APPLYs realmente referenciados
   * pelas colunas selecionadas/filtradas/ordenadas.
   */
  needs?: readonly string[];
}

// Coluna "Origem" (origem_despesa) reproduzindo resolveOrigemDespesa:
// vínculo explícito → match parcial por termo → rótulo padrão.
const ORIGEM_DESPESA_EXPR = `COALESCE(
  od.nome,
  (SELECT TOP 1 o2.nome FROM origem_despesa o2
     WHERE lower(o2.nome) LIKE CASE c.origem
       WHEN 'VENDA' THEN '%venda%'
       ELSE '%reexib%' END
     ORDER BY LEN(o2.nome)),
  CASE c.origem
    WHEN 'VENDA' THEN 'Venda'
    ELSE 'Reexibição' END
)`;

const TEXTO = (expr: string, totalizer = false): ColMeta => ({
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
// Interveniente).
//
// ANTES cada uso era uma subquery correlacionada inline; como `contratante`,
// `contratada`, `interveniente` e `origemUnificada` referenciam as mesmas
// partes, a mesma busca era repetida até 9x por linha. AGORA cada par
// (contrato, papel) vira um OUTER APPLY emitido no FROM (ver CONEXO_APPLIES):
// resolvido UMA vez por linha e referenciado por alias. `alias` e `papel` são
// CONSTANTES no código — sem entrada do usuário.
type Papel = "CONTRATANTE" | "CONTRATADA" | "INTERVENIENTE";

/**
 * Campos do cadastro que o bloco da parte expõe ALÉM do nome.
 *
 * Só a CONTRATADA os emite (ver `PARTE_APPLIES`): é a única parte cujos
 * documentos aparecem na grade. Emiti-los nas seis partes seria pagar por
 * expressão que ninguém lê — e este arquivo já esbarrou no limite do
 * otimizador uma vez ("An expression services limit has been reached", quando
 * o arredondamento das etapas citava a expressão duas vezes e a duplicação
 * compunha pelos 7 níveis de CROSS APPLY).
 *
 * Não custam JOIN nem linha extra: a pessoa já está junta no bloco, é só
 * trazer mais colunas da MESMA linha.
 */
const CAMPOS_PESSOA_PARTE = [
  "tipo_cadastro",
  "cnpj",
  "cpf",
  "numero_identificacao",
  "codigo_sap",
  "email",
  "data_nascimento",
  "participante_falecido",
  "telefones_celular",
  "telefones_fixo",
] as const;

const PARTE_APPLY = (id: string, alias: string, papel: Papel, comCadastro = false) =>
  `outer apply (select top 1 pe_${id}.nome as nome` +
  (comCadastro
    ? CAMPOS_PESSOA_PARTE.map((campo) => `, pe_${id}.${campo} as ${campo}`).join("")
    : "") +
  ` from contrato_partes cp_${id} ` +
  `join pessoas pe_${id} on pe_${id}.id = cp_${id}.pessoa_id ` +
  `where cp_${id}.contrato_id = ${alias}.id and cp_${id}.papel = '${papel}' ` +
  `order by cp_${id}.id) ${id}`;

// Ids dos applies de parte, por papel: [venda (cv), serviços artísticos (csa)].
const PARTE_IDS: Record<Papel, [string, string]> = {
  CONTRATANTE: ["pv_ctt", "ps_ctt"],
  CONTRATADA: ["pv_cda", "ps_cda"],
  INTERVENIENTE: ["pv_itv", "ps_itv"],
};

const PARTE_APPLIES: Record<string, string> = {
  pv_ctt: PARTE_APPLY("pv_ctt", "cv", "CONTRATANTE"),
  ps_ctt: PARTE_APPLY("ps_ctt", "csa", "CONTRATANTE"),
  pv_cda: PARTE_APPLY("pv_cda", "cv", "CONTRATADA", true),
  ps_cda: PARTE_APPLY("ps_cda", "csa", "CONTRATADA", true),
  pv_itv: PARTE_APPLY("pv_itv", "cv", "INTERVENIENTE"),
  ps_itv: PARTE_APPLY("ps_itv", "csa", "INTERVENIENTE"),
  // Favorecido do rateio (1.4.13): a pessoa da própria linha, não do contrato.
  fav:
    `outer apply (select top 1 pe_fav.nome as nome` +
    CAMPOS_PESSOA_PARTE.map((campo) => `, pe_fav.${campo} as ${campo}`).join("") +
    ` from pessoas pe_fav where pe_fav.id = c.favorecido_pessoa_id) fav`,
};

/** Blocos APPLY de que uma parte depende. A contratada lê também o favorecido. */
const APPLIES_DA_PARTE = (papel: Papel): string[] =>
  papel === "CONTRATADA" ? [...PARTE_IDS.CONTRATADA, "fav"] : PARTE_IDS[papel];

/**
 * Campo de uma parte unificada: contrato de Venda (cv) tem precedência; se
 * ausente, cai no de Serviços Artísticos (csa). Mesma regra do "cliente" em
 * derive.ts.
 *
 * A escolha do LADO é feita uma vez, pelo nome, e vale para todos os campos —
 * um `COALESCE` campo a campo misturaria duas pessoas diferentes quando o
 * contrato de venda tem contratada sem CNPJ e o de SA tem outra com CNPJ.
 * Para o próprio nome, é idêntico ao COALESCE que havia aqui antes.
 */
const PARTE_CAMPO = (papel: Papel, campo: string) => {
  const [venda, sa] = PARTE_IDS[papel];
  const doContrato = `CASE WHEN ${venda}.nome IS NOT NULL THEN ${venda}.${campo} ELSE ${sa}.${campo} END`;
  // O favorecido do rateio (1.4.13) vem antes dos dois lados, pela mesma regra:
  // o lado é escolhido uma vez, pelo nome, e vale para todos os campos.
  return papel === "CONTRATADA"
    ? `(CASE WHEN fav.nome IS NOT NULL THEN fav.${campo} ELSE ${doContrato} END)`
    : `(${doContrato})`;
};

const PARTE_UNIFICADA = (papel: Papel) => PARTE_CAMPO(papel, "nome");

// Rótulo do tipo de cadastro da pessoa (PF/PJ, BR/Estrangeira). Recebe a
// EXPRESSÃO do campo, não o alias: nas partes do contrato o valor vem de um
// CASE que escolhe entre o contrato de venda e o de serviços artísticos.
const TIPO_CADASTRO = (expr: string) =>
  `(case ${expr} ` +
  `when 'PF_BRASILEIRA' then 'PF Brasileira' ` +
  `when 'PJ_BRASILEIRA' then 'PJ Brasileira' ` +
  `when 'PF_ESTRANGEIRA' then 'PF Estrangeira' ` +
  `when 'PJ_ESTRANGEIRA' then 'PJ Estrangeira' else ${expr} end)`;

// Telefones são arrays JSON em NVARCHAR(MAX); converte para texto legível
// (remove colchetes/aspas; vírgula → ", "). Compatível com SQL Server 2016.
const TEL = (col: string) =>
  `replace(replace(replace(replace(${col}, '"', ''), '[', ''), ']', ''), ',', ', ')`;

// Conjunto de colunas do cadastro de uma pessoa (alias da tabela `pessoas`),
// com prefixo no id da coluna. Usado para participante (pe) e empresa contratada (ec).
function pessoaCols(alias: string, prefix: string): Record<string, ColMeta> {
  return {
    [`${prefix}TipoCadastro`]: ENUM(TIPO_CADASTRO(`${alias}.tipo_cadastro`)),
    [`${prefix}Cnpj`]: TEXTO(`${alias}.cnpj`),
    [`${prefix}Cpf`]: TEXTO(`${alias}.cpf`),
    [`${prefix}NumeroIdentificacao`]: TEXTO(`${alias}.numero_identificacao`),
    [`${prefix}CodigoSap`]: TEXTO(`${alias}.codigo_sap`),
    [`${prefix}Email`]: TEXTO(`${alias}.email`),
    [`${prefix}DataNascimento`]: DATE(`${alias}.data_nascimento`),
    [`${prefix}Falecido`]: TEXTO(`${alias}.participante_falecido`),
    [`${prefix}TelefoneCelular`]: TEXTO(TEL(`${alias}.telefones_celular`)),
    [`${prefix}TelefoneFixo`]: TEXTO(TEL(`${alias}.telefones_fixo`)),
  };
}

/**
 * O mesmo conjunto de campos, porém lido da PARTE do contrato (via os blocos
 * APPLY) em vez de um alias de tabela. Todas declaram depender dos dois blocos
 * da parte, porque a escolha do lado é feita dentro da expressão.
 */
function partePessoaCols(papel: Papel, prefix: string): Record<string, ColMeta> {
  const campoDaParte = (campo: string) => PARTE_CAMPO(papel, campo);
  const dependeDaParte = (meta: ColMeta) => dep(meta, ...APPLIES_DA_PARTE(papel));
  return {
    [`${prefix}TipoCadastro`]: dependeDaParte(ENUM(TIPO_CADASTRO(campoDaParte("tipo_cadastro")))),
    [`${prefix}Cnpj`]: dependeDaParte(TEXTO(campoDaParte("cnpj"))),
    [`${prefix}Cpf`]: dependeDaParte(TEXTO(campoDaParte("cpf"))),
    [`${prefix}NumeroIdentificacao`]: dependeDaParte(TEXTO(campoDaParte("numero_identificacao"))),
    [`${prefix}CodigoSap`]: dependeDaParte(TEXTO(campoDaParte("codigo_sap"))),
    [`${prefix}Email`]: dependeDaParte(TEXTO(campoDaParte("email"))),
    [`${prefix}DataNascimento`]: dependeDaParte(DATE(campoDaParte("data_nascimento"))),
    [`${prefix}Falecido`]: dependeDaParte(TEXTO(campoDaParte("participante_falecido"))),
    [`${prefix}TelefoneCelular`]: dependeDaParte(TEXTO(TEL(campoDaParte("telefones_celular")))),
    [`${prefix}TelefoneFixo`]: dependeDaParte(TEXTO(TEL(campoDaParte("telefones_fixo")))),
  };
}

// ─── RF007: expressões calculadas (espelham calculados.ts) ───────────────────
//
// ANTES: as expressões eram compostas por SUBSTITUIÇÃO DE STRING para preservar
// o contrato "1 coluna = 1 expr standalone" (sort/filtro/totalizador). O custo
// disso é que cada nível reduplicava a subárvore inteira — o SELECT da grade
// chegava a 30 mil caracteres, com `cv.venda_bruta` recomputada 30x por linha,
// `od.nome` 31x e `JSON_VALUE(fn.extra)` 29x. `dcPagos` sozinha era uma
// expressão de 4.881 caracteres.
//
// AGORA: as bases compartilhadas são calculadas UMA vez por linha, em níveis
// encadeados de CROSS APPLY emitidos no FROM. Como APPLY faz parte da cláusula
// FROM, seus aliases são referenciáveis em SELECT, WHERE, ORDER BY e SUM — o
// contrato "1 coluna = 1 expr standalone" continua valendo, agora com a
// expressão sendo apenas `k3.total_reex`.
//
// Cada nível só pode referenciar níveis ANTERIORES (k1 vê k0, k2 vê k0/k1…) —
// aliases irmãos dentro do mesmo SELECT não são visíveis entre si.
// Qualquer mudança aqui deve casar com computeCalculados() — rode
// `npm run check:rf007` (scripts/verificar-paridade-rf007.ts), que compara as
// duas implementações sobre TODAS as linhas do banco.
/**
 * Entrada da fórmula, com nulo valendo 0 — e em FLOAT.
 *
 * O CAST é o que mantém o RF007 como era depois da migração 019: as colunas
 * viraram DECIMAL(28,10), e aritmética em DECIMAL no SQL Server corta a escala
 * do resultado quando a precisão estoura (DECIMAL(28,10) × DECIMAL(28,10) sai
 * com 6 casas — medido). Em FLOAT a conta é a mesma de sempre, a do Excel de
 * onde o RF007 veio e a de `computeCalculados` no TS. Só o GRAVADO é DECIMAL.
 */
const NZ = (expr: string) => `COALESCE(CAST(${expr} AS FLOAT), 0)`;

/**
 * Percentuais EFETIVOS do conexo: a exceção gravada no próprio conexo, senão o
 * do contrato.
 *
 * Os três percentuais são do CONTRATO, mas a planilha do cliente traz um por
 * LINHA: o contrato de venda "187 V 5" tinha 344 participantes com 2%, 5%, 1%,
 * 0,7%… — e o contrato guarda um só. A importação ficava com o da primeira
 * linha e descartava os outros em silêncio. Agora a linha que difere do
 * contrato grava o seu no conexo (`perc_sobre_*`, colunas que existiam e
 * ninguém lia), e grade, cálculo e memória de cálculo leem esta expressão.
 */
export const PCT_VENDA_EFETIVO = "COALESCE(c.perc_sobre_venda, cv.percentual_sobre_venda)";
export const PCT_REEX_EFETIVO =
  "COALESCE(c.perc_sobre_reexibicao, csa.percentual_sobre_reexibicao)";
export const PCT_REEX_PARCIAL_EFETIVO =
  "COALESCE(c.perc_sobre_reexibicao_parcial, csa.percentual_sobre_reexibicao_parcial)";
const PCT = (expr: string) => `(${NZ(expr)} / 100.0)`; // 15 → 0,15
/** Texto para comparar como `eq` de calculados.ts: caixa e espaços das pontas. */
const TXT = (expr: string) => `UPPER(LTRIM(RTRIM(COALESCE(${expr}, N''))))`;
/** Texto fixo do código já no formato de `TXT`. */
const LIT = (texto: string) => `N'${texto.trim().toUpperCase().replace(/'/g, "''")}'`;
/*
 * Nenhuma etapa da cadeia é arredondada: cada coluna guarda o valor cheio, como
 * a planilha do cliente, e quem mostra arredonda (a grade exibe 2 casas). Até a
 * 1.1.7 cada etapa passava por um R2 (ROUND a 2 casas), e os centavos de cada
 * etapa se acumulavam: 70 conexos de uma venda somavam R$ 0,03 a menos que a
 * conferência do cliente. Espelha `calculados.ts`, que também não arredonda —
 * inclusive na ORDEM das somas, para o FLOAT dar o mesmo resultado dos dois
 * lados. Mudou aqui, rode `npm run check:rf007`.
 */

// Origem Unificada (concatenação conforme RF007).
const OBRA = `COALESCE(NULLIF(p.titulo, ''), N'—')`;
const DATA_REEX_FMT = `ISNULL(FORMAT(TRY_CONVERT(date, rx.data), 'dd/MM/yyyy'), '')`;
const ORIGEM_UNIFICADA =
  `(CASE WHEN k1.is_venda = 1 THEN k0.od_nome + N' de ' + ${OBRA} + N' para ' + ` +
  `COALESCE(NULLIF(${PARTE_UNIFICADA("CONTRATANTE")}, ''), N'—') + N', Ctr. ' + ` +
  `COALESCE(NULLIF(cv.instrumento_licenciamento, ''), N's/n') ` +
  `ELSE k0.od_nome + N' de ' + ${OBRA} + N' em ' + ${DATA_REEX_FMT} END)`;

/**
 * Níveis da cadeia de CROSS APPLY das colunas calculadas, em ordem topológica.
 * Emitidos em bloco (all-or-nothing): são operações escalares baratas, e
 * separá-las por coluna traria complexidade sem ganho mensurável.
 */
const CALC_LEVELS: readonly { id: string; cols: Record<string, string> }[] = [
  {
    // Nível 0 — leituras diretas e normalizações. Nada depende de nada aqui.
    id: "k0",
    cols: {
      od_nome: `COALESCE(od.nome, CASE c.origem WHEN 'VENDA' THEN N'Venda' ELSE N'Reexibição' END)`,
      // "Total Pago - Elenco": do conexo desde a 1.3.0 (era do produto).
      tpe: `c.total_pago_aplicacao_elenco`,
      considerar: `JSON_VALUE(fn.extra, '$.considerar')`,
      is_pago: `CASE WHEN UPPER(COALESCE(sp.nome, '')) = UPPER(N'Pago') THEN 1 ELSE 0 END`,
      psv: PCT(PCT_VENDA_EFETIVO),
      psr: PCT(PCT_REEX_EFETIVO),
      psrp: PCT(PCT_REEX_PARCIAL_EFETIVO),
      tmap: NZ("c.total_media_aplicacao_periodo"),
      variacao: NZ("c.variacao"),
      // Taxa de conversão e Deduções são do conexo desde a 1.3.0; a Venda
      // bruta, desde a 1.4.6.
      v_bruto: `(${NZ("c.venda_bruta")} * ${NZ("c.taxa_conversao")})`,
    },
  },
  {
    // Nível 1 — flags de classificação e bases do repasse.
    id: "k1",
    cols: {
      is_venda: `CASE WHEN UPPER(k0.od_nome) = UPPER(N'Venda') THEN 1 ELSE 0 END`,
      is_parcial: `CASE WHEN UPPER(k0.od_nome) = UPPER(N'Reexibição Parcial - Cláusula') THEN 1 ELSE 0 END`,
      is_elenco: `CASE WHEN k0.considerar = 'ELENCO_ARTISTICO' THEN 1 ELSE 0 END`,
      // "Base elenco" pelo cadastro, ou Diretor(a) de "Os Dez Mandamentos -
      // Filme" (DIRETOR_BASE_ELENCO em calculados.ts).
      is_base_elenco:
        `CASE WHEN k0.considerar = 'DIRECAO_CRIACAO_BASE_ELENCO' THEN 1 ` +
        `WHEN ${TXT("p.titulo")} = ${LIT(DIRETOR_BASE_ELENCO.obra)} ` +
        `AND ${TXT("fn.nome")} IN (${DIRETOR_BASE_ELENCO.funcoes.map(LIT).join(", ")}) THEN 1 ` +
        `ELSE 0 END`,
      v_liquido: `(k0.v_bruto - ${NZ("c.deducoes")})`,
      perc_calc: `(CASE WHEN ${NZ("k0.tpe")} = 0 THEN 0 ELSE k0.tmap / ${NZ("k0.tpe")} END)`,
    },
  },
  {
    // Nível 2 — parcelas de venda e de reexibição.
    id: "k2",
    cols: {
      venda_elenco: `CASE WHEN k1.is_elenco = 1 THEN k0.psv * k1.perc_calc * k1.v_liquido ELSE 0 END`,
      venda_dir:
        `CASE WHEN k1.is_base_elenco = 1 THEN k0.psv * k1.perc_calc * k1.v_liquido ` +
        `WHEN k1.is_elenco = 1 THEN 0 ELSE k0.psv * k1.v_liquido END`,
      // Reexibição zera quando a origem é Venda.
      reex: `CASE WHEN k1.is_venda = 1 THEN 0 ELSE k0.psr * k0.tmap END`,
      reex_media: `CASE WHEN k1.is_venda = 1 THEN 0 ELSE k0.psr * ${NZ("c.media_ultimas_12")} END`,
      reex_parcial:
        `CASE WHEN k1.is_parcial = 1 THEN k0.psrp * ${NZ("c.valor_retribuicao_mensal")} ` +
        `ELSE (CASE WHEN ${NZ("p.numero_capitulos")} = 0 THEN 0 ELSE ` +
        `(k0.tmap / ${NZ("p.numero_capitulos")}) * ${NZ("c.capitulos_reexibidos")} * k0.psrp END) END`,
    },
  },
  {
    // Nível 3 — totais.
    id: "k3",
    cols: {
      total_reex: `k2.reex_media + k2.reex_parcial + k2.reex`,
      total_venda: `k2.venda_dir + k2.venda_elenco`,
    },
  },
  {
    // Nível 4 — variação e D.C. original. `variacao` é armazenada como
    // FATOR/FRAÇÃO (0,20711189 = 20,71%), aplicado direto ao total — convenção
    // do cliente. Espelha calculados.ts (valorVariacao*).
    id: "k4",
    cols: {
      var_reex: `k0.variacao * k3.total_reex`,
      var_venda: `k0.variacao * k3.total_venda`,
      dc_original: `k3.total_reex + k3.total_venda`,
    },
  },
  {
    // Nível 5 — valores atualizados.
    id: "k5",
    cols: {
      atu_reex: `k3.total_reex + k4.var_reex`,
      atu_venda: `k3.total_venda + k4.var_venda`,
    },
  },
  {
    // Nível 6 — D.C. condicionados pela situação de pagamento. `dc_aberto`
    // reaproveita `dc_original`: são a mesma expressão no ramo não-pago.
    id: "k6",
    cols: {
      dc_aberto: `(CASE WHEN k0.is_pago = 1 THEN 0 ELSE k4.dc_original END)`,
      dc_pagos: `(CASE WHEN k0.is_pago = 1 THEN k5.atu_reex + k5.atu_venda ELSE 0 END)`,
    },
  },
];

/** Token que representa a cadeia calculada inteira em `ColMeta.needs`. */
const CALC = "@calc";

/** Marca as dependências de APPLY de uma coluna (ver `buildApplies`). */
const dep = (meta: ColMeta, ...ids: string[]): ColMeta => ({ ...meta, needs: ids });

/**
 * Colunas calculadas NUMÉRICAS materializadas em `conexos`.
 *
 * `alias` é a saída da cadeia de CROSS APPLY (a fórmula); `coluna` é onde ela
 * fica gravada. Este mapa é a ÚNICA fonte dos dois lados: a leitura da grade usa
 * `coluna`, e `recalcularConexos()` monta o UPDATE a partir de `alias`. Some uma
 * entrada aqui e ela some dos dois — não há como um lado ficar para trás.
 *
 * Somar 1 coluna calculada em 200 mil linhas custava 6,68s; lendo a
 * materializada, 0,12s. Ver migrations/005-conexos-calc-persistido.sql.
 */
export const CALC_PERSISTIDAS = {
  valorBrutoReais: { coluna: "calc_valor_bruto", alias: "k0.v_bruto", tipo: "money" },
  valorLiquidoRepasse: { coluna: "calc_valor_liquido", alias: "k1.v_liquido", tipo: "money" },
  percCalculado: { coluna: "calc_perc_calculado", alias: "k1.perc_calc", tipo: "num" },
  valorPagarVendaElenco: { coluna: "calc_venda_elenco", alias: "k2.venda_elenco", tipo: "money" },
  valorPagarVendaDirCriacao: { coluna: "calc_venda_dir", alias: "k2.venda_dir", tipo: "money" },
  valorPagarReexibicao: { coluna: "calc_reex", alias: "k2.reex", tipo: "money" },
  valorPagarReexibicaoMedia: { coluna: "calc_reex_media", alias: "k2.reex_media", tipo: "money" },
  valorPagarReexibicaoParcial: {
    coluna: "calc_reex_parcial",
    alias: "k2.reex_parcial",
    tipo: "money",
  },
  totalPagarReexibicao: { coluna: "calc_total_reex", alias: "k3.total_reex", tipo: "money" },
  totalPagarVenda: { coluna: "calc_total_venda", alias: "k3.total_venda", tipo: "money" },
  valorVariacaoReexibicao: { coluna: "calc_var_reex", alias: "k4.var_reex", tipo: "money" },
  valorVariacaoVenda: { coluna: "calc_var_venda", alias: "k4.var_venda", tipo: "money" },
  valorAtualizadoReexibicao: { coluna: "calc_atu_reex", alias: "k5.atu_reex", tipo: "money" },
  valorAtualizadoVenda: { coluna: "calc_atu_venda", alias: "k5.atu_venda", tipo: "money" },
  dcOriginal: { coluna: "calc_dc_original", alias: "k4.dc_original", tipo: "money" },
  dcEmAberto: { coluna: "calc_dc_aberto", alias: "k6.dc_aberto", tipo: "money" },
  dcPagos: { coluna: "calc_dc_pagos", alias: "k6.dc_pagos", tipo: "money" },
} as const satisfies Record<string, { coluna: string; alias: string; tipo: "money" | "num" }>;

/**
 * Entradas de `CONEXO_COLUMNS` para as materializadas: leem `c.calc_*` e, por
 * isso, NÃO declaram dependência de APPLY — é o que tira a cadeia inteira das
 * consultas da grade, dos filtros, da ordenação e dos totalizadores.
 */
function calcPersistidasComoColunas(): Record<string, ColMeta> {
  const out: Record<string, ColMeta> = {};
  for (const [id, persistida] of Object.entries(CALC_PERSISTIDAS)) {
    out[id] =
      persistida.tipo === "money"
        ? MONEY(`c.${persistida.coluna}`, true)
        : NUM(`c.${persistida.coluna}`);
  }
  return out;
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
  origemDespesa: TEXTO(ORIGEM_DESPESA_EXPR),

  // Produto
  tipoObra: ENUM("tob.nome"),
  produto: TEXTO("p.titulo"),
  numeroCapitulos: NUM("p.numero_capitulos"),
  /**
   * "Total pago ao elenco": do CONEXO desde a 1.3.0.
   *
   * Até a 1.2.4 era do PRODUTO, com uma exceção por conexo
   * (`total_pago_aplicacao_elenco`) que a grade criava. O produto deixou de ter
   * o campo (migração 036) e a "exceção" virou o valor. O id da coluna ficou o
   * mesmo — as planilhas exportadas o trazem na linha oculta de ids técnicos.
   */
  totalPagoElenco: MONEY("c.total_pago_aplicacao_elenco", true),
  dataInicioGravacao: DATE("COALESCE(c.data_inicio_gravacao, p.data_inicio_gravacao)"),
  dataFimGravacao: DATE("p.data_fim_gravacao"),
  dataInicioExibicao: DATE("p.data_inicio_exibicao"),
  dataFimExibicao: DATE("p.data_fim_exibicao"),

  // Contrato SA
  numeroContrato: TEXTO("csa.numero_contrato"),
  numeroContratoSUse: TEXTO("csa.numero_contrato_suse"),
  // Partes do contrato — UNIFICADAS entre Venda e SA (Venda tem precedência).
  contratante: dep(TEXTO(PARTE_UNIFICADA("CONTRATANTE")), ...PARTE_IDS.CONTRATANTE),
  /**
   * Contratada — a empresa que presta o serviço, com o cadastro dela junto.
   *
   * Havia DUAS colunas para esta mesma empresa: esta (a parte do contrato) e
   * "Empresa contratada" (`conexos.empresa_contratada_id`), que carregava
   * sozinha CNPJ, CPF e código SAP. Nos dados, as duas nunca divergiram — e a
   * segunda estava preenchida em 8 conexos de 125.008, o que deixava os
   * documentos inalcançáveis para o resto da base. Agora é uma coluna só, com
   * os documentos pendurados nela.
   */
  contratada: dep(TEXTO(PARTE_UNIFICADA("CONTRATADA")), ...APPLIES_DA_PARTE("CONTRATADA")),
  ...partePessoaCols("CONTRATADA", "contratada"),
  interveniente: dep(TEXTO(PARTE_UNIFICADA("INTERVENIENTE")), ...PARTE_IDS.INTERVENIENTE),
  contratoSaTipo: ENUM(TIPO_CONTRATO("csa")),
  contratoSaInicioVigencia: DATE("csa.inicio_vigencia"),
  contratoSaTerminoVigencia: DATE("csa.termino_vigencia"),
  contratoSaIndice: ENUM("isa.nome"),
  contratoSaPais: ENUM("psa.nome"),
  // Efetivos: exceção do conexo, senão o do contrato (ver PCT_*_EFETIVO).
  contratoSaPercReexibicao: PERCENT(PCT_REEX_EFETIVO),
  contratoSaPercReexibicaoParcial: PERCENT(PCT_REEX_PARCIAL_EFETIVO),
  contratoSaObservacoes: TEXTO("csa.observacoes"),

  // Pessoa / elenco (PARTICIPANTE = pessoas via c.pessoa_id, alias pe)
  participante: TEXTO("pe.nome"),
  /**
   * Quem era o participante ANTES da primeira troca deste conexo (1.3.0,
   * migração 037). Vazio no conexo nunca trocado — que é quase todos, e o
   * índice `ix_trocas_conexo` faz da subconsulta uma busca direta.
   */
  participanteOriginal: TEXTO(
    `(select top 1 po.nome from conexos_trocas_participante tp ` +
      `join pessoas po on po.id = tp.pessoa_anterior_id ` +
      `where tp.conexo_id = c.id and tp.alvo = 'PARTICIPANTE' order by tp.id)`,
  ),
  /** Quem era o Contratado ANTES da primeira troca deste conexo (1.4.13). */
  contratadaOriginal: TEXTO(
    `(select top 1 po.nome from conexos_trocas_participante tp ` +
      `join pessoas po on po.id = tp.pessoa_anterior_id ` +
      `where tp.conexo_id = c.id and tp.alvo = 'CONTRATADO' order by tp.id)`,
  ),
  ...pessoaCols("pe", "participante"),
  funcao: ENUM("fn.nome"),
  considerarFuncao: ENUM(
    `(case JSON_VALUE(fn.extra, '$.considerar') ` +
      `when 'ELENCO_ARTISTICO' then 'Elenco artístico' ` +
      `when 'DIRECAO_CRIACAO' then 'Direção/criação' ` +
      `when 'DIRECAO_CRIACAO_BASE_ELENCO' then 'Direção/criação – Base elenco' else '' end)`,
  ),
  papel: TEXTO("c.papel"),

  // Contrato de venda
  contratoVendaInstrumento: TEXTO("cv.instrumento_licenciamento"),
  contratoVendaNumeroSUse: TEXTO("cv.numero_contrato_suse_licenciamento"),
  contratoVendaTipo: ENUM(TIPO_CONTRATO("cv")),
  contratoVendaInicioVigencia: DATE("cv.inicio_vigencia"),
  contratoVendaTerminoVigencia: DATE("cv.termino_vigencia"),
  contratoVendaPais: ENUM("pcv.nome"),
  /**
   * Venda bruta, Taxa de conversão e Deduções: do CONEXO — as duas últimas
   * desde a 1.3.0 (migração 036), a Venda bruta desde a 1.4.6 (040). Eram do
   * contrato de venda, um valor para todos os participantes, e a planilha do
   * cliente traz um por linha; reexibição, sem contrato de venda, nem tinha
   * onde guardar a Venda bruta. Os ids continuam os de antes porque as
   * planilhas exportadas os trazem na linha oculta de ids técnicos.
   *
   * O "Valor bruto" do contrato (`contratoVendaValorBruto`) saiu na 1.4.6: era
   * a própria venda bruta, só em contrato em Real.
   */
  contratoVendaVendaBruta: MONEY("c.venda_bruta", true),
  contratoVendaTaxaConversao: NUM("c.taxa_conversao"),
  contratoVendaDeducoes: MONEY("c.deducoes", true),
  contratoVendaPercVenda: PERCENT(PCT_VENDA_EFETIVO),
  contratoVendaPercVendaParcial: PERCENT("cv.percentual_sobre_venda_parcial"),
  contratoVendaObservacoes: TEXTO("cv.observacoes"),

  // ── Licenciamento / Reexibição: quatro colunas UNIFICADAS ─────────────────
  //
  // O mesmo conceito existia duas vezes ("Orçamento (Venda)" e "Orçamento
  // (Reexibição)"), e para qualquer conexo uma das duas estava sempre vazia —
  // porque o conexo lê de UM lado só. Agora é uma coluna por conceito, resolvida
  // pela origem: venda lê do licenciamento, reexibição lê da reexibição.
  //
  // `LADO` é o único lugar que codifica essa escolha; os JOINs `lic`/`rx` e
  // `ocl`/`ocr` já existiam no FROM. Espelhado em `derive.ts` (buildRow), que
  // faz a mesma escolha em TypeScript.
  /**
   * Moeda é atributo do CONTRATO, não do tipo de contrato — existe uma só no
   * cadastro. Um conexo, porém, pode enxergar dois contratos: o de Serviços
   * Artísticos (sempre, pelo item de elenco) e o de Venda (via licenciamento).
   *
   * Precedência do contrato de VENDA, caindo no de SA — mesma regra de
   * `PARTE_UNIFICADA` para Contratante/Contratada/Interveniente, e não um `CASE`
   * por origem: assim um conexo de venda cujo licenciamento ainda não tem
   * contrato de venda mostra a moeda do contrato que ele de fato tem, em vez de
   * uma célula vazia.
   */
  moeda: ENUM("COALESCE(mcv.nome, msa.nome)"),

  /**
   * Data de assinatura: mesma história da Moeda. É atributo do CONTRATO — o
   * cadastro tem um campo só, preenchido igual para Serviços Artísticos e para
   * Venda —, então "Data de assinatura (SA)" e "(Venda)" eram dois nomes para o
   * mesmo conceito, e em qualquer conexo pelo menos uma das duas vinha vazia.
   *
   * Precedência do contrato de VENDA, caindo no de SA, e não um `CASE` por
   * origem: um conexo de venda cujo licenciamento ainda não tem contrato de
   * venda mostra a data do contrato que ele de fato tem.
   */
  // Serviços artísticos PRIMEIRO desde a 1.1.6: a coluna da planilha traz a
  // data do contrato de cada participante, e é nele que a importação a grava
  // quando a linha tem um (ver `import-cadastros.ts`). Com a venda na frente,
  // as 352 linhas do licenciamento "187 V 5" mostravam todas a mesma data.
  dataAssinatura: DATE("COALESCE(NULLIF(csa.data_assinatura, ''), cv.data_assinatura)"),

  // Do CONEXO desde a 1.4.13 (migração 045). Eram do licenciamento/reexibição, e
  // editar uma linha alterava todos os conexos dele.
  orcamento: ENUM("oc.nome"),
  ordem: TEXTO("c.ordem"),
  dataBase: DATE("c.data_base"),
  observacoes: TEXTO("c.observacoes"),

  // Reexibição — sem par do lado da venda, continuam próprias
  dataReexibicao: DATE("rx.data"),
  // Do CONEXO desde a 1.3.0 (era da reexibição, igual para todos os conexos dela).
  capitulosReexibidos: NUM("c.capitulos_reexibidos"),

  // Conexo / manutenção (lookups do próprio conexo)
  situacao: ENUM("sp.nome"),
  tipoSolicitacao: ENUM("ts.nome"),
  // Território de exibição (país do próprio conexo via c.territorio_exibicao_id).
  territorioExibicao: ENUM("ptr.nome"),
  // Data base de atualização (informada no conexo).
  dataBaseAtualizacao: DATE("c.data_base_atualizacao"),

  // Conexo / financeiro (informado na manutenção)
  totalMediaAplicacaoPeriodo: MONEY("c.total_media_aplicacao_periodo", true),
  aplicacaoInicio: DATE("c.aplicacao_inicio"),
  aplicacaoTermino: DATE("c.aplicacao_termino"),
  // Variação: armazenada como fração (0,20711189). Exibida como percentual
  // (× 100 → 20,71%). No cálculo usa a fração direta (VAR_REEX/VAR_VENDA).
  variacao: PERCENT("c.variacao * 100"),
  // Média das últimas 12 retribuições e retribuição mensal (informados).
  mediaUltimas12: MONEY("c.media_ultimas_12", true),
  valorRetribuicaoMensal: MONEY("c.valor_retribuicao_mensal", true),

  // ── RF007: colunas calculadas (read-only; espelham calculados.ts) ─────────
  // As duas de TEXTO continuam saindo da cadeia de CROSS APPLY: ninguém as
  // soma, e materializar texto custaria espaço sem ganho.
  origemUnificada: dep(TEXTO(ORIGEM_UNIFICADA), CALC, ...PARTE_IDS.CONTRATANTE),
  tipoParticipacao: dep(
    TEXTO(`(CASE WHEN k1.is_elenco = 1 THEN N'Elenco' ELSE N'Direção' END)`),
    CALC,
  ),
  // As NUMÉRICAS vêm da coluna materializada — ver CALC_PERSISTIDAS logo abaixo,
  // que é de onde estas entradas são geradas.
  ...calcPersistidasComoColunas(),
};

/**
 * Monta os blocos APPLY necessários para um conjunto de colunas.
 *
 * Só entram no FROM os APPLYs realmente referenciados — se nenhuma coluna
 * calculada está visível, a cadeia inteira some do plano; se `contratada` não
 * está visível, suas duas buscas de parte não são executadas. A cadeia
 * calculada é all-or-nothing e sempre emitida na ordem topológica k0…k6.
 */
export function buildApplies(colIds: Iterable<string>): string {
  const needed = new Set<string>();
  for (const id of colIds) {
    const meta = CONEXO_COLUMNS[id];
    if (meta?.needs) for (const necessaria of meta.needs) needed.add(necessaria);
  }
  const out: string[] = [];
  // Partes primeiro: a cadeia calculada (origemUnificada) referencia seus aliases.
  for (const [id, sqlText] of Object.entries(PARTE_APPLIES)) {
    if (needed.has(id)) out.push(sqlText);
  }
  if (needed.has(CALC)) out.push(...cadeiaCalculada());
  return out.length ? "\n  " + out.join("\n  ") + "\n" : "";
}

/** Os níveis k0..k6, em ordem topológica. */
function cadeiaCalculada(): string[] {
  return CALC_LEVELS.map((lvl) => {
    const cols = Object.entries(lvl.cols)
      .map(([name, expr]) => `${expr} as ${name}`)
      .join(", ");
    return `cross apply (select ${cols}) ${lvl.id}`;
  });
}

/**
 * Colunas que a busca da grade varre. Fonte única: `buildWhere` (actions.ts)
 * usa a COLUNA materializada, e `recalcularConexos` monta o conteúdo dela a
 * partir destas expressões.
 */
export const COLUNAS_DE_BUSCA = [
  "produto",
  "participante",
  "numeroContrato",
  "papel",
  "funcao",
  "tipoObra",
  "origemDespesa",
  "id",
] as const;

/** Coluna física que guarda o texto pesquisável. Ver migration 006. */
export const COLUNA_BUSCA = "calc_busca";

/**
 * Conteúdo de `calc_busca`: as colunas de busca concatenadas em minúsculas.
 *
 * Substitui o `OR` de oito `like` sobre tabelas juntadas, que custava 19s em 200
 * mil linhas — não por uma coluna cara (isoladas somam ~4,3s), mas porque o OR
 * impedia qualquer índice e explodia o plano.
 *
 * Truncado no tamanho da coluna: é texto de BUSCA, não de exibição, e um
 * NVARCHAR(MAX) aqui inviabilizaria o índice de cobertura.
 *
 * Desde a 1.3.0 entram também as colunas de USUÁRIO de texto e de lista
 * (`buscaColunasUsuarioExpr`), depois das nativas.
 */
export function buscaExpr(): string {
  const partes = COLUNAS_DE_BUSCA.map((id) => `COALESCE(${CONEXO_COLUMNS[id].expr}, '')`);
  return `LEFT(LOWER(CONCAT(${[...partes, buscaColunasUsuarioExpr()].join(", ' ', ")})), 450)`;
}

/**
 * Tipos de coluna de usuário que a busca varre: os de TEXTO, como as nativas
 * de `COLUNAS_DE_BUSCA`. Data, número e valor ficam de fora — também nas
 * nativas eles se acham pelo filtro da coluna, não pela busca.
 */
export const TIPOS_USUARIO_NA_BUSCA = ["texto", "lista"] as const;

/**
 * Os valores das colunas de usuário de `TIPOS_USUARIO_NA_BUSCA`, separados por
 * espaço. Só as que têm DEFINIÇÃO em `conexos_colunas_usuario`: o valor que
 * sobra no JSON de uma coluna removida não aparece na grade e não pode fazer
 * a busca achar a linha. `FOR XML PATH` em vez de `STRING_AGG` porque este é
 * o mesmo SQL de instalações em SQL Server 2016; o `ISJSON` impede que um JSON
 * torto derrube o recálculo inteiro.
 */
function buscaColunasUsuarioExpr(): string {
  const tipos = TIPOS_USUARIO_NA_BUSCA.map((tipo) => `N'${tipo}'`).join(", ");
  return `COALESCE((SELECT N' ' + j.[value]
      FROM OPENJSON(CASE WHEN ISJSON(c.custom_fields) = 1 THEN c.custom_fields END) j
      JOIN conexos_colunas_usuario u
        ON u.nome_tecnico = j.[key] COLLATE DATABASE_DEFAULT AND u.tipo IN (${tipos})
     WHERE j.[type] = 1
     ORDER BY u.nome_tecnico
       FOR XML PATH(''), TYPE).value('.', 'nvarchar(max)'), '')`;
}

/**
 * Cadeia de CROSS APPLY das colunas calculadas, SEMPRE emitida.
 *
 * `buildApplies` a emite só quando alguma coluna pedida declara depender dela —
 * e as materializadas (`CALC_PERSISTIDAS`) não declaram mais, justamente porque
 * leem `c.calc_*`. Quem precisa da FÓRMULA, e não do valor gravado, é
 * `recalcularConexos()`: é ele que produz o valor, e é daqui que ele monta o
 * FROM. Ver src/lib/conexos/recalculo.ts.
 */
export function buildCalcApplies(): string {
  return "\n  " + cadeiaCalculada().join("\n  ") + "\n";
}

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
/**
 * ORDER BY da grade por uma coluna: vazios por último (T-SQL não tem NULLS LAST)
 * e o ID como desempate.
 *
 * ⚠️ O desempate é obrigatório. Sem ele o banco devolve os empatados em qualquer
 * ordem a cada consulta, e a paginação por OFFSET traz o mesmo conexo em dois
 * blocos e deixa outro de fora: na homologação, 32 repetidos em 2.500 linhas,
 * ordenando por Participante. No modo "Todos", a linha repetida deixava linhas da
 * consulta anterior na tela. A exportação, que baixa em blocos, sofria o mesmo.
 */
export function ordemDaColuna(expr: string, dir: "asc" | "desc"): string {
  return `order by case when (${expr}) is null then 1 else 0 end, ${expr} ${dir === "desc" ? "desc" : "asc"}, c.id_ordem, c.id`;
}

export function resolveColMeta(colId: string, customType: ColType = "text"): ResolvedCol {
  if (colId.startsWith("cf:")) {
    return { kind: "custom", name: colId.slice(3), type: customType };
  }
  // `Object.hasOwn` (1.4.28): "constructor" e afins achavam o protótipo e
  // punham `undefined` no SQL (erro 500 e linha em Administração › Erros).
  const meta = Object.hasOwn(CONEXO_COLUMNS, colId) ? CONEXO_COLUMNS[colId] : undefined;
  return meta ? { kind: "native", meta } : null;
}
