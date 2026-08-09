import ExcelJS from "exceljs";
import type { ConexoRow } from "./derive";
import { CONVENCOES, FORMULAS, notaPlanilha } from "./formulas-didaticas";

const HEADER_BG = "FF1F4E79";
const HEADER_FG = "FFFFFFFF";
const READONLY_BG = "FFF2F2F2";
const EDITABLE_BG = "FFFFFFFF";

/** Número de linhas em branco adicionadas ao final para inclusão de novos registros. */
const BLANK_ROWS = 10;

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

const CELL_BORDER = { style: "thin" as const, color: { argb: "FFD9D9D9" } };
/** Formato BR de número/moeda (milhar com ponto, 2 decimais) no Excel. */
const NUM_FMT = "#,##0.00";

async function triggerDownload(wb: ExcelJS.Workbook, filename: string) {
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function styleHeaderRow(ws: ExcelJS.Worksheet, cols: ExportCol[]) {
  const row = ws.getRow(1);
  cols.forEach((col, i) => {
    const cell = row.getCell(i + 1);
    cell.font = { bold: true, color: { argb: HEADER_FG }, size: 11 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEADER_BG } };
    cell.alignment = { vertical: "middle", horizontal: "center" };
    cell.border = { bottom: { style: "thin", color: { argb: "FF8EA9C1" } } };
    // Comentário com a explicação da fórmula, na versão dimensionada para a
    // caixa fixa do Excel (ver `notaPlanilha`). O texto integral — condições,
    // observações e convenções — está na aba "Dicionário", para onde a própria
    // nota aponta quando não cabe.
    const nota = notaPlanilha(col.id);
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
  const calculadas = cols.filter((c) => FORMULAS[c.id]);
  if (calculadas.length === 0) return;

  const ws = wb.addWorksheet("Dicionário", {
    views: [{ showGridLines: false, state: "frozen", ySplit: 1 }],
  });
  ws.columns = [{ width: 3 }, { width: 40 }, { width: 92 }];

  const TOPO = "FF1F4E79";
  const SUAVE = "FFF7F9FC";
  const BORDA = { style: "thin" as const, color: { argb: "FFD9E2EC" } };

  // ── Faixa de título ───────────────────────────────────────────────────────
  const t = ws.addRow(["", "Colunas calculadas pelo sistema", ""]);
  t.height = 26;
  for (let i = 1; i <= 3; i++) {
    t.getCell(i).fill = { type: "pattern", pattern: "solid", fgColor: { argb: TOPO } };
  }
  t.getCell(2).font = { bold: true, size: 13, color: { argb: "FFFFFFFF" } };
  t.getCell(2).alignment = { vertical: "middle" };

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
  for (const c of CONVENCOES) {
    const r = ws.addRow(["", "", `•  ${c}`]);
    r.getCell(3).alignment = { wrapText: true, vertical: "top" };
    r.getCell(3).font = { size: 9 };
    r.height = 26;
  }
  ws.addRow([]);

  // ── Uma coluna por bloco ──────────────────────────────────────────────────
  const cabCols = ws.addRow(["", "COLUNA", "COMO É CALCULADA"]);
  for (const i of [2, 3]) {
    cabCols.getCell(i).font = { bold: true, size: 10, color: { argb: TOPO } };
    cabCols.getCell(i).border = { bottom: BORDA };
  }

  calculadas.forEach((col, idx) => {
    const f = FORMULAS[col.id];
    // Zebra suave: separa visualmente um bloco do seguinte sem pesar a página.
    const zebra = idx % 2 === 1;
    const pintar = (r: ExcelJS.Row) => {
      if (!zebra) return;
      for (const i of [2, 3]) {
        r.getCell(i).fill = { type: "pattern", pattern: "solid", fgColor: { argb: SUAVE } };
      }
    };

    const linha = ws.addRow(["", col.header, f.formula]);
    linha.getCell(2).font = { bold: true, size: 10 };
    linha.getCell(2).alignment = { vertical: "top", wrapText: true };
    linha.getCell(3).font = { name: "Consolas", size: 9 };
    linha.getCell(3).alignment = { vertical: "top", wrapText: true };
    linha.height = Math.max(16, Math.ceil(f.formula.length / 95) * 14);
    pintar(linha);

    for (const c of f.condicoes ?? []) {
      const r = ws.addRow(["", "", `•  ${c}`]);
      r.getCell(3).font = { size: 9 };
      r.getCell(3).alignment = { vertical: "top", wrapText: true, indent: 1 };
      r.height = Math.max(14, Math.ceil(c.length / 90) * 13);
      pintar(r);
    }
    if (f.nota) {
      const r = ws.addRow(["", "", f.nota]);
      r.getCell(3).font = { italic: true, size: 9, color: { argb: "FF5A6B7C" } };
      r.getCell(3).alignment = { vertical: "top", wrapText: true, indent: 1 };
      r.height = Math.max(14, Math.ceil(f.nota.length / 90) * 13);
      pintar(r);
    }

    // Fecha o bloco com um filete, para o olho separar uma coluna da próxima.
    const ultima = ws.lastRow;
    if (ultima) for (const i of [2, 3]) ultima.getCell(i).border = { bottom: BORDA };
  });

  ws.protect("", { selectLockedCells: true, selectUnlockedCells: true });
}

function autoFitColumns(ws: ExcelJS.Worksheet, headers: string[]) {
  ws.columns.forEach((col, i) => {
    let maxLen = headers[i]?.length ?? 0;
    col.eachCell?.({ includeEmpty: false }, (cell, rowNum) => {
      if (rowNum === 2) return; // pula linha de metadados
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
) {
  const wb = await buildConexosWorkbook(rows, visibleColumns);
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
): Promise<ExcelJS.Workbook> {
  const hasId = visibleColumns.some((c) => c.id === "id");
  const cols: ExportCol[] = hasId
    ? visibleColumns
    : [{ id: "id", header: "ID", getValue: (r) => r.id, editable: false }, ...visibleColumns];

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Conexos");

  // Linha 1: rótulos
  ws.addRow(cols.map((c) => c.header));
  styleHeaderRow(ws, cols);

  // Linha 2: IDs técnicos (oculta — usada pelo importador)
  const metaRow = ws.addRow(cols.map((c) => c.id));
  metaRow.hidden = true;

  // Linhas 3..N+2: dados
  for (const row of rows) {
    ws.addRow(
      cols.map((c) => {
        const v = c.getValue(row);
        return v == null ? "" : v;
      }),
    );
  }

  // Linhas N+3..N+12: em branco (para novos registros)
  for (let i = 0; i < BLANK_ROWS; i++) {
    ws.addRow(cols.map(() => ""));
  }

  // Formatação completa de TODAS as células de dados e em branco: bordas,
  // cor de fundo (editável/somente-leitura), formato numérico e alinhamento.
  // Aplica-se igualmente ao modelo vazio (sem registros) e ao export com dados.
  ws.eachRow((wsRow, rowNum) => {
    if (rowNum <= 2) return; // 1 = cabeçalho (já estilizado), 2 = metadados (oculta)
    wsRow.height = 18;
    const isBlankRow = rowNum > rows.length + 2;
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
      const editable =
        col.id !== "id" && col.computed !== true && (isBlankRow || col.editable === true);
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: editable ? EDITABLE_BG : READONLY_BG },
      };
      if (editable) cell.protection = { locked: false };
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
    cols.map((c) => c.header),
  );
  ws.views = [{ state: "frozen", ySplit: 1 }];

  // Protege planilha: campos bloqueados não podem ser editados; permite inserir linhas
  ws.protect("", { insertRows: true, selectLockedCells: true, selectUnlockedCells: true });

  addDicionarioSheet(wb, cols);

  return wb;
}
