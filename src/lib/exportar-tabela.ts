/**
 * Exportação das listas (cadastros, contratos, produtos) para Excel (1.4.13).
 *
 * A planilha é o retrato da tela: as colunas que a tabela mostra, na ordem dela,
 * com as linhas que a busca e os filtros encontraram. Sem filtro, todas.
 *
 * É mais simples que a planilha de Conexos (`conexos/export-xlsx.ts`) de
 * propósito: estas telas não têm reimportação, então não há linha de ids
 * técnicos nem proteção de células.
 */
import type ExcelJS from "exceljs";
import { carregarExcelJS, triggerDownload } from "@/lib/conexos/export-xlsx";

const COR_CABECALHO = "FF1F4E79";
const COR_TEXTO_CABECALHO = "FFFFFFFF";
const LARGURA_MIN = 10;
const LARGURA_MAX = 60;

/** O que a exportação precisa saber de uma coluna da DataTable. */
export interface ColunaExportavel<T> {
  id: string;
  header: string;
  type: "text" | "number" | "money" | "percent" | "date" | "enum";
  accessor: (linha: T) => unknown;
}

/** As colunas com dados: as que começam com "_" são controles da tela (ações). */
export function colunasExportaveis<C extends { id: string }>(colunas: readonly C[]): C[] {
  return colunas.filter((coluna) => !coluna.id.startsWith("_"));
}

/**
 * Data ISO → Date em UTC. O ExcelJS grava a data em UTC, então montar em horário
 * local faria 12/03 virar 11/03 em fuso negativo.
 */
function dataDaCelula(valor: unknown): Date | null {
  const partes = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(valor ?? ""));
  return partes
    ? new Date(Date.UTC(Number(partes[1]), Number(partes[2]) - 1, Number(partes[3])))
    : null;
}

function valorDaCelula<T>(coluna: ColunaExportavel<T>, linha: T): ExcelJS.CellValue {
  const valor = coluna.accessor(linha);
  if (valor == null || valor === "") return null;
  switch (coluna.type) {
    case "date":
      return dataDaCelula(valor) ?? String(valor);
    case "number":
    case "money":
    case "percent": {
      const numero = Number(valor);
      return Number.isFinite(numero) ? numero : String(valor);
    }
    default:
      return String(valor);
  }
}

/** O Excel recusa \ / ? * [ ] : no nome da aba, e mais de 31 caracteres. */
function nomeDeAba(titulo: string): string {
  return (
    titulo
      .replace(/[\\/?*[\]:]/g, " ")
      .trim()
      .slice(0, 31) || "Dados"
  );
}

/** Monta a pasta de trabalho, sem baixar: o download só existe no navegador. */
export async function montarPlanilhaTabela<T>(
  titulo: string,
  colunas: readonly ColunaExportavel<T>[],
  linhas: readonly T[],
): Promise<ExcelJS.Workbook> {
  const wb = new (await carregarExcelJS()).Workbook();
  const ws = wb.addWorksheet(nomeDeAba(titulo), {
    views: [{ state: "frozen", ySplit: 1 }],
  });

  const cabecalho = ws.addRow(colunas.map((coluna) => coluna.header));
  cabecalho.height = 20;
  cabecalho.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: COR_TEXTO_CABECALHO }, size: 11 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COR_CABECALHO } };
    cell.alignment = { vertical: "middle", horizontal: "center" };
  });

  const larguras = colunas.map((coluna) => coluna.header.length);
  for (const linha of linhas) {
    const valores = colunas.map((coluna) => valorDaCelula(coluna, linha));
    const row = ws.addRow(valores);
    valores.forEach((valor, i) => {
      if (valor instanceof Date) {
        row.getCell(i + 1).numFmt = "dd/mm/yyyy";
        larguras[i] = Math.max(larguras[i], 10);
      } else if (valor !== null) {
        larguras[i] = Math.max(larguras[i], String(valor).length);
      }
    });
  }

  larguras.forEach((largura, i) => {
    ws.getColumn(i + 1).width = Math.min(Math.max(largura + 2, LARGURA_MIN), LARGURA_MAX);
  });
  if (colunas.length) {
    ws.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: Math.max(ws.rowCount, 1), column: colunas.length },
    };
  }
  return wb;
}

/** Nome do arquivo: "tipos-de-obra-2026-11-05.xlsx". */
export function nomeDoArquivo(titulo: string, hoje = new Date()): string {
  const base = titulo
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${base || "exportacao"}-${hoje.toISOString().slice(0, 10)}.xlsx`;
}

/** Monta e baixa a planilha. Só no navegador. */
export async function baixarPlanilhaTabela<T>(
  titulo: string,
  colunas: readonly ColunaExportavel<T>[],
  linhas: readonly T[],
): Promise<void> {
  await triggerDownload(await montarPlanilhaTabela(titulo, colunas, linhas), nomeDoArquivo(titulo));
}
