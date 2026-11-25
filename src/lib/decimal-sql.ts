/**
 * SQL para as colunas `DECIMAL(28,10)` (migração 019) — ler e gravar sem
 * passar pelo `number` do JavaScript. Só texto: nada aqui toca o driver, e o
 * módulo pode ser importado de qualquer lugar.
 */
import {
  arredondarDecimal,
  casasDoCampo,
  CASAS_TAXA_CONVERSAO,
  decimalDoBanco,
} from "@/lib/decimal";

export const TIPO_DECIMAL = "DECIMAL(28,10)";

/** A Taxa de Conversão, com 16 casas (1.4.9, migração 043). */
export const TIPO_DECIMAL_TAXA = `DECIMAL(34,${CASAS_TAXA_CONVERSAO})`;

/** O tipo DECIMAL da coluna: `TIPO_DECIMAL_TAXA` na taxa, `TIPO_DECIMAL` nas demais. */
export function tipoDecimalDaColuna(coluna: string): string {
  return casasDoCampo(coluna) === CASAS_TAXA_CONVERSAO ? TIPO_DECIMAL_TAXA : TIPO_DECIMAL;
}

/**
 * Expressão de LEITURA exata. O driver devolve DECIMAL como `number` e perde a
 * partir do 16º dígito (1234567.1234567891 chegava 1234567.1234567892); como
 * texto ele chega inteiro. Use só no SELECT que vai para a tela — ordenar,
 * filtrar e somar continuam sobre a expressão numérica.
 */
export const lerDecimal = (expr: string) => `CONVERT(VARCHAR(50), ${expr})`;

/**
 * Valor para um parâmetro de coluna DECIMAL:
 *  - texto → decimal canônico, arredondado às casas do banco (grava EXATO) —
 *    as da `coluna` (`casasDoCampo`: 16 na Taxa de Conversão, 10 nas demais);
 *  - número → continua número (ver `atribuirDecimal`);
 *  - vazio → null.
 * Lança quando o texto não é número: gravar lixo numa coluna DECIMAL falharia
 * no banco com uma mensagem que não diz qual campo.
 */
export function paramDecimal(valor: unknown, coluna?: string): string | number | null {
  if (valor === undefined || valor === null || valor === "") return null;
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : null;
  const numero = decimalDoBanco(valor);
  if (numero === null) throw new Error(`"${String(valor)}" não é um número.`);
  return arredondarDecimal(numero, casasDoCampo(coluna));
}

/**
 * Atribuição `coluna = parâmetro` para coluna DECIMAL.
 *
 * Texto grava direto — é o valor exato, vindo da grade, da barra de valor ou
 * da planilha.
 *
 * NÚMERO passa por uma guarda. Número quase sempre é um valor que alguém LEU
 * do banco (como `number`, arredondado no 16º dígito) e está devolvendo sem
 * mudar: o formulário de contrato salva todos os campos, o recálculo de bruto
 * e líquido reenvia os sete valores do contrato. Sem a guarda,
 * 1234567.1234567891 viraria 1234567.1234567892 só por alguém abrir e salvar.
 * A guarda mantém o valor gravado quando o número novo é o mesmo na precisão
 * do `number` (diferença relativa de até 5e-16, uns 2 ULPs — a conversão
 * DECIMAL → FLOAT do SQL Server pode errar em 1). Uma mudança de verdade num
 * número de até 15 dígitos muda pelo menos 1e-15 e grava normalmente.
 *
 * ⚠️ O `ELSE` converte para DECIMAL de propósito: sem isso o CASE inteiro vira
 * FLOAT (FLOAT tem precedência sobre DECIMAL) e o valor mantido voltaria
 * arredondado — foi o que o primeiro teste mostrou.
 */
export function atribuirDecimal(coluna: string, param: string, valor: unknown): string {
  if (typeof valor !== "number") return `${coluna} = ${param}`;
  return (
    `${coluna} = CASE WHEN ${coluna} IS NOT NULL AND ${param} IS NOT NULL` +
    ` AND ABS(CAST(${coluna} AS FLOAT) - CAST(${param} AS FLOAT))` +
    ` <= ABS(CAST(${param} AS FLOAT)) * 5e-16` +
    ` THEN ${coluna} ELSE CAST(${param} AS ${tipoDecimalDaColuna(coluna)}) END`
  );
}

/**
 * As colunas DECIMAL(28,10) — as 54 que eram FLOAT até a migração 019, mais o
 * número de capítulos, que era INT até a 024. Os
 * nomes não se repetem entre as três tabelas, então o nome basta.
 *
 * 1.3.0 (migração 036): `taxa_conversao` e `deducoes` saíram do contrato e
 * `capitulos_reexibidos` da reexibição — os três agora só existem no conexo,
 * e o nome continua bastando.
 *
 * 1.4.6 (migração 040): `venda_bruta` saiu do contrato para o conexo, e
 * `valor_bruto_contrato` foi apagada.
 */
export const COLUNAS_DECIMAL: ReadonlySet<string> = new Set([
  // produtos
  "numero_capitulos", // migração 024 (era INT)
  // contratos
  "percentual_sobre_venda",
  "percentual_sobre_venda_parcial",
  "percentual_sobre_reexibicao",
  "percentual_sobre_reexibicao_parcial",
  // conexos — dados
  "base_calculo",
  "media_criacao_direcao",
  "perc_sobre_venda",
  "perc_sobre_reexibicao",
  "perc_sobre_reexibicao_parcial",
  "perc_calculado",
  "media_ultimas_12",
  "valor_retribuicao_mensal",
  "total_pago_aplicacao",
  "total_pago_aplicacao_elenco",
  "venda_bruta", // migração 040 (era do contrato)
  "taxa_conversao", // migração 036 (era do contrato)
  "deducoes", // migração 036 (era do contrato)
  "capitulos_reexibidos", // migração 036 (era da reexibição)
  "total_media_aplicacao_periodo",
  "total_pagar_reexibicao",
  "total_pagar_venda",
  "valor_pagar_reexibicao_dir_criacao",
  "valor_pagar_reexibicao_elenco",
  "valor_pagar_venda_dir_criacao",
  "valor_pagar_venda_elenco",
  "valor_pago",
  "valor_atualizado_reexibicao",
  "valor_atualizado_reexibicao_mes_corrente",
  "valor_atualizado_venda",
  "valor_variacao_reexibicao",
  "valor_variacao_venda",
  "variacao",
  "dc_bruto",
  "dc_aberto",
  "dc_pagos",
  // conexos — RF007 materializado
  "calc_valor_bruto",
  "calc_valor_liquido",
  "calc_perc_calculado",
  "calc_venda_elenco",
  "calc_venda_dir",
  "calc_reex",
  "calc_reex_media",
  "calc_reex_parcial",
  "calc_total_reex",
  "calc_total_venda",
  "calc_var_reex",
  "calc_var_venda",
  "calc_atu_reex",
  "calc_atu_venda",
  "calc_dc_original",
  "calc_dc_aberto",
  "calc_dc_pagos",
]);
