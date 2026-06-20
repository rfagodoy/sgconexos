/**
 * Rotina de importação de conexos via planilha XLS (gerada pelo "Exportar XLS").
 *
 * Estrutura esperada da planilha:
 *   Linha 1 – rótulos visíveis (cabeçalho)
 *   Linha 2 – IDs técnicos dos campos (oculta; emitida pelo exportador)
 *   Linhas 3+ – dados
 *
 * Regras:
 *   - ID vazio  → inclusão (gera novo ID sequencial)
 *   - ID existente → atualização (apenas campos editáveis são aplicados)
 *   - ID desconhecido → erro
 *   - Campos obrigatórios para inclusão: produto, participante, origem
 *   - Produto inexistente → é criado automaticamente (exige Tipo de obra preenchido)
 *   - Se houver erros, devolve arquivo xlsx com células problemáticas em vermelho
 */
import ExcelJS from "exceljs";
import type { Conexo, OrigemConexo } from "./types";
import type { LookupItem } from "@/lib/lookups/types";
import { parseDateISO, parseNumberBR } from "./import";

// ─────────────────────────────────────────────────────────────────────────────
// Mapeamento de ID técnico de coluna → campo Conexo + tipo de dado
// ─────────────────────────────────────────────────────────────────────────────

interface DirectFieldMeta {
  conexoKey: keyof Conexo;
  type: "string" | "number" | "date";
}

const DIRECT_FIELDS: Record<string, DirectFieldMeta> = {
  // string
  ordem: { conexoKey: "ordem", type: "string" },
  papel: { conexoKey: "papel", type: "string" },
  formaParticipacao: { conexoKey: "formaParticipacao", type: "string" },
  numeroAP: { conexoKey: "numeroAP", type: "string" },
  cnpjCpf: { conexoKey: "cnpjCpf", type: "string" },
  observacoes: { conexoKey: "observacoes", type: "string" },
  // date
  dataSolicitacao: { conexoKey: "dataSolicitacao", type: "date" },
  dataBaseAtualizacao: { conexoKey: "dataBaseAtualizacao", type: "date" },
  dcAbertoAte: { conexoKey: "dcAbertoAte", type: "date" },
  // number
  totalPagoAplicacao: { conexoKey: "totalPagoAplicacao", type: "number" },
  totalPagoAplicacaoElenco: { conexoKey: "totalPagoAplicacaoElenco", type: "number" },
  baseCalculo: { conexoKey: "baseCalculo", type: "number" },
  mediaCriacaoDirecao: { conexoKey: "mediaCriacaoDirecao", type: "number" },
  valorRetribuicaoMensal: { conexoKey: "valorRetribuicaoMensal", type: "number" },
  mediaUltimas12: { conexoKey: "mediaUltimas12", type: "number" },
  percSobreReexibicao: { conexoKey: "percSobreReexibicao", type: "number" },
  percSobreReexibicaoParcial: { conexoKey: "percSobreReexibicaoParcial", type: "number" },
  percSobreVenda: { conexoKey: "percSobreVenda", type: "number" },
  valorAtualizadoReexibicao: { conexoKey: "valorAtualizadoReexibicao", type: "number" },
  valorAtualizadoReexibicaoMesCorrente: {
    conexoKey: "valorAtualizadoReexibicaoMesCorrente",
    type: "number",
  },
  valorAtualizadoVenda: { conexoKey: "valorAtualizadoVenda", type: "number" },
  valorVariacaoReexibicao: { conexoKey: "valorVariacaoReexibicao", type: "number" },
  valorVariacaoVenda: { conexoKey: "valorVariacaoVenda", type: "number" },
  variacao: { conexoKey: "variacao", type: "number" },
  dcBruto: { conexoKey: "dcBruto", type: "number" },
  dcPagos: { conexoKey: "dcPagos", type: "number" },
  valorPago: { conexoKey: "valorPago", type: "number" },
  totalPagarReexibicao: { conexoKey: "totalPagarReexibicao", type: "number" },
  totalPagarVenda: { conexoKey: "totalPagarVenda", type: "number" },
};

interface LookupFieldMeta {
  conexoKey: keyof Conexo;
  storeKey: "tiposSolicitacao" | "situacoes" | "origemDespesa" | "indices";
}

const LOOKUP_FIELDS: Record<string, LookupFieldMeta> = {
  tipoSolicitacao: { conexoKey: "tipoSolicitacaoId", storeKey: "tiposSolicitacao" },
  situacao: { conexoKey: "situacaoPagamentoId", storeKey: "situacoes" },
  origemDespesa: { conexoKey: "origemDespesaId", storeKey: "origemDespesa" },
  indiceReajuste: { conexoKey: "indiceReajusteId", storeKey: "indices" },
};

const LABEL_TO_ORIGEM: Record<string, OrigemConexo> = {
  Venda: "VENDA",
  venda: "VENDA",
  VENDA: "VENDA",
  Reexibição: "REEXIBICAO",
  reexibição: "REEXIBICAO",
  REEXIBICAO: "REEXIBICAO",
  Importação: "IMPORTACAO",
  importação: "IMPORTACAO",
  IMPORTACAO: "IMPORTACAO",
};

// ─────────────────────────────────────────────────────────────────────────────
// Tipos públicos
// ─────────────────────────────────────────────────────────────────────────────

export interface ImportDeps {
  conexos: Conexo[];
  produtos: Array<{ id: string; titulo: string }>;
  pessoas: Array<{ id: string; nome: string }>;
  tiposSolicitacao: LookupItem[];
  situacoes: LookupItem[];
  origemDespesa: LookupItem[];
  indices: LookupItem[];
  tiposObra: LookupItem[];
  /** Funções para auto-criar registros ausentes em cada tabela de lookup. */
  createLookup: {
    tiposSolicitacao: (nome: string) => LookupItem;
    situacoes: (nome: string) => LookupItem;
    origemDespesa: (nome: string) => LookupItem;
    indices: (nome: string) => LookupItem;
  };
}

export interface PessoaToCreate {
  nome: string;
  tipoCadastro: "PF_BRASILEIRA" | "PF_ESTRANGEIRA" | "PJ_BRASILEIRA" | "PJ_ESTRANGEIRA";
  cpf?: string;
  cnpj?: string;
}

/** Produto a ser criado automaticamente quando não existir no cadastro. */
export interface ProdutoToCreate {
  titulo: string;
  /** Nome do tipo de obra (resolvido/criado no cadastro na confirmação). */
  tipoObraNome: string;
  numeroCapitulos: number;
  dataInicioGravacao: string;
  dataFimGravacao: string;
  dataInicioExibicao: string;
  dataFimExibicao: string;
  totalPagoElenco?: number;
}

export interface ImportCreate {
  /** Vazio quando o produto ainda será criado (ver produtoToCreate). */
  produtoId: string;
  pessoaId: string;
  origem: OrigemConexo;
  fields: Partial<Conexo>;
  /** Valores crus por id técnico de coluna (usados para montar elenco/licenciamento). */
  cells: Record<string, string>;
  // para exibição no preview
  produto: string;
  participante: string;
  origemLabel: string;
  /** Preenchido quando o participante não existe e será criado automaticamente. */
  pessoaToCreate?: PessoaToCreate;
  /** Preenchido quando o produto não existe e será criado automaticamente. */
  produtoToCreate?: ProdutoToCreate;
}

export interface ImportUpdate {
  id: string;
  /**
   * Valores crus por id técnico de coluna (apenas células preenchidas).
   * Reaplicados na confirmação como na edição em tela — inclusive nos
   * cadastros relacionados (produto, contrato, licenciamento, reexibição).
   */
  cells: Record<string, string>;
  changedFields: Array<{ field: string; before: unknown; after: unknown }>;
  current: Conexo;
}

export interface ImportIssue {
  /** Linha 1-based no xlsx (1=cabeçalho, 2=metadados, 3=1ª linha de dados). */
  rowIndex: number;
  /** Coluna 1-based no xlsx (undefined = erro de linha/ID). */
  colIndex?: number;
  fieldId?: string;
  message: string;
}

export interface ImportResult {
  toCreate: ImportCreate[];
  toUpdate: ImportUpdate[];
  issues: ImportIssue[];
  totalRows: number;
  /** Buffer do arquivo de erros (xlsx com células problemáticas em vermelho). */
  errorBuffer?: ArrayBuffer;
}

// ─────────────────────────────────────────────────────────────────────────────
// Helpers internos
// ─────────────────────────────────────────────────────────────────────────────

function cellToString(cell: ExcelJS.Cell): string {
  const v = cell.value;
  if (v === null || v === undefined) return "";
  if (typeof v === "object" && "result" in v)
    return String((v as ExcelJS.CellFormulaValue).result ?? "");
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object" && "richText" in v)
    return (v as ExcelJS.CellRichTextValue).richText.map((r) => r.text).join("");
  if (typeof v === "object" && "text" in v)
    return String((v as unknown as { text: string }).text ?? "");
  return String(v);
}

/** Extrai campos editáveis da linha e retorna Partial<Conexo>. */
function parseEditableFields(
  row: string[],
  fieldIds: string[],
  rowIndex: number,
  deps: ImportDeps,
  issues: ImportIssue[],
  createdLookups: Record<string, Map<string, LookupItem>>,
): Partial<Conexo> {
  const result: Partial<Conexo> = {};

  fieldIds.forEach((fieldId, colIdx) => {
    const value = (row[colIdx] ?? "").trim();

    const direct = DIRECT_FIELDS[fieldId];
    if (direct) {
      if (!value) return;
      if (direct.type === "number") {
        const n = parseNumberBR(value);
        if (Number.isNaN(n)) {
          issues.push({
            rowIndex,
            colIndex: colIdx + 1,
            fieldId,
            message: `Valor não numérico: "${value}".`,
          });
          return;
        }
        (result as Record<string, unknown>)[direct.conexoKey] = n;
      } else if (direct.type === "date") {
        const iso = parseDateISO(value);
        if (!iso) {
          issues.push({
            rowIndex,
            colIndex: colIdx + 1,
            fieldId,
            message: `Data inválida: "${value}".`,
          });
          return;
        }
        (result as Record<string, unknown>)[direct.conexoKey] = iso;
      } else {
        (result as Record<string, unknown>)[direct.conexoKey] = value;
      }
      return;
    }

    const lookup = LOOKUP_FIELDS[fieldId];
    if (lookup) {
      if (!value) return;
      const list = deps[lookup.storeKey] as LookupItem[];
      const nameLower = value.toLowerCase();
      const match = list.find((l) => l.nome.toLowerCase() === nameLower);
      if (match) {
        (result as Record<string, unknown>)[lookup.conexoKey] = match.id;
        return;
      }
      // Não encontrado: verifica cache do lote ou cria novo registro
      const cache =
        createdLookups[lookup.storeKey] ?? (createdLookups[lookup.storeKey] = new Map());
      const cached = cache.get(nameLower);
      if (cached) {
        (result as Record<string, unknown>)[lookup.conexoKey] = cached.id;
        return;
      }
      const novo = deps.createLookup[lookup.storeKey](value);
      cache.set(nameLower, novo);
      (result as Record<string, unknown>)[lookup.conexoKey] = novo.id;
    }
  });

  return result;
}

// ─────────────────────────────────────────────────────────────────────────────
// Geração do arquivo de erros
// ─────────────────────────────────────────────────────────────────────────────

async function generateErrorXLSX(
  allRows: string[][],
  issues: ImportIssue[],
  idColIdx: number,
): Promise<ArrayBuffer> {
  // mapa: "rowIndex,colIndex" → mensagens de erro
  const errorMap = new Map<string, string[]>();
  for (const issue of issues) {
    const col = issue.colIndex ?? idColIdx + 1; // fallback: coluna ID
    const key = `${issue.rowIndex},${col}`;
    const msgs = errorMap.get(key) ?? [];
    msgs.push(issue.message);
    errorMap.set(key, msgs);
  }

  const errWb = new ExcelJS.Workbook();
  const errWs = errWb.addWorksheet("Conexos");

  for (const row of allRows) {
    errWs.addRow(row);
  }

  // Estilo cabeçalho (linha 1)
  {
    const hRow = errWs.getRow(1);
    const colCount = allRows[0]?.length ?? 1;
    for (let i = 1; i <= colCount; i++) {
      const cell = hRow.getCell(i);
      cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F4E79" } };
      cell.alignment = { vertical: "middle", horizontal: "center" };
    }
    hRow.height = 20;
  }

  // Oculta linha 2 (metadados técnicos)
  if (allRows.length > 1) errWs.getRow(2).hidden = true;

  errWs.views = [{ state: "frozen", ySplit: 1 }];

  // Destaca células com erro em vermelho e adiciona comentário
  for (const [key, messages] of errorMap) {
    const [r, c] = key.split(",").map(Number);
    const cell = errWs.getRow(r).getCell(c);
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFF4444" } };
    cell.font = { color: { argb: "FFFFFFFF" }, bold: true };
    cell.note = messages.join("\n");
  }

  // Auto-largura básica
  const headers = allRows[0] ?? [];
  errWs.columns.forEach((col, i) => {
    col.width = Math.min(Math.max((headers[i]?.length ?? 0) + 4, 12), 50);
  });

  return (await errWb.xlsx.writeBuffer()) as unknown as ArrayBuffer;
}

// ─────────────────────────────────────────────────────────────────────────────
// Função principal
// ─────────────────────────────────────────────────────────────────────────────

export async function parseAndImportXLSX(
  buffer: ArrayBuffer,
  deps: ImportDeps,
): Promise<ImportResult> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.worksheets[0];
  if (!ws) {
    return {
      toCreate: [],
      toUpdate: [],
      totalRows: 0,
      issues: [{ rowIndex: 0, message: "Planilha não encontrada no arquivo." }],
    };
  }

  // Lê todas as linhas (incluindo ocultas)
  const allRows: string[][] = [];
  ws.eachRow({ includeEmpty: true }, (row) => {
    const cells: string[] = [];
    row.eachCell({ includeEmpty: true }, (cell) => cells.push(cellToString(cell)));
    allRows.push(cells);
  });

  if (allRows.length < 3) {
    return {
      toCreate: [],
      toUpdate: [],
      totalRows: 0,
      issues: [{ rowIndex: 0, message: "Arquivo sem dados ou fora do formato esperado." }],
    };
  }

  // Linha 1 (allRows[0]) = rótulos  |  Linha 2 (allRows[1]) = IDs técnicos
  const fieldIds = allRows[1];

  // Verifica se o arquivo foi gerado pelo exportador (tem linha de metadados)
  const knownFields = new Set([
    "id",
    "produto",
    "participante",
    "origemLabel",
    ...Object.keys(DIRECT_FIELDS),
    ...Object.keys(LOOKUP_FIELDS),
  ]);
  const hasMetadata = fieldIds.some((f) => f && knownFields.has(f));
  if (!hasMetadata) {
    return {
      toCreate: [],
      toUpdate: [],
      totalRows: 0,
      issues: [
        {
          rowIndex: 0,
          message: 'Arquivo incompatível. Use "Exportar XLS" para gerar o arquivo de importação.',
        },
      ],
    };
  }

  const idColIdx = fieldIds.findIndex((f) => f === "id");
  if (idColIdx === -1) {
    return {
      toCreate: [],
      toUpdate: [],
      totalRows: 0,
      issues: [
        { rowIndex: 0, message: 'Coluna "id" não encontrada. O arquivo deve conter a coluna ID.' },
      ],
    };
  }

  const produtoColIdx = fieldIds.findIndex((f) => f === "produto");
  const participanteColIdx = fieldIds.findIndex((f) => f === "participante");
  // A coluna "Origem" é a `origemDespesa` (cadastro Origem da despesa); aceita
  // também o id legado `origemLabel` para compatibilidade com arquivos antigos.
  const origemColIdx = fieldIds.findIndex((f) => f === "origemDespesa" || f === "origemLabel");

  // Colunas do produto — usadas para criar o produto quando ele não existir.
  const tipoObraColIdx = fieldIds.findIndex((f) => f === "tipoObra");
  const numeroCapitulosColIdx = fieldIds.findIndex((f) => f === "numeroCapitulos");
  const dataInicioGravacaoColIdx = fieldIds.findIndex((f) => f === "dataInicioGravacao");
  const dataFimGravacaoColIdx = fieldIds.findIndex((f) => f === "dataFimGravacao");
  const dataInicioExibicaoColIdx = fieldIds.findIndex((f) => f === "dataInicioExibicao");
  const dataFimExibicaoColIdx = fieldIds.findIndex((f) => f === "dataFimExibicao");
  const totalPagoElencoColIdx = fieldIds.findIndex((f) => f === "totalPagoElenco");
  const cnpjCpfColIdx = fieldIds.findIndex((f) => f === "cnpjCpf");

  const dataRows = allRows.slice(2);
  const issues: ImportIssue[] = [];
  const toCreate: ImportCreate[] = [];
  const toUpdate: ImportUpdate[] = [];
  let totalRows = 0;
  // Rastreia participantes novos neste lote para não duplicar
  const pessoasNovasBatch = new Map<string, PessoaToCreate>();
  // Rastreia produtos novos neste lote para não duplicar
  const produtosNovosBatch = new Map<string, ProdutoToCreate>();
  // Cache de lookups criados neste lote (storeKey → nome_lower → item)
  const createdLookups: Record<string, Map<string, LookupItem>> = {};

  // Índices por chave — evitam .find() linear por linha sobre as listas inteiras
  // (produtos/pessoas/conexos), o que era O(linhas × registros) na importação.
  const produtoByTitulo = new Map<string, (typeof deps.produtos)[number]>();
  for (const p of deps.produtos) {
    const k = p.titulo.toLowerCase();
    if (!produtoByTitulo.has(k)) produtoByTitulo.set(k, p);
  }
  const pessoaByNome = new Map<string, (typeof deps.pessoas)[number]>();
  for (const p of deps.pessoas) {
    const k = p.nome.toLowerCase();
    if (!pessoaByNome.has(k)) pessoaByNome.set(k, p);
  }
  const conexoById = new Map(deps.conexos.map((c) => [c.id, c] as const));

  for (let i = 0; i < dataRows.length; i++) {
    const row = dataRows[i];
    const rowIndex = i + 3; // 1-based xlsx

    if (row.every((c) => !c.trim())) continue; // linha totalmente vazia
    totalRows++;

    const id = (row[idColIdx] ?? "").trim();

    if (!id) {
      // ── INCLUSÃO ──────────────────────────────────────────────────────────
      let hasError = false;

      const produtoName = produtoColIdx >= 0 ? (row[produtoColIdx] ?? "").trim() : "";
      const participanteName =
        participanteColIdx >= 0 ? (row[participanteColIdx] ?? "").trim() : "";
      const origemLabel = origemColIdx >= 0 ? (row[origemColIdx] ?? "").trim() : "";

      if (!produtoName) {
        issues.push({
          rowIndex,
          colIndex: produtoColIdx >= 0 ? produtoColIdx + 1 : undefined,
          fieldId: "produto",
          message: "Campo obrigatório: Produto.",
        });
        hasError = true;
      }
      if (!participanteName) {
        issues.push({
          rowIndex,
          colIndex: participanteColIdx >= 0 ? participanteColIdx + 1 : undefined,
          fieldId: "participante",
          message: "Campo obrigatório: Participante.",
        });
        hasError = true;
      }
      if (!origemLabel) {
        issues.push({
          rowIndex,
          colIndex: origemColIdx >= 0 ? origemColIdx + 1 : undefined,
          fieldId: "origemLabel",
          message: "Campo obrigatório: Origem.",
        });
        hasError = true;
      }

      if (!hasError) {
        const produto = produtoByTitulo.get(produtoName.toLowerCase());

        // Produto inexistente → será criado na confirmação (exige Tipo de obra).
        let produtoToCreate: ProdutoToCreate | undefined;
        if (!produto) {
          const produtoLower = produtoName.toLowerCase();
          const tipoObraNome = tipoObraColIdx >= 0 ? (row[tipoObraColIdx] ?? "").trim() : "";
          if (produtosNovosBatch.has(produtoLower)) {
            produtoToCreate = produtosNovosBatch.get(produtoLower);
          } else if (!tipoObraNome) {
            issues.push({
              rowIndex,
              colIndex:
                tipoObraColIdx >= 0
                  ? tipoObraColIdx + 1
                  : produtoColIdx >= 0
                    ? produtoColIdx + 1
                    : undefined,
              fieldId: "tipoObra",
              message: `Para criar o produto "${produtoName}" é obrigatório informar o Tipo de obra.`,
            });
            hasError = true;
          } else {
            const numCapStr =
              numeroCapitulosColIdx >= 0 ? (row[numeroCapitulosColIdx] ?? "").trim() : "";
            const totStr =
              totalPagoElencoColIdx >= 0 ? (row[totalPagoElencoColIdx] ?? "").trim() : "";
            const numCap = numCapStr ? parseNumberBR(numCapStr) : NaN;
            const tot = totStr ? parseNumberBR(totStr) : NaN;
            const dataCol = (idx: number) =>
              idx >= 0 ? (parseDateISO((row[idx] ?? "").trim()) ?? "") : "";
            produtoToCreate = {
              titulo: produtoName,
              tipoObraNome,
              numeroCapitulos: Number.isFinite(numCap) ? Math.round(numCap) : 0,
              dataInicioGravacao: dataCol(dataInicioGravacaoColIdx),
              dataFimGravacao: dataCol(dataFimGravacaoColIdx),
              dataInicioExibicao: dataCol(dataInicioExibicaoColIdx),
              dataFimExibicao: dataCol(dataFimExibicaoColIdx),
              totalPagoElenco: Number.isFinite(tot) ? tot : undefined,
            };
            produtosNovosBatch.set(produtoLower, produtoToCreate);
          }
        }

        const pessoa = pessoaByNome.get(participanteName.toLowerCase());

        let pessoaId = "";
        let pessoaToCreate: PessoaToCreate | undefined;
        if (!pessoa) {
          const nameLower = participanteName.toLowerCase();
          if (pessoasNovasBatch.has(nameLower)) {
            pessoaToCreate = pessoasNovasBatch.get(nameLower);
          } else {
            const cnpjCpfDigits =
              cnpjCpfColIdx >= 0 ? (row[cnpjCpfColIdx] ?? "").trim().replace(/\D/g, "") : "";
            let tipoCadastro: PessoaToCreate["tipoCadastro"] = "PF_BRASILEIRA";
            let cpf: string | undefined;
            let cnpj: string | undefined;
            if (cnpjCpfDigits.length === 14) {
              tipoCadastro = "PJ_BRASILEIRA";
              cnpj = cnpjCpfDigits;
            } else if (cnpjCpfDigits.length === 11) {
              cpf = cnpjCpfDigits;
            }
            pessoaToCreate = { nome: participanteName, tipoCadastro, cpf, cnpj };
            pessoasNovasBatch.set(nameLower, pessoaToCreate);
          }
        } else {
          pessoaId = pessoa.id;
        }

        const origem = LABEL_TO_ORIGEM[origemLabel];
        if (!origem) {
          issues.push({
            rowIndex,
            colIndex: origemColIdx >= 0 ? origemColIdx + 1 : undefined,
            fieldId: "origemLabel",
            message: `Origem "${origemLabel}" inválida. Use: Venda, Reexibição ou Importação.`,
          });
          hasError = true;
        }

        if (!hasError && (produto || produtoToCreate) && origem) {
          const fields = parseEditableFields(row, fieldIds, rowIndex, deps, issues, createdLookups);
          const cells: Record<string, string> = {};
          fieldIds.forEach((fid, colIdx) => {
            if (!fid || fid === "id") return;
            const v = (row[colIdx] ?? "").trim();
            if (v) cells[fid] = v;
          });
          toCreate.push({
            produtoId: produto?.id ?? "",
            pessoaId,
            origem,
            fields,
            cells,
            produto: produtoName,
            participante: participanteName,
            origemLabel,
            pessoaToCreate,
            produtoToCreate,
          });
        }
      }
    } else {
      // ── ATUALIZAÇÃO ───────────────────────────────────────────────────────
      const existing = conexoById.get(id);
      if (!existing) {
        issues.push({
          rowIndex,
          colIndex: idColIdx + 1,
          fieldId: "id",
          message: `ID "${id}" não encontrado.`,
        });
        continue;
      }

      // Captura o valor cru de todas as colunas preenchidas (exceto o ID).
      // A aplicação (na confirmação) decide para qual cadastro cada coluna vai,
      // replicando a edição em tela.
      const cells: Record<string, string> = {};
      fieldIds.forEach((fid, colIdx) => {
        if (!fid || fid === "id") return;
        const value = (row[colIdx] ?? "").trim();
        if (value) cells[fid] = value;
      });
      const changedFields = Object.keys(cells).map((f) => ({
        field: f,
        before: undefined,
        after: cells[f],
      }));

      if (Object.keys(cells).length > 0) {
        toUpdate.push({ id, cells, changedFields, current: existing });
      }
    }
  }

  let errorBuffer: ArrayBuffer | undefined;
  if (issues.length > 0) {
    errorBuffer = await generateErrorXLSX(allRows, issues, idColIdx);
  }

  return { toCreate, toUpdate, issues, totalRows, errorBuffer };
}
