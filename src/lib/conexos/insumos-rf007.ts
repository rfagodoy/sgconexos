/**
 * Os insumos do RF007 lidos do banco, com os MESMOS joins da grade.
 *
 * Até a 1.1.14 isto morava dentro de `scripts/verificar-paridade-rf007.ts`. A
 * Conferência com o SharePoint (1.1.15) precisa exatamente do mesmo — recalcular
 * um conexo com `computeCalculados()` trocando um insumo pelo valor do
 * SharePoint —, e duas cópias destes joins sairiam de sincronia sem ninguém
 * ver. Agora as duas leem daqui, e o `check:rf007` continua sendo quem prova
 * que estes insumos, passados por `computeCalculados()`, dão o mesmo que o SQL.
 *
 * Só do servidor: importa `columns-sql`.
 */
import {
  CONEXO_COLUMNS,
  PCT_REEX_EFETIVO,
  PCT_REEX_PARCIAL_EFETIVO,
  PCT_VENDA_EFETIVO,
} from "./columns-sql";
import type { Calculados, CalculadosInput } from "./calculados";
import { CALCULADAS, type CalcId } from "./conferencia/tipos";

/**
 * As 19 colunas do RF007, no id usado pela grade. A lista mora em
 * `conferencia/tipos.ts` (a tela também precisa dela); aqui só se confere que
 * cada id é mesmo uma saída de `computeCalculados()`.
 */
export const CALC_IDS: readonly (keyof Calculados)[] & typeof CALCULADAS = CALCULADAS;
export type { CalcId };

/** Insumos de `computeCalculados()`, como expressões sobre o FROM abaixo. */
export const INSUMOS: Record<keyof CalculadosInput, string> = {
  origemDespesaNome: `COALESCE(od.nome, CASE c.origem WHEN 'VENDA' THEN N'Venda' WHEN 'REEXIBICAO' THEN N'Reexibição' ELSE N'Importação' END)`,
  situacaoNome: `COALESCE(sp.nome, '')`,
  considerar: `JSON_VALUE(fn.extra, '$.considerar')`,
  funcao: `COALESCE(fn.nome, '')`,
  obra: `COALESCE(p.titulo, '')`,
  cliente: `COALESCE(pv_ctt.nome, ps_ctt.nome)`,
  instrumentoLicenciamento: `COALESCE(cv.instrumento_licenciamento, '')`,
  dataReexibicao: `CONVERT(varchar(10), TRY_CONVERT(date, rx.data), 23)`,
  // Do próprio conexo desde a 1.3.0 (migração 036): eram do contrato de
  // venda, do produto e da reexibição. A venda bruta, desde a 1.4.6 (040).
  vendaBruta: `c.venda_bruta`,
  taxaConversao: `c.taxa_conversao`,
  deducoes: `c.deducoes`,
  // Efetivos: exceção do conexo, senão o do contrato — os mesmos da grade.
  percSobreVenda: PCT_VENDA_EFETIVO,
  percSobreReexibicao: PCT_REEX_EFETIVO,
  percSobreReexibicaoParcial: PCT_REEX_PARCIAL_EFETIVO,
  totalMediaAplicacaoPeriodo: `c.total_media_aplicacao_periodo`,
  totalPagoElenco: `c.total_pago_aplicacao_elenco`,
  mediaUltimas12: `c.media_ultimas_12`,
  valorRetribuicaoMensal: `c.valor_retribuicao_mensal`,
  numeroCapitulos: `p.numero_capitulos`,
  capitulosReexibidos: `c.capitulos_reexibidos`,
  variacao: `c.variacao`,
};

/**
 * As colunas da tabela `contratos` que entram no cálculo, pelo contrato de
 * venda (`cv`) ou pelo de serviços artísticos (`csa`): venda bruta,
 * percentuais, instrumento de licenciamento.
 *
 * Tiradas dos próprios INSUMOS, e não listadas à mão: um insumo novo do
 * contrato passa a disparar o recálculo sem ninguém lembrar de vir aqui. Quem
 * usa é `updateContratoFields` (a edição de célula na grade), que até a 1.2.1
 * gravava a Taxa de conversão sem recalcular — o Valor bruto em R$ e tudo o
 * que vem dele ficavam com a taxa antiga.
 */
export const COLUNAS_DE_CONTRATO_NO_CALCULO: ReadonlySet<string> = new Set(
  [
    ...Object.values(INSUMOS)
      .join(" ")
      .matchAll(/\b(?:cv|csa)\.(\w+)/g),
  ].map((casamento) => casamento[1]),
);

/**
 * Mesmo FROM da grade (actions.ts). Mantido aqui, e não importado de lá, para
 * os scripts não dependerem de server functions (que arrastariam o runtime do
 * TanStack). Os APPLYs das colunas calculadas e do contratante entram por
 * `buildApplies([...CALC_IDS, "contratante"])`.
 */
export const FROM_INSUMOS = `
  from conexos c
  join produtos p on p.id = c.produto_id
  left join tipos_obra tob on tob.id = p.tipo_obra_id
  left join contratos csa on csa.id = c.contrato_id
  left join pessoas pe on pe.id = c.pessoa_id
  left join pessoas ec on ec.id = c.empresa_contratada_id
  left join funcoes fn on fn.id = c.funcao_id
  left join reexibicoes rx on rx.id = c.reexibicao_id
  left join licenciamentos lic on lic.id = c.licenciamento_id
  left join contratos cv on cv.id = lic.contrato_id
  left join orcamento oc on oc.id = c.orcamento_id
  left join situacoes_pagamento sp on sp.id = c.situacao_pagamento_id
  left join tipos_solicitacao ts on ts.id = c.tipo_solicitacao_id
  left join origem_despesa od on od.id = c.origem_despesa_id
  left join paises ptr on ptr.id = c.territorio_exibicao_id
  left join moedas msa on msa.id = csa.moeda_id
  left join paises psa on psa.id = csa.pais_origem_id
  left join indices_reajuste isa on isa.id = csa.indice_reajuste_id
  left join moedas mcv on mcv.id = cv.moeda_id
  left join paises pcv on pcv.id = cv.pais_origem_id
  left join indices_reajuste icv on icv.id = cv.indice_reajuste_id
`;

/** A lista de SELECT dos insumos, cada um como `[in_<campo>]`. */
export const SELECT_INSUMOS = Object.entries(INSUMOS)
  .map(([campo, expr]) => `${expr} as [in_${campo}]`)
  .join(", ");

/** A lista de SELECT das 19 calculadas gravadas, cada uma como `[sql_<id>]`. */
export const SELECT_CALCULADAS = CALC_IDS.map(
  (id) => `${CONEXO_COLUMNS[id].expr} as [sql_${id}]`,
).join(", ");

/** Monta o `CalculadosInput` a partir de uma linha lida com `SELECT_INSUMOS`. */
export function insumosDaLinha(row: Record<string, unknown>): CalculadosInput {
  const entrada = {} as CalculadosInput;
  for (const campo of Object.keys(INSUMOS) as (keyof CalculadosInput)[]) {
    const valor = row[`in_${campo}`];
    (entrada as unknown as Record<string, unknown>)[campo] =
      typeof valor === "number" || valor === null || valor === undefined ? (valor ?? null) : valor;
  }
  return entrada;
}
