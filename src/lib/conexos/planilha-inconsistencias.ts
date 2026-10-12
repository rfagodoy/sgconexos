/**
 * Planilha de inconsistências da importação (1.1.6).
 *
 * É a planilha que o usuário ENVIOU — mesmas colunas, mesma ordem, mesmos
 * cabeçalhos, a linha 1 oculta com os ids técnicos —, só com as linhas que a
 * conferência marcou, e com os valores exatamente como vieram. Os acréscimos:
 *
 *   - três colunas no COMEÇO (1.1.12; até a 1.1.11 eram duas, no fim):
 *     "O que está errado nesta linha", "O que fazer" e "Linha na planilha
 *     original". Quando a linha tem mais de um problema, eles vêm numerados, e
 *     o número do problema é o mesmo do que fazer. Não têm id técnico na linha
 *     1, então a importação as ignora — o arquivo pode ser corrigido e
 *     importado de novo;
 *   - a célula em conflito vem em AMARELO, com um comentário que a explica;
 *   - a aba "Resumo", com a mesma lista da tela.
 *
 * Montada no navegador, como a exportação da grade: os dados vêm prontos de
 * `dadosPlanilhaInconsistencias`.
 */
import ExcelJS from "exceljs";
import { triggerDownload } from "./export-xlsx";
import type { PlanilhaDeInconsistencias } from "./import-actions";
import { GRAVIDADE_ROTULO } from "./gravidade";

const AZUL = "FF1F4E79";
const BRANCO = "FFFFFFFF";
const AMARELO = "FFFFE9A8";
const VERMELHO = "FFB91C1C";
const VERMELHO_CLARO = "FFFDE8E8";
const VERDE = "FF15803D";
const VERDE_CLARO = "FFE6F4EA";
const CINZA = "FF595959";
const BORDA = { style: "thin" as const, color: { argb: "FFD9D9D9" } };

/** As colunas que a planilha acrescenta no começo, antes das do arquivo. */
const EXTRAS = 3;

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

/** "1) …\n2) …" quando há mais de um; o texto puro quando há um só. */
function numerados(textos: string[]): string {
  return textos.length === 1 ? textos[0] : textos.map((t, i) => `${i + 1}) ${t}`).join("\n");
}

export async function baixarPlanilhaInconsistencias(d: PlanilhaDeInconsistencias) {
  const base = d.arquivo.replace(/\.xlsx$/i, "");
  await triggerDownload(montarPlanilhaInconsistencias(d), `inconsistencias - ${base}.xlsx`);
}

/** A pasta de trabalho, sem baixar — separada para ser conferida por script. */
export function montarPlanilhaInconsistencias(d: PlanilhaDeInconsistencias): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Conexos");

  // Linha 1: ids técnicos (oculta). As colunas extras ficam sem id: é o que
  // faz a importação ignorá-las.
  const meta = ws.addRow([...Array(EXTRAS).fill(""), ...d.colunas.map((c) => c.id)]);
  meta.hidden = true;
  const cab = ws.addRow([
    "O que está errado nesta linha",
    "O que fazer",
    "Linha na planilha original",
    ...d.colunas.map((c) => c.rotulo || c.id),
  ]);
  cab.height = 20;
  const corDoCabecalho = [VERMELHO, VERDE, CINZA];
  cab.eachCell((cell, i) => {
    cell.font = { bold: true, color: { argb: BRANCO }, size: 11 };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: i <= EXTRAS ? corDoCabecalho[i - 1] : AZUL },
    };
    cell.alignment = { vertical: "middle", horizontal: "center" };
  });

  for (const l of d.linhas) {
    const row = ws.addRow([
      numerados(l.problemas),
      numerados(l.fazer),
      l.linha,
      ...d.colunas.map((c) => {
        const t = l.celulas[c.id];
        return t == null || t === "" ? null : valorDaCelula(c.tipo, c.id, t);
      }),
    ]);
    const problema = row.getCell(1);
    problema.fill = { type: "pattern", pattern: "solid", fgColor: { argb: VERMELHO_CLARO } };
    problema.alignment = { wrapText: true, vertical: "top" };
    const fazer = row.getCell(2);
    fazer.fill = { type: "pattern", pattern: "solid", fgColor: { argb: VERDE_CLARO } };
    fazer.alignment = { wrapText: true, vertical: "top" };
    row.getCell(3).alignment = { horizontal: "center", vertical: "top" };

    const destacar = new Set(l.destacar);
    d.colunas.forEach((c, i) => {
      const cell = row.getCell(EXTRAS + i + 1);
      cell.border = { top: BORDA, bottom: BORDA, left: BORDA, right: BORDA };
      cell.alignment = { vertical: "top" };
      if (c.tipo === "date") cell.numFmt = "dd/mm/yyyy";
      else if (c.tipo === "money" || c.tipo === "number" || c.tipo === "percent")
        cell.numFmt = "#,##0.00########";
      if (destacar.has(c.id)) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: AMARELO } };
        cell.note = {
          texts: [{ font: { size: 8, name: "Calibri" }, text: numerados(l.problemas) }],
          margins: { insetmode: "custom", inset: [0.05, 0.05, 0.05, 0.05] },
        };
      }
    });
  }

  ws.getColumn(1).width = 60;
  ws.getColumn(2).width = 55;
  ws.getColumn(3).width = 14;
  d.colunas.forEach((c, i) => {
    const maior = Math.max(
      (c.rotulo || c.id).length,
      ...d.linhas.slice(0, 200).map((l) => (l.celulas[c.id] ?? "").length),
    );
    ws.getColumn(EXTRAS + i + 1).width = Math.min(Math.max(maior + 2, 10), 45);
  });
  ws.views = [{ state: "frozen", ySplit: 2 }];
  ws.autoFilter = {
    from: { row: 2, column: 1 },
    to: { row: ws.rowCount, column: EXTRAS + d.colunas.length },
  };

  // ── Resumo: a mesma lista da tela ────────────────────────────────────────
  const rs = wb.addWorksheet("Resumo");
  rs.addRow([
    "Tipo",
    "Do que se trata",
    "O que está errado",
    "O que acontece se importar assim",
    "O que fazer",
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
      it.assunto,
      it.titulo,
      it.consequencia,
      it.fazer,
      it.linhas,
      valores,
    ]);
    r.alignment = { wrapText: true, vertical: "top" };
  }
  rs.getColumn(1).width = 22;
  rs.getColumn(2).width = 34;
  rs.getColumn(3).width = 55;
  rs.getColumn(4).width = 60;
  rs.getColumn(5).width = 55;
  rs.getColumn(6).width = 10;
  rs.getColumn(7).width = 70;
  rs.views = [{ state: "frozen", ySplit: 1 }];
  return wb;
}
