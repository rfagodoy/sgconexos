import ExcelJS from "exceljs";
import type { ConexoRow } from "./derive";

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

function styleHeaderRow(ws: ExcelJS.Worksheet, colCount: number) {
  const row = ws.getRow(1);
  for (let i = 1; i <= colCount; i++) {
    const cell = row.getCell(i);
    cell.font = { bold: true, color: { argb: HEADER_FG }, size: 11 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEADER_BG } };
    cell.alignment = { vertical: "middle", horizontal: "center" };
    cell.border = { bottom: { style: "thin", color: { argb: "FF8EA9C1" } } };
  }
  row.height = 20;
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
  const hasId = visibleColumns.some((c) => c.id === "id");
  const cols: ExportCol[] = hasId
    ? visibleColumns
    : [{ id: "id", header: "ID", getValue: (r) => r.id, editable: false }, ...visibleColumns];

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Conexos");

  // Linha 1: rótulos
  ws.addRow(cols.map((c) => c.header));
  styleHeaderRow(ws, cols.length);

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

  await triggerDownload(wb, filename);
}
