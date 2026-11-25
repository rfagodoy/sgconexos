/**
 * Regras de célula da importação de conexos que o SERVIDOR usa ao ler o
 * staging: campos escalares, origem pelo rótulo, dados e chave de pessoa.
 *
 * A importação em si mora em `import-streaming.ts` (leitura para o staging),
 * `import-preflight.ts` (conferência) e `import-actions.ts` (aplicação). Até a
 * 1.1.14 este arquivo também guardava `parseAndImportXLSX`, a importação antiga
 * que montava tudo em memória no navegador; ela não era chamada por ninguém
 * desde a importação no servidor e saiu na limpeza da issue #34.
 */
import type { Conexo, OrigemConexo } from "./types";
import type { TipoCadastro } from "@/lib/pessoas/types";
import { decimalDaPlanilha, fracaoDePercentual, parseDateISO } from "./import";
import { casasDoCampo } from "@/lib/decimal";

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
  // Insumos do RF007 que são do CONEXO desde a 1.3.0 (migração 036). Os ids
  // são os das colunas da grade, que as planilhas exportadas trazem na linha
  // oculta de ids técnicos — eram do produto, do contrato de venda e da
  // reexibição. `totalPagoElenco` vem DEPOIS de `totalPagoAplicacaoElenco`:
  // planilha antiga com as duas colunas fica com a da grade.
  totalPagoElenco: { conexoKey: "totalPagoAplicacaoElenco", type: "number" },
  // A Venda bruta é do conexo desde a 1.4.6 (migração 040): até a 1.4.5 ia
  // para o contrato de venda, e linha sem Instrumento a perdia.
  contratoVendaVendaBruta: { conexoKey: "vendaBruta", type: "number" },
  contratoVendaTaxaConversao: { conexoKey: "taxaConversao", type: "number" },
  contratoVendaDeducoes: { conexoKey: "deducoes", type: "number" },
  capitulosReexibidos: { conexoKey: "capitulosReexibidos", type: "number" },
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

const onlyDigits = (texto: string) => texto.replace(/\D/g, "");

/**
 * Documento (CPF/CNPJ) que identifica alguém — ou `undefined`.
 *
 * A planilha do cliente usa "0" para dizer "sem documento". Gravado como está,
 * o "0" virava CPF da pessoa, e as linhas seguintes da MESMA pessoa, que traziam
 * o CPF verdadeiro, não o substituíam. Pior: na chave de deduplicação, todos os
 * "0" de mesmo tipo seriam a mesma pessoa. Só zeros (ou nenhum dígito) = vazio.
 */
export const documentoValido = (texto: string | undefined): string | undefined =>
  texto && /[1-9]/.test(onlyDigits(texto)) ? texto : undefined;

/** E-mail sem o "mailto:" que a célula com hiperlink do Excel traz no texto. */
const emailLimpo = (texto: string) => texto.replace(/mailto:/gi, "").trim();

function normLabel(texto: string): string {
  return Array.from(texto.normalize("NFD"))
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

function parseTipoCadastro(texto: string): TipoCadastro | undefined {
  if (!texto.trim()) return undefined;
  return TIPO_CADASTRO_BY_LABEL[normLabel(texto)];
}

/**
 * O PARTICIPANTE é sempre pessoa física (1.4.15 na tela, 1.4.16 na planilha).
 * A linha cujo participante a planilha descreve como PJ — pela coluna "Tipo de
 * cadastro", ou, sem tipo reconhecido, por trazer CNPJ e nenhum CPF — fica de
 * fora da inclusão e não troca o participante na atualização.
 *
 * Duas versões da MESMA regra: a de JS para os testes e quem já tem as células,
 * a de SQL para a conferência e a gravação, que trabalham sobre o staging sem
 * trazer as linhas para a memória. `normLabel` tira acento e caixa; no SQL quem
 * faz isso é a collation CI_AI. Documento "válido" = algum dígito de 1 a 9,
 * como em `documentoValido`.
 */
export function participantePJDeCelulas(celulas: Record<string, string>): boolean {
  const get = (sufixo: string) => (celulas[`participante${sufixo}`] ?? "").trim();
  if (!(celulas.participante ?? "").trim()) return false;
  const tipo = parseTipoCadastro(get("TipoCadastro"));
  if (tipo) return tipo.startsWith("PJ_");
  return !!documentoValido(get("Cnpj")) && !documentoValido(get("Cpf"));
}

const rotulosSql = (filtro: (t: TipoCadastro) => boolean) =>
  Object.entries(TIPO_CADASTRO_BY_LABEL)
    .filter(([, tipoCadastro]) => filtro(tipoCadastro))
    .map(([rotulo]) => `N'${rotulo}'`)
    .join(", ");

/** `participantePJDeCelulas` em SQL, sobre `conexos_import_linhas` com o alias dado. */
export function sqlParticipantePJ(alias = "l"): string {
  const cel = (campo: string) =>
    `isnull(ltrim(rtrim(json_value(${alias}.celulas, '$.${campo}'))), N'')`;
  const tipo = `${cel("participanteTipoCadastro")} collate Latin1_General_CI_AI`;
  return `(${alias}.participante_chave is not null and (
      ${tipo} in (${rotulosSql((tipoCadastro) => tipoCadastro.startsWith("PJ_"))})
      or (${tipo} not in (${rotulosSql(() => true)})
          and ${cel("participanteCnpj")} like N'%[1-9]%'
          and ${cel("participanteCpf")} not like N'%[1-9]%')))`;
}

function splitTelefones(texto: string): string[] {
  return texto
    .split(/[;,\n]/)
    .map((telefone) => telefone.trim())
    .filter(Boolean);
}

/** Chave de deduplicação por documento conforme o tipo (CNPJ/CPF só dígitos;
 *  Nº de identificação por texto). Sem tipo → fallback por nome. */
function importDedupKey(pessoa: PessoaImport): string {
  // Sem documento válido a chave é o NOME: "PF_BRASILEIRA:" vazio juntaria
  // todas as pessoas físicas sem CPF numa só.
  const cnpj = documentoValido(pessoa.cnpj);
  const cpf = documentoValido(pessoa.cpf);
  if (pessoa.tipoCadastro === "PJ_BRASILEIRA" && cnpj) return `PJ_BRASILEIRA:${onlyDigits(cnpj)}`;
  if (pessoa.tipoCadastro === "PF_BRASILEIRA" && cpf) return `PF_BRASILEIRA:${onlyDigits(cpf)}`;
  if (
    (pessoa.tipoCadastro === "PF_ESTRANGEIRA" || pessoa.tipoCadastro === "PJ_ESTRANGEIRA") &&
    (pessoa.numeroIdentificacao ?? "").trim()
  )
    return `${pessoa.tipoCadastro}:${(pessoa.numeroIdentificacao ?? "").trim().toLowerCase()}`;
  return `nome:${pessoa.nome.trim().toLowerCase()}`;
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
      // Texto EXATO: as colunas são DECIMAL(28,10) — a Taxa de Conversão,
      // DECIMAL(34,16) — e o bulk grava texto sem perda; o `number` perderia a
      // partir do 16º dígito.
      const decimal = decimalDaPlanilha(valor, casasDoCampo(fieldId));
      if (decimal === null) {
        problemas.push({ campo: fieldId, mensagem: `Valor não numérico: "${valor}".` });
        continue;
      }
      campos[meta.conexoKey] = meta.percentual ? fracaoDePercentual(decimal) : decimal;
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
  const ouIndefinido = (texto: string) => (texto ? texto : undefined);
  const tel = (texto: string) => (texto ? splitTelefones(texto) : undefined);
  const cnpj = documentoValido(ouIndefinido(get("Cnpj")));
  const cpf = documentoValido(ouIndefinido(get("Cpf")));
  const numeroIdentificacao = ouIndefinido(get("NumeroIdentificacao"));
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
    codigoSap: ouIndefinido(get("CodigoSap")),
    email: ouIndefinido(emailLimpo(get("Email"))),
    dataNascimento: ouIndefinido(parseDateISO(get("DataNascimento")) ?? ""),
    participanteFalecido: ouIndefinido(get("Falecido")),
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

// ─────────────────────────────────────────────────────────────────────────────
// Helpers internos
// ─────────────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────
// Geração do arquivo de erros
// ─────────────────────────────────────────────────────────────────────────────
