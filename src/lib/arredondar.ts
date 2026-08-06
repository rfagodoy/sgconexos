/**
 * Arredondamento monetário do sistema — UMA implementação, para todo cálculo
 * que produz centavo.
 *
 * Existia em três cópias (`calculados.ts`, `calc.ts`, `contratos/types.ts`),
 * todas com `Math.round(n * 100) / 100`, e as três com os mesmos dois defeitos.
 * Este módulo é a versão correta; as três agora chamam daqui.
 *
 * ── Defeito 1: empate de meio centavo ──────────────────────────────────────
 * `0,015 × 893.495` é 13.402,425 em decimal, mas o double mais próximo é
 * 13.402,42499999999927. Arredondar esse binário direto devolve 13.402,42 — um
 * centavo abaixo do que o usuário vê. Por isso o ruído é normalizado em
 * `CASAS_NORMALIZACAO` casas ANTES de decidir o centavo.
 *
 * ── Defeito 2: sinal ───────────────────────────────────────────────────────
 * `Math.round` arredonda para +∞, então −1,005 virava −1,00. Aqui o empate vai
 * para LONGE do zero (−1,01), que é a convenção de moeda e a do Excel de onde
 * veio o RF007. Não é hipótese: o banco tem dezenas de milhares de valores
 * líquidos e de variações negativos.
 *
 * ⚠️ `CASAS_NORMALIZACAO` é espelhado em T-SQL por `R2` em
 * `conexos/columns-sql.ts`, que arredonda as mesmas colunas do lado do banco.
 * Mudar aqui exige rodar `npm run check:rf007`, que compara as duas
 * implementações linha a linha.
 */

/**
 * Casas em que o ruído binário é normalizado antes de arredondar ao centavo.
 * O ruído aparece a partir da ~9ª casa (quanto maior o valor, mais cedo), então
 * 6 resolve com folga e ainda fica 4 ordens de grandeza mais fino que o centavo.
 */
export const CASAS_NORMALIZACAO = 6;

/**
 * Arredonda a 2 casas, meio para LONGE DO ZERO: 1,005 → 1,01 e −1,005 → −1,01.
 */
export function arredondar2(v: number): number {
  if (!Number.isFinite(v)) return 0;
  const a = Math.abs(v);
  // Acima disto `String()` sai em notação exponencial e o deslocamento de
  // expoente abaixo não vale; valor monetário assim não existe no domínio.
  if (a >= 1e15) return v;
  // Deslocar o expoente na STRING move a vírgula de forma exata — `a * 100`
  // reintroduziria o erro binário que a normalização acabou de limpar.
  const limpo = Number(a.toFixed(CASAS_NORMALIZACAO));
  const arredondado = Number(`${Math.round(Number(`${limpo}e+2`))}e-2`);
  return v < 0 ? -arredondado || 0 : arredondado;
}
