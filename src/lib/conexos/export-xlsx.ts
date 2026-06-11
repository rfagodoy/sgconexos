import ExcelJS from "exceljs";
import { UPDATE_COLUMNS } from "./bulk-update";
import type { ConexoRow } from "./derive";

const HEADER_BG = "FF1F4E79";
const HEADER_FG = "FFFFFFFF";
const READONLY_BG = "FFF2F2F2";
const EDITABLE_BG = "FFFFFFFF";

// IDs de campos que o importador de atualização em massa aceita como editáveis
const EDITABLE_IDS = new Set(
  UPDATE_COLUMNS.filter((c) => !c.readOnly).map((c) => c.key)
);

export interface ExportCol {
  id: string;
  header: string;
  getValue: (row: ConexoRow) => unknown;
}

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

function styleHeader(ws: ExcelJS.Worksheet, colCount: number) {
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
    col.eachCell?.({ includeEmpty: false }, (cell) => {
      const len = String(cell.value ?? "").length;
      if (len > maxLen) maxLen = len;
    });
    col.width = Math.min(Math.max(maxLen + 2, 10), 60);
  });
}

/**
 * Exporta exatamente as colunas visíveis na tela.
 *
 * Células brancas = editáveis via reimportação na aba "Atualização em massa".
 * Células cinzas = somente-leitura (serão ignoradas na reimportação).
 *
 * A coluna ID é sempre incluída como primeira coluna (necessária para reimportação).
 */
export async function downloadConexosXLSX(
  filename: string,
  rows: ConexoRow[],
  visibleColumns: ExportCol[]
) {
  // Garante que ID está sempre presente (necessário para reimportação)
  const hasId = visibleColumns.some((c) => c.id === "id");
  const cols: ExportCol[] = hasId
    ? visibleColumns
    : [{ id: "id", header: "ID", getValue: (r) => r.id }, ...visibleColumns];

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Conexos");

  ws.addRow(cols.map((c) => c.header));
  styleHeader(ws, cols.length);

  for (const row of rows) {
    ws.addRow(cols.map((c) => {
      const v = c.getValue(row);
      return v == null ? "" : v;
    }));
  }

  // Colorir células de dados pela editabilidade
  ws.eachRow((wsRow, rowNum) => {
    if (rowNum === 1) return;
    cols.forEach((col, colIdx) => {
      const cell = wsRow.getCell(colIdx + 1);
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: EDITABLE_IDS.has(col.id) ? EDITABLE_BG : READONLY_BG },
      };
    });
  });

  autoFitColumns(ws, cols.map((c) => c.header));
  ws.views = [{ state: "frozen", ySplit: 1 }];

  await triggerDownload(wb, filename);
}
