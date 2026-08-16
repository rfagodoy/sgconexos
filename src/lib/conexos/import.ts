/**
 * Conversores de texto para os tipos do sistema, usados pela importação.
 *
 * Este arquivo já foi o layout e o parser da importação histórica em CSV, feita
 * no NAVEGADOR. Esse caminho morreu quando a importação foi para o servidor
 * (`import-streaming.ts` lê a planilha em streaming direto para o staging), e o
 * que restou aqui são três funções de conversão que continuam vivas e usadas em
 * vários pontos — a leitura no servidor, a edição colada na grade e a
 * atualização em massa.
 *
 * O que saiu junto com o parser antigo: `IMPORT_COLUMNS` (o layout de colunas),
 * `generateTemplateCSV`, `parseImportFile`, `validateRows` e `toConexo`, além do
 * módulo `template-versions.ts` inteiro, que existia só para versionar aquele
 * template. Quem gera o modelo de importação hoje é `export-xlsx.ts`, no modo
 * "modelo".
 */

/** Parser CSV simples (suporta ; ou , e aspas duplas). */
export function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let cur: string[] = [];
  let field = "";
  let inQuotes = false;
  const sep = detectSeparator(text);
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') inQuotes = true;
      else if (ch === sep) {
        cur.push(field);
        field = "";
      } else if (ch === "\n") {
        cur.push(field);
        rows.push(cur);
        cur = [];
        field = "";
      } else if (ch === "\r") {
        // ignora
      } else {
        field += ch;
      }
    }
  }
  if (field.length > 0 || cur.length > 0) {
    cur.push(field);
    rows.push(cur);
  }
  return rows.filter((r) => r.some((c) => c.trim().length > 0));
}

function detectSeparator(text: string): string {
  const firstLine = text.split(/\r?\n/)[0] ?? "";
  const semi = (firstLine.match(/;/g) || []).length;
  const com = (firstLine.match(/,/g) || []).length;
  return semi >= com ? ";" : ",";
}

export function parseNumberBR(v: string): number {
  if (!v) return NaN;
  const cleaned = v
    .replace(/\s/g, "")
    .replace(/R\$/i, "")
    .replace(/%/g, "")
    .replace(/\.(?=\d{3}(\D|$))/g, "")
    .replace(",", ".");
  const n = Number(cleaned);
  return n;
}

export function parseDateISO(v: string): string | null {
  if (!v) return null;
  // aceita YYYY-MM-DD ou DD/MM/YYYY
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : v;
  }
  const m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) {
    const iso = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? null : iso;
  }
  // Serial do Excel: célula numérica NÃO formatada como data chega como número
  // puro (ex.: "42290" ou "41938,95833"). Converte contando dias a partir de
  // 1899-12-30 (época do Excel; a parte fracionária = hora, descartada).
  // Ex.: 42290 → 2015-10-13. Só datas plausíveis (1..2958465 ≈ ano 9999).
  if (/^\d+(?:[.,]\d+)?$/.test(v)) {
    const serial = Number(v.replace(",", "."));
    if (Number.isFinite(serial) && serial >= 1 && serial < 2958466) {
      const ms = Math.floor(serial) * 86400000 + Date.UTC(1899, 11, 30);
      const d = new Date(ms);
      return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
    }
  }
  return null;
}
