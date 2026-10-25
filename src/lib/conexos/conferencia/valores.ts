/**
 * Valores da planilha do SharePoint e a comparação "como o Excel mostra"
 * (1.1.15). Módulo puro.
 *
 * Decisão de 15/10/2026: sem tolerância nenhuma, comparando cada valor como o
 * Excel o MOSTRA. O Excel guarda o número em ponto flutuante e exibe até 15
 * dígitos significativos — é o limite dele. Comparar os bits internos acusaria
 * "diferenças" de 0,000000000003 que ninguém vê na planilha; arredondar aos
 * centavos esconderia diferenças reais.
 *
 * Os DOIS lados são comparados na precisão que os dois de fato guardam:
 *   - 15 dígitos significativos, o limite do Excel. O sistema guarda 10 casas
 *     decimais, o que passa de 15 dígitos em qualquer valor acima de 100 mil;
 *   - 10 casas decimais, o limite do sistema (DECIMAL(28,10), migração 019). O
 *     Excel tem 298,026913709687 onde o sistema gravou 298,0269137097 — o mesmo
 *     número, cada um na sua precisão. Sem isto, todo conexo com mais de 10
 *     casas no SharePoint viraria "diferença sem motivo" (achado no teste de
 *     15/10, no Perc. Calculado de 1.046 conexos).
 * A menor diferença que ainda aparece é 0,0000000001.
 *
 * Decisão de 25/10/2026 (1.3.0), sobre a de 15/10: nas colunas em R$, menos de
 * MEIO CENTAVO por conexo conta como igual (`igualReais`). As diferenças de
 * precisão — o SharePoint com mais casas que as 10 do sistema, ou cada lado
 * arredondando a 10ª casa para um lado — geravam cards de inconsistência de
 * frações de centavo que não mudam nada que se paga. O que se acumula de linha
 * em linha continua visível nos TOTAIS por coluna, que a tela compara no
 * centavo. O Perc. Calculado, que é razão e não dinheiro, segue com a régua de
 * 15/10 (`igualNumero`), por decisão do Rafael.
 */
import { CASAS_DECIMAIS_MAX } from "@/lib/decimal";
import type { TipoValor } from "./colunas";

/** O número como o Excel o mostra: 15 dígitos significativos. */
export function excel15(n: number): number {
  return n === 0 || !Number.isFinite(n) ? n : Number(n.toPrecision(15));
}

/** Tira o valor de dentro de uma célula do ExcelJS (fórmula, rich text, link). */
export function valorDaCelula(v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (typeof v === "object" && !(v instanceof Date)) {
    const o = v as Record<string, unknown>;
    if ("error" in o) return null;
    if ("result" in o) return valorDaCelula(o.result);
    if ("richText" in o)
      return ((o.richText as Array<{ text: string }>) ?? []).map((r) => r.text).join("");
    if ("text" in o) return String(o.text ?? "");
    return null;
  }
  return v;
}

/** "1.234,56", "1234,56", "1234.56", "2,32%" → número; senão `null`. */
export function numeroDeTexto(s: string): number | null {
  let t = s.trim().replace(/\s/g, "");
  if (!t) return null;
  let pct = false;
  if (t.endsWith("%")) {
    pct = true;
    t = t.slice(0, -1);
  }
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  if (!/^[-+]?\d*\.?\d+(e[-+]?\d+)?$/i.test(t)) return null;
  const n = Number(t);
  if (!Number.isFinite(n)) return null;
  return pct ? n / 100 : n;
}

function dataIso(v: unknown): string | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  if (typeof v === "string") {
    const s = v.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  return null;
}

/**
 * Lê uma célula do SharePoint no TIPO do campo e na ESCALA do sistema.
 * Percentual: o SharePoint guarda 0,10 e o sistema 10 — multiplica por 100.
 */
export function lerValor(tipo: TipoValor, bruto: unknown): number | string | null {
  const v = valorDaCelula(bruto);
  if (v === null || v === "") return null;
  switch (tipo) {
    case "numero":
    case "pct": {
      const n = typeof v === "number" ? v : typeof v === "string" ? numeroDeTexto(v) : null;
      if (n === null) return null;
      // O valor CHEIO, sem cortar: quem iguala a precisão é a comparação
      // (`precisaoComum`). Cortar aqui para 15 dígitos e arredondar para 10
      // casas depois é arredondar duas vezes — 1801,54545454545 viraria
      // …5454, onde o sistema, que arredonda o valor cheio, gravou …5455.
      return tipo === "pct" ? n * 100 : n;
    }
    case "data":
      return dataIso(v);
    case "texto": {
      if (v instanceof Date) return v.toISOString().slice(0, 10);
      const s = String(v).trim();
      return s || null;
    }
  }
}

/**
 * Texto para comparar: sem espaço sobrando, sem diferença de caixa e com as
 * datas escritas do mesmo jeito. O SharePoint escreve "em 8/07/2014" na Origem
 * Unificada onde o sistema escreve "em 08/07/2014" — a mesma data (achado nos
 * dados reais de 09/10/2026, em 5.433 conexos). Hífen e travessão também
 * contam como o mesmo traço: "José do Egito – O Filme" × "José do Egito - O
 * Filme".
 */
export function normalizarTexto(s: unknown): string {
  return String(s ?? "")
    .replace(/[‐‑‒–—―]/g, "-")
    .replace(/\s+/g, " ")
    .replace(
      /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g,
      (_, d: string, m: string, a: string) => `${d.padStart(2, "0")}/${m.padStart(2, "0")}/${a}`,
    )
    .trim()
    .toUpperCase();
}

/** Ausente conta como 0 nas contas do RF007 (`n()` em `calculados.ts`). */
const comoNumero = (v: unknown): number => {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
};

/**
 * O número na precisão comum aos dois lados: arredondado às 10 casas do sistema
 * (do valor CHEIO, como o banco faz ao gravar) e depois aos 15 dígitos do Excel.
 */
export function precisaoComum(n: number): number {
  return excel15(Number(n.toFixed(CASAS_DECIMAIS_MAX)));
}

/** Dois números são iguais na precisão que os dois lados guardam? */
export function igualNumero(a: unknown, b: unknown): boolean {
  return precisaoComum(comoNumero(a)) === precisaoComum(comoNumero(b));
}

/** Meio centavo nas 10 casas do sistema: 0,005 × 10¹⁰. */
const MEIO_CENTAVO = 50_000_000n;

/**
 * O valor em unidades da 10ª casa, como inteiro EXATO. A diferença em `number`
 * erraria justo na fronteira: 1,005 − 1 dá 0,00499999999999989, e meio centavo
 * exato passaria por igual.
 */
const emDezCasas = (n: number): bigint => BigInt(n.toFixed(CASAS_DECIMAIS_MAX).replace(".", ""));

/**
 * Dois valores em R$ são iguais para a conferência? Iguais quando a diferença
 * é MENOR que meio centavo, nas 10 casas que o sistema guarda — meio centavo
 * exato já conta como diferente.
 */
export function igualReais(a: unknown, b: unknown): boolean {
  const d = emDezCasas(comoNumero(a)) - emDezCasas(comoNumero(b));
  return (d < 0n ? -d : d) < MEIO_CENTAVO;
}

export function igualTexto(a: unknown, b: unknown): boolean {
  return normalizarTexto(a) === normalizarTexto(b);
}

export { comoNumero };

/**
 * Valor de uma calculada como a tela mostra: dinheiro com 2 casas, e o Perc.
 * Calculado — que é uma razão, não dinheiro — com até 6 casas.
 */
export function formatarColuna(coluna: string, v: unknown): string {
  if (v === null || v === undefined || v === "") return "em branco";
  if (typeof v === "string" && Number.isNaN(Number(v))) return v;
  const n = comoNumero(v);
  if (coluna === "percCalculado")
    return n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 6 });
  return n.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
  });
}
