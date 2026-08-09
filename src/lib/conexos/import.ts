import type { Conexo, OrigemConexo } from "./types";

/**
 * Layout (colunas) do template de importação histórica de Conexos.
 * O layout aceita campos mínimos + todos os campos financeiros e operacionais.
 * O cabeçalho do CSV deve usar EXATAMENTE os nomes em `header`.
 */
export interface ImportColumn {
  key: keyof ImportRow;
  header: string;
  required?: boolean;
  type: "string" | "number" | "date" | "origem";
  hint?: string;
}

export interface ImportRow {
  // Identificação
  produto?: string;
  participante?: string;
  funcao?: string;
  papel?: string;
  origem?: string; // VENDA | REEXIBICAO
  numeroContrato?: string;
  numeroContratoSUse?: string;
  // Operacional
  descritivoOrcamento?: string;
  origemDespesa?: string;
  tipoSolicitacao?: string;
  situacao?: string;
  empresaContratada?: string;
  cnpjCpf?: string;
  numeroAP?: string;
  dataSolicitacao?: string;
  dataBaseAtualizacao?: string;
  observacoes?: string;
  formaParticipacao?: string;
  indiceReajuste?: string;
  // Financeiro
  totalPagoAplicacao?: string;
  totalPagoAplicacaoElenco?: string;
  baseCalculo?: string;
  mediaCriacaoDirecao?: string;
  percSobreVenda?: string;
  percSobreReexibicao?: string;
  percSobreReexibicaoParcial?: string;
  percCalculado?: string;
  mediaUltimas12?: string;
  valorRetribuicaoMensal?: string;
  totalPagarReexibicao?: string;
  totalPagarVenda?: string;
  valorPagarReexibicaoDirCriacao?: string;
  valorPagarReexibicaoElenco?: string;
  valorPagarVendaDirCriacao?: string;
  valorPagarVendaElenco?: string;
  valorPago?: string;
  valorAtualizadoReexibicao?: string;
  valorAtualizadoReexibicaoMesCorrente?: string;
  valorAtualizadoVenda?: string;
  valorVariacaoReexibicao?: string;
  valorVariacaoVenda?: string;
  variacao?: string;
  dcBruto?: string;
  dcAbertoAte?: string;
  dcPagos?: string;
}

export const IMPORT_COLUMNS: ImportColumn[] = [
  { key: "produto", header: "Produto", type: "string", required: true, hint: "Título do produto" },
  { key: "participante", header: "Participante", type: "string", required: true },
  { key: "funcao", header: "Função", type: "string" },
  { key: "papel", header: "Papel", type: "string" },
  {
    key: "origem",
    header: "Origem",
    type: "origem",
    required: true,
    hint: "VENDA | REEXIBICAO (obrigatório)",
  },
  { key: "numeroContrato", header: "Número do contrato", type: "string" },
  { key: "numeroContratoSUse", header: "Número do contrato (sUse)", type: "string" },
  { key: "descritivoOrcamento", header: "Descritivo orçamento", type: "string" },
  { key: "origemDespesa", header: "Origem da despesa", type: "string" },
  { key: "tipoSolicitacao", header: "Tipo de solicitação", type: "string" },
  { key: "situacao", header: "Situação", type: "string" },
  { key: "empresaContratada", header: "Empresa contratada", type: "string" },
  { key: "cnpjCpf", header: "CNPJ/CPF", type: "string" },
  { key: "numeroAP", header: "Número AP", type: "string" },
  { key: "dataSolicitacao", header: "Data de solicitação", type: "date" },
  { key: "dataBaseAtualizacao", header: "Data base atualização", type: "date" },
  { key: "observacoes", header: "Observações", type: "string" },
  { key: "formaParticipacao", header: "Forma de participação", type: "string" },
  { key: "indiceReajuste", header: "Índice de reajuste", type: "string" },
  { key: "totalPagoAplicacao", header: "Total pago aplicação", type: "number" },
  { key: "totalPagoAplicacaoElenco", header: "Total pago aplicação elenco", type: "number" },
  { key: "baseCalculo", header: "Base de cálculo", type: "number" },
  { key: "mediaCriacaoDirecao", header: "Média criação/direção", type: "number" },
  { key: "percSobreVenda", header: "% sobre venda", type: "number" },
  { key: "percSobreReexibicao", header: "% sobre reexibição", type: "number" },
  { key: "percSobreReexibicaoParcial", header: "% sobre reexibição parcial", type: "number" },
  { key: "percCalculado", header: "% calculado", type: "number" },
  { key: "mediaUltimas12", header: "Média últimas 12", type: "number" },
  { key: "valorRetribuicaoMensal", header: "Valor retribuição mensal", type: "number" },
  { key: "totalPagarReexibicao", header: "Total a pagar reexibição", type: "number" },
  { key: "totalPagarVenda", header: "Total a pagar venda", type: "number" },
  {
    key: "valorPagarReexibicaoDirCriacao",
    header: "Valor a pagar reexibição (Dir/Criação)",
    type: "number",
  },
  {
    key: "valorPagarReexibicaoElenco",
    header: "Valor a pagar reexibição (Elenco)",
    type: "number",
  },
  { key: "valorPagarVendaDirCriacao", header: "Valor a pagar venda (Dir/Criação)", type: "number" },
  { key: "valorPagarVendaElenco", header: "Valor a pagar venda (Elenco)", type: "number" },
  { key: "valorPago", header: "Valor pago", type: "number" },
  { key: "valorAtualizadoReexibicao", header: "Valor atualizado reexibição", type: "number" },
  {
    key: "valorAtualizadoReexibicaoMesCorrente",
    header: "Valor atualizado reexibição (mês corrente)",
    type: "number",
  },
  { key: "valorAtualizadoVenda", header: "Valor atualizado venda", type: "number" },
  { key: "valorVariacaoReexibicao", header: "Variação reexibição", type: "number" },
  { key: "valorVariacaoVenda", header: "Variação venda", type: "number" },
  { key: "variacao", header: "Variação", type: "number" },
  { key: "dcBruto", header: "DC bruto", type: "number" },
  { key: "dcAbertoAte", header: "DC aberto até", type: "date" },
  { key: "dcPagos", header: "DC pagos", type: "number" },
];

/** Gera CSV de template (cabeçalho + 1 linha exemplo). */
export function generateTemplateCSV(): string {
  const header = IMPORT_COLUMNS.map((c) => c.header).join(";");
  const example = IMPORT_COLUMNS.map((c) => {
    if (c.key === "produto") return "A História de Ester";
    if (c.key === "participante") return "Maria Silva";
    if (c.key === "funcao") return "Elenco artístico";
    if (c.key === "origem") return "REEXIBICAO";
    if (c.key === "dataSolicitacao") return "2023-11-14";
    if (c.key === "valorPago") return "1250.50";
    return "";
  }).join(";");
  return [header, example].join("\n");
}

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

export interface ParsedFile {
  headers: string[];
  rows: ImportRow[];
  unknownHeaders: string[];
}

export function parseImportFile(text: string): ParsedFile {
  const matrix = parseCSV(text);
  if (matrix.length === 0) return { headers: [], rows: [], unknownHeaders: [] };
  const headers = matrix[0].map((h) => h.trim());
  const headerToKey = new Map<string, keyof ImportRow>();
  for (const col of IMPORT_COLUMNS) headerToKey.set(col.header.toLowerCase(), col.key);
  const unknownHeaders = headers.filter((h) => !headerToKey.has(h.toLowerCase()));
  const rows: ImportRow[] = [];
  for (let r = 1; r < matrix.length; r++) {
    const row: ImportRow = {};
    matrix[r].forEach((value, idx) => {
      const key = headerToKey.get((headers[idx] ?? "").toLowerCase());
      if (key) (row as Record<string, string>)[key] = value.trim();
    });
    rows.push(row);
  }
  return { headers, rows, unknownHeaders };
}

export interface ValidationIssue {
  rowIndex: number; // 1-based (linha do CSV após cabeçalho)
  field?: keyof ImportRow;
  severity: "error" | "warning";
  message: string;
}

export interface ValidationResult {
  rows: ImportRow[];
  issues: ValidationIssue[];
  validCount: number;
  errorCount: number;
  warningCount: number;
}

const ORIGEM_VALIDAS = new Set<OrigemConexo>(["VENDA", "REEXIBICAO"]);

export function validateRows(rows: ImportRow[]): ValidationResult {
  const issues: ValidationIssue[] = [];
  let validCount = 0;
  rows.forEach((row, idx) => {
    const rowIndex = idx + 1;
    let rowHasError = false;
    // Mínimos: produto + participante (regras flexíveis para legado)
    if (!row.produto) {
      issues.push({
        rowIndex,
        field: "produto",
        severity: "error",
        message: "Produto é obrigatório.",
      });
      rowHasError = true;
    }
    if (!row.participante) {
      issues.push({
        rowIndex,
        field: "participante",
        severity: "error",
        message: "Participante é obrigatório.",
      });
      rowHasError = true;
    }
    // Origem é obrigatória e só tem dois valores. Não há mais palpite padrão:
    // gravar no lado errado altera o cálculo de venda do conexo.
    if (!row.origem) {
      issues.push({
        rowIndex,
        field: "origem",
        severity: "error",
        message: "Origem é obrigatória (VENDA ou REEXIBICAO).",
      });
      rowHasError = true;
    } else if (!ORIGEM_VALIDAS.has(row.origem.toUpperCase() as OrigemConexo)) {
      issues.push({
        rowIndex,
        field: "origem",
        severity: "error",
        message: `Origem desconhecida "${row.origem}". Use VENDA ou REEXIBICAO.`,
      });
      rowHasError = true;
    }
    // valida números
    for (const col of IMPORT_COLUMNS) {
      if (col.type !== "number") continue;
      const v = (row as Record<string, string>)[col.key];
      if (v && Number.isNaN(parseNumberBR(v))) {
        issues.push({
          rowIndex,
          field: col.key,
          severity: "warning",
          message: `Valor não numérico em "${col.header}": "${v}". Será ignorado.`,
        });
      }
    }
    // valida datas
    for (const col of IMPORT_COLUMNS) {
      if (col.type !== "date") continue;
      const v = (row as Record<string, string>)[col.key];
      if (v && !parseDateISO(v)) {
        issues.push({
          rowIndex,
          field: col.key,
          severity: "warning",
          message: `Data inválida em "${col.header}": "${v}". Será ignorada.`,
        });
      }
    }
    if (!rowHasError) validCount++;
  });
  return {
    rows,
    issues,
    validCount,
    errorCount: issues.filter((i) => i.severity === "error").length,
    warningCount: issues.filter((i) => i.severity === "warning").length,
  };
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

/**
 * Converte ImportRow JÁ VALIDADA em Conexo.
 *
 * Exige origem válida e lança se não houver: `validateRows` recusa a linha antes
 * de chegar aqui, então cair neste erro significa que alguém pulou a validação.
 * Assumir um padrão seria pior — colocaria o conexo num lado que ninguém pediu.
 */
export function toConexo(row: ImportRow): Omit<Conexo, "id" | "criadoEm"> {
  const num = (v?: string) => {
    if (!v) return undefined;
    const n = parseNumberBR(v);
    return Number.isNaN(n) ? undefined : n;
  };
  const date = (v?: string) => (v ? (parseDateISO(v) ?? undefined) : undefined);
  const bruta = (row.origem ?? "").toUpperCase() as OrigemConexo;
  if (!ORIGEM_VALIDAS.has(bruta)) {
    throw new Error(
      `Linha sem origem válida ("${row.origem ?? ""}"). Use VENDA ou REEXIBICAO — ` +
        "a origem decide de qual lado do produto o conexo lê e não tem padrão.",
    );
  }
  const origem: OrigemConexo = bruta;
  return {
    produtoId: "",
    contratoId: "",
    elencoItemId: "",
    pessoaId: "",
    funcaoId: "",
    papel: row.papel ?? "",
    origem,
    formaParticipacao: row.formaParticipacao || [row.funcao, row.papel].filter(Boolean).join(" / "),
    cnpjCpf: row.cnpjCpf,
    numeroAP: row.numeroAP,
    dataSolicitacao: date(row.dataSolicitacao),
    dataBaseAtualizacao: date(row.dataBaseAtualizacao),
    observacoes: row.observacoes,
    baseCalculo: num(row.baseCalculo),
    mediaCriacaoDirecao: num(row.mediaCriacaoDirecao),
    percSobreVenda: num(row.percSobreVenda),
    percSobreReexibicao: num(row.percSobreReexibicao),
    percSobreReexibicaoParcial: num(row.percSobreReexibicaoParcial),
    percCalculado: num(row.percCalculado),
    mediaUltimas12: num(row.mediaUltimas12),
    valorRetribuicaoMensal: num(row.valorRetribuicaoMensal),
    totalPagoAplicacao: num(row.totalPagoAplicacao),
    totalPagoAplicacaoElenco: num(row.totalPagoAplicacaoElenco),
    totalPagarReexibicao: num(row.totalPagarReexibicao),
    totalPagarVenda: num(row.totalPagarVenda),
    valorPagarReexibicaoDirCriacao: num(row.valorPagarReexibicaoDirCriacao),
    valorPagarReexibicaoElenco: num(row.valorPagarReexibicaoElenco),
    valorPagarVendaDirCriacao: num(row.valorPagarVendaDirCriacao),
    valorPagarVendaElenco: num(row.valorPagarVendaElenco),
    valorPago: num(row.valorPago),
    valorAtualizadoReexibicao: num(row.valorAtualizadoReexibicao),
    valorAtualizadoReexibicaoMesCorrente: num(row.valorAtualizadoReexibicaoMesCorrente),
    valorAtualizadoVenda: num(row.valorAtualizadoVenda),
    valorVariacaoReexibicao: num(row.valorVariacaoReexibicao),
    valorVariacaoVenda: num(row.valorVariacaoVenda),
    variacao: num(row.variacao),
    dcBruto: num(row.dcBruto),
    dcAbertoAte: date(row.dcAbertoAte),
    dcPagos: num(row.dcPagos),
    // Campos não resolvidos (texto livre da planilha legada) são registrados
    // em observações para rastreabilidade.
    ...buildLegadoObservacoes(row),
  };
}

function buildLegadoObservacoes(row: ImportRow): Partial<Conexo> {
  const extras: string[] = [];
  if (row.numeroContrato) extras.push(`Contrato: ${row.numeroContrato}`);
  if (row.numeroContratoSUse) extras.push(`Contrato sUse: ${row.numeroContratoSUse}`);
  if (row.descritivoOrcamento) extras.push(`Orçamento: ${row.descritivoOrcamento}`);
  if (row.origemDespesa) extras.push(`Origem despesa: ${row.origemDespesa}`);
  if (row.tipoSolicitacao) extras.push(`Tipo solicitação: ${row.tipoSolicitacao}`);
  if (row.situacao) extras.push(`Situação: ${row.situacao}`);
  if (row.empresaContratada) extras.push(`Empresa contratada: ${row.empresaContratada}`);
  if (row.indiceReajuste) extras.push(`Índice: ${row.indiceReajuste}`);
  if (row.funcao) extras.push(`Função: ${row.funcao}`);
  if (row.produto) extras.push(`Produto: ${row.produto}`);
  if (row.participante) extras.push(`Participante: ${row.participante}`);
  const base = row.observacoes ?? "";
  const tag = "[LEGADO]";
  const merged = [base, tag, ...extras].filter(Boolean).join(" | ");
  return { observacoes: merged };
}
