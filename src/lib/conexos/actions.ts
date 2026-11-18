import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  query,
  queryDeTela,
  queryOne,
  execute,
  withTransaction,
  bulkInsert,
  getPool,
  sql,
  type BulkColumn,
} from "@/db/client";
import type { Conexo, ConexoAudit, OrigemConexo } from "./types";
import type { BaseCalculoTipo } from "./types";
import type { ConexoRow } from "./derive";
import {
  CONEXO_COLUMNS,
  BLOQUEADO_EXPR,
  COLUNA_BUSCA,
  buildApplies,
  PCT_REEX_EFETIVO,
  PCT_REEX_PARCIAL_EFETIVO,
  PCT_VENDA_EFETIVO,
  ordemDaColuna,
  resolveColMeta,
  type ColType,
} from "./columns-sql";
import {
  buildColumnFilter,
  chaveDeValor,
  escapeLike,
  ParamBag,
  type FilterValue,
} from "./filter-sql";
import { decimalDoBanco } from "@/lib/decimal";
import { atribuirDecimal, COLUNAS_DECIMAL, lerDecimal, paramDecimal } from "@/lib/decimal-sql";
import { LEAN_RAW, LEAN_EXPR, ordemDaLinha, codificarLinha, type PaginaConexos } from "./pagina";
import { exigirAutenticado, exigirPermissao, ErroHttp, type Sessao } from "@/lib/auth/sessao";
import { sinalDaRequisicao } from "@/lib/requisicao";
import { mensagemDeConflito } from "./conflito";

// ─── Schemas Zod ─────────────────────────────────────────────────────────────

/**
 * Campo numérico: `number` (o que se leu do banco e volta sem mudar, ou uma
 * conta) ou TEXTO decimal exato (o que a pessoa digitou na grade). As colunas
 * são DECIMAL(28,10) e o texto é o único caminho que chega inteiro — ver
 * `@/lib/decimal` e `atribuirDecimal`.
 */
const zDecimal = z.union([
  z.number(),
  z.string().refine((s) => decimalDoBanco(s) !== null, "Valor não é um número."),
]);

const conexoSchema = z.object({
  id: z.string(),
  produtoId: z.string(),
  contratoId: z.string().optional().nullable(),
  elencoItemId: z.string().optional().nullable(),
  pessoaId: z.string().optional().nullable(),
  funcaoId: z.string().optional().nullable(),
  papel: z.string().optional().nullable(),
  origem: z.enum(["VENDA", "REEXIBICAO"]),
  licenciamentoId: z.string().optional().nullable(),
  reexibicaoId: z.string().optional().nullable(),
  criadoEm: z.string(),
  bloqueado: z.boolean().optional().nullable(),
  complementoDeId: z.string().optional().nullable(),
  motivoComplemento: z.string().optional().nullable(),
  dataInicioGravacao: z.string().optional().nullable(),
  orcamentoId: z.string().optional().nullable(),
  origemDespesaId: z.string().optional().nullable(),
  tipoSolicitacaoId: z.string().optional().nullable(),
  situacaoPagamentoId: z.string().optional().nullable(),
  indiceReajusteId: z.string().optional().nullable(),
  empresaContratadaId: z.string().optional().nullable(),
  favorecidoPessoaId: z.string().optional().nullable(),
  dataBase: z.string().optional().nullable(),
  cnpjCpf: z.string().optional().nullable(),
  numeroAP: z.string().optional().nullable(),
  dataSolicitacao: z.string().optional().nullable(),
  dataBaseAtualizacao: z.string().optional().nullable(),
  territorioExibicaoId: z.string().optional().nullable(),
  observacoes: z.string().optional().nullable(),
  formaParticipacao: z.string().optional().nullable(),
  ordem: z.string().optional().nullable(),
  baseCalculoTipo: z.string().optional().nullable(),
  baseCalculo: zDecimal.optional().nullable(),
  mediaCriacaoDirecao: zDecimal.optional().nullable(),
  percSobreVenda: zDecimal.optional().nullable(),
  percSobreReexibicao: zDecimal.optional().nullable(),
  percSobreReexibicaoParcial: zDecimal.optional().nullable(),
  percCalculado: zDecimal.optional().nullable(),
  mediaUltimas12: zDecimal.optional().nullable(),
  valorRetribuicaoMensal: zDecimal.optional().nullable(),
  totalPagoAplicacao: zDecimal.optional().nullable(),
  totalPagoAplicacaoElenco: zDecimal.optional().nullable(),
  vendaBruta: zDecimal.optional().nullable(),
  taxaConversao: zDecimal.optional().nullable(),
  deducoes: zDecimal.optional().nullable(),
  capitulosReexibidos: zDecimal.optional().nullable(),
  totalMediaAplicacaoPeriodo: zDecimal.optional().nullable(),
  aplicacaoInicio: z.string().optional().nullable(),
  aplicacaoTermino: z.string().optional().nullable(),
  totalPagarReexibicao: zDecimal.optional().nullable(),
  totalPagarVenda: zDecimal.optional().nullable(),
  valorPagarReexibicaoDirCriacao: zDecimal.optional().nullable(),
  valorPagarReexibicaoElenco: zDecimal.optional().nullable(),
  valorPagarVendaDirCriacao: zDecimal.optional().nullable(),
  valorPagarVendaElenco: zDecimal.optional().nullable(),
  valorPago: zDecimal.optional().nullable(),
  valorAtualizadoReexibicao: zDecimal.optional().nullable(),
  valorAtualizadoReexibicaoMesCorrente: zDecimal.optional().nullable(),
  valorAtualizadoVenda: zDecimal.optional().nullable(),
  valorVariacaoReexibicao: zDecimal.optional().nullable(),
  valorVariacaoVenda: zDecimal.optional().nullable(),
  variacao: zDecimal.optional().nullable(),
  dcBruto: zDecimal.optional().nullable(),
  dcAbertoAte: z.string().optional().nullable(),
  dcAberto: zDecimal.optional().nullable(),
  dcPagos: zDecimal.optional().nullable(),
  customFields: z
    .record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]))
    .optional()
    .nullable(),
});

const auditSchema = z.object({
  id: z.string(),
  produtoId: z.string(),
  // Vocabulário da AUDITORIA (ver OrigemAuditoria): o lote de importação afeta
  // conexos dos dois lados e não tem origem de conexo.
  origem: z.enum(["VENDA", "REEXIBICAO", "IMPORTACAO", "ADMINISTRACAO"]),
  quantidade: z.number().int(),
  detalhes: z.string().optional().nullable(),
  criadoEm: z.string(),
  usuario: z.string().optional().nullable(),
  usuarioNome: z.string().optional().nullable(),
  tipo: z
    .enum(["GERACAO", "IMPORTACAO", "COMPLEMENTO", "ATUALIZACAO", "NUMERACAO"])
    .optional()
    .nullable(),
  arquivoNome: z.string().optional().nullable(),
  arquivoTamanho: z.number().int().optional().nullable(),
  arquivoHash: z.string().optional().nullable(),
  erros: z.number().int().optional().nullable(),
  avisos: z.number().int().optional().nullable(),
});

// ─── Mapa coluna camelCase → coluna física (snake_case) ──────────────────────
// Fonte única para inserts/updates/upserts de conexos. Ordem usada nos INSERTs.
const CONEXO_COLS = [
  ["id", "id"],
  ["produtoId", "produto_id"],
  ["contratoId", "contrato_id"],
  ["elencoItemId", "elenco_item_id"],
  ["pessoaId", "pessoa_id"],
  ["funcaoId", "funcao_id"],
  ["papel", "papel"],
  ["origem", "origem"],
  ["licenciamentoId", "licenciamento_id"],
  ["reexibicaoId", "reexibicao_id"],
  ["criadoEm", "criado_em"],
  ["bloqueado", "bloqueado"],
  ["complementoDeId", "complemento_de_id"],
  ["motivoComplemento", "motivo_complemento"],
  ["dataInicioGravacao", "data_inicio_gravacao"],
  ["orcamentoId", "orcamento_id"],
  ["origemDespesaId", "origem_despesa_id"],
  ["tipoSolicitacaoId", "tipo_solicitacao_id"],
  ["situacaoPagamentoId", "situacao_pagamento_id"],
  ["indiceReajusteId", "indice_reajuste_id"],
  ["empresaContratadaId", "empresa_contratada_id"],
  ["favorecidoPessoaId", "favorecido_pessoa_id"],
  ["dataBase", "data_base"],
  ["cnpjCpf", "cnpj_cpf"],
  ["numeroAP", "numero_ap"],
  ["dataSolicitacao", "data_solicitacao"],
  ["dataBaseAtualizacao", "data_base_atualizacao"],
  ["territorioExibicaoId", "territorio_exibicao_id"],
  ["observacoes", "observacoes"],
  ["formaParticipacao", "forma_participacao"],
  ["ordem", "ordem"],
  ["baseCalculoTipo", "base_calculo_tipo"],
  ["baseCalculo", "base_calculo"],
  ["mediaCriacaoDirecao", "media_criacao_direcao"],
  ["percSobreVenda", "perc_sobre_venda"],
  ["percSobreReexibicao", "perc_sobre_reexibicao"],
  ["percSobreReexibicaoParcial", "perc_sobre_reexibicao_parcial"],
  ["percCalculado", "perc_calculado"],
  ["mediaUltimas12", "media_ultimas_12"],
  ["valorRetribuicaoMensal", "valor_retribuicao_mensal"],
  ["totalPagoAplicacao", "total_pago_aplicacao"],
  ["totalPagoAplicacaoElenco", "total_pago_aplicacao_elenco"],
  // Insumos do RF007 que eram de contrato/reexibição até a 1.2.4 (migração 036)
  // e, a venda bruta, do contrato de venda até a 1.4.5 (040).
  ["vendaBruta", "venda_bruta"],
  ["taxaConversao", "taxa_conversao"],
  ["deducoes", "deducoes"],
  ["capitulosReexibidos", "capitulos_reexibidos"],
  ["totalMediaAplicacaoPeriodo", "total_media_aplicacao_periodo"],
  ["aplicacaoInicio", "aplicacao_inicio"],
  ["aplicacaoTermino", "aplicacao_termino"],
  ["totalPagarReexibicao", "total_pagar_reexibicao"],
  ["totalPagarVenda", "total_pagar_venda"],
  ["valorPagarReexibicaoDirCriacao", "valor_pagar_reexibicao_dir_criacao"],
  ["valorPagarReexibicaoElenco", "valor_pagar_reexibicao_elenco"],
  ["valorPagarVendaDirCriacao", "valor_pagar_venda_dir_criacao"],
  ["valorPagarVendaElenco", "valor_pagar_venda_elenco"],
  ["valorPago", "valor_pago"],
  ["valorAtualizadoReexibicao", "valor_atualizado_reexibicao"],
  ["valorAtualizadoReexibicaoMesCorrente", "valor_atualizado_reexibicao_mes_corrente"],
  ["valorAtualizadoVenda", "valor_atualizado_venda"],
  ["valorVariacaoReexibicao", "valor_variacao_reexibicao"],
  ["valorVariacaoVenda", "valor_variacao_venda"],
  ["variacao", "variacao"],
  ["dcBruto", "dc_bruto"],
  ["dcAbertoAte", "dc_aberto_ate"],
  ["dcAberto", "dc_aberto"],
  ["dcPagos", "dc_pagos"],
  ["customFields", "custom_fields"],
] as const satisfies ReadonlyArray<readonly [string, string]>;

const CONEXO_DB_BY_CAMEL: Record<string, string> = Object.fromEntries(CONEXO_COLS);
const CONEXO_SELECT_ALL = CONEXO_COLS.map(([camel, db]) => `${db} as [${camel}]`).join(", ");

/** As colunas numéricas (DECIMAL) de `conexos`, e o SELECT delas em texto exato. */
const CONEXO_COLS_DECIMAL = CONEXO_COLS.filter(([, db]) => COLUNAS_DECIMAL.has(db));
const CONEXO_SELECT_EXATOS = CONEXO_COLS_DECIMAL.map(
  ([camel, db]) => `${lerDecimal(db)} as [_x_${camel}]`,
).join(", ");

const AUDIT_COLS = [
  ["id", "id"],
  ["produtoId", "produto_id"],
  ["origem", "origem"],
  ["quantidade", "quantidade"],
  ["detalhes", "detalhes"],
  ["criadoEm", "criado_em"],
  ["usuario", "usuario"],
  ["usuarioNome", "usuario_nome"],
  ["tipo", "tipo"],
  ["arquivoNome", "arquivo_nome"],
  ["arquivoTamanho", "arquivo_tamanho"],
  ["arquivoHash", "arquivo_hash"],
  ["erros", "erros"],
  ["avisos", "avisos"],
  // Leitura + aplicação da importação. Ver migration 007.
  ["duracaoMs", "duracao_ms"],
  // Vínculo com a carga e carimbo do desfazer. Ver migration 008.
  ["importId", "import_id"],
  ["desfeitoEm", "desfeito_em"],
  // Quem desfez. Ver migration 026.
  ["desfeitoPor", "desfeito_por"],
  ["desfeitoPorNome", "desfeito_por_nome"],
] as const satisfies ReadonlyArray<readonly [string, string]>;

const AUDIT_SELECT_ALL = AUDIT_COLS.map(([camel, db]) => `${db} as [${camel}]`).join(", ");

// Spec de tipos para o bulk copy de conexos (importação em massa).
const CONEXO_FLOAT_DB = new Set([
  "base_calculo",
  "media_criacao_direcao",
  "perc_sobre_venda",
  "perc_sobre_reexibicao",
  "perc_sobre_reexibicao_parcial",
  "perc_calculado",
  "media_ultimas_12",
  "valor_retribuicao_mensal",
  "total_media_aplicacao_periodo",
  "total_pago_aplicacao",
  "total_pago_aplicacao_elenco",
  "venda_bruta",
  "taxa_conversao",
  "deducoes",
  "capitulos_reexibidos",
  "total_pagar_reexibicao",
  "total_pagar_venda",
  "valor_pagar_reexibicao_dir_criacao",
  "valor_pagar_reexibicao_elenco",
  "valor_pagar_venda_dir_criacao",
  "valor_pagar_venda_elenco",
  "valor_pago",
  "valor_atualizado_reexibicao",
  "valor_atualizado_reexibicao_mes_corrente",
  "valor_atualizado_venda",
  "valor_variacao_reexibicao",
  "valor_variacao_venda",
  "variacao",
  "dc_bruto",
  "dc_aberto",
  "dc_pagos",
]);
const CONEXO_NOT_NULL_DB = new Set(["id", "produto_id", "origem", "criado_em"]);
const CONEXO_TEXT_MAX_DB = new Set(["observacoes", "motivo_complemento", "custom_fields"]);

const CONEXO_BULK_COLUMNS: BulkColumn[] = CONEXO_COLS.map(([, db]): BulkColumn => {
  const nullable = !CONEXO_NOT_NULL_DB.has(db);
  if (db === "criado_em") return { name: db, type: "datetimeoffset", nullable: false };
  if (db === "bloqueado") return { name: db, type: "bit", nullable: true };
  if (CONEXO_FLOAT_DB.has(db)) return { name: db, type: "float", nullable };
  return { name: db, type: CONEXO_TEXT_MAX_DB.has(db) ? "nvarcharmax" : "nvarchar", nullable };
});

// ─── Tipos de linha (SELECT) ─────────────────────────────────────────────────
// Refletem o que o driver mssql devolve: snake→camel via alias, timestamps como
// Date, BIT como boolean, NVARCHAR(MAX) JSON (custom_fields) como string.

interface ConexoSelectRow {
  id: string;
  produtoId: string;
  contratoId: string | null;
  elencoItemId: string | null;
  pessoaId: string | null;
  funcaoId: string | null;
  papel: string | null;
  origem: string;
  licenciamentoId: string | null;
  reexibicaoId: string | null;
  criadoEm: Date | string;
  bloqueado: boolean | null;
  complementoDeId: string | null;
  motivoComplemento: string | null;
  dataInicioGravacao: string | null;
  orcamentoId: string | null;
  origemDespesaId: string | null;
  tipoSolicitacaoId: string | null;
  situacaoPagamentoId: string | null;
  indiceReajusteId: string | null;
  empresaContratadaId: string | null;
  favorecidoPessoaId: string | null;
  dataBase: string | null;
  cnpjCpf: string | null;
  numeroAP: string | null;
  dataSolicitacao: string | null;
  dataBaseAtualizacao: string | null;
  territorioExibicaoId: string | null;
  observacoes: string | null;
  formaParticipacao: string | null;
  ordem: string | null;
  baseCalculoTipo: string | null;
  baseCalculo: number | null;
  mediaCriacaoDirecao: number | null;
  percSobreVenda: number | null;
  percSobreReexibicao: number | null;
  percSobreReexibicaoParcial: number | null;
  percCalculado: number | null;
  mediaUltimas12: number | null;
  valorRetribuicaoMensal: number | null;
  totalPagoAplicacao: number | null;
  totalPagoAplicacaoElenco: number | null;
  vendaBruta: number | null;
  taxaConversao: number | null;
  deducoes: number | null;
  capitulosReexibidos: number | null;
  totalMediaAplicacaoPeriodo: number | null;
  aplicacaoInicio: string | null;
  aplicacaoTermino: string | null;
  totalPagarReexibicao: number | null;
  totalPagarVenda: number | null;
  valorPagarReexibicaoDirCriacao: number | null;
  valorPagarReexibicaoElenco: number | null;
  valorPagarVendaDirCriacao: number | null;
  valorPagarVendaElenco: number | null;
  valorPago: number | null;
  valorAtualizadoReexibicao: number | null;
  valorAtualizadoReexibicaoMesCorrente: number | null;
  valorAtualizadoVenda: number | null;
  valorVariacaoReexibicao: number | null;
  valorVariacaoVenda: number | null;
  variacao: number | null;
  dcBruto: number | null;
  dcAbertoAte: string | null;
  dcAberto: number | null;
  dcPagos: number | null;
  customFields: string | null; // JSON em NVARCHAR(MAX)
}

interface AuditSelectRow {
  id: string;
  produtoId: string;
  origem: string;
  quantidade: number;
  detalhes: string | null;
  criadoEm: Date | string;
  usuario: string | null;
  usuarioNome: string | null;
  tipo: string | null;
  arquivoNome: string | null;
  arquivoTamanho: number | null;
  arquivoHash: string | null;
  erros: number | null;
  avisos: number | null;
  /** Leitura + aplicação da importação, em ms. Ver migration 007. */
  duracaoMs: number | null;
  importId: string | null;
  desfeitoEm: Date | string | null;
  desfeitoPor: string | null;
  desfeitoPorNome: string | null;
  /** Só na listagem (1.1.15): 1 quando há planilha em `conexos_audit_arquivo`. */
  temArquivo?: number | boolean | null;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function toIso(v: Date | string): string {
  return v instanceof Date ? v.toISOString() : String(v);
}

function parseCustomFields(
  v: unknown,
): Record<string, string | number | boolean | null> | undefined {
  if (v == null || v === "") return undefined;
  if (typeof v === "object") return v as Record<string, string | number | boolean | null>;
  try {
    return JSON.parse(v as string) as Record<string, string | number | boolean | null>;
  } catch {
    return undefined;
  }
}

function mapConexo(row: ConexoSelectRow): Conexo {
  return {
    id: row.id,
    produtoId: row.produtoId,
    contratoId: row.contratoId ?? "",
    elencoItemId: row.elencoItemId ?? "",
    pessoaId: row.pessoaId ?? "",
    funcaoId: row.funcaoId ?? "",
    papel: row.papel ?? "",
    origem: row.origem as OrigemConexo,
    licenciamentoId: row.licenciamentoId ?? undefined,
    reexibicaoId: row.reexibicaoId ?? undefined,
    criadoEm: toIso(row.criadoEm),
    bloqueado: row.bloqueado ?? undefined,
    complementoDeId: row.complementoDeId ?? undefined,
    motivoComplemento: row.motivoComplemento ?? undefined,
    dataInicioGravacao: row.dataInicioGravacao ?? undefined,
    orcamentoId: row.orcamentoId ?? undefined,
    origemDespesaId: row.origemDespesaId ?? undefined,
    tipoSolicitacaoId: row.tipoSolicitacaoId ?? undefined,
    situacaoPagamentoId: row.situacaoPagamentoId ?? undefined,
    indiceReajusteId: row.indiceReajusteId ?? undefined,
    empresaContratadaId: row.empresaContratadaId ?? undefined,
    favorecidoPessoaId: row.favorecidoPessoaId ?? undefined,
    dataBase: row.dataBase ?? undefined,
    cnpjCpf: row.cnpjCpf ?? undefined,
    numeroAP: row.numeroAP ?? undefined,
    dataSolicitacao: row.dataSolicitacao ?? undefined,
    dataBaseAtualizacao: row.dataBaseAtualizacao ?? undefined,
    territorioExibicaoId: row.territorioExibicaoId ?? undefined,
    observacoes: row.observacoes ?? undefined,
    formaParticipacao: row.formaParticipacao ?? undefined,
    ordem: row.ordem ?? undefined,
    baseCalculoTipo: (row.baseCalculoTipo as BaseCalculoTipo) ?? undefined,
    baseCalculo: row.baseCalculo ?? undefined,
    mediaCriacaoDirecao: row.mediaCriacaoDirecao ?? undefined,
    percSobreVenda: row.percSobreVenda ?? undefined,
    percSobreReexibicao: row.percSobreReexibicao ?? undefined,
    percSobreReexibicaoParcial: row.percSobreReexibicaoParcial ?? undefined,
    percCalculado: row.percCalculado ?? undefined,
    mediaUltimas12: row.mediaUltimas12 ?? undefined,
    valorRetribuicaoMensal: row.valorRetribuicaoMensal ?? undefined,
    totalPagoAplicacao: row.totalPagoAplicacao ?? undefined,
    totalPagoAplicacaoElenco: row.totalPagoAplicacaoElenco ?? undefined,
    vendaBruta: row.vendaBruta ?? undefined,
    taxaConversao: row.taxaConversao ?? undefined,
    deducoes: row.deducoes ?? undefined,
    capitulosReexibidos: row.capitulosReexibidos ?? undefined,
    totalMediaAplicacaoPeriodo: row.totalMediaAplicacaoPeriodo ?? undefined,
    aplicacaoInicio: row.aplicacaoInicio ?? undefined,
    aplicacaoTermino: row.aplicacaoTermino ?? undefined,
    totalPagarReexibicao: row.totalPagarReexibicao ?? undefined,
    totalPagarVenda: row.totalPagarVenda ?? undefined,
    valorPagarReexibicaoDirCriacao: row.valorPagarReexibicaoDirCriacao ?? undefined,
    valorPagarReexibicaoElenco: row.valorPagarReexibicaoElenco ?? undefined,
    valorPagarVendaDirCriacao: row.valorPagarVendaDirCriacao ?? undefined,
    valorPagarVendaElenco: row.valorPagarVendaElenco ?? undefined,
    valorPago: row.valorPago ?? undefined,
    valorAtualizadoReexibicao: row.valorAtualizadoReexibicao ?? undefined,
    valorAtualizadoReexibicaoMesCorrente: row.valorAtualizadoReexibicaoMesCorrente ?? undefined,
    valorAtualizadoVenda: row.valorAtualizadoVenda ?? undefined,
    valorVariacaoReexibicao: row.valorVariacaoReexibicao ?? undefined,
    valorVariacaoVenda: row.valorVariacaoVenda ?? undefined,
    variacao: row.variacao ?? undefined,
    dcBruto: row.dcBruto ?? undefined,
    dcAbertoAte: row.dcAbertoAte ?? undefined,
    dcAberto: row.dcAberto ?? undefined,
    dcPagos: row.dcPagos ?? undefined,
    customFields: parseCustomFields(row.customFields),
  };
}

/** Nomes camelCase que o SELECT da auditoria devolve. */
type CampoAudit = (typeof AUDIT_COLS)[number][0];

/**
 * O `satisfies Record<CampoAudit, unknown>` é o que impede o erro que a coluna
 * "Duração" sofreu: `duracao_ms` era gravada, era selecionada e a tela sabia
 * exibi-la, mas ESTE mapeamento não a copiava — e como o campo é opcional em
 * `ConexoAudit`, nada reclamava. A tela mostrava "—" para todo mundo.
 *
 * Agora omitir qualquer coluna de `AUDIT_COLS` aqui não compila.
 */
function mapAudit(row: AuditSelectRow): ConexoAudit {
  return {
    id: row.id,
    produtoId: row.produtoId,
    origem: row.origem as OrigemConexo,
    quantidade: row.quantidade,
    detalhes: row.detalhes ?? undefined,
    criadoEm: toIso(row.criadoEm),
    usuario: row.usuario ?? undefined,
    usuarioNome: row.usuarioNome ?? undefined,
    tipo: (row.tipo as ConexoAudit["tipo"]) ?? undefined,
    arquivoNome: row.arquivoNome ?? undefined,
    arquivoTamanho: row.arquivoTamanho ?? undefined,
    arquivoHash: row.arquivoHash ?? undefined,
    erros: row.erros ?? undefined,
    avisos: row.avisos ?? undefined,
    duracaoMs: row.duracaoMs ?? undefined,
    importId: row.importId ?? undefined,
    desfeitoEm: row.desfeitoEm ? toIso(row.desfeitoEm) : undefined,
    desfeitoPor: row.desfeitoPor ?? undefined,
    desfeitoPorNome: row.desfeitoPorNome ?? undefined,
    temArquivo: row.temArquivo == null ? undefined : !!row.temArquivo,
  } satisfies Record<CampoAudit, unknown> & ConexoAudit;
}

// Converte o conexo validado num objeto de valores camelCase para escrita.
function conexoToRow(c: z.infer<typeof conexoSchema>): Record<string, unknown> {
  return {
    id: c.id,
    produtoId: c.produtoId,
    contratoId: c.contratoId || null,
    elencoItemId: c.elencoItemId || null,
    pessoaId: c.pessoaId || null,
    funcaoId: c.funcaoId || null,
    papel: c.papel || null,
    origem: c.origem,
    licenciamentoId: c.licenciamentoId ?? null,
    reexibicaoId: c.reexibicaoId ?? null,
    criadoEm: new Date(c.criadoEm),
    bloqueado: c.bloqueado ?? null,
    complementoDeId: c.complementoDeId ?? null,
    motivoComplemento: c.motivoComplemento ?? null,
    dataInicioGravacao: c.dataInicioGravacao ?? null,
    orcamentoId: c.orcamentoId ?? null,
    origemDespesaId: c.origemDespesaId ?? null,
    tipoSolicitacaoId: c.tipoSolicitacaoId ?? null,
    situacaoPagamentoId: c.situacaoPagamentoId ?? null,
    indiceReajusteId: c.indiceReajusteId ?? null,
    empresaContratadaId: c.empresaContratadaId ?? null,
    favorecidoPessoaId: c.favorecidoPessoaId ?? null,
    dataBase: c.dataBase ?? null,
    cnpjCpf: c.cnpjCpf ?? null,
    numeroAP: c.numeroAP ?? null,
    dataSolicitacao: c.dataSolicitacao ?? null,
    dataBaseAtualizacao: c.dataBaseAtualizacao ?? null,
    territorioExibicaoId: c.territorioExibicaoId ?? null,
    observacoes: c.observacoes ?? null,
    formaParticipacao: c.formaParticipacao ?? null,
    ordem: c.ordem ?? null,
    baseCalculoTipo: c.baseCalculoTipo ?? null,
    baseCalculo: c.baseCalculo ?? null,
    mediaCriacaoDirecao: c.mediaCriacaoDirecao ?? null,
    percSobreVenda: c.percSobreVenda ?? null,
    percSobreReexibicao: c.percSobreReexibicao ?? null,
    percSobreReexibicaoParcial: c.percSobreReexibicaoParcial ?? null,
    percCalculado: c.percCalculado ?? null,
    mediaUltimas12: c.mediaUltimas12 ?? null,
    valorRetribuicaoMensal: c.valorRetribuicaoMensal ?? null,
    totalPagoAplicacao: c.totalPagoAplicacao ?? null,
    totalPagoAplicacaoElenco: c.totalPagoAplicacaoElenco ?? null,
    vendaBruta: c.vendaBruta ?? null,
    taxaConversao: c.taxaConversao ?? null,
    deducoes: c.deducoes ?? null,
    capitulosReexibidos: c.capitulosReexibidos ?? null,
    totalMediaAplicacaoPeriodo: c.totalMediaAplicacaoPeriodo ?? null,
    aplicacaoInicio: c.aplicacaoInicio ?? null,
    aplicacaoTermino: c.aplicacaoTermino ?? null,
    totalPagarReexibicao: c.totalPagarReexibicao ?? null,
    totalPagarVenda: c.totalPagarVenda ?? null,
    valorPagarReexibicaoDirCriacao: c.valorPagarReexibicaoDirCriacao ?? null,
    valorPagarReexibicaoElenco: c.valorPagarReexibicaoElenco ?? null,
    valorPagarVendaDirCriacao: c.valorPagarVendaDirCriacao ?? null,
    valorPagarVendaElenco: c.valorPagarVendaElenco ?? null,
    valorPago: c.valorPago ?? null,
    valorAtualizadoReexibicao: c.valorAtualizadoReexibicao ?? null,
    valorAtualizadoReexibicaoMesCorrente: c.valorAtualizadoReexibicaoMesCorrente ?? null,
    valorAtualizadoVenda: c.valorAtualizadoVenda ?? null,
    valorVariacaoReexibicao: c.valorVariacaoReexibicao ?? null,
    valorVariacaoVenda: c.valorVariacaoVenda ?? null,
    variacao: c.variacao ?? null,
    dcBruto: c.dcBruto ?? null,
    dcAbertoAte: c.dcAbertoAte ?? null,
    dcAberto: c.dcAberto ?? null,
    dcPagos: c.dcPagos ?? null,
    customFields: c.customFields ?? null,
  };
}

// Valor de bind para uma coluna: custom_fields vai como JSON serializado.
function conexoBindValue(camel: string, row: Record<string, unknown>): unknown {
  const v = row[camel];
  if (camel === "customFields") return v == null ? null : JSON.stringify(v);
  if (CONEXO_FLOAT_DB.has(CONEXO_DB_BY_CAMEL[camel] ?? ""))
    return paramDecimal(v, CONEXO_DB_BY_CAMEL[camel]);
  return v ?? null;
}

// Linha no formato do bulk copy: chaveada pela coluna física (snake_case).
function conexoToBulkRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [camel, db] of CONEXO_COLS) out[db] = conexoBindValue(camel, row);
  return out;
}

/**
 * Registro de auditoria para gravar, com QUEM FEZ tirado da sessão (1.1.12).
 *
 * O registro é montado no navegador (`store.ts`), e até a 1.1.11 o usuário
 * vinha de lá — ou não vinha: cópia, estorno, rateio, exclusão e o Ctrl+Z /
 * Ctrl+Y da grade gravavam sem ninguém. Agora o que o navegador manda em
 * `usuario`/`usuarioNome` é ignorado, e a migração 026 faz o banco recusar
 * registro sem usuário.
 */
function auditToRow(a: z.infer<typeof auditSchema>, sessao: Sessao): Record<string, unknown> {
  return {
    id: a.id,
    produtoId: a.produtoId,
    origem: a.origem,
    quantidade: a.quantidade,
    detalhes: a.detalhes ?? null,
    criadoEm: new Date(a.criadoEm),
    usuario: sessao.login,
    usuarioNome: sessao.nome || sessao.login,
    tipo: a.tipo ?? null,
    arquivoNome: a.arquivoNome ?? null,
    arquivoTamanho: a.arquivoTamanho ?? null,
    arquivoHash: a.arquivoHash ?? null,
    erros: a.erros ?? null,
    avisos: a.avisos ?? null,
  };
}

function chunks<T>(arr: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < arr.length; i += size) result.push(arr.slice(i, i + size));
  return result;
}

type Exec = (text: string, params?: readonly unknown[]) => Promise<number>;

// Upsert de UM conexo por id: atualiza tudo (menos id/criado_em); se não existe,
// insere.
function buildConexoUpsert(row: Record<string, unknown>): { text: string; params: unknown[] } {
  const bag = new ParamBag();
  const pId = bag.add(conexoBindValue("id", row));
  const updatable = CONEXO_COLS.filter(([c]) => c !== "id" && c !== "criadoEm");
  const ph = updatable.map(([camel]) => bag.add(conexoBindValue(camel, row)));
  const pCriado = bag.add(conexoBindValue("criadoEm", row));
  const setClause = updatable
    .map(([camel, db], i) =>
      CONEXO_FLOAT_DB.has(db) ? atribuirDecimal(db, ph[i], row[camel]) : `${db} = ${ph[i]}`,
    )
    .join(", ");
  const insertCols = ["id", ...updatable.map(([, db]) => db), "criado_em"];
  const insertVals = [pId, ...ph, pCriado];
  const text =
    `update conexos set ${setClause} where id = ${pId}; ` +
    `if @@rowcount = 0 insert into conexos (${insertCols.join(", ")}) values (${insertVals.join(", ")});`;
  return { text, params: bag.params };
}

// INSERT multi-linha de conexos, em blocos que respeitam o teto de ~2100
// parâmetros do SQL Server (57 colunas → 30 linhas ≈ 1710 params).
const CONEXO_INSERT_CHUNK = 30;
async function insertConexosChunked(rows: Record<string, unknown>[], exec: Exec): Promise<void> {
  const cols = CONEXO_COLS.map(([, db]) => db);
  for (const chunk of chunks(rows, CONEXO_INSERT_CHUNK)) {
    const bag = new ParamBag();
    const valuesSql = chunk
      .map(
        (r) => `(${CONEXO_COLS.map(([camel]) => bag.add(conexoBindValue(camel, r))).join(", ")})`,
      )
      .join(", ");
    await exec(`insert into conexos (${cols.join(", ")}) values ${valuesSql}`, bag.params);
  }
}

// INSERT de auditoria ignorando ids já existentes (insert-ignore).
const AUDIT_INSERT_CHUNK = 150;
async function insertAuditIgnore(rows: Record<string, unknown>[], exec: Exec): Promise<void> {
  const cols = AUDIT_COLS.map(([, db]) => db);
  for (const chunk of chunks(rows, AUDIT_INSERT_CHUNK)) {
    const bag = new ParamBag();
    const valuesSql = chunk
      .map((r) => `(${AUDIT_COLS.map(([camel]) => bag.add(r[camel] ?? null)).join(", ")})`)
      .join(", ");
    const text =
      `insert into conexos_audit (${cols.join(", ")}) ` +
      `select v.${cols.join(", v.")} from (values ${valuesSql}) as v(${cols.join(", ")}) ` +
      `where not exists (select 1 from conexos_audit a where a.id = v.id)`;
    await exec(text, bag.params);
  }
}

// ─── Server functions ─────────────────────────────────────────────────────────

// ─── Grade server-side (paginação/filtro/ordenação/totais/export) ──────────────

// JOIN que reproduz buildRow (derive.ts). Aliases fixos batem com columns-sql.ts.
const CONEXO_FROM = `
  from conexos c
  join produtos p on p.id = c.produto_id
  left join tipos_obra tob on tob.id = p.tipo_obra_id
  left join contratos csa on csa.id = c.contrato_id
  left join pessoas pe on pe.id = c.pessoa_id
  left join funcoes fn on fn.id = c.funcao_id
  left join reexibicoes rx on rx.id = c.reexibicao_id
  left join licenciamentos lic on lic.id = c.licenciamento_id
  left join contratos cv on cv.id = lic.contrato_id
  left join orcamento oc on oc.id = c.orcamento_id
  left join situacoes_pagamento sp on sp.id = c.situacao_pagamento_id
  left join tipos_solicitacao ts on ts.id = c.tipo_solicitacao_id
  left join origem_despesa od on od.id = c.origem_despesa_id
  left join paises ptr on ptr.id = c.territorio_exibicao_id
  left join moedas msa on msa.id = csa.moeda_id
  left join paises psa on psa.id = csa.pais_origem_id
  left join indices_reajuste isa on isa.id = csa.indice_reajuste_id
  left join moedas mcv on mcv.id = cv.moeda_id
  left join paises pcv on pcv.id = cv.pais_origem_id
`;

// Linhas ENXUTAS: só o necessário para a grade — campos exibidos + ids para
// roteamento de edição + customFields. Os campos completos vêm sob demanda
// (getConexoById) ao editar/estornar/ratear/duplicar.
const ALL_COL_IDS = Object.keys(CONEXO_COLUMNS);

/**
 * Colunas que a grade sempre precisa, independentemente do que está visível:
 * `id` alimenta o `_raw` usado por edição/estorno/rateio/duplicação.
 */
const CORE_COL_IDS = ["id"] as const;

/**
 * Normaliza a lista de colunas pedida pelo cliente. Ids desconhecidos (inclusive
 * `cf:*`, que vêm por `_customFields` e não têm expressão própria) são
 * descartados; lista vazia/ausente = todas as colunas (comportamento anterior).
 */
function resolveCols(cols?: readonly string[]): string[] {
  if (!cols?.length) return ALL_COL_IDS;
  const set = new Set<string>(CORE_COL_IDS);
  for (const id of cols) if (CONEXO_COLUMNS[id]) set.add(id);
  return [...set];
}

/**
 * Coluna numérica sai como TEXTO exato (`lerDecimal`). As colunas são
 * DECIMAL(28,10) desde a migração 019, e o driver as entregaria como `number`,
 * que perde a partir do 16º dígito — a barra de valor mostraria
 * 1.234.567,1234567892 para um 1.234.567,1234567891 gravado. Só o SELECT muda:
 * ordenação, filtro e totalizadores continuam sobre `CONEXO_COLUMNS[id].expr`,
 * numérica.
 */
const ehNumerica = (id: string) => {
  const t = CONEXO_COLUMNS[id]?.type;
  return t === "money" || t === "number" || t === "percent";
};

function selectListFor(colIds: readonly string[]): string {
  return [
    ...Object.entries(LEAN_RAW).map(([alias, col]) =>
      COLUNAS_DECIMAL.has(col)
        ? `${lerDecimal(`c.${col}`)} as [${alias}]`
        : `c.${col} as [${alias}]`,
    ),
    ...Object.entries(LEAN_EXPR).map(([alias, expr]) => `${expr} as [${alias}]`),
    ...colIds.map((id) =>
      ehNumerica(id)
        ? `${lerDecimal(CONEXO_COLUMNS[id].expr)} as [${id}]`
        : `${CONEXO_COLUMNS[id].expr} as [${id}]`,
    ),
    `${BLOQUEADO_EXPR} as [_bloqueado]`,
  ].join(", ");
}

/**
 * FROM completo para um conjunto de colunas: os JOINs fixos mais apenas os
 * blocos APPLY de que essas colunas dependem (ver `buildApplies`).
 */
function fromFor(colIds: Iterable<string>): string {
  return CONEXO_FROM + buildApplies(colIds);
}

/**
 * FROM em que a PÁGINA é escolhida antes dos JOINs: uma subconsulta lê só
 * `conexos`, aplica a ordem e o OFFSET/FETCH sobre o índice `ix_conexos_ordem`
 * e devolve 50 ids; os 20 JOINs e as colunas calculadas rodam apenas sobre eles.
 *
 * Sem isso, o SQL Server junta e calcula as 200 mil linhas para depois descartar
 * tudo menos a página. Medido (offset em 200 mil conexos):
 *
 *     offset  25.000   3,01s → 0,065s
 *     offset 100.000   9,01s → 0,076s
 *     offset 199.000  15,15s → 0,093s
 *
 * ⚠️ Só vale quando o WHERE e a ORDEM não saem de `conexos` — ver
 * `ordemSoDaBase`. Com filtro ou ordenação sobre coluna de outra tabela (ou
 * calculada), a subconsulta precisaria dos mesmos JOINs e o ganho evapora.
 */
function fromPaginado(colIds: Iterable<string>, ordemBase: string, pOff: string, pFetch: string) {
  const paginaDeIds =
    `(select c.id from conexos c ${ordemBase} ` +
    `offset ${pOff} rows fetch next ${pFetch} rows only) k`;
  return (
    CONEXO_FROM.replace("from conexos c", `from ${paginaDeIds} join conexos c on c.id = k.id`) +
    buildApplies(colIds)
  );
}

/**
 * Ordem que pode ser resolvida SÓ com `conexos` — condição para o join diferido.
 * Devolve null quando a ordenação depende de JOIN ou de coluna calculada.
 */
function ordemSoDaBase(
  sort: { id: string; dir: "asc" | "desc" } | null,
  customColTypes?: Record<string, ColType>,
): string | null {
  if (!sort?.id) return ORDEM_PADRAO;
  const r = resolveColMeta(sort.id, customColTypes?.[sort.id]);
  if (!r || r.kind !== "native" || r.meta.needs?.length) return null;
  const expr = r.meta.sortExpr ?? r.meta.expr;
  // Apenas coluna crua de `conexos` (`c.algo`) — nada de função ou outro alias.
  if (!/^c\.[A-Za-z0-9_]+$/.test(expr)) return null;
  const dir = sort.dir === "desc" ? "desc" : "asc";
  // `c.id` no fim mantém a página estável entre valores repetidos.
  return `order by case when ${expr} is null then 1 else 0 end, ${expr} ${dir}, c.id`;
}

const ORIGEM_LABEL = (o: OrigemConexo) => (o === "VENDA" ? "Venda" : "Reexibição");

function mapPageRow(row: Record<string, unknown>, colIds: readonly string[]): ConexoRow {
  const origem = row._origem as OrigemConexo;
  const raw = {
    id: row.id as string,
    produtoId: (row._produtoId as string | null) ?? "",
    contratoId: (row._contratoId as string | null) ?? "",
    elencoItemId: (row._elencoItemId as string | null) ?? "",
    pessoaId: (row._pessoaId as string | null) ?? "",
    funcaoId: (row._funcaoId as string | null) ?? "",
    papel: (row.papel as string | null) ?? "",
    origem,
    licenciamentoId: (row._licenciamentoId as string | null) ?? undefined,
    reexibicaoId: (row._reexibicaoId as string | null) ?? undefined,
    criadoEm: "",
    customFields: parseCustomFields(row._customFields) ?? {},
  } as unknown as Conexo;
  const bl = row._bloqueado;
  const out: Record<string, unknown> = {
    origem,
    origemLabel: ORIGEM_LABEL(origem),
    origemUnificada: "",
    bloqueado: bl === true || bl === 1,
    _raw: raw,
  };
  for (const colId of colIds) {
    const meta = CONEXO_COLUMNS[colId];
    const v = row[colId];
    const numericOrDate =
      meta.type === "number" ||
      meta.type === "money" ||
      meta.type === "percent" ||
      meta.type === "date";
    out[colId] = v ?? (numericOrDate ? null : "");
  }
  return out as unknown as ConexoRow;
}

/** Expressão SQL (constante, sem params) de uma coluna nativa ou custom. */
function colExprFor(
  colId: string,
  customColTypes?: Record<string, ColType>,
): { sql: string; type: ColType } | null {
  const r = resolveColMeta(colId, customColTypes?.[colId]);
  if (!r) return null;
  if (r.kind === "native") return { sql: r.meta.expr, type: r.meta.type };
  // Custom field: nome técnico validado por whitelist (JSON path precisa ser
  // literal no SQL Server 2016). Nome fora do padrão não é coluna válida —
  // devolve `null` para o chamador descartar (e não vira alias no SELECT).
  const safe = /^[A-Za-z0-9_]+$/.test(r.name) ? r.name : null;
  if (!safe) return null;
  const base = `JSON_VALUE(c.custom_fields, '$.${safe}')`;
  const numeric = r.type === "number" || r.type === "money" || r.type === "percent";
  return { sql: numeric ? `TRY_CAST(${base} AS FLOAT)` : base, type: r.type };
}

// ─── Totalizadores por coluna ────────────────────────────────────────────────
//
// Espelha `AGREGADOS` da DataTable: os mesmos seis nomes, a mesma regra de qual
// cabe em qual tipo. Divergir aqui faria a tela oferecer uma conta que o
// servidor recusa em silêncio — a coluna simplesmente não apareceria no rodapé.

const AGREGADO = z.enum(["soma", "media", "min", "max", "preenchidos", "vazios"]);
type Agregado = z.infer<typeof AGREGADO>;

/** Tipos textuais: "vazio" inclui a string em branco, não só o NULL. */
const EH_TEXTO = (t: ColType) => t === "text" || t === "enum";

function agregadoCabe(ag: Agregado, tipo: ColType): boolean {
  if (ag === "preenchidos" || ag === "vazios") return true;
  if (ag === "soma") return tipo === "money" || tipo === "number";
  if (ag === "media") return tipo === "money" || tipo === "number" || tipo === "percent";
  // min/max: numéricos e DATA (onde revelam o período coberto pelo filtro).
  return tipo === "money" || tipo === "number" || tipo === "percent" || tipo === "date";
}

/**
 * SQL de um agregado sobre a expressão da coluna.
 *
 * `preenchidos`/`vazios` não usam `count(e)` puro em texto: colunas de texto
 * chegam tanto NULAS (vindas de LEFT JOIN) quanto EM BRANCO (`c.papel` nasce
 * ''), e as duas se desenham como "—" na grade. Contar só o nulo diria que a
 * coluna está preenchida onde a tela mostra vazio.
 */
function sqlDoAgregado(ag: Agregado, ce: { sql: string; type: ColType }): string {
  const e = ce.sql;
  const temValor = EH_TEXTO(ce.type)
    ? `${e} is not null and ltrim(rtrim(${e})) <> ''`
    : `${e} is not null`;
  switch (ag) {
    case "soma":
      return `coalesce(sum(${e}), 0)`;
    case "media":
      return `avg(${e})`;
    case "min":
      return `min(${e})`;
    case "max":
      return `max(${e})`;
    case "preenchidos":
      return `sum(case when ${temValor} then 1 else 0 end)`;
    case "vazios":
      return `sum(case when ${temValor} then 0 else 1 end)`;
  }
}

/** O agregado desta coluna volta do banco como texto decimal exato? */
const totalEmTexto = (id: string, ag: Agregado) =>
  !id.startsWith("cf:") &&
  ehNumerica(id) &&
  (ag === "soma" || ag === "media" || ag === "min" || ag === "max");

/** Devolve o valor como veio (texto de data ou número), nunca `undefined`. */
function mantemTipo(v: unknown): number | string {
  if (typeof v === "number") return v;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return v == null ? "" : String(v);
}

// A busca lê a COLUNA MATERIALIZADA (ver migration 006). A lista de origem
// vive em columns-sql.ts (`COLUNAS_DE_BUSCA`), de onde `recalcularConexos` monta
// o conteúdo — aqui só se consulta.

// Monta o fragmento WHERE (sem a palavra "where"), acumulando params em `bag`.
function buildWhere(
  search: string,
  filters: Record<string, FilterValue>,
  bag: ParamBag,
  customColTypes?: Record<string, ColType>,
): string | undefined {
  const conds: string[] = [];
  const q = (search ?? "").trim();
  if (q) {
    const p = bag.add(`%${escapeLike(q.toLowerCase())}%`);
    // Antes: OR de oito `like` sobre tabelas juntadas — 19s em 200 mil linhas,
    // não por uma coluna cara (isoladas somam ~4,3s), mas porque o OR impedia
    // índice e explodia o plano. Agora é um LIKE sobre uma coluna estreita da
    // própria `conexos`, coberta por `ix_conexos_busca`.
    conds.push(`c.${COLUNA_BUSCA} like ${p} escape '\\'`);
  }
  for (const [colId, fv] of Object.entries(filters ?? {})) {
    if (!fv) continue;
    const ce = colExprFor(colId, customColTypes);
    if (!ce) continue;
    const cond = buildColumnFilter(ce.sql, ce.type, fv, bag);
    if (cond) conds.push(cond);
  }
  return conds.length ? conds.join(" and ") : undefined;
}

// ORDER BY com NULLS LAST manual (T-SQL não tem a cláusula).
function buildOrder(
  sort: { id: string; dir: "asc" | "desc" } | null,
  customColTypes?: Record<string, ColType>,
): string {
  if (sort?.id) {
    const r = resolveColMeta(sort.id, customColTypes?.[sort.id]);
    if (r) {
      const expr =
        r.kind === "native"
          ? (r.meta.sortExpr ?? r.meta.expr)
          : colExprFor(sort.id, customColTypes)?.sql;
      if (expr) return ordemDaColuna(expr, sort.dir);
    }
  }
  return ORDEM_PADRAO;
}

/**
 * Ordem padrão: ids legados são numéricos em texto, então ordena por
 * (comprimento, id) — sem isso "10" viria antes de "2".
 *
 * Usa a coluna PERSISTIDA `id_ordem`, não `len(c.id)`: função sobre coluna não
 * usa índice, e o índice `ix_conexos_ordem (id_ordem, id)` é o que torna a
 * paginação profunda barata. Mesma ordem de antes, verificada linha a linha.
 */
const ORDEM_PADRAO = "order by c.id_ordem, c.id";

const filterExprSchema = z.union([
  z.object({ kind: z.literal("text"), op: z.string(), value: z.string() }),
  z.object({ kind: z.literal("number"), op: z.string(), a: z.string(), b: z.string() }),
  z.object({ kind: z.literal("date"), op: z.string(), a: z.string(), b: z.string() }),
  z.object({ kind: z.literal("enum"), selected: z.array(z.string()) }),
  // Lista de valores do filtro (1.1.7). Teto alto de propósito: "Selecionar
  // tudo" numa coluna de mil valores manda mil chaves, num parâmetro só.
  z.object({
    kind: z.literal("valores"),
    valores: z.array(z.string()).max(20_000),
    vazias: z.boolean(),
    exceto: z.boolean().optional(),
  }),
]);
const filterValueSchema = z.union([
  filterExprSchema,
  z.object({
    kind: z.literal("compound"),
    logic: z.enum(["AND", "OR"]),
    exprs: z.array(filterExprSchema),
  }),
]);

const queryBaseSchema = {
  search: z.string().default(""),
  sort: z
    .object({ id: z.string(), dir: z.enum(["asc", "desc"]) })
    .nullable()
    .default(null),
  filters: z.record(z.string(), filterValueSchema).default({}),
  customColTypes: z.record(z.string(), z.string()).default({}),
};

export const listConexosPage = createServerFn({ method: "POST" })
  .validator(
    z.object({
      page: z.number().int().min(0),
      /**
       * Até 20 mil (1.4.1): é o maior bloco que a tela pede (`LOAD_ALL_CHUNK`
       * na exportação; o "Todos" vem em janelas de 500). Antes o servidor
       * aceitava 1 milhão, e as 218 mil linhas da base do cliente numa resposta
       * só passariam do limite de texto do Node ("Invalid string length").
       */
      pageSize: z.number().int().min(1).max(20_000),
      /** colId → agregado exibido no rodapé. Ver `AGREGADOS` na DataTable. */
      totalizadores: z.record(z.string(), AGREGADO).default({}),
      withMeta: z.boolean().default(true),
      /** Colunas visíveis na grade. Vazio = todas (compatibilidade). */
      cols: z.array(z.string()).default([]),
      /**
       * Linhas pedidas pelo ID, IGNORANDO busca e filtros (1.1.8). É como a
       * grade alcança uma linha que saiu do filtro depois de editada — o Ctrl+Z
       * precisa dela para regravar, e ela já não está na página.
       */
      ids: z.array(z.string()).max(2000).optional(),
      ...queryBaseSchema,
    }),
  )
  .handler(async ({ data }) => {
    await exigirAutenticado();
    const types = data.customColTypes as Record<string, ColType>;
    const filters = (data.ids?.length ? {} : data.filters) as Record<string, FilterValue>;
    const colIds = resolveCols(data.cols);

    // WHERE construído uma vez; seus params são reusados por página/contagem/totais.
    const bag = new ParamBag();
    const whereText = data.ids?.length
      ? `c.id in (${data.ids.map((id) => bag.add(id)).join(", ")})`
      : buildWhere(data.search, filters, bag, types);
    const whereParams = bag.params.slice();
    const whereFrag = whereText ? ` where ${whereText}` : "";
    const orderFrag = buildOrder(data.sort, types);
    const offset = data.page * data.pageSize;

    // Filtro, busca e ordenação também referenciam APPLYs — precisam entrar no
    // FROM mesmo quando a coluna correspondente não está visível.
    // A busca não entra aqui: virou coluna da própria `conexos`, sem APPLY.
    const whereCols = Object.keys(filters ?? {});
    const sortCols = data.sort?.id ? [data.sort.id] : [];

    // Página: os params de offset/fetch vêm DEPOIS dos params do WHERE.
    const pOffset = `@p${whereParams.length}`;
    const pFetch = `@p${whereParams.length + 1}`;

    // Sem filtro e com ordem que sai só de `conexos`, a página é escolhida ANTES
    // dos JOINs — é o caso de navegação comum, e o que evita juntar/calcular 200
    // mil linhas para mostrar 50. Havendo filtro ou ordenação por coluna de
    // outra tabela, cai no caminho de sempre.
    const ordemBase = whereFrag ? null : ordemSoDaBase(data.sort, types);
    // Consultas de TELA (1.4.24): tempo máximo de 60 s e canceladas no banco
    // quando o navegador desiste da requisição — ver `queryDeTela`.
    const sinal = sinalDaRequisicao();
    const rows = await queryDeTela<Record<string, unknown>>(
      ordemBase
        ? // A ordem EXTERNA repete a interna (inclusive o desempate por `c.id`):
          // as 50 linhas voltam do join sem ordem garantida, e usar `orderFrag`
          // aqui deixaria empates em ordem diferente da que definiu a página.
          `select ${selectListFor(colIds)} ` +
            `${fromPaginado(colIds, ordemBase, pOffset, pFetch)} ${ordemBase}`
        : `select ${selectListFor(colIds)} ${fromFor([...colIds, ...whereCols, ...sortCols])}` +
            `${whereFrag} ${orderFrag} ` +
            `offset ${pOffset} rows fetch next ${pFetch} rows only`,
      [...whereParams, offset, data.pageSize],
      sinal,
    );

    let total = 0;
    const totals: Record<string, number | string> = {};
    if (data.withMeta) {
      // A contagem não seleciona colunas: só precisa dos APPLYs do filtro.
      const [totalRow] = await queryDeTela<{ n: number }>(
        `select count(*) as n ${fromFor(whereCols)}${whereFrag}`,
        whereParams,
        sinal,
      );
      total = Number(totalRow?.n ?? 0);

      // Um agregado por coluna, todos na MESMA consulta: N colunas
      // totalizadas custam N expressões numa passagem, não N passagens.
      const pedidos = Object.entries(data.totalizadores).filter(([id, ag]) => {
        const ce = colExprFor(id, types);
        return ce && agregadoCabe(ag, ce.type);
      });
      if (pedidos.length) {
        // A expressão de cada coluna sai numa tabela derivada e o agregado é
        // feito por fora (1.4.1): coluna que é subconsulta (Participante
        // original) não pode ficar DENTRO de um sum/min/max.
        const colunas = pedidos.map(([id], i) => `${colExprFor(id, types)!.sql} as [a${i}]`);
        const exprs = pedidos.map(([id, ag], i) => {
          const ce = { sql: `x.[a${i}]`, type: colExprFor(id, types)!.type };
          // `id` é chave livre do cliente: dobra o `]` para não escapar do alias.
          const alias = `[${id.replace(/]/g, "]]")}]`;
          // Soma/média/mín/máx de coluna nativa numérica sai em TEXTO exato,
          // como a própria coluna (ver `selectListFor`). A de usuário (`cf:*`)
          // é FLOAT (`TRY_CAST … AS FLOAT`) e em texto viraria "1.23457e+006".
          return totalEmTexto(id, ag)
            ? `${lerDecimal(sqlDoAgregado(ag, ce))} as ${alias}`
            : `${sqlDoAgregado(ag, ce)} as ${alias}`;
        });
        const [srow] = await queryDeTela<Record<string, unknown>>(
          `select ${exprs.join(", ")} from (select ${colunas.join(", ")} ` +
            `${fromFor([...pedidos.map(([id]) => id), ...whereCols])}${whereFrag}) x`,
          whereParams,
          sinal,
        );
        for (const [id, ag] of pedidos) {
          const v = srow?.[id];
          // Mín/máx de DATA volta como texto e é assim que segue para a tela;
          // o resto é número. Converter a data para Number daria NaN.
          totals[id] = totalEmTexto(id, ag)
            ? v == null
              ? ag === "soma"
                ? "0"
                : "" // média/mín/máx sem valor: a tela mostra "—"
              : String(v)
            : ag === "min" || ag === "max"
              ? mantemTipo(v)
              : Number(v ?? 0);
        }
      }
    }

    // Linha como ARRAY (ver pagina.ts): os ~120 nomes de campo iam repetidos em
    // cada uma das 200 mil linhas. O cliente remonta com `decodificarLinha`.
    const ordem = ordemDaLinha(colIds);
    return {
      cols: colIds,
      rows: rows.map((r) => codificarLinha(r, ordem)),
      total,
      totals,
    } satisfies PaginaConexos;
  });

/**
 * Valores por página da lista do filtro. Ao rolar até o fim, a tela pede a
 * próxima (`offset`, 1.4.7); até a 1.4.6 a lista parava aqui.
 */
const LIMITE_VALORES = 1000;

/**
 * Valores DISTINTOS de uma coluna, com quantas linhas têm cada um — a lista de
 * marcar do filtro, como a do Excel (1.1.7).
 *
 * Respeita a busca e os filtros das OUTRAS colunas, mas não o da própria: é o
 * que deixa reabrir o filtro e marcar de novo um valor que se tinha tirado. O
 * Excel faz igual.
 *
 * `busca` filtra a LISTA, não a grade: é o campo de pesquisa do painel. Chega
 * como o usuário digita — "1.234,5" num número, "05/2024" numa data — e é
 * comparada com o valor ESCRITO do jeito que a lista o mostra.
 */
export const listarValoresColuna = createServerFn({ method: "POST" })
  .validator(
    z.object({
      colId: z.string(),
      busca: z.string().max(200).default(""),
      /**
       * PRÉVIA das expressões ainda não aplicadas (1.1.8): em "Filtros de
       * texto", o painel mostra os valores que atendem enquanto se digita. Com
       * ela, `busca` é ignorada e a resposta traz também o total de linhas.
       */
      previa: filterValueSchema.optional(),
      /** Quantos valores a tela já tem: a resposta começa no seguinte (1.4.7). */
      offset: z.number().int().min(0).max(10_000_000).default(0),
      ...queryBaseSchema,
    }),
  )
  .handler(async ({ data }) => {
    await exigirAutenticado();
    const types = data.customColTypes as Record<string, ColType>;
    const ce = colExprFor(data.colId, types);
    if (!ce) return { itens: [] as { v: string | null; n: number }[], truncado: false, linhas: 0 };

    const outros = { ...(data.filters as Record<string, FilterValue>) };
    delete outros[data.colId];
    const bag = new ParamBag();
    const conds: string[] = [];
    const where = buildWhere(data.search, outros, bag, types);
    if (where) conds.push(where);
    if (data.previa) {
      // A MESMA tradução que o Aplicar vai usar — a prévia não pode prometer
      // um resultado diferente do que a grade vai mostrar.
      const p = buildWhere("", { [data.colId]: data.previa as FilterValue }, bag, types);
      if (p) conds.push(p);
    }

    const k = chaveDeValor(ce.sql, ce.type);
    const numerica = ce.type === "number" || ce.type === "money" || ce.type === "percent";
    const b = data.previa ? "" : data.busca.trim();
    if (b) {
      if (numerica) {
        // "1.234,5" → "1234.5": compara com o decimal escrito com ponto.
        const q = b.replace(/\./g, "").replace(",", ".");
        conds.push(`${lerDecimal(k)} like ${bag.add(`%${escapeLike(q)}%`)} escape '\\'`);
      } else if (ce.type === "date") {
        // A lista mostra DD/MM/AAAA; a chave é AAAA-MM-DD.
        const dmy = `substring(${k}, 9, 2) + '/' + substring(${k}, 6, 2) + '/' + left(${k}, 4)`;
        conds.push(`${dmy} like ${bag.add(`%${escapeLike(b)}%`)} escape '\\'`);
      } else {
        conds.push(`lower(${k}) like ${bag.add(`%${escapeLike(b.toLowerCase())}%`)} escape '\\'`);
      }
    }

    const whereCols = Object.keys(outros);
    // Agrupa sobre a tabela derivada, e não sobre a expressão (1.4.1): coluna
    // que é subconsulta (Participante original, 1.3.0) não pode ir no GROUP BY
    // — "Cannot use an aggregate or a subquery in an expression used for the
    // group by list", visto na base do cliente em 21/10/2026.
    const linhas = await query<{ v: unknown; n: number }>(
      `select ${numerica ? lerDecimal("x.k") : "x.k"} as v, count(*) as n ` +
        `from (select ${k} as k ${fromFor([data.colId, ...whereCols])}` +
        `${conds.length ? ` where ${conds.join(" and ")}` : ""}) x ` +
        // Vazias primeiro, como o "(Vazias)" no topo da lista do Excel.
        `group by x.k order by case when x.k is null then 0 else 1 end, x.k ` +
        // Um a mais que a página: é o que diz se há uma próxima.
        `offset ${data.offset} rows fetch next ${LIMITE_VALORES + 1} rows only`,
      bag.params,
    );
    const truncado = linhas.length > LIMITE_VALORES;
    // Total de linhas da prévia: somar `n` da lista erra quando ela é cortada.
    let totalLinhas: number | undefined;
    if (data.previa) {
      const t = await queryOne<{ n: number }>(
        `select count(*) as n ${fromFor([data.colId, ...whereCols])}` +
          `${conds.length ? ` where ${conds.join(" and ")}` : ""}`,
        bag.params,
      );
      totalLinhas = Number(t?.n ?? 0);
    }
    return {
      linhas: totalLinhas,
      itens: linhas.slice(0, LIMITE_VALORES).map((r) => ({
        v:
          r.v == null
            ? null
            : numerica
              ? (decimalDoBanco(r.v) ?? String(r.v))
              : r.v instanceof Date
                ? r.v.toISOString().slice(0, 10)
                : String(r.v),
        n: Number(r.n),
      })),
      truncado,
    };
  });

// Reserva um intervalo contíguo de ids via SEQUENCE conexos_id_seq (substitui o
// nextConexoId baseado em array). sp_sequence_get_range aloca o range numa só ida.
async function reservarIds(count: number): Promise<string[]> {
  const row = await queryOne<{ firstId: number | string }>(
    `declare @first sql_variant;
     exec sys.sp_sequence_get_range
       @sequence_name = N'dbo.conexos_id_seq',
       @range_size = @p0,
       @range_first_value = @first output;
     select convert(bigint, @first) as firstId;`,
    [count],
  );
  const first = Number(row?.firstId ?? 0);
  return Array.from({ length: count }, (_, i) => String(first + i));
}

export const reserveConexoIds = createServerFn({ method: "POST" })
  .validator(z.object({ count: z.number().int().min(1).max(1_000_000) }))
  .handler(async ({ data }) => {
    await exigirPermissao("conexos.editar");
    return reservarIds(data.count);
  });

/** O conexo inteiro, com o texto exato de cada DECIMAL em `_exatos`. */
async function lerConexoCompleto(id: string): Promise<Conexo | null> {
  const row = await queryOne<ConexoSelectRow & Record<string, unknown>>(
    `select ${CONEXO_SELECT_ALL}, ${CONEXO_SELECT_EXATOS} from conexos where id = @p0`,
    [id],
  );
  if (!row) return null;
  const conexo = mapConexo(row);
  const exatos: Record<string, string> = {};
  for (const [camel] of CONEXO_COLS_DECIMAL) {
    const v = row[`_x_${camel}`];
    if (typeof v === "string") exatos[camel] = decimalDoBanco(v) ?? v;
  }
  return { ...conexo, _exatos: exatos };
}

export const getConexoById = createServerFn({ method: "GET" })
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data }) => {
    await exigirAutenticado();
    return lerConexoCompleto(data.id);
  });

/**
 * Situação "Pago" do conexo, pelo mesmo critério do RF007 (`is_pago` em
 * columns-sql.ts): o NOME cadastrado, sem diferenciar maiúsculas.
 */
async function conexoEstaPago(situacaoPagamentoId: string | undefined): Promise<boolean> {
  if (!situacaoPagamentoId) return false;
  const sp = await queryOne<{ pago: number }>(
    `select case when upper(isnull(nome, N'')) = upper(N'Pago') then 1 else 0 end as pago
       from situacoes_pagamento where id = @p0`,
    [situacaoPagamentoId],
  );
  return sp?.pago === 1;
}

/**
 * Rateio de um conexo entre herdeiros (1.4.11). As regras e a conta estão em
 * `rateio.ts`; aqui só se lê, confere e grava — tudo no servidor, para que a
 * trava de conexo pago e a soma de 100% não dependam da tela.
 */
export const gerarRateioHerdeirosServidor = createServerFn({ method: "POST" })
  .validator(
    z.object({
      conexoId: z.string(),
      herdeiros: z
        .array(z.object({ pessoaId: z.string().min(1), percentual: z.number() }))
        .min(1)
        .max(50),
    }),
  )
  .handler(async ({ data }) => {
    await exigirPermissao("conexos.editar");
    const { validarRateio, montarRateio } = await import("./rateio");

    const original = await lerConexoCompleto(data.conexoId);
    if (!original) throw new ErroHttp(404, `O conexo ${data.conexoId} não existe mais.`);

    const erros = validarRateio(data.herdeiros, {
      pessoaOriginalId: original.pessoaId,
      originalPago: await conexoEstaPago(original.situacaoPagamentoId),
    });
    if (erros.length) throw new ErroHttp(400, erros.join(" "));

    const pessoaIds = [
      ...new Set([original.pessoaId, ...data.herdeiros.map((h) => h.pessoaId)]),
    ].filter((x): x is string => !!x);
    const pessoas = await query<{ id: string; nome: string; tipo: string }>(
      `select id, nome, tipo_cadastro as tipo from pessoas where id in (${pessoaIds.map((_, i) => `@p${i}`).join(", ")})`,
      pessoaIds,
    );
    const nomeDe = new Map(pessoas.map((p) => [p.id, p.nome]));
    const faltando = data.herdeiros.filter((h) => !nomeDe.has(h.pessoaId));
    if (faltando.length) {
      throw new ErroHttp(400, "Um dos herdeiros não está mais no cadastro de pessoas.");
    }
    // A tela só oferece pessoa física (1.4.13); quem decide é o servidor.
    const tipoDe = new Map(pessoas.map((p) => [p.id, p.tipo]));
    if (data.herdeiros.some((h) => tipoDe.get(h.pessoaId)?.startsWith("PJ_"))) {
      throw new ErroHttp(400, "Herdeiro precisa ser pessoa física.");
    }

    // A linha do herdeiro nasce "Em aberto" (1.4.19). Pelo nome, como o "Pago"
    // acima: o id é o de cada instalação.
    const emAberto = await queryOne<{ id: string }>(
      `select top (1) id from situacoes_pagamento
        where upper(ltrim(rtrim(nome))) = upper(N'Em aberto')
        order by case when status = 'ATIVO' then 0 else 1 end, id`,
    );
    if (!emAberto) {
      throw new ErroHttp(
        400,
        'A Situação do pagamento "Em aberto" não está cadastrada. Cadastre-a em ' +
          "Cadastros › Situações de pagamento antes de gerar o rateio.",
      );
    }

    const ids = await reservarIds(data.herdeiros.length);
    const linhas = montarRateio(
      original,
      data.herdeiros.map((h) => ({ ...h, nome: nomeDe.get(h.pessoaId) ?? "" })),
      ids,
      {
        agora: new Date().toISOString(),
        nomeOriginal: (original.pessoaId && nomeDe.get(original.pessoaId)) || "(sem participante)",
        situacaoEmAbertoId: emAberto.id,
      },
    );
    const rows = linhas.map((l) => conexoToRow(conexoSchema.parse(l)));
    await withTransaction(async (tx) => {
      for (const row of rows) {
        const { text, params } = buildConexoUpsert(row);
        await tx.execute(text, params);
      }
    });
    const { recalcularConexos } = await import("./recalculo");
    await recalcularConexos({ tipo: "conexos", ids });
    return { ids, produtoId: original.produtoId, origem: original.origem };
  });

const gravacaoConexoSchema = z.object({
  id: z.string(),
  patch: conexoSchema.partial(),
  /**
   * A versão (`atualizado_em`) que quem editou tinha na tela.
   *
   * Opcional porque nem todo chamador edita "o que estava vendo": a
   * duplicação, o rateio e o estorno montam a linha a partir de dados que
   * acabaram de ler no mesmo passo. Quem NÃO manda abre mão da arbitragem
   * e volta ao comportamento antigo — por isso a edição de célula, que é
   * onde duas pessoas se encontram, manda sempre.
   */
  versao: z.string().optional(),
  /**
   * Qual CÉLULA da grade está sendo gravada (`totalPagoElenco`, `papel`…).
   *
   * Serve só para a trava de presença. Opcional porque quem grava fora da
   * grade — formulário, rateio, estorno — não tem célula nenhuma.
   */
  celula: z.string().max(200).optional(),
});

/**
 * O UPDATE condicional de UM conexo, com a trava de presença e a versão. Vive
 * fora do server function porque a gravação em LOTE (colar, desfazer) faz o
 * mesmo por linha e recalcula as `calc_*` uma vez só no fim — `recalcular`
 * desligado devolve `versao: null`, e quem chamou relê as versões depois.
 */
async function gravarCamposConexo(
  userId: string,
  data: z.infer<typeof gravacaoConexoSchema>,
  recalcular = true,
): Promise<{ versao: string | null }> {
  /**
   * A trava de presença, conferida no SERVIDOR.
   *
   * A borda colorida na tela é aviso; ela não impede nada sozinha — o
   * navegador do outro lado pode simplesmente não desenhá-la. Quem recusa de
   * fato é isto aqui.
   *
   * ⚠️ E mesmo isto é CONFORTO, não garantia: `celula` vem do cliente, então
   * um cliente que a omita passa por cima da trava. Quem garante que ninguém
   * perde trabalho é a versão da linha, logo abaixo — ela não depende de o
   * cliente colaborar. Endurecer a trava (deduzir a célula do `patch`) daria
   * uma segurança que ela não precisa ter e um acoplamento que ela não
   * precisa ter: são dois mecanismos, com dois papéis.
   */
  if (data.celula) {
    const { donoDaCelula } = await import("./presenca-registro");
    const dono = donoDaCelula(data.id, data.celula, userId);
    if (dono) {
      throw new ErroHttp(
        409,
        mensagemDeConflito(`${dono.nome} está editando esta célula. Nada foi gravado.`),
      );
    }
  }
  const bag = new ParamBag();
  const sets: string[] = [];
  for (const [k, v] of Object.entries(data.patch)) {
    if (k === "id" || v === undefined) continue;
    const db = CONEXO_DB_BY_CAMEL[k];
    if (!db) continue;
    if (CONEXO_FLOAT_DB.has(db)) {
      sets.push(atribuirDecimal(db, bag.add(paramDecimal(v, db)), v));
      continue;
    }
    const val = k === "customFields" ? (v == null ? null : JSON.stringify(v)) : v;
    sets.push(`${db} = ${bag.add(val)}`);
  }
  if (!sets.length) return { versao: data.versao ?? null };

  // A coluna não tem trigger (migração 014 explica por quê): quem grava é
  // quem a atualiza. Vai no mesmo UPDATE para não abrir uma janela entre a
  // gravação e a nova versão.
  sets.push(`atualizado_em = sysdatetimeoffset()`);

  const pId = bag.add(data.id);
  let where = `id = ${pId}`;
  if (data.versao !== undefined) {
    // Comparar DATETIMEOFFSET com o texto ISO que voltou do cliente. O
    // `convert` com estilo 127 é o que lê o ISO 8601 com fuso sem depender do
    // idioma da sessão do SQL Server — sem ele, um servidor em português
    // recusaria a string e o UPDATE nunca casaria.
    where += ` and atualizado_em = convert(datetimeoffset(3), ${bag.add(data.versao)}, 127)`;
  }

  const afetadas = await execute(
    `update conexos set ${sets.join(", ")} where ${where}`,
    bag.params,
  );

  if (afetadas === 0) {
    // Nenhuma linha casou. Ou a versão envelheceu (alguém gravou antes), ou
    // o conexo sumiu — a mensagem é diferente em cada caso, e vale distinguir.
    //
    // 409 e não 500: o `src/start.ts` repassa erro que tem `statusCode` em
    // vez de trocá-lo pela página de erro genérica, então a frase chega à
    // tela. É a mesma mecânica que `colunas-usuario-actions` já usa.
    const ainda = await queryOne<{ v: string }>(
      `select convert(varchar(33), atualizado_em, 127) as v from conexos where id = @p0`,
      [data.id],
    );
    throw new ErroHttp(
      409,
      mensagemDeConflito(
        ainda
          ? "Outra pessoa alterou este conexo enquanto você editava. Nada foi gravado."
          : "Este conexo não existe mais.",
      ),
    );
  }

  // As colunas `calc_*` são materializadas: sem isto a grade mostraria o
  // valor de antes da edição. Uma linha só — sai em milissegundos.
  if (!recalcular) return { versao: null };
  const { recalcularConexos } = await import("./recalculo");
  await recalcularConexos({ tipo: "conexos", ids: [data.id] });

  // A versão nova volta para a tela poder gravar de novo sem recarregar.
  // Mesma conversão de `LEAN_EXPR._versao`: a versão é string opaca em todo o
  // caminho, nunca um `Date`.
  const novo = await queryOne<{ v: string }>(
    `select convert(varchar(33), atualizado_em, 127) as v from conexos where id = @p0`,
    [data.id],
  );
  return { versao: novo?.v ?? null };
}

/**
 * Atualização PARCIAL de um conexo (só os campos informados). `undefined` é
 * ignorado; `null` limpa o campo.
 *
 * NOTA (`conexos.bloqueado`): a coluna existe (`BIT DEFAULT 0`) mas está
 * DORMENTE — nada no sistema a marca `true` e não há tela de bloquear/desbloquear.
 * Por isso não há guarda de "não editar bloqueado" aqui. Quando a trava for
 * ligada, é neste handler (e em `deleteConexosByIds`) que ela entra: recusar o
 * UPDATE/DELETE quando `coalesce(bloqueado,0)=1`, isentando o próprio toggle.
 */
export const updateConexoFields = createServerFn({ method: "POST" })
  .validator(gravacaoConexoSchema)
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("conexos.editar");
    return gravarCamposConexo(sessao.userId, data);
  });

/**
 * Várias células de vários conexos numa ida só (1.1.7): colar um bloco, colar
 * uma coluna inteira, desfazer uma colagem.
 *
 * Cada linha continua com a SUA versão e a sua trava, como na edição de uma
 * célula: um conflito numa linha não derruba as outras — volta na lista de
 * conflitos, e a tela diz quais ficaram de fora. O recálculo das `calc_*` é
 * um só, sobre todas as linhas gravadas: recalcular linha a linha custaria
 * uma ida ao banco por célula colada.
 */
export const updateConexoFieldsLote = createServerFn({ method: "POST" })
  .validator(z.object({ itens: z.array(gravacaoConexoSchema).min(1).max(20_000) }))
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("conexos.editar");
    const gravados: string[] = [];
    const conflitos: { id: string; mensagem: string }[] = [];
    for (const item of data.itens) {
      try {
        await gravarCamposConexo(sessao.userId, item, false);
        gravados.push(item.id);
      } catch (e) {
        if (e instanceof ErroHttp && e.statusCode === 409) {
          conflitos.push({ id: item.id, mensagem: e.message });
          continue;
        }
        throw e;
      }
    }
    const versoes: Record<string, string> = {};
    if (gravados.length) {
      const { recalcularConexos } = await import("./recalculo");
      await recalcularConexos({ tipo: "conexos", ids: gravados });
      for (const lote of chunks(gravados, 1000)) {
        const rows = await query<{ id: string; v: string }>(
          `select id, convert(varchar(33), atualizado_em, 127) as v from conexos ` +
            `where id in (select value from openjson(@p0))`,
          [JSON.stringify(lote)],
        );
        for (const r of rows) versoes[r.id] = r.v;
      }
    }
    return { versoes, conflitos };
  });

/** Há outro conexo (≠ excludingId) usando este elenco_item? (poda no delete) */
export const isElencoItemStillUsed = createServerFn({ method: "GET" })
  .validator(z.object({ elencoItemId: z.string(), excludingId: z.string().optional() }))
  .handler(async ({ data }) => {
    await exigirAutenticado();
    const bag = new ParamBag();
    let text = `select count(*) as n from conexos where elenco_item_id = ${bag.add(data.elencoItemId)}`;
    if (data.excludingId) text += ` and id <> ${bag.add(data.excludingId)}`;
    const row = await queryOne<{ n: number }>(text, bag.params);
    return (row?.n ?? 0) > 0;
  });

export const listConexosAudit = createServerFn({ method: "GET" })
  .validator(z.object({ limit: z.number().int().positive().max(5000).optional() }))
  .handler(async ({ data }) => {
    await exigirAutenticado();
    const rows = await query<AuditSelectRow>(
      `select top (@p0) ${AUDIT_SELECT_ALL},
              case when exists (select 1 from conexos_audit_arquivo f where f.audit_id = conexos_audit.id)
                   then 1 else 0 end as [temArquivo]
         from conexos_audit order by criado_em desc`,
      [data.limit ?? 1000],
    );
    return rows.map(mapAudit);
  });

// A planilha guardada de cada carga entra pelo SERVIDOR, no envio, e sai pela
// rota `CAMINHO_PLANILHA_AUDITORIA` (`rota-planilha.ts`, 1.1.15). Os dois
// server functions que havia aqui — o navegador reenviando o arquivo em base64
// no fim da carga, e o download em base64 dentro de JSON — saíram.

export const upsertConexo = createServerFn({ method: "POST" })
  .validator(conexoSchema)
  .handler(async ({ data }) => {
    await exigirPermissao("conexos.editar");
    const { text, params } = buildConexoUpsert(conexoToRow(data));
    await execute(text, params);
    // Colunas `calc_*` são materializadas — conexo novo/alterado nasce sem elas.
    const { recalcularConexos } = await import("./recalculo");
    await recalcularConexos({ tipo: "conexos", ids: [data.id] });
  });

export const upsertConexosBatch = createServerFn({ method: "POST" })
  .validator(z.array(conexoSchema))
  .handler(async ({ data }) => {
    await exigirPermissao("conexos.editar");
    if (data.length === 0) return;
    const rows = data.map(conexoToRow);
    await withTransaction(async (tx) => {
      for (const row of rows) {
        const { text, params } = buildConexoUpsert(row);
        await tx.execute(text, params);
      }
    });
    // Colunas `calc_*` são materializadas — conexo novo/alterado nasce sem elas.
    const { recalcularConexos } = await import("./recalculo");
    await recalcularConexos({ tipo: "conexos", ids: data.map((c) => c.id) });
  });

/**
 * Inserção em massa de conexos NOVOS via bulk copy (TDS) — ~10× mais rápido que
 * INSERTs e sem o teto de 2100 parâmetros. Só insere (ids devem ser inéditos,
 * ex.: reservados por reserveConexoIds). É o caminho da importação de 200k.
 */
export const bulkInsertConexos = createServerFn({ method: "POST" })
  .validator(z.array(conexoSchema))
  .handler(async ({ data }) => {
    await exigirPermissao("conexos.importar");
    if (data.length === 0) return;
    const rows = data.map((c) => conexoToBulkRow(conexoToRow(c)));
    await bulkInsert("conexos", CONEXO_BULK_COLUMNS, rows);
    // Colunas `calc_*` são materializadas — conexo novo/alterado nasce sem elas.
    const { recalcularConexos } = await import("./recalculo");
    await recalcularConexos({ tipo: "conexos", ids: data.map((c) => c.id) });
  });

/** Inserção em massa de registros de auditoria (importação). */
export const bulkInsertAudit = createServerFn({ method: "POST" })
  .validator(z.array(auditSchema))
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("conexos.importar");
    if (data.length === 0) return;
    await insertAuditIgnore(
      data.map((a) => auditToRow(a, sessao)),
      execute,
    );
  });

export const deleteConexosByIds = createServerFn({ method: "POST" })
  .validator(z.object({ ids: z.array(z.string()) }))
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("conexos.editar");
    if (data.ids.length === 0) return { lote: "", excluidos: [] as string[] };
    // O id de um conexo EXCLUÍDO não volta a ser usado (regra da 1.1.7): ele
    // fica em `conexos_excluidos`, e a numeração da importação o conta como
    // ocupado. Desde a 1.1.11 a linha vai junto, INTEIRA, para o Ctrl+Z poder
    // restaurá-la (`restaurarConexosExcluidos`). Ver `exclusao-conexos.ts`.
    const { excluirComCopia } = await import("./exclusao-conexos");
    return excluirComCopia(data.ids, sessao.userId, "EXCLUSAO");
  });

/**
 * Ctrl+Z de uma exclusão, e Ctrl+Y de uma inclusão desfeita (1.1.11): põe de
 * volta, com os mesmos IDs e todos os campos, os conexos que um lote apagou.
 */
export const restaurarConexosExcluidos = createServerFn({ method: "POST" })
  .validator(z.object({ lote: z.string().min(1).max(40) }))
  .handler(async ({ data }) => {
    await exigirPermissao("conexos.editar");
    const { restaurarLote } = await import("./exclusao-conexos");
    const r = await restaurarLote(data.lote);
    // As `calc_*` voltaram como estavam no dia da exclusão; um cadastro
    // (contrato, produto) pode ter mudado desde então.
    if (r.restaurados.length) {
      const { recalcularConexos } = await import("./recalculo");
      await recalcularConexos({ tipo: "conexos", ids: r.restaurados });
    }
    return r;
  });

/** Impressão digital do conteúdo dos conexos — ver `assinaturas` em `exclusao-conexos.ts`. */
export const assinaturaConexos = createServerFn({ method: "POST" })
  .validator(z.object({ ids: z.array(z.string()).max(20_000) }))
  .handler(async ({ data }) => {
    await exigirPermissao("conexos.editar");
    const { assinaturas } = await import("./exclusao-conexos");
    return assinaturas(data.ids);
  });

/**
 * Ctrl+Z de uma inclusão (colar como novas linhas, 1.1.11).
 *
 * `modo`:
 *  - "conferir": se alguma linha nova mudou depois da inclusão (a assinatura
 *    não bate — foi outra pessoa, ou outra ação fora da pilha), NÃO apaga
 *    nada e devolve quais mudaram, para a tela perguntar;
 *  - "todos": apaga todas, mudadas ou não;
 *  - "naoAlterados": apaga só as que continuam como foram incluídas.
 *
 * Os números voltam a ficar livres (desfazer não é excluir); a cópia fica para
 * o Ctrl+Y recriar as linhas.
 */
export const desfazerInclusaoConexos = createServerFn({ method: "POST" })
  .validator(
    z.object({
      itens: z.array(z.object({ id: z.string(), assinatura: z.string() })).max(20_000),
      modo: z.enum(["conferir", "todos", "naoAlterados"]),
    }),
  )
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("conexos.editar");
    const { assinaturas, excluirComCopia } = await import("./exclusao-conexos");
    const atuais = await assinaturas(data.itens.map((i) => i.id));
    const alterados = data.itens
      .filter((i) => atuais[i.id] !== undefined && atuais[i.id] !== i.assinatura)
      .map((i) => i.id);
    if (alterados.length && data.modo === "conferir") {
      return { alterados, lote: "", desfeitos: [] as string[] };
    }
    const fora = new Set(data.modo === "naoAlterados" ? alterados : []);
    const alvo = data.itens
      .map((i) => i.id)
      .filter((id) => atuais[id] !== undefined && !fora.has(id));
    if (!alvo.length) return { alterados, lote: "", desfeitos: [] as string[] };
    const r = await excluirComCopia(alvo, sessao.userId, "INCLUSAO_DESFEITA");
    // Devolve os números: se ninguém reservou outro depois destes, a próxima
    // inclusão continua do último ID que existe + 1, como se a inclusão não
    // tivesse acontecido. Se reservou (outra inclusão, uma carga), a sequence
    // fica onde está — recuá-la daria a dois o mesmo número.
    // `reduce`, não `Math.max(...)`: com milhares de excluídos o spread estoura a pilha.
    const maior = r.excluidos
      .map(Number)
      .filter(Number.isSafeInteger)
      .reduce((a, b) => Math.max(a, b), -Infinity);
    if (Number.isFinite(maior)) {
      const atual = await queryOne<{ v: number | string | null }>(
        `select convert(bigint, current_value) as v from sys.sequences where name = 'conexos_id_seq'`,
      );
      if (Number(atual?.v) === maior) {
        const { alinharSequenceDeConexos } = await import("./sequencia-ids");
        await alinharSequenceDeConexos();
      }
    }
    return { alterados, lote: r.lote, desfeitos: r.excluidos };
  });

/**
 * Remove conexos de um produto por origem (e opcionalmente por reexibicaoId) e
 * insere os novos — tudo em uma transação para garantir atomicidade.
 */
export const substituirConexos = createServerFn({ method: "POST" })
  .validator(
    z.object({
      produtoId: z.string(),
      origem: z.enum(["VENDA", "REEXIBICAO"]),
      reexibicaoId: z.string().optional().nullable(),
      novos: z.array(conexoSchema),
      auditEntry: auditSchema,
    }),
  )
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("conexos.editar");
    const { registrarExcluidos } = await import("./sequencia-ids");
    const { atributosEmVigor, chaveRegeracao, trocasEmVigor, reaplicarTrocas } =
      await import("./troca-participante");
    await withTransaction(async (tx) => {
      // Participante trocado (1.3.0) no conexo que vai sair: o conexo novo
      // equivalente recebe a troca de volta — e as regras de conexos futuros da
      // obra valem para os demais. Lido ANTES do DELETE.
      const antigas = await trocasEmVigor(
        tx,
        data.produtoId,
        data.origem,
        data.reexibicaoId ?? null,
      );
      const antigasContratado = await trocasEmVigor(
        tx,
        data.produtoId,
        data.origem,
        data.reexibicaoId ?? null,
        "CONTRATADO",
      );
      // Observações, Ordem, Data base e Orçamento são do conexo (1.4.13): o que
      // foi editado no antigo volta no equivalente novo.
      const atributos = await atributosEmVigor(
        tx,
        data.produtoId,
        data.origem,
        data.reexibicaoId ?? null,
      );
      const novos = data.novos.map((n) => {
        const a = atributos.get(
          chaveRegeracao(n.elencoItemId ?? null, n.origem, n.reexibicaoId ?? null),
        );
        return a ? { ...n, ...a } : n;
      });
      const delBag = new ParamBag();
      let cond = `produto_id = ${delBag.add(data.produtoId)} and origem = ${delBag.add(data.origem)}`;
      if (data.reexibicaoId) cond += ` and reexibicao_id = ${delBag.add(data.reexibicaoId)}`;
      // Os conexos antigos SAEM e os novos nascem com outros ids: os antigos
      // contam como excluídos e o número deles não volta (ver `sequencia-ids.ts`).
      const saida = registrarExcluidos(delBag.add(sessao.userId), delBag.add("REGERACAO"));
      await tx.execute(`delete from conexos ${saida} where ${cond}`, delBag.params);

      if (novos.length > 0) {
        await insertConexosChunked(novos.map(conexoToRow), tx.execute);
      }

      await insertAuditIgnore([auditToRow(data.auditEntry, sessao)], tx.execute);
      // O recálculo logo abaixo cobre todos os novos, trocados inclusive.
      const quem = { login: sessao.login, nome: sessao.nome || sessao.login };
      await reaplicarTrocas(tx, data.produtoId, data.novos, antigas, quem);
      await reaplicarTrocas(tx, data.produtoId, data.novos, antigasContratado, quem, "CONTRATADO");
    });

    // Colunas `calc_*` (e `calc_busca`) são materializadas: o conexo recém-gerado
    // nasce sem elas. Sem este recálculo ele soma zero nos totalizadores e fica
    // invisível para a busca até outra operação disparar a materialização.
    if (data.novos.length > 0) {
      const { recalcularConexos } = await import("./recalculo");
      await recalcularConexos({ tipo: "conexos", ids: data.novos.map((c) => c.id) });
    }
  });

export const upsertConexoAudit = createServerFn({ method: "POST" })
  .validator(auditSchema)
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("conexos.editar");
    await insertAuditIgnore([auditToRow(data, sessao)], execute);
  });

// ─── Memória de cálculo (RF007) ───────────────────────────────────────────────
//
// Insumos de UMA linha, para o painel que explica o cálculo com os números
// reais. Traz os operandos CRUS — não as expressões calculadas — porque quem
// calcula é `computeCalculados` no cliente, o mesmo motor da grade. Assim o
// painel não vira uma terceira implementação da fórmula.
//
// Os aliases (c, p, csa, cv, lic, rx, fn, sp, od) e o COALESCE do cliente
// espelham FROM_CALC de recalculo.ts e PARTE_UNIFICADA de columns-sql.ts.

export const getInsumosCalculo = createServerFn({ method: "GET" })
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data }) => {
    await exigirAutenticado();
    const row = await queryOne<{
      origemDespesaNome: string | null;
      situacaoNome: string | null;
      considerar: string | null;
      funcao: string | null;
      obra: string | null;
      cliente: string | null;
      instrumentoLicenciamento: string | null;
      dataReexibicao: string | null;
      vendaBruta: number | null;
      taxaConversao: number | null;
      deducoes: number | null;
      percSobreVenda: number | null;
      percSobreReexibicao: number | null;
      percSobreReexibicaoParcial: number | null;
      totalMediaAplicacaoPeriodo: number | null;
      totalPagoElenco: number | null;
      mediaUltimas12: number | null;
      valorRetribuicaoMensal: number | null;
      numeroCapitulos: number | null;
      capitulosReexibidos: number | null;
      variacao: number | null;
      origem: string | null;
    }>(
      `select top 1
         od.nome                                as origemDespesaNome,
         sp.nome                                as situacaoNome,
         JSON_VALUE(fn.extra, '$.considerar')   as considerar,
         fn.nome                                as funcao,
         p.titulo                               as obra,
         COALESCE(pv_ctt.nome, ps_ctt.nome)     as cliente,
         cv.instrumento_licenciamento           as instrumentoLicenciamento,
         rx.data                                as dataReexibicao,
         c.venda_bruta                          as vendaBruta,
         c.taxa_conversao                       as taxaConversao,
         c.deducoes                             as deducoes,
         ${PCT_VENDA_EFETIVO}                   as percSobreVenda,
         ${PCT_REEX_EFETIVO}                    as percSobreReexibicao,
         ${PCT_REEX_PARCIAL_EFETIVO}            as percSobreReexibicaoParcial,
         c.total_media_aplicacao_periodo        as totalMediaAplicacaoPeriodo,
         c.total_pago_aplicacao_elenco          as totalPagoElenco,
         c.media_ultimas_12                     as mediaUltimas12,
         c.valor_retribuicao_mensal             as valorRetribuicaoMensal,
         p.numero_capitulos                     as numeroCapitulos,
         c.capitulos_reexibidos                 as capitulosReexibidos,
         c.variacao                             as variacao,
         c.origem                               as origem
       from conexos c
       join produtos p on p.id = c.produto_id
       left join contratos csa on csa.id = c.contrato_id
       left join funcoes fn on fn.id = c.funcao_id
       left join reexibicoes rx on rx.id = c.reexibicao_id
       left join licenciamentos lic on lic.id = c.licenciamento_id
       left join contratos cv on cv.id = lic.contrato_id
       left join situacoes_pagamento sp on sp.id = c.situacao_pagamento_id
       left join origem_despesa od on od.id = c.origem_despesa_id
       outer apply (select top 1 pe1.nome as nome from contrato_partes cp1
                    join pessoas pe1 on pe1.id = cp1.pessoa_id
                    where cp1.contrato_id = cv.id and cp1.papel = 'CONTRATANTE'
                    order by cp1.id) pv_ctt
       outer apply (select top 1 pe2.nome as nome from contrato_partes cp2
                    join pessoas pe2 on pe2.id = cp2.pessoa_id
                    where cp2.contrato_id = csa.id and cp2.papel = 'CONTRATANTE'
                    order by cp2.id) ps_ctt
       where c.id = @p0`,
      [data.id],
    );
    if (!row) return null;

    // Origem da despesa pode não estar vinculada: cai no rótulo da origem
    // técnica do conexo, como resolveOrigemDespesa faz em derive.ts.
    const fallback = row.origem === "VENDA" ? "Venda" : "Reexibição";

    return {
      origemDespesaNome: row.origemDespesaNome || fallback,
      situacaoNome: row.situacaoNome ?? "",
      considerar: row.considerar ?? undefined,
      funcao: row.funcao ?? "",
      obra: row.obra ?? "",
      cliente: row.cliente ?? "",
      instrumentoLicenciamento: row.instrumentoLicenciamento ?? "",
      dataReexibicao: row.dataReexibicao ?? null,
      vendaBruta: row.vendaBruta,
      taxaConversao: row.taxaConversao,
      deducoes: row.deducoes,
      percSobreVenda: row.percSobreVenda,
      percSobreReexibicao: row.percSobreReexibicao,
      percSobreReexibicaoParcial: row.percSobreReexibicaoParcial,
      totalMediaAplicacaoPeriodo: row.totalMediaAplicacaoPeriodo,
      totalPagoElenco: row.totalPagoElenco,
      mediaUltimas12: row.mediaUltimas12,
      valorRetribuicaoMensal: row.valorRetribuicaoMensal,
      numeroCapitulos: row.numeroCapitulos,
      capitulosReexibidos: row.capitulosReexibidos,
      variacao: row.variacao,
    };
  });
