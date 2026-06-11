import ExcelJS from "exceljs";
import { UPDATE_COLUMNS, extractUpdateRow } from "./bulk-update";
import type { ConexoRow } from "./derive";

const HEADER_BG = "FF1F4E79";
const HEADER_FG = "FFFFFFFF";
const READONLY_BG = "FFF2F2F2";
const EDITABLE_BG = "FFFFFFFF";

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
 * Exportação unificada de conexos.
 *
 * Colunas UPDATE_COLUMNS primeiro (editáveis = branco, somente-leitura = cinza),
 * depois colunas extras visíveis na tela (sempre cinza, só para contexto).
 * O arquivo pode ser reimportado na aba "Atualização em massa".
 */
export async function downloadConexosXLSX(
  filename: string,
  rows: ConexoRow[],
  extraColumns: Array<{ id: string; header: string }>
) {
  // IDs das UPDATE_COLUMNS que já cobrem um campo real de ConexoRow
  const updateColKeys = new Set(UPDATE_COLUMNS.map((c) => c.key));
  // Colunas extras = visíveis que não estão cobertas pelas UPDATE_COLUMNS
  const extra = extraColumns.filter((c) => !updateColKeys.has(c.id) && c.id !== "id");

  const allHeaders = [
    ...UPDATE_COLUMNS.map((c) => c.header),
    ...extra.map((c) => c.header),
  ];

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Conexos");

  ws.addRow(allHeaders);
  styleHeader(ws, allHeaders.length);

  for (const row of rows) {
    const updateValues = UPDATE_COLUMNS.map((col) => {
      const record = extractUpdateRow(row);
      return record[col.key] ?? "";
    });
    const extraValues = extra.map((col) => {
      const v = (row as unknown as Record<string, unknown>)[col.id];
      return v == null ? "" : v;
    });
    ws.addRow([...updateValues, ...extraValues]);
  }

  // Colorir células de dados por editabilidade
  const totalUpdateCols = UPDATE_COLUMNS.length;
  ws.eachRow((wsRow, rowNum) => {
    if (rowNum === 1) return;
    UPDATE_COLUMNS.forEach((col, colIdx) => {
      const cell = wsRow.getCell(colIdx + 1);
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: col.readOnly ? READONLY_BG : EDITABLE_BG },
      };
    });
    // Colunas extras: sempre cinza
    for (let i = totalUpdateCols + 1; i <= allHeaders.length; i++) {
      wsRow.getCell(i).fill = { type: "pattern", pattern: "solid", fgColor: { argb: READONLY_BG } };
    }
  });

  autoFitColumns(ws, allHeaders);
  ws.views = [{ state: "frozen", ySplit: 1 }];

  await triggerDownload(wb, filename);
}

/** Exportação simples sem distinção de editabilidade (ex.: relatórios). */
export async function downloadXLSX(
  filename: string,
  rows: Array<Record<string, unknown>>,
  columns: Array<{ id: string; header: string }>
) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Conexos");

  ws.addRow(columns.map((c) => c.header));
  styleHeader(ws, columns.length);

  for (const row of rows) {
    ws.addRow(columns.map((c) => { const v = row[c.id]; return v == null ? "" : v; }));
  }

  autoFitColumns(ws, columns.map((c) => c.header));
  ws.views = [{ state: "frozen", ySplit: 1 }];

  await triggerDownload(wb, filename);
}
