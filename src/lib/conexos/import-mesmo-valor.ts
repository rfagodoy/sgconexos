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
const vazio = (valor: unknown) =>
  valor === undefined || valor === null || (typeof valor === "string" && !valor.trim());

function decimalCanonico(valor: unknown, casas: number): string | null {
  try {
    const decimal = decimalDoBanco(typeof valor === "string" ? valor.trim() : valor);
    return decimal === null ? null : arredondarDecimal(decimal, casas);
  } catch {
    return null;
  }
}

/** Data como "AAAA-MM-DD" (o banco devolve `Date` à meia-noite UTC). */
function diaDe(valor: unknown): string | null {
  if (valor instanceof Date)
    return Number.isNaN(valor.getTime()) ? null : valor.toISOString().slice(0, 10);
  if (typeof valor === "string" && /^\d{4}-\d{2}-\d{2}/.test(valor)) return valor.slice(0, 10);
  return null;
}

function objetoJson(valor: unknown): Record<string, unknown> | null {
  if (valor && typeof valor === "object" && !(valor instanceof Date))
    return valor as Record<string, unknown>;
  if (typeof valor !== "string" || !valor.trim()) return null;
  try {
    const objeto = JSON.parse(valor);
    return objeto && typeof objeto === "object" && !Array.isArray(objeto) ? objeto : null;
  } catch {
    return null;
  }
}

const textoDe = (valor: unknown) => (vazio(valor) ? "" : String(valor).trim());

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
    return Object.entries(patch).every(
      ([chave, valor]) => textoDe(atual[chave]) === textoDe(valor),
    );
  }

  // JSON inteiro (o `extra` da função): igual quando as chaves e os valores são.
  if (coluna === "extra") {
    const doAntes = objetoJson(antes) ?? {};
    const doNovo = objetoJson(novo);
    if (!doNovo) return false;
    const chaves = new Set([...Object.keys(doAntes), ...Object.keys(doNovo)]);
    return [...chaves].every((chave) => textoDe(doAntes[chave]) === textoDe(doNovo[chave]));
  }

  if (vazio(antes) || vazio(novo)) return false;

  if (decimal) {
    // Número (estado atual reaproveitado): a gravação mantém o valor do banco
    // quando a diferença está abaixo da precisão do `number` — ver
    // `atribuirDecimal`. A comparação segue a mesma tolerância.
    if (typeof novo === "number") {
      const numeroAntes = Number(antes);
      return Number.isFinite(numeroAntes) && Math.abs(numeroAntes - novo) <= Math.abs(novo) * 5e-16;
    }
    // Nas casas da coluna: a Taxa de Conversão tem 16 (1.4.9). Com 10, a taxa
    // de 14 casas da recarga contaria como igual à de 10 já gravada.
    const casas = casasDoCampo(coluna);
    const decimalAntes = decimalCanonico(antes, casas);
    return decimalAntes !== null && decimalAntes === decimalCanonico(novo, casas);
  }

  if (typeof antes === "boolean" || typeof novo === "boolean") {
    const ehVerdadeiro = (valor: unknown) =>
      valor === true || valor === 1 || valor === "1" || valor === "true";
    return ehVerdadeiro(antes) === ehVerdadeiro(novo);
  }

  const dias = [diaDe(antes), diaDe(novo)];
  if (dias[0] !== null || dias[1] !== null) return dias[0] === dias[1];

  if (typeof antes === "number" || typeof novo === "number") return Number(antes) === Number(novo);

  return String(antes) === String(novo);
}
