export function toCSV(
  rows: Array<Record<string, unknown>>,
  columns: Array<{ id: string; header: string }>,
): string {
  const esc = (v: unknown) => {
    if (v == null) return "";
    const s = String(v);
    return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = columns.map((c) => esc(c.header)).join(";");
  const lines = rows.map((r) => columns.map((c) => esc(r[c.id])).join(";"));
  return [head, ...lines].join("\n");
}

export function downloadCSV(filename: string, csv: string) {
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
