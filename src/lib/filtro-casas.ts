/**
 * Filtro numérico pelas casas DIGITADAS (1.1.8, decisão de 06/10/2026).
 *
 * As colunas calculadas passaram a guardar o valor cheio (2.315,0419620583), e
 * a grade mostra 2 casas. Um filtro "= 2315,04" comparando o valor gravado não
 * acharia nada. A regra: o valor gravado é CORTADO (sem arredondar) na mesma
 * quantidade de casas que a pessoa digitou no operando, e só então comparado —
 * em TODOS os operadores:
 *
 *     gravado 2.315,0419620583
 *     = 2315        casa  (corta em 2315)
 *     = 2315,04     casa  (corta em 2315,04)
 *     = 2315,041    casa
 *     = 2315,045    não casa
 *     > 2315,04     não casa (2315,04 não é maior que 2315,04)
 *
 * Cortar, e não arredondar, para que cada casa a mais digitada só estreite o
 * resultado: 2.315,045 casa com "2315,04" e com "2315,045", nunca "some".
 *
 * Usado dos dois lados — `filter-sql.ts` (servidor, `ROUND(…, n, 1)`) e
 * `data-table.tsx` (filtro em memória) —, que precisam dar o mesmo resultado.
 */
import { CASAS_DECIMAIS_MAX, decimalDeTexto, type Decimal } from "@/lib/decimal";

/**
 * Casas decimais do operando como a pessoa digitou: "2315.40" → 2 (o zero no
 * fim conta: ela pediu duas casas), "2315" → 0. Aceita vírgula ou ponto. Teto
 * nas 10 casas que o banco guarda; expoente ("1e-3") conta como o teto.
 */
export function casasDigitadas(texto: string): number {
  const limpo = texto.trim().replace(",", ".");
  if (/e/i.test(limpo)) return CASAS_DECIMAIS_MAX;
  const i = limpo.indexOf(".");
  return i < 0 ? 0 : Math.min(limpo.length - i - 1, CASAS_DECIMAIS_MAX);
}

/** O operando como decimal canônico ("2315,40" → "2315.4"), ou `null`. */
export function operandoDecimal(texto: string): Decimal | null {
  return decimalDeTexto(texto.trim().replace(",", "."));
}

/** Corta (sem arredondar, em direção ao zero) um decimal em `casas` casas. */
export function cortarDecimal(valor: Decimal, casas: number): Decimal {
  const i = valor.indexOf(".");
  if (i < 0) return valor;
  return decimalDeTexto(casas > 0 ? valor.slice(0, i + 1 + casas) : valor.slice(0, i)) ?? valor;
}
