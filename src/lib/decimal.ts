/**
 * Número DECIMAL exato, carregado como TEXTO.
 *
 * Os valores do sistema são `DECIMAL(28,10)` no banco (migração 019): 18
 * dígitos antes da vírgula e 10 depois. O `number` do JavaScript guarda ~15
 * dígitos significativos no total, e com 10 casas isso só cobre valores abaixo
 * de 100 mil — 1.234.567,1234567891 viraria 1.234.567,1234567892. Por isso o
 * valor viaja como texto do banco até a tela e da tela até o banco, e as
 * funções daqui fazem sobre o texto o que o sistema precisa: ler, arredondar,
 * comparar casas e formatar em português.
 *
 * ── O que NÃO passa por aqui: as contas ─────────────────────────────────────
 * O RF007 continua calculando em ponto flutuante (`Number(texto)`), no banco e
 * no navegador, como o Excel de onde ele veio. Ver a migração 019.
 *
 * ── Forma canônica ────────────────────────────────────────────────────────────
 * `"-1234.5"`: ponto decimal, sem separador de milhar, sem expoente, sem zeros
 * sobrando (nem à esquerda, nem no fim das casas), sem "-0". É o que o banco
 * recebe (`CAST(@p AS DECIMAL(28,10))`) e o que as funções daqui devolvem.
 */

/** Casas decimais que o sistema guarda (a escala do `DECIMAL(28,10)`). */
export const CASAS_DECIMAIS_MAX = 10;

/**
 * Casas da Taxa de Conversão (1.4.9, migração 043: `DECIMAL(34,16)`). O
 * SharePoint guarda a taxa com até 14 casas (4,17961224375275), e com 10 o
 * Valor Bruto em R$ saía até R$ 0,0004 diferente por conexo — R$ 0,89 na soma
 * da carga. 16 cobre os 15 dígitos do Excel numa taxa abaixo de 0,1.
 */
export const CASAS_TAXA_CONVERSAO = 16;

/**
 * Os nomes da Taxa de Conversão em cada camada: a coluna do banco, a chave do
 * conexo e o id da coluna da grade/planilha.
 */
const CAMPOS_TAXA_CONVERSAO: ReadonlySet<string> = new Set([
  "taxa_conversao",
  "taxaConversao",
  "contratoVendaTaxaConversao",
]);

/**
 * Casas que o banco guarda para o campo — 16 na Taxa de Conversão, 10 nos
 * demais. Aceita o nome em qualquer camada (ver `CAMPOS_TAXA_CONVERSAO`).
 */
export function casasDoCampo(campo: string | undefined): number {
  return campo !== undefined && CAMPOS_TAXA_CONVERSAO.has(campo)
    ? CASAS_TAXA_CONVERSAO
    : CASAS_DECIMAIS_MAX;
}

/** Dígitos antes da vírgula que cabem no `DECIMAL(28,10)`. */
export const DIGITOS_INTEIROS_MAX = 18;

/** Dígitos significativos que uma célula NUMÉRICA do Excel guarda. */
export const DIGITOS_EXCEL = 15;

/** Texto decimal canônico (ver o topo do arquivo). */
export type Decimal = string;

interface Partes {
  negativo: boolean;
  /** Só dígitos, sem zeros à esquerda ("" = zero). */
  inteiro: string;
  /** Só dígitos, sem zeros à direita ("" = sem casas). */
  casas: string;
}

function montar({ negativo, inteiro, casas }: Partes): Decimal {
  const i = inteiro.replace(/^0+/, "") || "0";
  const decimais = casas.replace(/0+$/, "");
  const texto = decimais ? `${i}.${decimais}` : i;
  return negativo && texto !== "0" ? `-${texto}` : texto;
}

/**
 * Lê texto com PONTO decimal, com ou sem expoente ("1234.5", "-0.015",
 * "1.5e-7", "1E+21"). É o formato do `String(numero)` do JavaScript e do
 * `CONVERT(VARCHAR, decimal)` do SQL Server. `null` quando não é número.
 */
function partesDeTextoComPonto(texto: string): Partes | null {
  const partes = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(texto.trim());
  if (!partes || (!partes[2] && !partes[3])) return null;
  const negativo = partes[1] === "-";
  let digitos = (partes[2] ?? "") + (partes[3] ?? "");
  let ponto = (partes[2] ?? "").length;
  const exp = partes[4] ? Number(partes[4]) : 0;
  ponto += exp;
  if (ponto < 0) {
    digitos = "0".repeat(-ponto) + digitos;
    ponto = 0;
  } else if (ponto > digitos.length) {
    digitos = digitos + "0".repeat(ponto - digitos.length);
  }
  return { negativo, inteiro: digitos.slice(0, ponto), casas: digitos.slice(ponto) };
}

/** Texto canônico, ou `null` se não for número. Aceita expoente. */
export function decimalDeTexto(texto: string): Decimal | null {
  const partes = partesDeTextoComPonto(texto);
  return partes ? montar(partes) : null;
}

/**
 * Número do JavaScript → texto canônico, pela representação mais curta que o
 * JavaScript dá (`String(numero)`): 0,1 + 0,2 sai "0.30000000000000004", 2,125 sai
 * "2.125". É o número de uma célula numérica do Excel, que já chega limitado a
 * 15 dígitos pelo próprio Excel.
 */
export function decimalDeNumero(numero: number): Decimal | null {
  return Number.isFinite(numero) ? decimalDeTexto(String(numero)) : null;
}

/** Valor que veio do banco (`CONVERT(VARCHAR, …)`), de um número ou nulo. */
export function decimalDoBanco(valor: unknown): Decimal | null {
  if (valor == null || valor === "") return null;
  if (typeof valor === "number") return decimalDeNumero(valor);
  return decimalDeTexto(String(valor));
}

/** Quantas casas decimais o valor tem, sem contar zeros no fim. */
export function casasDe(valor: Decimal): number {
  const i = valor.indexOf(".");
  return i < 0 ? 0 : valor.length - i - 1;
}

/** Dígitos significativos (sem sinal, sem zeros à esquerda nem à direita). */
export function digitosSignificativos(valor: Decimal): number {
  const digitos = valor.replace("-", "").replace(".", "").replace(/^0+/, "").replace(/0+$/, "");
  return digitos.length;
}

/** Dígitos antes da vírgula (0 para "0.5"). */
export function digitosInteiros(valor: Decimal): number {
  const i = valor.replace("-", "").split(".")[0].replace(/^0+/, "");
  return i.length;
}

/**
 * Arredonda a `casas` casas, meio para LONGE DO ZERO (1,005 → 1,01 e
 * −1,005 → −1,01) — a convenção de moeda e a do Excel. Exato: opera sobre
 * os dígitos.
 */
export function arredondarDecimal(valor: Decimal, casas: number): Decimal {
  const partes = partesDeTextoComPonto(valor);
  if (!partes) return valor;
  if (partes.casas.length <= casas) return montar(partes);
  const mantidas = partes.inteiro + partes.casas.slice(0, casas);
  const sobe = partes.casas.charCodeAt(casas) >= 53; // "5"
  let digitos = BigInt(mantidas || "0");
  if (sobe) digitos += 1n;
  const texto = digitos.toString().padStart(casas + 1, "0");
  const inteiro = texto.slice(0, texto.length - casas);
  const decimais = casas ? texto.slice(texto.length - casas) : "";
  return montar({ negativo: partes.negativo, inteiro, casas: decimais });
}

/**
 * Texto no formato BRASILEIRO → canônico: "1.234,56", "R$ 1.234,56",
 * "12,5%", "-0,015". A mesma leitura de `parseNumberBR`: ponto seguido de
 * três dígitos é separador de milhar ("1.234" = mil duzentos e trinta e
 * quatro), vírgula é a decimal.
 */
export function decimalDeTextoBR(texto: string): Decimal | null {
  if (!texto) return null;
  const limpo = texto
    .replace(/\s/g, "")
    .replace(/R\$/i, "")
    .replace(/%/g, "")
    .replace(/\.(?=\d{3}(\D|$))/g, "")
    .replace(",", ".");
  return decimalDeTexto(limpo);
}

/**
 * Formata em português: "1.234.567,1234567891". Arredonda a `maxCasas` e
 * completa com zeros até `minCasas` (1500 com 2..10 → "1.500,00").
 */
export function formatarDecimalBR(
  valor: Decimal,
  minCasas: number,
  maxCasas: number,
  agrupar = true,
): string {
  const partes = partesDeTextoComPonto(arredondarDecimal(valor, maxCasas));
  if (!partes) return valor;
  const inteiro = partes.inteiro.replace(/^0+/, "") || "0";
  const casas = partes.casas.replace(/0+$/, "").padEnd(minCasas, "0");
  const agrupado = agrupar ? inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, ".") : inteiro;
  const texto = casas ? `${agrupado},${casas}` : agrupado;
  const zero = /^[0.,]+$/.test(texto);
  return partes.negativo && !zero ? `-${texto}` : texto;
}

/** `true` quando o valor cabe no `DECIMAL(28,10)` (18 dígitos inteiros). */
export function cabeNoBanco(valor: Decimal): boolean {
  return digitosInteiros(valor) <= DIGITOS_INTEIROS_MAX;
}

/**
 * Divide por 100 sem conta: desloca a vírgula ("12.5" → "0.125"). É o
 * percentual digitado ("12,5%") virando a fração que o banco guarda.
 */
export function dividirPor100(valor: Decimal): Decimal {
  const partes = partesDeTextoComPonto(valor);
  if (!partes) return valor;
  const inteiro = partes.inteiro.padStart(2, "0");
  return montar({
    negativo: partes.negativo,
    inteiro: inteiro.slice(0, -2),
    casas: inteiro.slice(-2) + partes.casas,
  });
}

/**
 * Multiplica por 100 sem conta: desloca a vírgula ("0.0232" → "2.32"). É a
 * fração virando o percentual que a pessoa digita.
 */
export function multiplicarPor100(valor: Decimal): Decimal {
  const partes = partesDeTextoComPonto(valor);
  if (!partes) return valor;
  const casas = partes.casas.padEnd(2, "0");
  return montar({
    negativo: partes.negativo,
    inteiro: partes.inteiro + casas.slice(0, 2),
    casas: casas.slice(2),
  });
}

/** Troca o sinal sem conta ("12.5" → "-12.5"). É o que o estorno faz. */
export function negarDecimal(valor: Decimal): Decimal {
  const partes = partesDeTextoComPonto(valor);
  return partes ? montar({ ...partes, negativo: !partes.negativo }) : valor;
}
