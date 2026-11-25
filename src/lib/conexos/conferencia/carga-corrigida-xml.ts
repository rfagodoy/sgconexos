/**
 * O XML da CARGA CORRIGIDA (1.4.0). Módulo PURO, testado sem banco.
 *
 * A carga corrigida é a planilha da carga, guardada na Auditoria, com só as
 * células corrigidas trocadas. O arquivo NÃO é remontado (ExcelJS lendo e
 * gravando 168 mil linhas perderia formatação, datas e comentários, e não
 * caberia na memória do servidor): o zip é copiado entrada por entrada, e a
 * aba da carga passa por um filtro de texto que reescreve só as linhas
 * corrigidas. O resto do arquivo fica igual, byte a byte.
 *
 * Aqui ficam as peças desse filtro: o estilo de cada cor (clonado do estilo
 * original da célula, para manter formato de número e bordas), a célula
 * reescrita, os comentários e as abas novas ("Correções" e "Legenda").
 */

/** As cores da legenda. A letra também identifica a cor em preto e branco. */
export const CORES = {
  funcao: {
    argb: "FFFFE699",
    nome: "Amarelo",
    letra: "F",
    titulo: "Função (Forma de Participação)",
    descricao: "Trocada por uma função com o Considerar com que o SharePoint calcula o conexo.",
  },
  contrato: {
    argb: "FFBDD7EE",
    nome: "Azul",
    letra: "C",
    titulo: "Contrato de venda",
    descricao: "Instrumento de Licenciamento preenchido, para a carga criar o contrato de venda.",
  },
  insumo: {
    argb: "FFC6EFCE",
    nome: "Verde",
    letra: "V",
    titulo: "Valor usado no cálculo",
    descricao:
      "Trocado pelo valor do SharePoint (Variação, Situação, Deduções, Taxa de conversão…).",
  },
  pendente: {
    argb: "FFE7E6E6",
    nome: "Cinza",
    letra: "P",
    titulo: "Pendente",
    descricao:
      "Sem correção segura: a aba Conexos não foi mexida. Corrija no SharePoint ou analise.",
  },
} as const;

export type CorCorrecao = keyof typeof CORES;

/** Letra da coluna do Excel (1 → A, 27 → AA). */
export function letraColuna(numero: number): string {
  let letras = "";
  for (let resto = numero; resto > 0; resto = Math.floor((resto - 1) / 26))
    letras = String.fromCharCode(65 + ((resto - 1) % 26)) + letras;
  return letras;
}

/** Número da coluna (A → 1, AA → 27). */
export function numeroColuna(letras: string): number {
  let numero = 0;
  for (const ch of letras) numero = numero * 26 + (ch.charCodeAt(0) - 64);
  return numero;
}

/** Caracteres de controle que o XML não aceita (fora tab, LF e CR). */
const proibidoNoXml = (ch: string) => {
  const codigo = ch.charCodeAt(0);
  return codigo < 32 && codigo !== 9 && codigo !== 10 && codigo !== 13;
};

export function escaparXml(texto: string): string {
  return [...texto]
    .filter((ch) => !proibidoNoXml(ch))
    .join("")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function desescaparXml(texto: string): string {
  return texto
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, decimal: string) => String.fromCodePoint(Number(decimal)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hexa: string) => String.fromCodePoint(parseInt(hexa, 16)))
    .replace(/&amp;/g, "&");
}

/** O texto de um `<si>` ou `<is>`: as `<t>` juntas, sem a fonética (`<rPh>`). */
function textoDeRuns(xml: string): string {
  const semFonetica = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "");
  let out = "";
  for (const encontrado of semFonetica.matchAll(
    /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g,
  ))
    out += encontrado[1] ? desescaparXml(encontrado[1]) : "";
  return out;
}

/** As strings compartilhadas, na ordem do índice. */
export function lerStringsCompartilhadas(xml: string): string[] {
  const out: string[] = [];
  for (const encontrado of xml.matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g))
    out.push(textoDeRuns(encontrado[1] ?? ""));
  return out;
}

// ── Estilos ─────────────────────────────────────────────────────────────────

/** Os estilos fixos das abas novas. */
export interface EstilosFixos {
  cabecalho: number;
  texto: number;
  titulo: number;
  cor: Record<CorCorrecao, number>;
}

/**
 * Acrescenta ao `styles.xml` o que a carga corrigida usa. O estilo de uma
 * célula corrigida é o ORIGINAL dela com outro preenchimento: mantém o formato
 * de número, a borda e a proteção.
 */
export class EstilosCorrecao {
  private readonly xfs: string[];
  private readonly fillsNovos: string[] = [];
  private readonly fontesNovas: string[] = [];
  private readonly xfsNovos: string[] = [];
  private readonly clones = new Map<string, number>();
  private readonly fillDaCor = new Map<CorCorrecao, number>();
  private readonly fills0: number;
  private readonly fontes0: number;
  readonly fixos: EstilosFixos;

  constructor(private readonly xml: string) {
    const cellXfs = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml);
    if (!cellXfs) throw new Error("styles.xml sem cellXfs");
    this.xfs = [...cellXfs[1].matchAll(/<xf\b[^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g)].map(
      (encontrado) => encontrado[0],
    );
    this.fills0 = Number(/<fills\b[^>]*\bcount="(\d+)"/.exec(xml)?.[1] ?? 0);
    this.fontes0 = Number(/<fonts\b[^>]*\bcount="(\d+)"/.exec(xml)?.[1] ?? 0);
    if (
      !/<fills\b[^>]*>[\s\S]*?<\/fills>/.test(xml) ||
      !/<fonts\b[^>]*>[\s\S]*?<\/fonts>/.test(xml)
    )
      throw new Error("styles.xml sem fills ou fonts");

    const fonteBrancaNegrito = this.fonte(
      '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>',
    );
    const fonteTitulo = this.fonte('<font><b/><sz val="13"/><name val="Calibri"/></font>');
    const azul = this.fill("FF1F4E79");
    const xf = (definicao: string) => this.xfs.length + this.xfsNovos.push(definicao) - 1;
    const cor = {} as Record<CorCorrecao, number>;
    for (const corCorrecao of Object.keys(CORES) as CorCorrecao[])
      cor[corCorrecao] = xf(
        `<xf numFmtId="0" fontId="0" fillId="${this.fillCor(corCorrecao)}" borderId="0" xfId="0" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="top"/></xf>`,
      );
    this.fixos = {
      cabecalho: xf(
        `<xf numFmtId="0" fontId="${fonteBrancaNegrito}" fillId="${azul}" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>`,
      ),
      texto: xf(
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>',
      ),
      titulo: xf(
        `<xf numFmtId="0" fontId="${fonteTitulo}" fillId="0" borderId="0" xfId="0" applyFont="1"/>`,
      ),
      cor,
    };
  }

  private fonte(xml: string): number {
    return this.fontes0 + this.fontesNovas.push(xml) - 1;
  }

  private fill(argb: string): number {
    return (
      this.fills0 +
      this.fillsNovos.push(
        `<fill><patternFill patternType="solid"><fgColor rgb="${argb}"/><bgColor indexed="64"/></patternFill></fill>`,
      ) -
      1
    );
  }

  private fillCor(cor: CorCorrecao): number {
    let indice = this.fillDaCor.get(cor);
    if (indice === undefined) {
      indice = this.fill(CORES[cor].argb);
      this.fillDaCor.set(cor, indice);
    }
    return indice;
  }

  /** O estilo da célula corrigida: o original (`s`) com a cor. */
  estilo(original: number, cor: CorCorrecao): number {
    const chave = `${original}:${cor}`;
    const ja = this.clones.get(chave);
    if (ja !== undefined) return ja;
    const base =
      this.xfs[original] ??
      this.xfs[0] ??
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>';
    const fill = this.fillCor(cor);
    let novo = /\bfillId="\d+"/.test(base)
      ? base.replace(/\bfillId="\d+"/, `fillId="${fill}"`)
      : base.replace(/^<xf\b/, `<xf fillId="${fill}"`);
    novo = /\bapplyFill="[^"]*"/.test(novo)
      ? novo.replace(/\bapplyFill="[^"]*"/, 'applyFill="1"')
      : novo.replace(/^<xf\b/, '<xf applyFill="1"');
    const i = this.xfs.length + this.xfsNovos.push(novo) - 1;
    this.clones.set(chave, i);
    return i;
  }

  /** O `styles.xml` com tudo o que foi acrescentado. */
  paraXml(): string {
    const acrescentar = (xml: string, tag: string, novos: string[], total: number) =>
      novos.length
        ? xml.replace(
            new RegExp(`(<${tag}\\b[^>]*\\bcount=")\\d+("[^>]*>)([\\s\\S]*?)(</${tag}>)`),
            (_m, antesDoTotal: string, depoisDoTotal: string, meio: string, fim: string) =>
              `${antesDoTotal}${total}${depoisDoTotal}${meio}${novos.join("")}${fim}`,
          )
        : xml;
    let out = acrescentar(
      this.xml,
      "fonts",
      this.fontesNovas,
      this.fontes0 + this.fontesNovas.length,
    );
    out = acrescentar(out, "fills", this.fillsNovos, this.fills0 + this.fillsNovos.length);
    out = acrescentar(out, "cellXfs", this.xfsNovos, this.xfs.length + this.xfsNovos.length);
    return out;
  }
}

// ── Células ─────────────────────────────────────────────────────────────────

/** Uma célula como está no XML da aba. */
export interface CelulaXml {
  coluna: number;
  /** Atributos sem o `r` (`s="3" t="s"`). */
  atributos: string;
  conteudo: string | null;
}

const RE_CELULA = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;

export function celulasDaLinha(linha: string): (CelulaXml & { inicio: number; fim: number })[] {
  const out: (CelulaXml & { inicio: number; fim: number })[] = [];
  for (const encontrado of linha.matchAll(RE_CELULA)) {
    const ref = /\br="([A-Z]+)\d+"/.exec(encontrado[1]);
    if (!ref) continue;
    out.push({
      coluna: numeroColuna(ref[1]),
      atributos: encontrado[1].replace(/\s*\br="[A-Z]+\d+"/, ""),
      conteudo: encontrado[2] ?? null,
      inicio: encontrado.index!,
      fim: encontrado.index! + encontrado[0].length,
    });
  }
  return out;
}

/** O estilo (`s`) de uma célula, ou 0. */
export function estiloDaCelula(celula: Pick<CelulaXml, "atributos"> | undefined): number {
  return Number(/\bs="(\d+)"/.exec(celula?.atributos ?? "")?.[1] ?? 0);
}

/** O texto que a célula mostra (sem formatação de número). */
export function textoDaCelula(
  celula: CelulaXml | undefined,
  compartilhadas: readonly string[],
): string {
  if (!celula?.conteudo) return "";
  const tipo = /\bt="([^"]+)"/.exec(celula.atributos)?.[1];
  if (tipo === "inlineStr") return textoDeRuns(celula.conteudo);
  const valor = /<v>([\s\S]*?)<\/v>/.exec(celula.conteudo)?.[1];
  if (valor === undefined) return "";
  if (tipo === "s") return compartilhadas[Number(valor)] ?? "";
  return desescaparXml(valor);
}

/** A célula nova: texto vai como string inline; número, como número. */
export function celulaXml(ref: string, estilo: number, valor: string | number | null): string {
  const atributoEstilo = estilo ? ` s="${estilo}"` : "";
  if (valor === null || valor === "") return `<c r="${ref}"${atributoEstilo}/>`;
  if (typeof valor === "number") return `<c r="${ref}"${atributoEstilo}><v>${valor}</v></c>`;
  return `<c r="${ref}"${atributoEstilo} t="inlineStr"><is><t xml:space="preserve">${escaparXml(valor)}</t></is></c>`;
}

/** O número da linha (`<row r="12" …>`), ou null. */
export function numeroDaLinha(linha: string): number | null {
  const encontrado = /^<row\b[^>]*?\br="(\d+)"/.exec(linha);
  return encontrado ? Number(encontrado[1]) : null;
}

export interface TrocaNaLinha {
  coluna: number;
  /** null = só pinta (o cabeçalho): mantém o conteúdo. */
  valor: string | number | null;
  cor: CorCorrecao;
}

/**
 * Reescreve uma `<row>`: troca (ou cria) as células pedidas, com o estilo da
 * cor. Devolve a linha nova e as células como estavam, para o "antes".
 */
export function reescreverLinha(
  linha: string,
  num: number,
  trocas: readonly TrocaNaLinha[],
  estilos: EstilosCorrecao,
): { xml: string; antes: Map<number, CelulaXml> } {
  const antes = new Map<number, CelulaXml>();
  let xml = linha;
  if (/^<row\b[^>]*\/>$/.test(xml)) xml = xml.replace(/\/>$/, "></row>");
  for (const troca of [...trocas].sort((trocaA, trocaB) => trocaA.coluna - trocaB.coluna)) {
    const celulas = celulasDaLinha(xml);
    const atual = celulas.find((celula) => celula.coluna === troca.coluna);
    const ref = `${letraColuna(troca.coluna)}${num}`;
    if (atual) {
      antes.set(troca.coluna, {
        coluna: atual.coluna,
        atributos: atual.atributos,
        conteudo: atual.conteudo,
      });
      const estilo = estilos.estilo(estiloDaCelula(atual), troca.cor);
      const outros = atual.atributos.replace(/\s*\bs="\d+"/, "").trim();
      const nova =
        troca.valor === null
          ? `<c r="${ref}"${outros ? ` ${outros}` : ""} s="${estilo}"${
              atual.conteudo === null ? "/>" : `>${atual.conteudo}</c>`
            }`
          : celulaXml(ref, estilo, troca.valor);
      xml = xml.slice(0, atual.inicio) + nova + xml.slice(atual.fim);
      continue;
    }
    const estilo = estilos.estilo(0, troca.cor);
    const nova = celulaXml(ref, estilo, troca.valor);
    const depois = celulas.find((celula) => celula.coluna > troca.coluna);
    const pos = depois ? depois.inicio : xml.lastIndexOf("</row>");
    xml = xml.slice(0, pos) + nova + xml.slice(pos);
  }
  return { xml, antes };
}

// ── Comentários ─────────────────────────────────────────────────────────────

export interface Comentario {
  linha: number;
  coluna: number;
  texto: string;
}

export const AUTOR_COMENTARIO = "SGConexos";

function comentarioXml(comentario: Comentario, autor: number): string {
  return (
    `<comment ref="${letraColuna(comentario.coluna)}${comentario.linha}" authorId="${autor}"><text>` +
    `<r><rPr><b/><sz val="8"/><rFont val="Calibri"/></rPr><t xml:space="preserve">${escaparXml(AUTOR_COMENTARIO)}:</t></r>` +
    `<r><rPr><sz val="8"/><rFont val="Calibri"/></rPr><t xml:space="preserve">\n${escaparXml(comentario.texto)}</t></r>` +
    `</text></comment>`
  );
}

function formaVml(comentario: Comentario, id: number): string {
  const linhas = comentario.texto.split("\n").length + 1;
  const altura = Math.min(18, Math.max(4, Math.ceil(linhas * 1.6)));
  return (
    `<v:shape id="_x0000_s${id}" type="#_x0000_t202" style='position:absolute;margin-left:80pt;margin-top:2pt;width:260pt;height:${altura * 12}pt;z-index:${id};visibility:hidden' fillcolor="infoBackground [80]" strokecolor="none [81]" o:insetmode="auto">` +
    `<v:fill color2="infoBackground [80]"/><v:shadow color="none [81]" obscured="t"/><v:path o:connecttype="none"/>` +
    `<v:textbox style='mso-direction-alt:auto'><div style='text-align:left'></div></v:textbox>` +
    `<x:ClientData ObjectType="Note"><x:MoveWithCells/><x:SizeWithCells/>` +
    `<x:Anchor>${comentario.coluna}, 15, ${comentario.linha - 1}, 2, ${comentario.coluna + 4}, 15, ${comentario.linha - 1 + altura}, 4</x:Anchor>` +
    `<x:AutoFill>False</x:AutoFill><x:Row>${comentario.linha - 1}</x:Row><x:Column>${comentario.coluna - 1}</x:Column></x:ClientData></v:shape>`
  );
}

const SHAPETYPE =
  `<v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe">` +
  `<v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/></v:shapetype>`;

/** Os comentários entram num `comments*.xml` que já existe. */
export function acrescentarComentarios(xml: string, novos: readonly Comentario[]): string {
  if (!novos.length) return xml;
  const autores = [
    ...(/<authors>([\s\S]*?)<\/authors>/.exec(xml)?.[1] ?? "").matchAll(
      /<author>([\s\S]*?)<\/author>/g,
    ),
  ].map((encontrado) => desescaparXml(encontrado[1]));
  let autor = autores.indexOf(AUTOR_COMENTARIO);
  let out = xml;
  if (autor < 0) {
    autor = autores.length;
    out = /<authors\/>/.test(out)
      ? out.replace("<authors/>", `<authors><author>${AUTOR_COMENTARIO}</author></authors>`)
      : out.replace("</authors>", `<author>${AUTOR_COMENTARIO}</author></authors>`);
  }
  const lista = novos.map((comentario) => comentarioXml(comentario, autor)).join("");
  return /<commentList\/>/.test(out)
    ? out.replace("<commentList/>", `<commentList>${lista}</commentList>`)
    : out.replace("</commentList>", `${lista}</commentList>`);
}

export function comentariosNovos(novos: readonly Comentario[]): string {
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<comments xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><authors><author>${AUTOR_COMENTARIO}</author></authors>` +
    `<commentList>${novos.map((comentario) => comentarioXml(comentario, 0)).join("")}</commentList></comments>`
  );
}

/**
 * Os blocos de 1.024 números de forma que o desenho usa (`<o:idmap data>`):
 * com mais de mil comentários as formas passam do primeiro bloco, e o Excel
 * só reconhece as dos blocos declarados.
 */
export function blocosVml(maiorId: number, menorId = 1024): string {
  const out: number[] = [];
  for (
    let bloco = Math.max(1, Math.floor(menorId / 1024));
    bloco <= Math.floor(maiorId / 1024);
    bloco++
  )
    out.push(bloco);
  return out.join(",");
}

/** As formas dos comentários entram num VML que já existe. */
export function acrescentarVml(
  xml: string,
  novos: readonly Comentario[],
  primeiroId: number,
): string {
  if (!novos.length) return xml;
  const formas = novos.map((comentario, i) => formaVml(comentario, primeiroId + i)).join("");
  const comTipo = /_x0000_t202/.test(xml) ? formas : SHAPETYPE + formas;
  const fim = xml.lastIndexOf("</xml>");
  const out = fim < 0 ? xml + comTipo : xml.slice(0, fim) + comTipo + xml.slice(fim);
  const blocos = blocosVml(primeiroId + novos.length - 1);
  return /<o:idmap\b[^>]*\bdata="[^"]*"/.test(out)
    ? out.replace(/(<o:idmap\b[^>]*\bdata=")[^"]*(")/, `$1${blocos}$2`)
    : out;
}

export function vmlNovo(novos: readonly Comentario[], primeiroId: number): string {
  return (
    `<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">` +
    `<o:shapelayout v:ext="edit"><o:idmap v:ext="edit" data="${blocosVml(primeiroId + novos.length - 1)}"/></o:shapelayout>` +
    SHAPETYPE +
    novos.map((comentario, i) => formaVml(comentario, primeiroId + i)).join("") +
    `</xml>`
  );
}

/** O maior número de forma (`_x0000_s1025`) já usado num VML. */
export function maiorIdVml(xml: string): number {
  let max = 0;
  for (const encontrado of xml.matchAll(/_x0000_s(\d+)/g))
    max = Math.max(max, Number(encontrado[1]));
  return max;
}

/**
 * Onde o `<legacyDrawing>` entra na aba: depois do que vem antes dele no
 * esquema (`drawing`), antes do que vem depois.
 */
export function inserirLegacyDrawing(cauda: string, rid: string): string {
  if (/<legacyDrawing\b/.test(cauda)) return cauda;
  const tag = `<legacyDrawing r:id="${rid}"/>`;
  const antesDe =
    /<(legacyDrawingHF|drawingHF|picture|oleObjects|controls|webPublishItems|tableParts|extLst)\b/.exec(
      cauda,
    );
  const pos = antesDe ? antesDe.index : cauda.lastIndexOf("</worksheet>");
  return cauda.slice(0, pos) + tag + cauda.slice(pos);
}

// ── Abas novas ──────────────────────────────────────────────────────────────

export interface CelulaAba {
  v: string | number | null;
  s?: number;
}

/** Uma aba simples: valores, larguras, congelamento e filtro. */
export function abaXml(
  linhas: readonly (readonly CelulaAba[])[],
  opcoes: { larguras: readonly number[]; congelarLinhas?: number; filtroNaLinha?: number },
): string {
  // `reduce`, não `Math.max(...)`: o spread passa um argumento por linha, e os
  // 167.850 pendentes da aba Correções estouraram a pilha do V8 (28/10/2026).
  const ncol = linhas.reduce((maior, linha) => Math.max(maior, linha.length), 1);
  const ultima = letraColuna(ncol);
  const views = opcoes.congelarLinhas
    ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${opcoes.congelarLinhas}" topLeftCell="A${opcoes.congelarLinhas + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
    : `<sheetViews><sheetView workbookViewId="0"/></sheetViews>`;
  const cols = `<cols>${opcoes.larguras.map((largura, i) => `<col min="${i + 1}" max="${i + 1}" width="${largura}" customWidth="1"/>`).join("")}</cols>`;
  const dados = linhas
    .map(
      (linha, i) =>
        `<row r="${i + 1}">${linha.map((celula, j) => celulaXml(`${letraColuna(j + 1)}${i + 1}`, celula.s ?? 0, celula.v)).join("")}</row>`,
    )
    .join("");
  const filtro =
    opcoes.filtroNaLinha && linhas.length > opcoes.filtroNaLinha
      ? `<autoFilter ref="A${opcoes.filtroNaLinha}:${ultima}${linhas.length}"/>`
      : "";
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<dimension ref="A1:${ultima}${Math.max(1, linhas.length)}"/>${views}<sheetFormatPr defaultRowHeight="15"/>${cols}` +
    `<sheetData>${dados}</sheetData>${filtro}` +
    `<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>`
  );
}
