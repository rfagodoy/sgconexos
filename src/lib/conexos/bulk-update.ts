/**
 * Rotina de atualização periódica de conexos via planilha (Excel).
 *
 * Fluxo:
 *   1. Usuário filtra/seleciona linhas na tela de Conexos.
 *   2. Exporta planilha de atualização via "Exportar XLS" (campos editáveis em branco, somente-leitura em cinza).
 *   3. Edita externamente os campos em branco.
 *   4. Reimporta a planilha — o sistema valida ID, tipos e bloqueios.
 *   5. Aplica somente os campos alterados e gera log de auditoria.
 */
import ExcelJS from "exceljs";
import type { Conexo } from "./types";
import type { ConexoRow } from "./derive";
import type { LookupItem } from "@/lib/lookups/types";
import { parseCSV, parseDateISO, parseNumberBR } from "./import";

export type UpdateFieldType = "string" | "number" | "date" | "lookup";

export interface UpdateColumn {
  /** Coluna no Conexo (ou meta-coluna `__id`, `__produto`, `__participante`). */
  key: string;
  header: string;
  type: UpdateFieldType;
  /** Para `lookup`, o nome do store a usar na resolução. */
  lookupStore?: "tiposSolicitacao" | "situacoes";
  /** Não editável; apenas leitura para o usuário identificar o registro. */
  readOnly?: boolean;
}

export const UPDATE_COLUMNS: UpdateColumn[] = [
  { key: "__id", header: "ID", type: "string", readOnly: true },
  { key: "__produto", header: "Produto", type: "string", readOnly: true },
  { key: "__participante", header: "Participante", type: "string", readOnly: true },
  { key: "__bloqueado", header: "Bloqueado", type: "string", readOnly: true },
  { key: "ordem", header: "Ordem", type: "string" },
  { key: "totalPagoAplicacao", header: "Total pago aplicação", type: "number" },
  { key: "totalPagoAplicacaoElenco", header: "Total pago aplicação (Elenco)", type: "number" },
  {
    key: "totalMediaAplicacaoPeriodo",
    header: "Total/Média – Aplicação/Período contratual",
    type: "number",
  },
  { key: "baseCalculo", header: "Base de cálculo", type: "number" },
  { key: "mediaCriacaoDirecao", header: "Média Criação/Direção", type: "number" },
  { key: "valorRetribuicaoMensal", header: "Valor retribuição mensal", type: "number" },
  { key: "mediaUltimas12", header: "Média 12 retribuições", type: "number" },
  { key: "percSobreReexibicao", header: "% sobre Reexibição", type: "number" },
  { key: "valorAtualizadoReexibicao", header: "Valor atualizado Reexibição", type: "number" },
  {
    key: "valorAtualizadoReexibicaoMesCorrente",
    header: "Valor atualizado Reexibição (mês corrente)",
    type: "number",
  },
  { key: "valorAtualizadoVenda", header: "Valor atualizado Venda", type: "number" },
  { key: "valorVariacaoReexibicao", header: "Variação Reexibição", type: "number" },
  { key: "valorVariacaoVenda", header: "Variação Venda", type: "number" },
  { key: "variacao", header: "Variação", type: "number" },
  { key: "dcBruto", header: "DC Bruto", type: "number" },
  { key: "dcAberto", header: "DC em aberto", type: "number" },
  { key: "dcPagos", header: "DC Pagos", type: "number" },
  { key: "dataSolicitacao", header: "Data de solicitação", type: "date" },
  { key: "numeroAP", header: "Número AP", type: "string" },
  {
    key: "tipoSolicitacao",
    header: "Tipo de solicitação",
    type: "lookup",
    lookupStore: "tiposSolicitacao",
  },
  { key: "situacao", header: "Situação", type: "lookup", lookupStore: "situacoes" },
  { key: "dataBaseAtualizacao", header: "Data base (atualização)", type: "date" },
];

const FIELD_TO_CONEXO: Record<string, keyof Conexo> = {
  ordem: "ordem",
  totalPagoAplicacao: "totalPagoAplicacao",
  totalPagoAplicacaoElenco: "totalPagoAplicacaoElenco",
  totalMediaAplicacaoPeriodo: "totalMediaAplicacaoPeriodo",
  baseCalculo: "baseCalculo",
  mediaCriacaoDirecao: "mediaCriacaoDirecao",
  valorRetribuicaoMensal: "valorRetribuicaoMensal",
  mediaUltimas12: "mediaUltimas12",
  percSobreReexibicao: "percSobreReexibicao",
  valorAtualizadoReexibicao: "valorAtualizadoReexibicao",
  valorAtualizadoReexibicaoMesCorrente: "valorAtualizadoReexibicaoMesCorrente",
  valorAtualizadoVenda: "valorAtualizadoVenda",
  valorVariacaoReexibicao: "valorVariacaoReexibicao",
  valorVariacaoVenda: "valorVariacaoVenda",
  variacao: "variacao",
  dcBruto: "dcBruto",
  dcAberto: "dcAberto",
  dcPagos: "dcPagos",
  dataSolicitacao: "dataSolicitacao",
  numeroAP: "numeroAP",
  dataBaseAtualizacao: "dataBaseAtualizacao",
};

const esc = (v: unknown) => {
  if (v == null) return "";
  const s = String(v);
  return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Extrai os valores de uma ConexoRow segundo UPDATE_COLUMNS (para exportação). */
export function extractUpdateRow(row: ConexoRow): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const col of UPDATE_COLUMNS) {
    switch (col.key) {
      case "__id":
        result[col.key] = row.id;
        break;
      case "__produto":
        result[col.key] = row.produto ?? "";
        break;
      case "__participante":
        result[col.key] = row.participante ?? "";
        break;
      case "__bloqueado":
        result[col.key] = row.bloqueado ? "SIM" : "";
        break;
      case "dcAberto":
        result[col.key] = "";
        break;
      default:
        result[col.key] = (row as unknown as Record<string, unknown>)[col.key] ?? "";
        break;
    }
  }
  return result;
}

export interface UpdatePatch {
  id: string;
  produto: string;
  participante: string;
  changes: Partial<Conexo>;
  /** Resumo legível dos campos alterados, para auditoria/preview. */
  changedFields: Array<{ field: string; before: unknown; after: unknown }>;
  /** Registro original encontrado no store. */
  current?: Conexo;
  bloqueado?: boolean;
}

export interface UpdateIssue {
  rowIndex: number;
  field?: string;
  severity: "error" | "warning";
  message: string;
}

export interface UpdateParseResult {
  patches: UpdatePatch[];
  issues: UpdateIssue[];
  totalLinhas: number;
  semAlteracao: number;
  bloqueadas: number;
}

interface Deps {
  conexos: Conexo[];
  tiposSolicitacao: LookupItem[];
  situacoes: LookupItem[];
}

/** Núcleo da validação — aceita matriz string[][] (cabeçalho na linha 0). */
function validateMatrix(matrix: string[][], deps: Deps): UpdateParseResult {
  const issues: UpdateIssue[] = [];
  if (matrix.length === 0) {
    return {
      patches: [],
      issues: [{ rowIndex: 0, severity: "error", message: "Arquivo vazio." }],
      totalLinhas: 0,
      semAlteracao: 0,
      bloqueadas: 0,
    };
  }
  const headers = matrix[0].map((h) => h.trim().toLowerCase());
  const colByHeader = new Map<string, UpdateColumn>();
  for (const c of UPDATE_COLUMNS) colByHeader.set(c.header.toLowerCase(), c);
  const indexes = headers.map((h) => colByHeader.get(h));
  if (!indexes.some((c) => c?.key === "__id")) {
    return {
      patches: [],
      issues: [
        { rowIndex: 0, severity: "error", message: 'Coluna "ID" não encontrada no arquivo.' },
      ],
      totalLinhas: 0,
      semAlteracao: 0,
      bloqueadas: 0,
    };
  }

  const patches: UpdatePatch[] = [];
  let semAlteracao = 0;
  // Mantido por compatibilidade do tipo de retorno; sem travamento, é sempre 0.
  const bloqueadas = 0;
  for (let r = 1; r < matrix.length; r++) {
    const row = matrix[r];
    const rowIndex = r;
    const raw: Record<string, string> = {};
    indexes.forEach((col, i) => {
      if (col) raw[col.key] = (row[i] ?? "").trim();
    });
    const id = raw["__id"];
    if (!id) {
      issues.push({ rowIndex, severity: "error", message: "ID ausente — linha ignorada." });
      continue;
    }
    const current = deps.conexos.find((c) => c.id === id);
    if (!current) {
      issues.push({
        rowIndex,
        severity: "error",
        field: "__id",
        message: `ID "${id}" não encontrado.`,
      });
      continue;
    }

    const changes: Partial<Conexo> = {};
    const changedFields: UpdatePatch["changedFields"] = [];

    for (const col of UPDATE_COLUMNS) {
      if (col.readOnly) continue;
      const v = raw[col.key];
      if (v === undefined) continue;
      let next: unknown;
      let before: unknown;
      if (col.type === "lookup") {
        const list =
          col.lookupStore === "tiposSolicitacao" ? deps.tiposSolicitacao : deps.situacoes;
        const targetIdField =
          col.key === "tipoSolicitacao" ? "tipoSolicitacaoId" : "situacaoPagamentoId";
        before = current[targetIdField as keyof Conexo];
        if (v === "") {
          next = undefined;
        } else {
          const match = list.find((l) => l.nome.toLowerCase() === v.toLowerCase());
          if (!match) {
            issues.push({
              rowIndex,
              field: col.key,
              severity: "error",
              message: `${col.header}: valor "${v}" não corresponde a nenhum item cadastrado.`,
            });
            continue;
          }
          next = match.id;
        }
        if (next !== before) {
          (changes as Record<string, unknown>)[targetIdField] = next;
          changedFields.push({ field: col.header, before, after: v || "—" });
        }
        continue;
      }

      const conexoKey = FIELD_TO_CONEXO[col.key];
      if (!conexoKey) continue;
      before = current[conexoKey];

      if (col.type === "number") {
        if (v === "") {
          next = undefined;
        } else {
          const n = parseNumberBR(v);
          if (Number.isNaN(n)) {
            issues.push({
              rowIndex,
              field: col.key,
              severity: "error",
              message: `${col.header}: valor não numérico "${v}".`,
            });
            continue;
          }
          next = n;
        }
      } else if (col.type === "date") {
        if (v === "") {
          next = undefined;
        } else {
          const iso = parseDateISO(v);
          if (!iso) {
            issues.push({
              rowIndex,
              field: col.key,
              severity: "error",
              message: `${col.header}: data inválida "${v}".`,
            });
            continue;
          }
          next = iso;
        }
      } else {
        next = v === "" ? undefined : v;
      }

      const beforeNorm = before ?? undefined;
      const nextNorm = next ?? undefined;
      if (beforeNorm !== nextNorm) {
        (changes as Record<string, unknown>)[conexoKey] = next;
        changedFields.push({ field: col.header, before: beforeNorm, after: nextNorm });
      }
    }

    // Sem travamento: toda linha com alterações é aplicada (nenhum registro é
    // ignorado por estar "bloqueado" / "pago").
    if (changedFields.length === 0) {
      semAlteracao++;
      continue;
    }
    patches.push({
      id,
      produto: raw["__produto"] || "",
      participante: raw["__participante"] || "",
      changes,
      changedFields,
      current,
    });
  }

  return { patches, issues, totalLinhas: matrix.length - 1, semAlteracao, bloqueadas };
}

export function parseAndValidateUpdate(text: string, deps: Deps): UpdateParseResult {
  return validateMatrix(parseCSV(text), deps);
}

export async function parseAndValidateUpdateXLSX(
  buffer: ArrayBuffer,
  deps: Deps,
): Promise<UpdateParseResult> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.worksheets[0];
  if (!ws) {
    return {
      patches: [],
      issues: [{ rowIndex: 0, severity: "error", message: "Planilha não encontrada no arquivo." }],
      totalLinhas: 0,
      semAlteracao: 0,
      bloqueadas: 0,
    };
  }

  const matrix: string[][] = [];
  ws.eachRow((row) => {
    const cells: string[] = [];
    row.eachCell({ includeEmpty: true }, (cell) => {
      const v = cell.value;
      if (v === null || v === undefined) {
        cells.push("");
        return;
      }
      if (typeof v === "object" && "result" in v) {
        cells.push(String((v as ExcelJS.CellFormulaValue).result ?? ""));
        return;
      }
      if (typeof v === "object" && v instanceof Date) {
        cells.push(v.toISOString().slice(0, 10));
        return;
      }
      if (typeof v === "object" && "text" in v) {
        cells.push(String((v as unknown as { text: string }).text ?? ""));
        return;
      }
      cells.push(String(v));
    });
    matrix.push(cells);
  });

  return validateMatrix(matrix, deps);
}
