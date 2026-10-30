/**
 * O campo da importação MUDOU de fato? (1.2.2)
 *
 * A atualização grava todo campo que a planilha traz, mudado ou não, e até a
 * 1.2.1 cada um virava uma linha em `conexos_import_alteracoes`: reimportar a
 * exportação "Dados atuais" enchia a Auditoria de "30000.0000000000 → 30000".
 * Agora o rastro só recebe o campo cujo valor anterior (o `OUTPUT deleted.*` do
 * próprio UPDATE) difere do novo.
 *
 * Deixar de fora um campo igual não atrapalha o desfazer: ele devolve o valor
 * anterior, e o anterior é o mesmo. Na dúvida (tipos que não se comparam),
 * conta como mudança, e o rastro fica, como antes.
 *
 * Puro, sem banco: testado em `import-mesmo-valor.test.ts`.
 */
import { arredondarDecimal, casasDoCampo, decimalDoBanco } from "@/lib/decimal";

/** Vazio para a tela: nulo e texto em branco são a mesma célula vazia. */
const vazio = (v: unknown) => v === undefined || v === null || (typeof v === "string" && !v.trim());

function decimalCanonico(v: unknown, casas: number): string | null {
  try {
    const d = decimalDoBanco(typeof v === "string" ? v.trim() : v);
    return d === null ? null : arredondarDecimal(d, casas);
  } catch {
    return null;
  }
}

/** Data como "AAAA-MM-DD" (o banco devolve `Date` à meia-noite UTC). */
function diaDe(v: unknown): string | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  return null;
}

function objetoJson(v: unknown): Record<string, unknown> | null {
  if (v && typeof v === "object" && !(v instanceof Date)) return v as Record<string, unknown>;
  if (typeof v !== "string" || !v.trim()) return null;
  try {
    const o = JSON.parse(v);
    return o && typeof o === "object" && !Array.isArray(o) ? o : null;
  } catch {
    return null;
  }
}

const textoDe = (v: unknown) => (vazio(v) ? "" : String(v).trim());

/**
 * @param coluna  coluna do banco (decide a regra de comparação)
 * @param antes   valor ANTERIOR, como o UPDATE o devolveu (DECIMAL vem texto)
 * @param novo    valor gravado, como a importação o montou
 * @param decimal se a coluna é DECIMAL (`COLUNAS_DECIMAL`)
 */
export function mesmoValorImportado(
  coluna: string,
  antes: unknown,
  novo: unknown,
  decimal: boolean,
): boolean {
  if (vazio(antes) && vazio(novo)) return true;

  // Colunas de usuário: o novo é um PATCH, mesclado no JSON atual. Igual quando
  // cada chave do patch já tinha esse valor.
  if (coluna === "custom_fields") {
    const patch = objetoJson(novo);
    if (!patch) return false;
    const atual = objetoJson(antes) ?? {};
    return Object.entries(patch).every(([k, v]) => textoDe(atual[k]) === textoDe(v));
  }

  // JSON inteiro (o `extra` da função): igual quando as chaves e os valores são.
  if (coluna === "extra") {
    const a = objetoJson(antes) ?? {};
    const n = objetoJson(novo);
    if (!n) return false;
    const chaves = new Set([...Object.keys(a), ...Object.keys(n)]);
    return [...chaves].every((k) => textoDe(a[k]) === textoDe(n[k]));
  }

  if (vazio(antes) || vazio(novo)) return false;

  if (decimal) {
    // Número (estado atual reaproveitado): a gravação mantém o valor do banco
    // quando a diferença está abaixo da precisão do `number` — ver
    // `atribuirDecimal`. A comparação segue a mesma tolerância.
    if (typeof novo === "number") {
      const a = Number(antes);
      return Number.isFinite(a) && Math.abs(a - novo) <= Math.abs(novo) * 5e-16;
    }
    // Nas casas da coluna: a Taxa de Conversão tem 16 (1.4.9). Com 10, a taxa
    // de 14 casas da recarga contaria como igual à de 10 já gravada.
    const casas = casasDoCampo(coluna);
    const a = decimalCanonico(antes, casas);
    return a !== null && a === decimalCanonico(novo, casas);
  }

  if (typeof antes === "boolean" || typeof novo === "boolean") {
    const b = (v: unknown) => v === true || v === 1 || v === "1" || v === "true";
    return b(antes) === b(novo);
  }

  const dias = [diaDe(antes), diaDe(novo)];
  if (dias[0] !== null || dias[1] !== null) return dias[0] === dias[1];

  if (typeof antes === "number" || typeof novo === "number") return Number(antes) === Number(novo);

  return String(antes) === String(novo);
}
