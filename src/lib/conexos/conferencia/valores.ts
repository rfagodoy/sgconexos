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
export function excel15(numero: number): number {
  return numero === 0 || !Number.isFinite(numero) ? numero : Number(numero.toPrecision(15));
}

/** Tira o valor de dentro de uma célula do ExcelJS (fórmula, rich text, link). */
export function valorDaCelula(celula: unknown): unknown {
  if (celula === null || celula === undefined) return null;
  if (typeof celula === "object" && !(celula instanceof Date)) {
    const objeto = celula as Record<string, unknown>;
    if ("error" in objeto) return null;
    if ("result" in objeto) return valorDaCelula(objeto.result);
    if ("richText" in objeto)
      return ((objeto.richText as Array<{ text: string }>) ?? [])
        .map((trecho) => trecho.text)
        .join("");
    if ("text" in objeto) return String(objeto.text ?? "");
    return null;
  }
  return celula;
}

/** "1.234,56", "1234,56", "1234.56", "2,32%" → número; senão `null`. */
export function numeroDeTexto(texto: string): number | null {
  let limpo = texto.trim().replace(/\s/g, "");
  if (!limpo) return null;
  let pct = false;
  if (limpo.endsWith("%")) {
    pct = true;
    limpo = limpo.slice(0, -1);
  }
  if (limpo.includes(",")) limpo = limpo.replace(/\./g, "").replace(",", ".");
  if (!/^[-+]?\d*\.?\d+(e[-+]?\d+)?$/i.test(limpo)) return null;
  const numero = Number(limpo);
  if (!Number.isFinite(numero)) return null;
  return pct ? numero / 100 : numero;
}

function dataIso(valor: unknown): string | null {
  if (valor instanceof Date)
    return Number.isNaN(valor.getTime()) ? null : valor.toISOString().slice(0, 10);
  if (typeof valor === "string") {
    const texto = valor.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(texto)) return texto.slice(0, 10);
    const partes = texto.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (partes) return `${partes[3]}-${partes[2].padStart(2, "0")}-${partes[1].padStart(2, "0")}`;
  }
  return null;
}

/**
 * Lê uma célula do SharePoint no TIPO do campo e na ESCALA do sistema.
 * Percentual: o SharePoint guarda 0,10 e o sistema 10 — multiplica por 100.
 */
export function lerValor(tipo: TipoValor, bruto: unknown): number | string | null {
  const valor = valorDaCelula(bruto);
  if (valor === null || valor === "") return null;
  switch (tipo) {
    case "numero":
    case "pct": {
      const numero =
        typeof valor === "number" ? valor : typeof valor === "string" ? numeroDeTexto(valor) : null;
      if (numero === null) return null;
      // O valor CHEIO, sem cortar: quem iguala a precisão é a comparação
      // (`precisaoComum`). Cortar aqui para 15 dígitos e arredondar para 10
      // casas depois é arredondar duas vezes — 1801,54545454545 viraria
      // …5454, onde o sistema, que arredonda o valor cheio, gravou …5455.
      return tipo === "pct" ? numero * 100 : numero;
    }
    case "data":
      return dataIso(valor);
    case "texto": {
      if (valor instanceof Date) return valor.toISOString().slice(0, 10);
      const texto = String(valor).trim();
      return texto || null;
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
export function normalizarTexto(valor: unknown): string {
  return String(valor ?? "")
    .replace(/[‐‑‒–—―]/g, "-")
    .replace(/\s+/g, " ")
    .replace(
      /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g,
      (_, dia: string, mes: string, ano: string) =>
        `${dia.padStart(2, "0")}/${mes.padStart(2, "0")}/${ano}`,
    )
    .trim()
    .toUpperCase();
}

/** Ausente conta como 0 nas contas do RF007 (`num()` em `calculados.ts`). */
const comoNumero = (valor: unknown): number => {
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : 0;
  if (typeof valor === "string" && valor.trim() !== "") {
    const numero = Number(valor);
    return Number.isFinite(numero) ? numero : 0;
  }
  return 0;
};

/**
 * O número na precisão comum aos dois lados: arredondado às 10 casas do sistema
 * (do valor CHEIO, como o banco faz ao gravar) e depois aos 15 dígitos do Excel.
 */
export function precisaoComum(numero: number): number {
  return excel15(Number(numero.toFixed(CASAS_DECIMAIS_MAX)));
}

/** Dois números são iguais na precisão que os dois lados guardam? */
export function igualNumero(esquerda: unknown, direita: unknown): boolean {
  return precisaoComum(comoNumero(esquerda)) === precisaoComum(comoNumero(direita));
}

/** Meio centavo nas 10 casas do sistema: 0,005 × 10¹⁰. */
const MEIO_CENTAVO = 50_000_000n;

/**
 * O valor em unidades da 10ª casa, como inteiro EXATO. A diferença em `number`
 * erraria justo na fronteira: 1,005 − 1 dá 0,00499999999999989, e meio centavo
 * exato passaria por igual.
 */
const emDezCasas = (numero: number): bigint =>
  BigInt(numero.toFixed(CASAS_DECIMAIS_MAX).replace(".", ""));

/**
 * Dois valores em R$ são iguais para a conferência? Iguais quando a diferença
 * é MENOR que meio centavo, nas 10 casas que o sistema guarda — meio centavo
 * exato já conta como diferente.
 */
export function igualReais(esquerda: unknown, direita: unknown): boolean {
  const diferenca = emDezCasas(comoNumero(esquerda)) - emDezCasas(comoNumero(direita));
  return (diferenca < 0n ? -diferenca : diferenca) < MEIO_CENTAVO;
}

export function igualTexto(esquerda: unknown, direita: unknown): boolean {
  return normalizarTexto(esquerda) === normalizarTexto(direita);
}

export { comoNumero };

/**
 * Valor de uma calculada como a tela mostra: dinheiro com 2 casas, e o Perc.
 * Calculado — que é uma razão, não dinheiro — com até 6 casas.
 */
export function formatarColuna(coluna: string, valor: unknown): string {
  if (valor === null || valor === undefined || valor === "") return "em branco";
  if (typeof valor === "string" && Number.isNaN(Number(valor))) return valor;
  const numero = comoNumero(valor);
  if (coluna === "percCalculado")
    return numero.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 6 });
  return numero.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
  });
}
