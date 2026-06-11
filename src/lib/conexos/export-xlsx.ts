import * as XLSX from "xlsx";

export function downloadXLSX(
  filename: string,
  rows: Array<Record<string, unknown>>,
  columns: Array<{ id: string; header: string }>
) {
  const header = columns.map((c) => c.header);
  const data = rows.map((r) =>
    columns.map((c) => {
      const v = r[c.id];
      return v == null ? "" : v;
    })
  );

  const ws = XLSX.utils.aoa_to_sheet([header, ...data]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Conexos");
  XLSX.writeFile(wb, filename);
}
