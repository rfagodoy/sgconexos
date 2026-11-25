/**
 * O XML das linhas de dados da planilha de Conexos, escrito à mão (1.4.27).
 *
 * A exportação no servidor não monta a planilha com o ExcelJS: ele guarda cada
 * célula como objeto, e a base inteira pede gigabytes. O ExcelJS monta só uma
 * AMOSTRA (cabeçalho, estilos, notas, aba "Dicionário", proteção), e as linhas
 * de dados são escritas aqui, no mesmo formato, com os estilos que a amostra
 * definiu para cada coluna.
 */

/** 0 → A, 25 → Z, 26 → AA. */
export function letraDaColuna(indice: number): string {
  let resto = indice + 1;
  let letras = "";
  while (resto > 0) {
    const posicao = (resto - 1) % 26;
    letras = String.fromCharCode(65 + posicao) + letras;
    resto = Math.floor((resto - 1) / 26);
  }
  return letras;
}

// Caracteres que o XML 1.0 não aceita: os de controle, menos tab, LF e CR.
// eslint-disable-next-line no-control-regex
const INVALIDOS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;
const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;" };

export function escaparXml(texto: string): string {
  return texto.replace(INVALIDOS, "").replace(/[&<>]/g, (caractere) => ESCAPES[caractere]);
}

/**
 * Uma célula. `estilo` é o índice do estilo no `styles.xml` da amostra.
 *
 * Vazio sai como célula SEM valor (só o estilo, para manter borda e cor): é o
 * que o Excel entende por célula em branco.
 */
export function celulaXml(ref: string, estilo: string | undefined, valor: unknown): string {
  const atributoEstilo = estilo ? ` s="${estilo}"` : "";
  if (valor == null || valor === "") return `<c r="${ref}"${atributoEstilo}/>`;
  if (typeof valor === "number") {
    return Number.isFinite(valor)
      ? `<c r="${ref}"${atributoEstilo}><v>${valor}</v></c>`
      : `<c r="${ref}"${atributoEstilo} t="inlineStr"><is><t>${String(valor)}</t></is></c>`;
  }
  if (typeof valor === "boolean")
    return `<c r="${ref}"${atributoEstilo} t="b"><v>${valor ? 1 : 0}</v></c>`;
  const texto = valor instanceof Date ? valor.toISOString() : String(valor);
  return `<c r="${ref}"${atributoEstilo} t="inlineStr"><is><t xml:space="preserve">${escaparXml(texto)}</t></is></c>`;
}

export interface PartesDaAba {
  /** Tudo até o fim da linha 2 (o cabeçalho), já com `<sheetData>` aberto. */
  cabeca: string;
  /** Atributos de uma linha de dados (altura), sem o número dela. */
  atributosDaLinha: string;
  /** Estilo de cada coluna numa linha de dados, na ordem das colunas. */
  estilos: Array<string | undefined>;
  /** O que vem depois das linhas, com o intervalo do filtro até `ultimaLinha`. */
  cauda: (ultimaLinha: number) => string;
}

/**
 * Separa o XML da aba que o ExcelJS gravou para a amostra: o que vem antes das
 * linhas de dados, os estilos da primeira delas e o que vem depois.
 *
 * Falha com erro, em vez de adivinhar, se o XML não tiver a forma esperada — é
 * o que acusaria uma mudança de formato numa atualização do ExcelJS.
 */
export function partesDaAba(xml: string, colunas: number): PartesDaAba {
  const abre = xml.indexOf("<sheetData>");
  const fecha = xml.lastIndexOf("</sheetData>");
  if (abre < 0 || fecha < 0) throw new Error("Aba da amostra sem <sheetData>.");
  const corpo = xml.slice(abre + "<sheetData>".length, fecha);

  const inicios: number[] = [];
  for (
    let posicao = corpo.indexOf("<row ");
    posicao >= 0 && inicios.length < 4;
    posicao = corpo.indexOf("<row ", posicao + 1)
  )
    inicios.push(posicao);
  if (inicios.length < 3) throw new Error("Aba da amostra sem linha de dados.");
  const linha3 = corpo.slice(inicios[2], inicios[3] ?? corpo.length);

  const abertura = linha3.match(/^<row ([^>]*)>/);
  if (!abertura || !/\br="3"/.test(abertura[1]))
    throw new Error("A terceira linha da amostra não é a linha 3.");
  const atributosDaLinha = abertura[1]
    .replace(/\br="3"/, "")
    .replace(/\bspans="[^"]*"/, "")
    .replace(/\s+/g, " ")
    .trim();

  const estilos = new Array<string | undefined>(colunas).fill(undefined);
  let achadas = 0;
  for (const casamento of linha3.matchAll(/<c r="([A-Z]+)3"([^>]*?)\/?>/g)) {
    let indice = 0;
    for (const ch of casamento[1]) indice = indice * 26 + (ch.charCodeAt(0) - 64);
    if (indice - 1 >= colunas) throw new Error("A amostra tem mais colunas do que o pedido.");
    estilos[indice - 1] = casamento[2].match(/\bs="(\d+)"/)?.[1];
    achadas++;
  }
  if (achadas !== colunas)
    throw new Error(`A amostra tem ${achadas} células na linha 3; eram esperadas ${colunas}.`);

  // `<dimension>` diz até onde a aba vai e é opcional: sai, porque o total de
  // linhas só se conhece no fim.
  const antes = xml.slice(0, abre).replace(/<dimension [^>]*\/>/, "");
  const depois = xml.slice(fecha);
  if (!/<autoFilter ref="[A-Z]+\d+:[A-Z]+\d+"/.test(depois))
    throw new Error("Aba da amostra sem o filtro do cabeçalho.");
  return {
    cabeca: antes + "<sheetData>" + corpo.slice(0, inicios[2]),
    atributosDaLinha,
    estilos,
    cauda: (ultimaLinha) =>
      depois.replace(/(<autoFilter ref="[A-Z]+\d+:[A-Z]+)\d+"/, `$1${ultimaLinha}"`),
  };
}
