import {
  CASAS_TAXA_CONVERSAO,
  decimalDoBanco,
  DIGITOS_EXCEL,
  digitosSignificativos,
  formatarDecimalBR,
} from "@/lib/decimal";
// Só o TIPO vem de cara (1.4.24). A biblioteca (937 KB) é carregada na hora de
// montar uma planilha — `carregarExcelJS` —, e não junto com a tela: quem abre
// a grade para consultar não paga por um exportador que não vai usar.
import type ExcelJS from "exceljs";

/** A biblioteca ExcelJS, carregada sob demanda. */
export async function carregarExcelJS(): Promise<typeof ExcelJS> {
  return (await import("exceljs")).default;
}
import JSZip from "jszip";
import type { ConexoRow } from "./derive";
import { CONVENCOES, FORMULAS, NOTA_COLUNAS, notaPlanilha } from "./formulas-didaticas";

const HEADER_BG = "FF1F4E79";
const HEADER_FG = "FFFFFFFF";
const READONLY_BG = "FFF2F2F2";
/** Listras da coluna calculada: aceita colar, mas a importação ignora. */
const CALCULADA_LISTRA = "FFD6D9DE";
const EDITABLE_BG = "FFFFFFFF";
/** Cabeçalho das colunas que o importador EXIGE — destacado do azul padrão. */
const HEADER_BG_OBRIGATORIA = "FFB45309";

export interface ExportCol {
  id: string;
  header: string;
  getValue: (row: ConexoRow) => unknown;
  /** Quando true: célula branca e desbloqueada (editável via reimportação). */
  editable?: boolean;
  /** Campo calculado pelo sistema: NUNCA editável, nem nas linhas em branco. */
  computed?: boolean;
  /** Tipo da coluna — define formato numérico/alinhamento na planilha. */
  type?: "text" | "number" | "money" | "percent" | "date" | "enum";
}

/**
 * Os dois propósitos do arquivo, que antes vinham misturados num só.
 *
 * O que decide inclusão x atualização na reimportação é a coluna ID: linha com
 * ID atualiza o conexo, linha sem ID cria um novo. O arquivo antigo trazia as
 * duas coisas — linhas reais com ID e dez linhas vazias no rodapé —, então um
 * caractere perdido no fim de uma planilha de atualização criava um conexo do
 * nada. Separar os modos é separar a intenção.
 */
export type ModoExport = "dados" | "modelo";

/**
 * Linhas em branco formatadas no modelo. É ponto de partida, NÃO teto: a aba é
 * protegida, mas a trava de cada coluna é ESTILO DA COLUNA (ver `modelo` em
 * `buildConexosWorkbook`), então colar mais linhas por baixo continua valendo.
 *
 * Não adianta subir muito este número. Cada célula carrega borda, cor, formato e
 * alinhamento, e a montagem acontece no NAVEGADOR. Medido com ~64 colunas:
 *
 *     1.000 linhas ....... 0,1s montar, 1,2s gravar,  50 MB de heap
 *    10.000 linhas ....... 1,0s montar, 9,9s gravar, 370 MB de heap
 *    50.000 linhas ....... estoura o heap
 *
 * Para um arquivo com centenas de milhares de linhas o caminho é outro: escrita
 * em fluxo no servidor. Desde a 1.4.27 é o que a tela faz acima de 10 mil
 * linhas (`exportacao-planilha.ts`), com a mesma formatação daqui.
 */
const LINHAS_MODELO = 1000;

/**
 * Colunas que o importador precisa e que a grade pode não estar exibindo. Vão
 * no modelo mesmo ocultas, porque sem elas o arquivo preenchido não funciona:
 *
 *   origemDespesa .. decide Venda x Reexibição. Sem ela a linha vira pendência
 *                    e NÃO gera conexo.
 *   tipoObra ....... sem ela a obra criada nasce com tipo NULL.
 *   funcao ......... é o que deixa o RF007 distinguir elenco de direção/criação.
 */
/**
 * As duas primeiras linhas da planilha.
 *
 * LINHA_META guarda os ids técnicos e fica OCULTA; LINHA_CABECALHO tem os
 * rótulos que a pessoa lê e é o cabeçalho do filtro. Até a 1.1.0 a ordem era a
 * inversa — ver o comentário em `buildConexosWorkbook`.
 */
const LINHA_META = 1;
const LINHA_CABECALHO = 2;

export const COLUNAS_OBRIGATORIAS_MODELO = ["origemDespesa", "tipoObra", "funcao"] as const;

/** Explicação na nota do cabeçalho das colunas que merecem aviso no modelo. */
const AVISOS_MODELO: Record<string, string> = {
  id:
    "Deixe VAZIO para incluir um registro novo.\n" +
    "Preencha com o ID de um conexo que já existe\n" +
    "para ATUALIZAR aquele registro.",
  origemDespesa:
    "OBRIGATÓRIA. Decide se o conexo é de Venda ou\n" +
    "de Reexibição. Linha sem este valor não gera\n" +
    "conexo — vira pendência na importação.",
  tipoObra: "OBRIGATÓRIA para obras novas. Sem ela a obra\ncriada fica sem tipo.",
  funcao:
    "OBRIGATÓRIA. É por ela que o sistema distingue\n" +
    "elenco de direção/criação no cálculo do RF007.",
};

/**
 * Colunas do modelo: as visíveis mais as obrigatórias que estiverem faltando.
 *
 * As CALCULADAS ficam — cinzas, com a fórmula na nota do cabeçalho e descritas
 * na aba "Dicionário". Elas mostram o que o sistema vai produzir a partir do que
 * for preenchido, e o arquivo passa a ser o retrato completo do registro.
 *
 * São BLOQUEADAS no Excel (a aba do modelo é protegida). O importador também
 * as ignora — nenhum id de `FORMULAS` existe em `CAMPOS` (import-atualizacao.ts)
 * —, então mesmo quem desproteger a aba não consegue gravar nelas.
 */
export function colunasDoModelo(visiveis: ExportCol[], todas: ExportCol[]): ExportCol[] {
  const presentes = new Set(visiveis.map((coluna) => coluna.id));
  const faltantes = COLUNAS_OBRIGATORIAS_MODELO.filter((id) => !presentes.has(id))
    .map((id) => todas.find((coluna) => coluna.id === id))
    .filter((coluna): coluna is ExportCol => !!coluna);
  if (!faltantes.length) return visiveis;
  // Entram logo depois do ID, onde não passam despercebidas.
  const iId = visiveis.findIndex((coluna) => coluna.id === "id");
  const corte = iId >= 0 ? iId + 1 : 0;
  return [...visiveis.slice(0, corte), ...faltantes, ...visiveis.slice(corte)];
}

/** Grupos de pessoa: a coluna do nome amarra os sufixos (Cnpj, Cpf, CodigoSap…). */
const GRUPOS_PESSOA = ["participante", "contratada"] as const;

/**
 * Garante a coluna do NOME sempre que o arquivo levar algum detalhe da pessoa.
 *
 * Sem ela o grupo fica órfão: a importação não tem a quem vincular o CNPJ, o
 * CPF ou o código SAP, e descarta tudo. Como as colunas de detalhe podem ser
 * ligadas e desligadas independentemente na grade, é fácil produzir esse
 * arquivo sem perceber — foi o que aconteceu com "CNPJ (Empresa contratada)".
 *
 * A coluna do nome entra imediatamente ANTES do primeiro detalhe do grupo, que
 * é onde ela se lê naturalmente.
 */
export function comNomeDePessoa(cols: ExportCol[], todas: ExportCol[]): ExportCol[] {
  let saida = cols;
  for (const grupo of GRUPOS_PESSOA) {
    if (saida.some((coluna) => coluna.id === grupo)) continue;
    const iDetalhe = saida.findIndex(
      (coluna) => coluna.id !== grupo && coluna.id.startsWith(grupo),
    );
    if (iDetalhe < 0) continue;
    const nome = todas.find((coluna) => coluna.id === grupo);
    if (!nome) continue;
    saida = [...saida.slice(0, iDetalhe), nome, ...saida.slice(iDetalhe)];
  }
  return saida;
}

const CELL_BORDER = { style: "thin" as const, color: { argb: "FFD9D9D9" } };
/**
 * Formato BR de número/moeda/percentual no Excel: milhar com ponto e de 2 a 10
 * casas decimais — as 10 que o sistema guarda (16 na Taxa de Conversão).
 *
 * Os dois zeros são obrigatórios (1500 continua aparecendo como "1.500,00") e
 * os oito `#` seguintes só aparecem quando o valor realmente os tem. Com os
 * "2 casas fixas" de antes, um percentual de 0,0833333333 era exibido como
 * "0,08" e quem conferia a planilha lia um número que não era o do sistema.
 *
 * Vale lembrar que isso muda o que se VÊ, nunca o que se grava: o leitor da
 * importação pega o número bruto da célula (`numeroDaPlanilhaParaTexto` em
 * `import-streaming.ts`), não o texto formatado.
 */
const NUM_FMT = "#,##0.00########";

/**
 * Valor de uma célula NUMÉRICA na planilha.
 *
 * A grade de Conexos entrega o número em TEXTO exato (DECIMAL(28,10), migração
 * 019). Ele vai para o Excel como NÚMERO — para somar, filtrar e ordenar — e só
 * fica como TEXTO quando tem mais de 15 dígitos significativos, que é o que uma
 * célula numérica do Excel guarda: 1.234.567,1234567891 como número voltaria
 * cortado na próxima importação. Como texto ele volta inteiro (o importador lê
 * texto no formato brasileiro).
 *
 * `calculada`: coluna calculada (RF007) vai SEMPRE como número. A importação a
 * ignora, então não há volta a proteger — e como texto ela sumia da SOMA do
 * Excel: na base do cliente, 5 valores como 101.212,6892701891 tiravam
 * R$ 538.579,04 do total de D.C. Pagos (diagnóstico de 09/10/2026). O que se
 * perde é a 16ª casa significativa, abaixo de 1e-9 nesses valores.
 */
export function valorNumericoDaCelula(valor: unknown, calculada: boolean): unknown {
  if (typeof valor !== "string") return valor;
  const decimal = decimalDoBanco(valor);
  if (decimal === null) return valor;
  // Teto nas 16 casas da Taxa de Conversão: o valor já vem nas casas da coluna.
  return calculada || digitosSignificativos(decimal) <= DIGITOS_EXCEL
    ? Number(decimal)
    : formatarDecimalBR(decimal, 0, CASAS_TAXA_CONVERSAO, false);
}

// ─────────────────────────────────────────────────────────────────────────────
// Caixa dos comentários do cabeçalho
// ─────────────────────────────────────────────────────────────────────────────

/*
 * O ExcelJS grava TODA caixa de comentário com o mesmo tamanho, cravado no
 * código-fonte dele (`vml-shape-xform.js`) e sem API para mudar:
 *
 *     style="…width:97.8pt;height:59.1pt…"            ← geometria em pontos
 *     <x:Anchor>2, 6, 0, 14, 4, 2, 4, 16</x:Anchor>   ← geometria em células
 *
 * Cabem ~44 caracteres por 6 linhas. O que passa disso o Excel simplesmente
 * CORTA — não rola, não expande — e era por isso que a explicação da fórmula
 * aparecia pela metade ao passar o mouse no cabeçalho.
 *
 * As duas geometrias convivem no arquivo e programas diferentes preferem uma ou
 * outra (o Excel recalcula pela âncora quando a nota acompanha as células),
 * então reescrevemos AS DUAS depois que o ExcelJS grava o arquivo, dimensionadas
 * a partir do texto real de cada nota.
 */

/** Calibragem tirada do próprio padrão do ExcelJS (97,8pt ÷ 44 car.), com folga. */
const PT_POR_CARACTERE = 2.35;
/** Idem para a altura: 59,1pt ÷ 6 linhas ≈ 9,85pt, arredondado para cima. */
const PT_POR_LINHA = 10.5;
/** Respiro para a borda da caixa não encostar na última letra. */
const PT_MARGEM = 12;
/** Altura padrão de linha do Excel, para linhas que não têm altura explícita. */
const ALTURA_LINHA_PADRAO = 15;

/** Largura de coluna do Excel (em caracteres) convertida para pontos. */
function larguraColunaEmPontos(ws: ExcelJS.Worksheet, coluna1: number): number {
  const largura = ws.getColumn(coluna1).width ?? 8.43;
  return (largura * 7 + 5) * 0.75;
}

/** Altura de linha em pontos. Linha oculta não ocupa espaço na tela: vale 0. */
function alturaLinhaEmPontos(ws: ExcelJS.Worksheet, linha1: number): number {
  const linha = ws.getRow(linha1);
  if (linha.hidden) return 0;
  return linha.height ?? ALTURA_LINHA_PADRAO;
}

/**
 * Tamanho que a caixa precisa ter para o texto caber inteiro. As linhas já vêm
 * quebradas de `notaPlanilha`, então basta contá-las e medir a mais longa.
 */
function dimensionarCaixa(texto: string) {
  const linhas = texto.split("\n");
  const colunas = Math.min(NOTA_COLUNAS, Math.max(...linhas.map((linha) => linha.length)));
  return {
    larguraPt: Math.round(colunas * PT_POR_CARACTERE + PT_MARGEM),
    alturaPt: Math.round(linhas.length * PT_POR_LINHA + PT_MARGEM),
  };
}

/** Texto da nota de cada cabeçalho, indexado pela coluna (0-based, como no VML). */
function notasDoCabecalho(ws: ExcelJS.Worksheet): Map<number, string> {
  const notas = new Map<number, string>();
  // LINHA_CABECALHO, e não 1: as notas moram no cabeçalho VISÍVEL, que desde a
  // 1.1.1 é a linha 2 — a 1 guarda os ids técnicos e não tem nota nenhuma. Lendo
  // a linha errada, este mapa voltava VAZIO e todas as caixas de comentário
  // ficavam no tamanho padrão, cortando o texto.
  ws.getRow(LINHA_CABECALHO).eachCell({ includeEmpty: false }, (cell, coluna1) => {
    const nota = cell.note as ExcelJS.Comment | string | undefined;
    if (!nota) return;
    const texto =
      typeof nota === "string" ? nota : (nota.texts ?? []).map((trecho) => trecho.text).join("");
    if (texto) notas.set(coluna1 - 1, texto);
  });
  return notas;
}

/**
 * Quantas colunas/linhas a caixa precisa abraçar para ter o tamanho pedido.
 * A caixa nasce uma coluna à direita da célula comentada (é assim que o próprio
 * ExcelJS ancora) e desce a partir do topo da planilha.
 */
function ancorarCaixa(
  ws: ExcelJS.Worksheet,
  coluna0: number,
  larguraPt: number,
  alturaPt: number,
): string {
  const colunaEsq = coluna0 + 1;
  let acumulado = 0;
  let colunaDir = colunaEsq;
  // Teto de segurança: uma nota nunca precisa de 64 colunas, mas sem o limite
  // uma largura absurda transformaria isto num laço infinito.
  while (acumulado < larguraPt && colunaDir - colunaEsq < 64) {
    acumulado += larguraColunaEmPontos(ws, colunaDir + 1);
    colunaDir++;
  }

  acumulado = 0;
  let linhaBaixo = 0;
  while (acumulado < alturaPt && linhaBaixo < 256) {
    acumulado += alturaLinhaEmPontos(ws, linhaBaixo + 1);
    linhaBaixo++;
  }

  // Formato: colEsq, desloc, linhaTopo, desloc, colDir, desloc, linhaBaixo, desloc.
  // Deslocamentos em zero: a caixa começa e termina na borda das células, o que
  // dispensa converter para as unidades fracionárias do VML.
  return `${colunaEsq}, 0, 0, 0, ${colunaDir}, 0, ${linhaBaixo}, 0`;
}

/**
 * Grava a pasta de trabalho e corrige a geometria das caixas de comentário.
 *
 * Precisa ser feito no arquivo pronto porque o tamanho da caixa não passa pelo
 * modelo de objetos do ExcelJS — só existe no VML que ele serializa.
 */
export async function escreverWorkbook(wb: ExcelJS.Workbook): Promise<ArrayBuffer> {
  const bruto = await wb.xlsx.writeBuffer();
  const zip = await JSZip.loadAsync(bruto);

  for (let i = 0; i < wb.worksheets.length; i++) {
    const ws = wb.worksheets[i];
    const notas = notasDoCabecalho(ws);
    if (notas.size === 0) continue;

    // O nome do arquivo VML sai das relações da aba — deduzir "vmlDrawing{i}"
    // erraria assim que uma aba sem comentários entrasse no meio.
    const rels = await zip.file(`xl/worksheets/_rels/sheet${i + 1}.xml.rels`)?.async("string");
    const alvo = rels?.match(/Target="([^"]*vmlDrawing[^"]*)"/)?.[1];
    if (!alvo) continue;
    const caminho = `xl/drawings/${alvo.split("/").pop()}`;
    const vml = await zip.file(caminho)?.async("string");
    if (!vml) continue;

    const corrigido = vml.replace(/<v:shape\b[\s\S]*?<\/v:shape>/g, (shape) => {
      const coluna0 = Number(shape.match(/<x:Column>(\d+)<\/x:Column>/)?.[1] ?? NaN);
      const texto = notas.get(coluna0);
      if (!texto) return shape;

      const { larguraPt, alturaPt } = dimensionarCaixa(texto);
      return shape
        .replace(/width:[\d.]+pt;height:[\d.]+pt/, `width:${larguraPt}pt;height:${alturaPt}pt`)
        .replace(
          /<x:Anchor>[^<]*<\/x:Anchor>/,
          `<x:Anchor>${ancorarCaixa(ws, coluna0, larguraPt, alturaPt)}</x:Anchor>`,
        );
    });

    zip.file(caminho, corrigido);
  }

  return reordenarParaLeituraEmStreaming(zip);
}

/**
 * Entradas que precisam vir ANTES das abas no zip. O resto segue na ordem original.
 */
const CABECA_DO_ZIP = [
  "[Content_Types].xml",
  "_rels/.rels",
  "xl/workbook.xml",
  "xl/_rels/workbook.xml.rels",
  // A tabela de strings tem de vir antes das abas também: o leitor resolve as
  // células de texto por índice nela, e sem tê-la em mãos a linha 2 (os ids
  // técnicos) chega VAZIA — o importador recusa o arquivo dizendo que não achou
  // a coluna "id".
  "xl/sharedStrings.xml",
  "xl/styles.xml",
];

/**
 * Reescreve o zip com `xl/workbook.xml` na frente das abas.
 *
 * ⚠️ Sem isto a planilha exportada NÃO PODE SER REIMPORTADA quando tem mais de
 * uma aba — e ela tem, sempre que houver coluna calculada, por causa da aba
 * "Dicionário".
 *
 * O ExcelJS grava `xl/workbook.xml` por ÚLTIMO. O leitor em streaming
 * (`import-streaming.ts`) percorre as entradas na ordem do arquivo e, ao montar
 * a segunda aba, faz em `_parseWorksheet`:
 *
 *     const matchingRel = (this.workbookRels || []).find(...)
 *     const matchingSheet = matchingRel && (this.model.sheets || []).find(...)
 *
 * Os rels já foram lidos, então `matchingRel` existe e o `&&` deixa passar —
 * mas `this.model` só nasce ao ler o workbook.xml, que ainda não veio. Resultado:
 * "Cannot read properties of undefined (reading 'sheets')", e a importação morre
 * antes da primeira linha.
 *
 * Com o workbook.xml na frente, `this.model` já existe quando as abas são
 * montadas. Nenhum leitor se importa com a ordem das entradas — o OOXML não a
 * define —, então reordenar é seguro.
 */
async function reordenarParaLeituraEmStreaming(zip: JSZip): Promise<ArrayBuffer> {
  const saida = new JSZip();
  const copiar = async (nome: string) => {
    const arquivo = zip.file(nome);
    if (arquivo) saida.file(nome, await arquivo.async("uint8array"));
  };
  for (const nome of CABECA_DO_ZIP) await copiar(nome);
  for (const nome of Object.keys(zip.files)) {
    if (zip.files[nome].dir || CABECA_DO_ZIP.includes(nome)) continue;
    await copiar(nome);
  }
  return saida.generateAsync({ type: "arraybuffer", compression: "DEFLATE" });
}

export async function triggerDownload(wb: ExcelJS.Workbook, filename: string) {
  const buffer = await escreverWorkbook(wb);
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function styleHeaderRow(ws: ExcelJS.Worksheet, cols: ExportCol[], modo: ModoExport) {
  const obrigatorias = new Set<string>(COLUNAS_OBRIGATORIAS_MODELO);
  // Linha 2: o cabeçalho VISÍVEL. A 1 guarda os ids técnicos e fica oculta.
  const row = ws.getRow(LINHA_CABECALHO);
  cols.forEach((col, i) => {
    const cell = row.getCell(i + 1);
    // No modelo, a coluna que o importador exige ganha cor própria e asterisco:
    // quem vai preencher precisa saber o que não pode ficar em branco ANTES de
    // gastar tempo com o arquivo inteiro.
    const exigida = modo === "modelo" && obrigatorias.has(col.id);
    if (exigida) cell.value = `${col.header} *`;
    cell.font = { bold: true, color: { argb: HEADER_FG }, size: 11 };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: exigida ? HEADER_BG_OBRIGATORIA : HEADER_BG },
    };
    cell.alignment = { vertical: "middle", horizontal: "center" };
    cell.border = { bottom: { style: "thin", color: { argb: "FF8EA9C1" } } };
    // Comentário do cabeçalho (a caixa é dimensionada depois, em
    // `escreverWorkbook`): o aviso de preenchimento quando houver, senão a
    // explicação da fórmula.
    //
    // Na coluna calculada o texto ganha uma linha a mais, dizendo o que acontece
    // com o que for colado nela. Desde a 1.1.8 ela não é mais travada na área de
    // dados (ver o preenchimento das linhas), para um bloco colado de outra
    // planilha não ser recusado inteiro.
    const calculada = col.computed === true;
    const base = (modo === "modelo" ? AVISOS_MODELO[col.id] : undefined) ?? notaPlanilha(col.id);
    // `filter(Boolean)`: nem toda coluna calculada tem fórmula em FORMULAS, e
    // sem isso a nota dessas nasceria só com as quebras de linha.
    const nota = calculada
      ? [
          base,
          "CALCULADA pelo sistema a partir das outras colunas. Pode colar aqui junto com " +
            "as demais, mas o valor desta coluna é ignorado na importação.",
        ]
          .filter(Boolean)
          .join("\n\n")
      : base;
    if (nota) {
      cell.note = {
        texts: [{ font: { size: 8, name: "Calibri" }, text: nota }],
        margins: { insetmode: "custom", inset: [0.05, 0.05, 0.05, 0.05] },
      };
    }
  });
  row.height = 20;
}

/**
 * Aba "Dicionário": as fórmulas em texto, para quem abre a planilha fora do
 * Excel desktop (Excel Online, LibreOffice, Google Sheets) — onde o comentário
 * de célula pode simplesmente não aparecer. Lista só as colunas realmente
 * exportadas, para não descrever campo que não está no arquivo.
 */
function addDicionarioSheet(wb: ExcelJS.Workbook, cols: ExportCol[]) {
  const calculadas = cols.filter((coluna) => FORMULAS[coluna.id]);
  if (calculadas.length === 0) return;

  const ws = wb.addWorksheet("Dicionário", {
    views: [{ showGridLines: false, state: "frozen", ySplit: 1 }],
  });
  ws.columns = [{ width: 3 }, { width: 40 }, { width: 92 }];

  const TOPO = "FF1F4E79";
  const SUAVE = "FFF7F9FC";
  const BORDA = { style: "thin" as const, color: { argb: "FFD9E2EC" } };

  // ── Faixa de título ───────────────────────────────────────────────────────
  const titulo = ws.addRow(["", "Colunas calculadas pelo sistema", ""]);
  titulo.height = 26;
  for (let i = 1; i <= 3; i++) {
    titulo.getCell(i).fill = { type: "pattern", pattern: "solid", fgColor: { argb: TOPO } };
  }
  titulo.getCell(2).font = { bold: true, size: 13, color: { argb: "FFFFFFFF" } };
  titulo.getCell(2).alignment = { vertical: "middle" };

  const sub = ws.addRow([
    "",
    "",
    "Preenchidas pelo sistema e bloqueadas na planilha — o que você digitar nelas é ignorado na importação.",
  ]);
  sub.getCell(3).font = { italic: true, size: 9, color: { argb: "FF5A6B7C" } };
  sub.getCell(3).alignment = { wrapText: true, vertical: "middle" };
  sub.height = 18;
  ws.addRow([]);

  // ── Convenções ────────────────────────────────────────────────────────────
  const cab = ws.addRow(["", "CONVENÇÕES", ""]);
  cab.getCell(2).font = { bold: true, size: 10, color: { argb: TOPO } };
  cab.getCell(2).border = { bottom: BORDA };
  cab.getCell(3).border = { bottom: BORDA };
  for (const convencao of CONVENCOES) {
    const linha = ws.addRow(["", "", `•  ${convencao}`]);
    linha.getCell(3).alignment = { wrapText: true, vertical: "top" };
    linha.getCell(3).font = { size: 9 };
    linha.height = 26;
  }
  ws.addRow([]);

  // ── Uma coluna por bloco ──────────────────────────────────────────────────
  const cabCols = ws.addRow(["", "COLUNA", "COMO É CALCULADA"]);
  for (const i of [2, 3]) {
    cabCols.getCell(i).font = { bold: true, size: 10, color: { argb: TOPO } };
    cabCols.getCell(i).border = { bottom: BORDA };
  }

  calculadas.forEach((col, idx) => {
    const formula = FORMULAS[col.id];
    // Zebra suave: separa visualmente um bloco do seguinte sem pesar a página.
    const zebra = idx % 2 === 1;
    const pintar = (linhaDoBloco: ExcelJS.Row) => {
      if (!zebra) return;
      for (const i of [2, 3]) {
        linhaDoBloco.getCell(i).fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: SUAVE },
        };
      }
    };

    const linha = ws.addRow(["", col.header, formula.formula]);
    linha.getCell(2).font = { bold: true, size: 10 };
    linha.getCell(2).alignment = { vertical: "top", wrapText: true };
    linha.getCell(3).font = { name: "Consolas", size: 9 };
    linha.getCell(3).alignment = { vertical: "top", wrapText: true };
    linha.height = Math.max(16, Math.ceil(formula.formula.length / 95) * 14);
    pintar(linha);

    for (const condicao of formula.condicoes ?? []) {
      const linhaCondicao = ws.addRow(["", "", `•  ${condicao}`]);
      linhaCondicao.getCell(3).font = { size: 9 };
      linhaCondicao.getCell(3).alignment = { vertical: "top", wrapText: true, indent: 1 };
      linhaCondicao.height = Math.max(14, Math.ceil(condicao.length / 90) * 13);
      pintar(linhaCondicao);
    }
    if (formula.nota) {
      const linhaNota = ws.addRow(["", "", formula.nota]);
      linhaNota.getCell(3).font = { italic: true, size: 9, color: { argb: "FF5A6B7C" } };
      linhaNota.getCell(3).alignment = { vertical: "top", wrapText: true, indent: 1 };
      linhaNota.height = Math.max(14, Math.ceil(formula.nota.length / 90) * 13);
      pintar(linhaNota);
    }

    // Fecha o bloco com um filete, para o olho separar uma coluna da próxima.
    const ultima = ws.lastRow;
    if (ultima) for (const i of [2, 3]) ultima.getCell(i).border = { bottom: BORDA };
  });

  // Mesma proteção da aba de dados: nada de editar, mas a largura da coluna e a
  // altura da linha são do usuário — aqui isso importa ainda mais, porque as
  // fórmulas são textos longos com quebra de linha.
  ws.protect("", {
    formatColumns: true,
    formatRows: true,
    selectLockedCells: true,
    selectUnlockedCells: true,
  });
}

function autoFitColumns(ws: ExcelJS.Worksheet, headers: string[]) {
  ws.columns.forEach((col, i) => {
    let maxLen = headers[i]?.length ?? 0;
    col.eachCell?.({ includeEmpty: false }, (cell, rowNum) => {
      if (rowNum === LINHA_META) return; // pula a linha dos ids técnicos
      const len = String(cell.value ?? "").length;
      if (len > maxLen) maxLen = len;
    });
    col.width = Math.min(Math.max(maxLen + 2, 10), 60);
  });
}

/**
 * Exporta exatamente as colunas visíveis na tela.
 *
 * Estrutura do arquivo:
 *   Linha 1 – rótulos visíveis (cabeçalho azul, bloqueado)
 *   Linha 2 – IDs técnicos dos campos (oculta; usada pelo importador para mapear colunas)
 *   Linhas 3..N+2 – dados (branco = editável; cinza = somente leitura)
 *   Linhas N+3..N+12 – linhas em branco para inserção de novos registros
 *
 * A proteção de planilha bloqueia campos calculados; células brancas ficam
 * desbloqueadas para edição direta no Excel antes da reimportação.
 */
export async function downloadConexosXLSX(
  filename: string,
  rows: ConexoRow[],
  visibleColumns: ExportCol[],
  modo: ModoExport = "dados",
) {
  const wb = await buildConexosWorkbook(rows, visibleColumns, modo);
  await triggerDownload(wb, filename);
}

/**
 * Monta a pasta de trabalho, SEM baixar. Separado de `downloadConexosXLSX`
 * porque o download depende de `Blob`/`document` e só existe no navegador —
 * com a montagem isolada, o conteúdo do arquivo (notas do cabeçalho, aba
 * "Dicionário", bloqueios) pode ser conferido por script em Node.
 */
export async function buildConexosWorkbook(
  rows: ConexoRow[],
  visibleColumns: ExportCol[],
  modo: ModoExport = "dados",
): Promise<ExcelJS.Workbook> {
  const hasId = visibleColumns.some((coluna) => coluna.id === "id");
  const cols: ExportCol[] = hasId
    ? visibleColumns
    : [
        { id: "id", header: "ID", getValue: (linha) => linha.id, editable: false },
        ...visibleColumns,
      ];

  // No modelo não vai dado nenhum, venha o que vier em `rows`: o arquivo existe
  // para ser PREENCHIDO. Misturar linha real aqui traria os IDs de volta e o
  // arquivo voltaria a atualizar sem que ninguém tivesse pedido.
  const linhas = modo === "modelo" ? [] : rows;
  const emBranco = modo === "modelo" ? LINHAS_MODELO : 0;

  const wb = new (await carregarExcelJS()).Workbook();
  const ws = wb.addWorksheet("Conexos");

  // ── LINHA 1: ids técnicos (OCULTA). LINHA 2: rótulos. ────────────────────
  //
  // Era o contrário até a 1.1.0, e a troca existe por causa do FILTRO. O
  // intervalo do AutoFilter começa no cabeçalho e desce; a linha logo abaixo
  // dele é, para o Excel, a primeira linha de dados. Com os ids técnicos ali,
  // classificar pelo menu do filtro os arrastava para o meio dos dados e o
  // arquivo deixava de ser importável — por isso a ordenação vinha proibida.
  //
  // Subindo os ids para a linha 1, eles ficam ACIMA do cabeçalho do filtro,
  // fora do intervalo, e nenhuma ordenação os alcança.
  //
  // O importador aceita as DUAS disposições (ver `import-streaming.ts`): as
  // planilhas exportadas pelas versões anteriores continuam sendo lidas.
  const metaRow = ws.addRow(cols.map((coluna) => coluna.id));
  metaRow.hidden = true;

  ws.addRow(cols.map((coluna) => coluna.header));
  styleHeaderRow(ws, cols, modo);

  // Linhas 3..N+2: dados
  for (const row of linhas) {
    ws.addRow(
      cols.map((coluna) => {
        const valor = coluna.getValue(row);
        if (valor == null) return "";
        return coluna.type === "money" || coluna.type === "number" || coluna.type === "percent"
          ? valorNumericoDaCelula(valor, coluna.computed === true)
          : valor;
      }),
    );
  }

  // Linhas em branco: só no modelo. No modo "dados" o arquivo termina na última
  // linha real — linha vazia ali era o vetor de inclusão acidental.
  //
  // `null`, e não `""`: string vazia é um VALOR, e o Excel a grava como célula
  // de texto apontando para a tabela de strings. Mil linhas × 64 colunas viravam
  // 64 mil células de texto vazio — e `ISBLANK()` responderia FALSO nelas.
  for (let i = 0; i < emBranco; i++) {
    ws.addRow(cols.map(() => null));
  }

  // Formatação completa de TODAS as células de dados e em branco: bordas,
  // cor de fundo (editável/somente-leitura), formato numérico e alinhamento.
  // Aplica-se igualmente ao modelo vazio (sem registros) e ao export com dados.
  // `includeEmpty: true` é obrigatório por causa das linhas em branco do modelo:
  // elas não têm valor nenhum, e sem esta opção `eachRow` as ignora — o estilo
  // nunca seria aplicado e o ExcelJS descartaria as linhas na hora de gravar.
  ws.eachRow({ includeEmpty: true }, (wsRow, rowNum) => {
    if (rowNum <= 2) return; // 1 = cabeçalho (já estilizado), 2 = metadados (oculta)
    wsRow.height = 18;
    const isBlankRow = rowNum > linhas.length + 2;
    cols.forEach((col, colIdx) => {
      const cell = wsRow.getCell(colIdx + 1);
      cell.border = {
        top: CELL_BORDER,
        bottom: CELL_BORDER,
        left: CELL_BORDER,
        right: CELL_BORDER,
      };
      // ID e campos calculados nunca são editáveis; demais ficam desbloqueados
      // nas linhas em branco ou quando a coluna é marcada como editável.
      //
      // Exceção no MODELO: o ID é branco e preenchível. Vazio inclui; com um id
      // existente colado, atualiza. Pintá-lo de cinza diria o contrário.
      const editable =
        (col.id !== "id" || modo === "modelo") &&
        col.computed !== true &&
        (isBlankRow || col.editable === true);
      // Calculada (1.1.8): DESTRAVADA, com listras em vez do cinza liso. Travada,
      // ela fazia o Excel recusar INTEIRO qualquer bloco colado que passasse por
      // ela ("A célula … está em uma planilha protegida") — e a planilha de
      // conferência do cliente tem as calculadas no meio, na mesma ordem. O que
      // for colado nela é ignorado pela importação (`CAMPOS_RECUSADOS`), com um
      // aviso por coluna na conferência. Cabeçalho e ID continuam travados.
      const calculada = col.computed === true;
      cell.fill = calculada
        ? {
            type: "pattern",
            pattern: "lightUp",
            fgColor: { argb: CALCULADA_LISTRA },
            bgColor: { argb: READONLY_BG },
          }
        : {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: editable ? EDITABLE_BG : READONLY_BG },
          };
      if (editable || calculada) cell.protection = { locked: false };
      if (col.type === "money" || col.type === "number" || col.type === "percent") {
        cell.numFmt = NUM_FMT;
        cell.alignment = { horizontal: "right", vertical: "middle" };
      } else {
        cell.alignment = { vertical: "middle" };
      }
    });
  });

  autoFitColumns(
    ws,
    cols.map((coluna) => coluna.header),
  );
  // Congela as duas primeiras: a 1 é a oculta dos ids, a 2 é o cabeçalho que
  // precisa acompanhar a rolagem.
  ws.views = [{ state: "frozen", ySplit: LINHA_CABECALHO }];

  // ── FILTRO (AutoFilter) nas duas planilhas ────────────────────────────────
  //
  // Definido ANTES de qualquer `ws.protect()`: numa planilha protegida o Excel
  // não deixa CRIAR nem remover um filtro, só operar um que já exista. A ordem
  // aqui deixa essa intenção explícita.
  //
  // O intervalo começa no CABEÇALHO (linha 2). A linha 1, com os ids técnicos,
  // fica acima dele e fora do alcance de qualquer ordenação — foi para isso que
  // as duas trocaram de lugar. Com a linha frágil protegida, `sort` volta a ser
  // liberado nos dois modos, logo abaixo.
  ws.autoFilter = {
    from: { row: LINHA_CABECALHO, column: 1 },
    to: { row: ws.rowCount, column: cols.length },
  };

  // ── MODELO: área de dados aberta, sem virar teto de 1.000 linhas ─────────
  //
  // Numa planilha protegida, toda célula SEM estilo próprio herda o `xf[0]`,
  // que é travado, e a área abaixo das 1.000 linhas formatadas ficaria
  // intocável — o ponto de partida viraria teto.
  //
  // A saída é a trava ser ESTILO DA COLUNA (`<col style=…>`). O Excel aplica o
  // estilo da coluna a toda célula dela que não tenha estilo próprio — inclusive
  // na linha 5.000 —, então a coluna fica aberta até o fim. Até a 1.1.7 as
  // calculadas ficavam FECHADAS até o fim; desde a 1.1.8 ficam abertas também
  // (o que se cola nelas é ignorado na importação). Só o cabeçalho é travado.
  if (modo === "modelo") {
    cols.forEach((col, i) => {
      // `protection` na coluna propaga para as células que já existem — é o
      // que queremos nas linhas de dados; o cabeçalho é travado de novo abaixo.
      // Todas abertas, inclusive as calculadas (1.1.8, ver o preenchimento das
      // linhas): linha colada abaixo das 1.000 formatadas também não pode
      // esbarrar numa calculada travada.
      ws.getColumn(i + 1).protection = { locked: false };
    });
    // Cabeçalho e a linha 2 técnica (é por ela que o importador mapeia as
    // colunas): travados em TODAS as colunas. Apagar um id técnico ali faria a
    // coluna inteira ser ignorada na importação sem aviso nenhum.
    for (const vez of [1, 2]) {
      cols.forEach((_c, i) => {
        ws.getRow(vez).getCell(i + 1).protection = { locked: true };
      });
    }
    // Sem senha, como no modo "dados": o bloqueio protege o cabeçalho de quem
    // preenche, não é controle de acesso — e o importador ignora as calculadas
    // de qualquer jeito.
    //
    // O que continua liberado, e por quê:
    //   formatCells .... colar dado copiado de outra planilha traz formatação;
    //                    sem isso o Excel recusa o colar inteiro;
    //   formatColumns/formatRows .. alargar coluna para ler o que foi digitado;
    //   insertRows/deleteRows ..... o modelo é para CRESCER (linha nova herda o
    //                    estilo de coluna, que é aberto);
    //   sort/autoFilter ........... organizar o que se está preenchendo.
    //
    // `sort` VOLTOU (tinha saído na 1.1.0). Ele só era perigoso enquanto os ids
    // técnicos ficavam DENTRO do intervalo do filtro; agora estão na linha 1,
    // acima dele. O Excel só ordena um intervalo com todas as células
    // destravadas; com as calculadas abertas (1.1.8), a área de dados inteira é.
    ws.protect("", {
      sort: true,
      formatCells: true,
      formatColumns: true,
      formatRows: true,
      insertRows: true,
      deleteRows: true,
      autoFilter: true,
      selectLockedCells: true,
      selectUnlockedCells: true,
    });
  }

  if (modo === "dados") {
    // `formatColumns`/`formatRows` não são detalhe cosmético: no OOXML esses
    // travamentos vêm LIGADOS por padrão numa planilha protegida, então omiti-los
    // prendia cada coluna na largura calculada pelo autoajuste — e o que não
    // coubesse nela ficava invisível, sem o usuário poder alargar a coluna.
    //
    // `insertRows` fica de FORA: linha inserida nasce sem ID e viraria inclusão
    // na reimportação, que é justamente o que este modo deixou de fazer.
    //
    // `autoFilter` PRECISA estar aqui. Os atributos de `sheetProtection` são
    // invertidos no OOXML (ver `scripts/verificar-planilha-export.ts`): ausente
    // = PROIBIDO. Sem esta linha o Excel desenharia as setas do filtro e não
    // deixaria abrir nenhuma delas.
    //
    // `sort` entrou junto: com os ids técnicos na linha 1, fora do intervalo do
    // filtro, ordenar deixou de poder quebrar o arquivo.
    ws.protect("", {
      formatColumns: true,
      formatRows: true,
      autoFilter: true,
      sort: true,
      selectLockedCells: true,
      selectUnlockedCells: true,
    });
  }

  addDicionarioSheet(wb, cols);

  return wb;
}
