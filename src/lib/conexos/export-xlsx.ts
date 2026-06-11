import ExcelJS from "exceljs";

const HEADER_BG = "FF1F4E79"; // azul escuro (ARGB)
const HEADER_FG = "FFFFFFFF"; // branco

export async function downloadXLSX(
  filename: string,
  rows: Array<Record<string, unknown>>,
  columns: Array<{ id: string; header: string }>
) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Conexos");

  // Cabeçalho
  ws.addRow(columns.map((c) => c.header));
  const headerRow = ws.getRow(1);
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: HEADER_FG }, size: 11 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEADER_BG } };
    cell.alignment = { vertical: "middle", horizontal: "center" };
    cell.border = {
      bottom: { style: "thin", color: { argb: "FF8EA9C1" } },
    };
  });
  headerRow.height = 20;

  // Dados
  for (const row of rows) {
    ws.addRow(columns.map((c) => { const v = row[c.id]; return v == null ? "" : v; }));
  }

  // Largura automática: máximo entre o cabeçalho e os dados (cap em 60)
  ws.columns.forEach((col, i) => {
    const header = columns[i]?.header ?? "";
    let maxLen = header.length;
    col.eachCell?.({ includeEmpty: false }, (cell) => {
      const len = String(cell.value ?? "").length;
      if (len > maxLen) maxLen = len;
    });
    col.width = Math.min(Math.max(maxLen + 2, 10), 60);
  });

  // Congela a linha do cabeçalho
  ws.views = [{ state: "frozen", ySplit: 1 }];

  // Gera o arquivo e dispara o download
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
