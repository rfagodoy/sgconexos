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
import type { TipoCadastro } from "@/lib/pessoas/types";
import {
  decimalDaPlanilha,
  fracaoDePercentual,
  numeroDaPlanilhaParaTexto,
  parseDateISO,
  parseNumberBR,
} from "./import";

// ─────────────────────────────────────────────────────────────────────────────
// Mapeamento de ID técnico de coluna → campo Conexo + tipo de dado
// ─────────────────────────────────────────────────────────────────────────────

interface DirectFieldMeta {
  conexoKey: keyof Conexo;
  type: "string" | "number" | "date";
  /**
   * A planilha traz o PERCENTUAL (2,32 = 2,32%) e o banco guarda a fração
   * (0,0232): divide por 100 ao ler. Só a Variação (1.1.12).
   */
  percentual?: true;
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
  totalMediaAplicacaoPeriodo: { conexoKey: "totalMediaAplicacaoPeriodo", type: "number" },
  aplicacaoInicio: { conexoKey: "aplicacaoInicio", type: "date" },
  aplicacaoTermino: { conexoKey: "aplicacaoTermino", type: "date" },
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
  // PERCENTUAL na planilha desde a 1.1.12 (2,32 = 2,32%); até a 1.1.11 era a
  // fração (0,0232). O banco continua guardando a fração.
  variacao: { conexoKey: "variacao", type: "number", percentual: true },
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
};

/**
 * Deriva a origem base (VENDA/REEXIBICAO) do rótulo da coluna "Origem". Essa
 * coluna é o cadastro "Origem da despesa", que tem variações (ex.: "Reexibição
 * Parcial - Obra", "Reexibição Parcial - Cláusula"). Casa primeiro pelo rótulo
 * exato e depois por termo — mesma regra do display (columns-sql.ts /
 * resolveOrigemDespesa em derive.ts). O próprio origemDespesaId continua sendo
 * resolvido/criado via LOOKUP_FIELDS.
 *
 * Devolve `undefined` quando o rótulo não permite decidir. NÃO existe mais um
 * palpite padrão: antes o indeciso virava "IMPORTACAO", uma origem que não
 * pertencia a lado nenhum e da qual as colunas unificadas não têm como se
 * resolver. Quem chama transforma o `undefined` em PENDÊNCIA — errar o lado em
 * silêncio muda o cálculo de venda do conexo.
 */
function resolveOrigemBase(label: string): OrigemConexo | undefined {
  const exact = LABEL_TO_ORIGEM[label];
  if (exact) return exact;
  // Os termos "venda"/"reexib" já são substrings ASCII dos rótulos (mesmo
  // acentuados), então basta comparar em minúsculas.
  const norm = label.toLowerCase();
  if (norm.includes("venda")) return "VENDA";
  if (norm.includes("reexib")) return "REEXIBICAO";
  return undefined;
}

// ─────────────────────────────────────────────────────────────────────────────
// Tipos públicos
// ─────────────────────────────────────────────────────────────────────────────

export interface ImportDeps {
  conexos: Conexo[];
  produtos: Array<{ id: string; titulo: string }>;
  pessoas: Array<{
    id: string;
    nome: string;
    tipoCadastro?: TipoCadastro;
    cnpj?: string;
    cpf?: string;
    numeroIdentificacao?: string;
  }>;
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

/** Campos do cadastro de pessoa lidos da planilha (por papel). */
export interface PessoaImport {
  nome: string;
  tipoCadastro?: TipoCadastro;
  cnpj?: string;
  cpf?: string;
  numeroIdentificacao?: string;
  codigoSap?: string;
  email?: string;
  dataNascimento?: string;
  participanteFalecido?: string;
  telefonesCelular?: string[];
  telefonesFixo?: string[];
}

/** Resolução de uma pessoa: casou com existente (matchedId) ou é nova. */
export interface PessoaResolution {
  data: PessoaImport;
  matchedId?: string;
  dedupKey: string;
}

const onlyDigits = (s: string) => s.replace(/\D/g, "");

/**
 * Documento (CPF/CNPJ) que identifica alguém — ou `undefined`.
 *
 * A planilha do cliente usa "0" para dizer "sem documento". Gravado como está,
 * o "0" virava CPF da pessoa, e as linhas seguintes da MESMA pessoa, que traziam
 * o CPF verdadeiro, não o substituíam. Pior: na chave de deduplicação, todos os
 * "0" de mesmo tipo seriam a mesma pessoa. Só zeros (ou nenhum dígito) = vazio.
 */
export const documentoValido = (s: string | undefined): string | undefined =>
  s && /[1-9]/.test(onlyDigits(s)) ? s : undefined;

/** E-mail sem o "mailto:" que a célula com hiperlink do Excel traz no texto. */
const emailLimpo = (s: string) => s.replace(/mailto:/gi, "").trim();

function normLabel(s: string): string {
  return Array.from(s.normalize("NFD"))
    .filter((ch) => {
      const code = ch.codePointAt(0) ?? 0;
      return code < 0x0300 || code > 0x036f; // remove diacriticos combinantes
    })
    .join("")
    .toLowerCase()
    .trim();
}

const TIPO_CADASTRO_BY_LABEL: Record<string, TipoCadastro> = {
  "pf brasileira": "PF_BRASILEIRA",
  "pessoa fisica brasileira": "PF_BRASILEIRA",
  pf_brasileira: "PF_BRASILEIRA",
  "pj brasileira": "PJ_BRASILEIRA",
  "pessoa juridica brasileira": "PJ_BRASILEIRA",
  pj_brasileira: "PJ_BRASILEIRA",
  "pf estrangeira": "PF_ESTRANGEIRA",
  "pessoa fisica estrangeira": "PF_ESTRANGEIRA",
  pf_estrangeira: "PF_ESTRANGEIRA",
  "pj estrangeira": "PJ_ESTRANGEIRA",
  "pessoa juridica estrangeira": "PJ_ESTRANGEIRA",
  pj_estrangeira: "PJ_ESTRANGEIRA",
};

function parseTipoCadastro(s: string): TipoCadastro | undefined {
  if (!s.trim()) return undefined;
  return TIPO_CADASTRO_BY_LABEL[normLabel(s)];
}

function splitTelefones(s: string): string[] {
  return s
    .split(/[;,\n]/)
    .map((t) => t.trim())
    .filter(Boolean);
}

/** Chave de deduplicação por documento conforme o tipo (CNPJ/CPF só dígitos;
 *  Nº de identificação por texto). Sem tipo → fallback por nome. */
function importDedupKey(p: PessoaImport): string {
  // Sem documento válido a chave é o NOME: "PF_BRASILEIRA:" vazio juntaria
  // todas as pessoas físicas sem CPF numa só.
  const cnpj = documentoValido(p.cnpj);
  const cpf = documentoValido(p.cpf);
  if (p.tipoCadastro === "PJ_BRASILEIRA" && cnpj) return `PJ_BRASILEIRA:${onlyDigits(cnpj)}`;
  if (p.tipoCadastro === "PF_BRASILEIRA" && cpf) return `PF_BRASILEIRA:${onlyDigits(cpf)}`;
  if (
    (p.tipoCadastro === "PF_ESTRANGEIRA" || p.tipoCadastro === "PJ_ESTRANGEIRA") &&
    (p.numeroIdentificacao ?? "").trim()
  )
    return `${p.tipoCadastro}:${(p.numeroIdentificacao ?? "").trim().toLowerCase()}`;
  return `nome:${p.nome.trim().toLowerCase()}`;
}

/**
 * Campos escalares do conexo a partir das CÉLULAS já lidas (id técnico →
 * valor), para a importação no servidor. Espelha a parte de `DIRECT_FIELDS` de
 * `parseEditableFields` — os campos de LOOKUP não entram aqui porque no fluxo do
 * servidor eles já foram resolvidos para id numa etapa anterior.
 *
 * Devolve também os problemas de conversão (valor não numérico, data inválida),
 * que viram pendências da importação em vez de interromper a leitura.
 */
export function camposEscalaresDeCelulas(celulas: Record<string, string>): {
  campos: Record<string, unknown>;
  problemas: Array<{ campo: string; mensagem: string }>;
} {
  const campos: Record<string, unknown> = {};
  const problemas: Array<{ campo: string; mensagem: string }> = [];

  for (const [fieldId, meta] of Object.entries(DIRECT_FIELDS)) {
    const valor = (celulas[fieldId] ?? "").trim();
    if (!valor) continue;
    if (meta.type === "number") {
      // Texto EXATO: as colunas são DECIMAL(28,10) e o bulk grava texto sem
      // perda; o `number` perderia a partir do 16º dígito.
      const d = decimalDaPlanilha(valor);
      if (d === null) {
        problemas.push({ campo: fieldId, mensagem: `Valor não numérico: "${valor}".` });
        continue;
      }
      campos[meta.conexoKey] = meta.percentual ? fracaoDePercentual(d) : d;
    } else if (meta.type === "date") {
      const iso = parseDateISO(valor);
      if (!iso) {
        problemas.push({ campo: fieldId, mensagem: `Data inválida: "${valor}".` });
        continue;
      }
      campos[meta.conexoKey] = iso;
    } else {
      campos[meta.conexoKey] = valor;
    }
  }
  return { campos, problemas };
}

/**
 * Colunas que `camposEscalaresDeCelulas` CONVERTE, com o tipo da conversão —
 * para a conferência apontar o valor ilegível antes de aplicar (1.1.7), lendo
 * a mesma tabela que a aplicação lê.
 */
export function colunasEscalaresConvertidas(): Record<string, "numero" | "data"> {
  const out: Record<string, "numero" | "data"> = {};
  for (const [fieldId, meta] of Object.entries(DIRECT_FIELDS)) {
    if (meta.type === "number") out[fieldId] = "numero";
    else if (meta.type === "date") out[fieldId] = "data";
  }
  return out;
}

/** Rótulo da coluna "Origem" → origem base do conexo. */
export function origemBaseDeRotulo(label: string): OrigemConexo | undefined {
  return resolveOrigemBase(label);
}

/**
 * Campos do cadastro de pessoa a partir das CÉLULAS já lidas, por prefixo de
 * coluna. Espelha `readPessoaImport` (que lê de um array posicional) para a
 * importação no servidor, que trabalha com o mapa de células do staging.
 */
export function dadosPessoaDeCelulas(
  celulas: Record<string, string>,
  prefixo: "participante" | "contratada",
  nome: string,
): PessoaImport {
  const get = (sufixo: string) => (celulas[`${prefixo}${sufixo}`] ?? "").trim();
  const u = (s: string) => (s ? s : undefined);
  const tel = (s: string) => (s ? splitTelefones(s) : undefined);
  const cnpj = documentoValido(u(get("Cnpj")));
  const cpf = documentoValido(u(get("Cpf")));
  const numeroIdentificacao = u(get("NumeroIdentificacao"));
  return {
    nome,
    // Sem a coluna "Tipo de cadastro", o tipo sai do DOCUMENTO que veio. Antes
    // caía num padrão fixo PJ_BRASILEIRA lá na gravação, e uma pessoa física
    // com CPF era cadastrada como pessoa jurídica — errado na tela e, pior, na
    // chave de deduplicação, que é montada por TIPO + documento: a mesma pessoa
    // voltava a ser criada na carga seguinte.
    tipoCadastro:
      parseTipoCadastro(get("TipoCadastro")) ??
      (cnpj ? "PJ_BRASILEIRA" : cpf ? "PF_BRASILEIRA" : undefined),
    cnpj,
    cpf,
    numeroIdentificacao,
    codigoSap: u(get("CodigoSap")),
    email: u(emailLimpo(get("Email"))),
    dataNascimento: u(parseDateISO(get("DataNascimento")) ?? ""),
    participanteFalecido: u(get("Falecido")),
    telefonesCelular: tel(get("TelefoneCelular")),
    telefonesFixo: tel(get("TelefoneFixo")),
  };
}

/**
 * Chave de dedup a partir das CÉLULAS já lidas (id técnico → valor), usada pelo
 * parse em streaming no servidor. Reaproveita `importDedupKey` para que a regra
 * exista num lugar só — cliente e servidor precisam casar pessoa do mesmo jeito.
 */
export function dedupKeyDeCelulas(
  celulas: Record<string, string>,
  prefixo: "participante" | "contratada",
  nome: string,
): string {
  const get = (sufixo: string) => (celulas[`${prefixo}${sufixo}`] ?? "").trim();
  return importDedupKey({
    nome,
    tipoCadastro: parseTipoCadastro(get("TipoCadastro")),
    cnpj: documentoValido(get("Cnpj")),
    cpf: documentoValido(get("Cpf")),
    numeroIdentificacao: get("NumeroIdentificacao") || undefined,
  });
}

interface PessoaExistente {
  id: string;
  nome: string;
  tipoCadastro?: TipoCadastro;
  cnpj?: string;
  cpf?: string;
  numeroIdentificacao?: string;
}

/** Todas as chaves sob as quais uma pessoa existente pode ser encontrada. */
function existingKeys(p: PessoaExistente): string[] {
  const keys = [`nome:${p.nome.trim().toLowerCase()}`];
  if (p.tipoCadastro === "PJ_BRASILEIRA" && p.cnpj)
    keys.push(`PJ_BRASILEIRA:${onlyDigits(p.cnpj)}`);
  if (p.tipoCadastro === "PF_BRASILEIRA" && p.cpf) keys.push(`PF_BRASILEIRA:${onlyDigits(p.cpf)}`);
  if (
    (p.tipoCadastro === "PF_ESTRANGEIRA" || p.tipoCadastro === "PJ_ESTRANGEIRA") &&
    p.numeroIdentificacao
  )
    keys.push(`${p.tipoCadastro}:${p.numeroIdentificacao.trim().toLowerCase()}`);
  return keys;
}

/** Lê os campos de pessoa de uma linha, para um dado prefixo de coluna. */
function readPessoaImport(
  row: string[],
  colIdx: Map<string, number>,
  nameColIdx: number,
  prefix: string,
): PessoaImport {
  const get = (suffix: string) => {
    const i = colIdx.get(`${prefix}${suffix}`);
    return i != null ? (row[i] ?? "").trim() : "";
  };
  const u = (s: string) => (s ? s : undefined);
  const tel = (s: string) => (s ? splitTelefones(s) : undefined);
  return {
    nome: nameColIdx >= 0 ? (row[nameColIdx] ?? "").trim() : "",
    tipoCadastro: parseTipoCadastro(get("TipoCadastro")),
    cnpj: u(get("Cnpj")),
    cpf: u(get("Cpf")),
    numeroIdentificacao: u(get("NumeroIdentificacao")),
    codigoSap: u(get("CodigoSap")),
    email: u(get("Email")),
    dataNascimento: u(parseDateISO(get("DataNascimento")) ?? ""),
    participanteFalecido: u(get("Falecido")),
    telefonesCelular: tel(get("TelefoneCelular")),
    telefonesFixo: tel(get("TelefoneFixo")),
  };
}

/** Valida (doc obrigatório quando o tipo é informado) e resolve a pessoa
 *  contra os existentes. Em erro, registra a issue e devolve undefined. */
function resolvePessoaImport(
  p: PessoaImport,
  pessoaByKey: Map<string, PessoaExistente>,
  rowIndex: number,
  fieldIds: string[],
  prefix: string,
  issues: ImportIssue[],
): PessoaResolution | undefined {
  if (p.tipoCadastro) {
    const need =
      p.tipoCadastro === "PJ_BRASILEIRA"
        ? { suffix: "Cnpj", val: p.cnpj, label: "CNPJ" }
        : p.tipoCadastro === "PF_BRASILEIRA"
          ? { suffix: "Cpf", val: p.cpf, label: "CPF" }
          : {
              suffix: "NumeroIdentificacao",
              val: p.numeroIdentificacao,
              label: "Nº de identificação",
            };
    if (!need.val) {
      const colIndex = fieldIds.findIndex((f) => f === `${prefix}${need.suffix}`);
      issues.push({
        rowIndex,
        colIndex: colIndex >= 0 ? colIndex + 1 : undefined,
        fieldId: `${prefix}${need.suffix}`,
        message: `${need.label} é obrigatório para o tipo de cadastro informado.`,
      });
      return undefined;
    }
  }
  const dedupKey = importDedupKey(p);
  const matched = pessoaByKey.get(dedupKey);
  return { data: p, matchedId: matched?.id, dedupKey };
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
  origem: OrigemConexo;
  fields: Partial<Conexo>;
  /** Valores crus por id técnico de coluna (usados para montar elenco/licenciamento). */
  cells: Record<string, string>;
  // para exibição no preview
  produto: string;
  participante: string;
  origemLabel: string;
  /** Resolução do PARTICIPANTE (define pessoa_id) — sempre presente. */
  participantePessoa: PessoaResolution;
  /** Resolução da EMPRESA CONTRATADA (define empresa_contratada_id), se informada. */
  empresaPessoa?: PessoaResolution;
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
  // Número vira texto com vírgula decimal — ver `numeroDaPlanilhaParaTexto`.
  if (typeof v === "number") return numeroDaPlanilhaParaTexto(v);
  if (typeof v === "object" && "result" in v) {
    const r = (v as ExcelJS.CellFormulaValue).result;
    return typeof r === "number" ? numeroDaPlanilhaParaTexto(r) : String(r ?? "");
  }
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
        (result as Record<string, unknown>)[direct.conexoKey] = direct.percentual
          ? Number(fracaoDePercentual(decimalDaPlanilha(value)!))
          : n;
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
  const empresaColIdx = fieldIds.findIndex((f) => f === "contratada");
  // Índice coluna→posição (1 vez) para leitura dos campos de pessoa por prefixo.
  const colIdx = new Map(fieldIds.map((f, i) => [f, i] as const));

  const dataRows = allRows.slice(2);
  const issues: ImportIssue[] = [];
  const toCreate: ImportCreate[] = [];
  const toUpdate: ImportUpdate[] = [];
  let totalRows = 0;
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
  // Índice de pessoas existentes por TODAS as chaves possíveis (documento + nome).
  const pessoaByKey = new Map<string, PessoaExistente>();
  for (const p of deps.pessoas) {
    for (const k of existingKeys(p)) {
      if (!pessoaByKey.has(k)) pessoaByKey.set(k, p);
    }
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

        // Produto inexistente → será criado na confirmação. O Tipo de obra é
        // OPCIONAL: se a planilha não informar, o produto é criado sem tipo.
        let produtoToCreate: ProdutoToCreate | undefined;
        if (!produto) {
          const produtoLower = produtoName.toLowerCase();
          const tipoObraNome = tipoObraColIdx >= 0 ? (row[tipoObraColIdx] ?? "").trim() : "";
          if (produtosNovosBatch.has(produtoLower)) {
            produtoToCreate = produtosNovosBatch.get(produtoLower);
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
              numeroCapitulos: Number.isFinite(numCap) ? numCap : 0,
              dataInicioGravacao: dataCol(dataInicioGravacaoColIdx),
              dataFimGravacao: dataCol(dataFimGravacaoColIdx),
              dataInicioExibicao: dataCol(dataInicioExibicaoColIdx),
              dataFimExibicao: dataCol(dataFimExibicaoColIdx),
              totalPagoElenco: Number.isFinite(tot) ? tot : undefined,
            };
            produtosNovosBatch.set(produtoLower, produtoToCreate);
          }
        }

        // PARTICIPANTE (obrigatório): lê campos de pessoa, valida documento e
        // resolve contra os existentes (casa por documento/nome).
        const participantePessoa = resolvePessoaImport(
          readPessoaImport(row, colIdx, participanteColIdx, "participante"),
          pessoaByKey,
          rowIndex,
          fieldIds,
          "participante",
          issues,
        );
        if (!participantePessoa) hasError = true;

        // EMPRESA CONTRATADA (opcional): só processa se o Nome dela vier na linha.
        const empresaNome = empresaColIdx >= 0 ? (row[empresaColIdx] ?? "").trim() : "";
        let empresaPessoa: PessoaResolution | undefined;
        if (empresaNome) {
          empresaPessoa = resolvePessoaImport(
            readPessoaImport(row, colIdx, empresaColIdx, "contratada"),
            pessoaByKey,
            rowIndex,
            fieldIds,
            "contratada",
            issues,
          );
          if (!empresaPessoa) hasError = true;
        }

        const origem = resolveOrigemBase(origemLabel);
        if (!origem) {
          issues.push({
            rowIndex,
            colIndex: origemColIdx >= 0 ? origemColIdx + 1 : undefined,
            fieldId: "origemLabel",
            message:
              `Origem "${origemLabel}" inválida. Deve ser um valor de "Origem da despesa" ` +
              `baseado em Venda ou em Reexibição (ex.: "Reexibição Parcial - Obra").`,
          });
          hasError = true;
        }

        if (!hasError && participantePessoa && (produto || produtoToCreate) && origem) {
          const fields = parseEditableFields(row, fieldIds, rowIndex, deps, issues, createdLookups);
          const cells: Record<string, string> = {};
          fieldIds.forEach((fid, ci) => {
            if (!fid || fid === "id") return;
            const v = (row[ci] ?? "").trim();
            if (v) cells[fid] = v;
          });
          toCreate.push({
            produtoId: produto?.id ?? "",
            origem,
            fields,
            cells,
            produto: produtoName,
            participante: participanteName,
            origemLabel,
            participantePessoa,
            empresaPessoa,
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
