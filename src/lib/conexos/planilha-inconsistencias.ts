/**
 * Planilha de inconsistências da importação (1.1.6).
 *
 * É a planilha que o usuário ENVIOU — mesmas colunas, mesma ordem, mesmos
 * cabeçalhos, a linha 1 oculta com os ids técnicos —, só com as linhas que a
 * conferência marcou, e com os valores exatamente como vieram. Três acréscimos:
 *
 *   - a célula em conflito vem em AMARELO, com um comentário que a explica;
 *   - duas colunas no FIM: "Linha na planilha original" e "Inconsistência".
 *     Não têm id técnico na linha 1, então a importação as ignora — o arquivo
 *     pode ser corrigido e importado de novo;
 *   - a aba "Resumo", com a mesma lista da tela.
 *
 * Montada no navegador, como a exportação da grade: os dados vêm prontos de
 * `dadosPlanilhaInconsistencias`.
 */
import ExcelJS from "exceljs";
import { triggerDownload } from "./export-xlsx";
import type { PlanilhaDeInconsistencias } from "./import-actions";
import type { Gravidade } from "./import-inconsistencias";

const AZUL = "FF1F4E79";
const BRANCO = "FFFFFFFF";
const AMARELO = "FFFFE9A8";
const AMBAR_CLARO = "FFFFF4E0";
const BORDA = { style: "thin" as const, color: { argb: "FFD9D9D9" } };

export const GRAVIDADE_ROTULO: Record<Gravidade, string> = {
  impede: "Impede a carga",
  desdobra: "Vira cadastro separado",
  confira: "Confira",
  ajuste: "Ajuste automático",
  recusa: "Linha recusada",
};

/** Número da planilha (texto do staging, com ponto) de volta a número. */
const NUMERO = /^-?\d+(\.\d+)?([eE][-+]?\d+)?$/;

/**
 * O valor da célula como ele era no arquivo: o staging guarda TEXTO, e a
 * célula numérica ou de data do Excel precisa voltar a ser número ou data —
 * senão a planilha "idêntica" teria números alinhados como texto.
 */
function valorDaCelula(tipo: string, id: string, texto: string): ExcelJS.CellValue {
  if (tipo === "date") {
    if (/^\d+(\.\d+)?$/.test(texto)) {
      // Número de série do Excel (a leitura em streaming ignora o formato).
      return new Date(Math.floor(Number(texto)) * 86400000 + Date.UTC(1899, 11, 30));
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) return new Date(`${texto}T00:00:00Z`);
    return texto;
  }
  if (
    (tipo === "number" || tipo === "money" || tipo === "percent" || id === "id") &&
    NUMERO.test(texto)
  ) {
    return Number(texto);
  }
  return texto;
}

export async function baixarPlanilhaInconsistencias(d: PlanilhaDeInconsistencias) {
  const base = d.arquivo.replace(/\.xlsx$/i, "");
  await triggerDownload(montarPlanilhaInconsistencias(d), `inconsistencias - ${base}.xlsx`);
}

/** A pasta de trabalho, sem baixar — separada para ser conferida por script. */
export function montarPlanilhaInconsistencias(d: PlanilhaDeInconsistencias): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Conexos");
  const n = d.colunas.length;

  // Linha 1: ids técnicos (oculta). As duas colunas extras ficam sem id: é o
  // que faz a importação ignorá-las.
  const meta = ws.addRow([...d.colunas.map((c) => c.id), "", ""]);
  meta.hidden = true;
  const cab = ws.addRow([
    ...d.colunas.map((c) => c.rotulo || c.id),
    "Linha na planilha original",
    "Inconsistência",
  ]);
  cab.height = 20;
  cab.eachCell((cell, i) => {
    const extra = i > n;
    cell.font = { bold: true, color: { argb: extra ? "FF7A4A00" : BRANCO }, size: 11 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: extra ? "FFFFD27A" : AZUL } };
    cell.alignment = { vertical: "middle", horizontal: "center" };
  });

  for (const l of d.linhas) {
    const row = ws.addRow([
      ...d.colunas.map((c) => {
        const t = l.celulas[c.id];
        return t == null || t === "" ? null : valorDaCelula(c.tipo, c.id, t);
      }),
      l.linha,
      l.motivo,
    ]);
    const destacar = new Set(l.destacar);
    d.colunas.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      cell.border = { top: BORDA, bottom: BORDA, left: BORDA, right: BORDA };
      if (c.tipo === "date") cell.numFmt = "dd/mm/yyyy";
      else if (c.tipo === "money" || c.tipo === "number" || c.tipo === "percent")
        cell.numFmt = "#,##0.00########";
      if (destacar.has(c.id)) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: AMARELO } };
        cell.note = {
          texts: [{ font: { size: 8, name: "Calibri" }, text: l.motivo }],
          margins: { insetmode: "custom", inset: [0.05, 0.05, 0.05, 0.05] },
        };
      }
    });
    const linhaOrig = row.getCell(n + 1);
    linhaOrig.alignment = { horizontal: "center", vertical: "top" };
    const motivo = row.getCell(n + 2);
    motivo.fill = { type: "pattern", pattern: "solid", fgColor: { argb: AMBAR_CLARO } };
    motivo.alignment = { wrapText: true, vertical: "top" };
  }

  d.colunas.forEach((c, i) => {
    const maior = Math.max(
      (c.rotulo || c.id).length,
      ...d.linhas.slice(0, 200).map((l) => (l.celulas[c.id] ?? "").length),
    );
    ws.getColumn(i + 1).width = Math.min(Math.max(maior + 2, 10), 45);
  });
  ws.getColumn(n + 1).width = 14;
  ws.getColumn(n + 2).width = 90;
  ws.views = [{ state: "frozen", ySplit: 2 }];
  ws.autoFilter = { from: { row: 2, column: 1 }, to: { row: ws.rowCount, column: n + 2 } };

  // ── Resumo: a mesma lista da tela ────────────────────────────────────────
  const rs = wb.addWorksheet("Resumo");
  rs.addRow([
    "Gravidade",
    "Inconsistência",
    "Se a carga for confirmada",
    "Linhas",
    "Valores encontrados",
  ]);
  rs.getRow(1).eachCell((cell) => {
    cell.font = { bold: true, color: { argb: BRANCO } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: AZUL } };
  });
  for (const it of d.itens) {
    const valores = (it.valores ?? [])
      .map((v) => {
        const onde = v.exemplos.length
          ? `linha${v.exemplos.length > 1 ? "s" : ""} ${v.exemplos.join(", ")}${v.linhas > v.exemplos.length ? " …" : ""}`
          : "";
        const partes = [
          v.valor,
          `${v.linhas.toLocaleString("pt-BR")} linha(s)`,
          onde,
          v.nota,
        ].filter(Boolean);
        return partes.join(" · ");
      })
      .join("\n");
    const r = rs.addRow([
      GRAVIDADE_ROTULO[it.gravidade],
      it.titulo,
      it.consequencia,
      it.linhas,
      valores,
    ]);
    r.alignment = { wrapText: true, vertical: "top" };
  }
  rs.getColumn(1).width = 22;
  rs.getColumn(2).width = 60;
  rs.getColumn(3).width = 70;
  rs.getColumn(4).width = 10;
  rs.getColumn(5).width = 80;
  rs.views = [{ state: "frozen", ySplit: 1 }];
  return wb;
}
