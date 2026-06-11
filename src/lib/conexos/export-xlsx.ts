import ExcelJS from "exceljs";
import { UPDATE_COLUMNS } from "./bulk-update";
import type { ConexoRow } from "./derive";

const HEADER_BG = "FF1F4E79"; // azul escuro (ARGB)
const HEADER_FG = "FFFFFFFF"; // branco
const READONLY_BG = "FFF2F2F2"; // cinza claro para colunas somente-leitura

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

function applyHeaderStyle(ws: ExcelJS.Worksheet, colCount: number) {
  const headerRow = ws.getRow(1);
  for (let i = 1; i <= colCount; i++) {
    const cell = headerRow.getCell(i);
    cell.font = { bold: true, color: { argb: HEADER_FG }, size: 11 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEADER_BG } };
    cell.alignment = { vertical: "middle", horizontal: "center" };
    cell.border = { bottom: { style: "thin", color: { argb: "FF8EA9C1" } } };
  }
  headerRow.height = 20;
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

export async function downloadXLSX(
  filename: string,
  rows: Array<Record<string, unknown>>,
  columns: Array<{ id: string; header: string }>
) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Conexos");

  ws.addRow(columns.map((c) => c.header));
  applyHeaderStyle(ws, columns.length);

  for (const row of rows) {
    ws.addRow(columns.map((c) => { const v = row[c.id]; return v == null ? "" : v; }));
  }

  autoFitColumns(ws, columns.map((c) => c.header));
  ws.views = [{ state: "frozen", ySplit: 1 }];

  await triggerDownload(wb, filename);
}

export async function downloadUpdateTemplateXLSX(filename: string, rows: ConexoRow[]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Atualização");

  ws.addRow(UPDATE_COLUMNS.map((c) => c.header));
  applyHeaderStyle(ws, UPDATE_COLUMNS.length);

  for (const row of rows) {
    const values = UPDATE_COLUMNS.map((col) => {
      switch (col.key) {
        case "__id": return row.id;
        case "__produto": return row.produto ?? "";
        case "__participante": return row.participante ?? "";
        case "__bloqueado": return row.bloqueado ? "SIM" : "";
        case "dcAberto": return (row.dcBruto ?? 0) - (row.dcPagos ?? 0);
        default: return (row as unknown as Record<string, unknown>)[col.key] ?? "";
      }
    });
    ws.addRow(values);
  }

  // Fundo cinza nas colunas somente-leitura (todas as linhas de dados)
  const readOnlyIndexes = UPDATE_COLUMNS
    .map((c, i) => (c.readOnly ? i + 1 : null))
    .filter((i): i is number => i !== null);

  ws.eachRow((row, rowNum) => {
    if (rowNum === 1) return;
    for (const colIdx of readOnlyIndexes) {
      const cell = row.getCell(colIdx);
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: READONLY_BG } };
    }
  });

  autoFitColumns(ws, UPDATE_COLUMNS.map((c) => c.header));
  ws.views = [{ state: "frozen", ySplit: 1 }];

  await triggerDownload(wb, filename);
}
