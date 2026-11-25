/**
 * Conexos — a parte que só roda no SERVIDOR (1.4.25).
 *
 * Tudo aqui morava em `actions.ts`, junto dos server functions e fora de
 * qualquer handler: o mapa das colunas do banco, a montagem das consultas da
 * grade, a conversão das linhas, a gravação. Como aquele arquivo também é lido
 * pelo navegador, isso tudo ia para o pacote da tela de Conexos — inclusive as
 * expressões SQL de cada coluna. O código é o mesmo, movido sem alteração; os
 * handlers o carregam por `import()`, que só existe no servidor.
 *
 * ⚠️ Não importe este arquivo de um componente nem do topo de um
 * `*-actions.ts` (a não ser por `import type`): é o que o faria voltar para o
 * pacote da tela. `npm run check:pacote` reprova se isso acontecer.
 */
import { z } from "zod";
import { queryOne, execute, type BulkColumn } from "@/db/client";
import type { Conexo, ConexoAudit, OrigemConexo } from "./types";
import type { BaseCalculoTipo } from "./types";
import type { ConexoRow } from "./derive";
import {
  CONEXO_COLUMNS,
  BLOQUEADO_EXPR,
  COLUNA_BUSCA,
  buildApplies,
  ordemDaColuna,
  resolveColMeta,
  type ColType,
} from "./columns-sql";
import { buildColumnFilter, escapeLike, ParamBag, type FilterValue } from "./filter-sql";
import { decimalDoBanco } from "@/lib/decimal";
import { atribuirDecimal, COLUNAS_DECIMAL, lerDecimal, paramDecimal } from "@/lib/decimal-sql";
import { LEAN_RAW, LEAN_EXPR } from "./pagina";
import { ErroHttp, type Sessao } from "@/lib/auth/sessao";
import { mensagemDeConflito } from "./conflito";
import type { Agregado, auditSchema, conexoSchema, gravacaoConexoSchema } from "./actions";

// ─── Mapa coluna camelCase → coluna física (snake_case) ──────────────────────
// Fonte única para inserts/updates/upserts de conexos. Ordem usada nos INSERTs.
export const CONEXO_COLS = [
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

export const CONEXO_DB_BY_CAMEL: Record<string, string> = Object.fromEntries(CONEXO_COLS);

export const CONEXO_SELECT_ALL = CONEXO_COLS.map(([camel, db]) => `${db} as [${camel}]`).join(", ");

/** As colunas numéricas (DECIMAL) de `conexos`, e o SELECT delas em texto exato. */
export const CONEXO_COLS_DECIMAL = CONEXO_COLS.filter(([, db]) => COLUNAS_DECIMAL.has(db));

export const CONEXO_SELECT_EXATOS = CONEXO_COLS_DECIMAL.map(
  ([camel, db]) => `${lerDecimal(db)} as [_x_${camel}]`,
).join(", ");

export const AUDIT_COLS = [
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

export const AUDIT_SELECT_ALL = AUDIT_COLS.map(([camel, db]) => `${db} as [${camel}]`).join(", ");

// Spec de tipos para o bulk copy de conexos (importação em massa).
export const CONEXO_FLOAT_DB = new Set([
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

export const CONEXO_NOT_NULL_DB = new Set(["id", "produto_id", "origem", "criado_em"]);

export const CONEXO_TEXT_MAX_DB = new Set(["observacoes", "motivo_complemento", "custom_fields"]);

export const CONEXO_BULK_COLUMNS: BulkColumn[] = CONEXO_COLS.map(([, db]): BulkColumn => {
  const nullable = !CONEXO_NOT_NULL_DB.has(db);
  if (db === "criado_em") return { name: db, type: "datetimeoffset", nullable: false };
  if (db === "bloqueado") return { name: db, type: "bit", nullable: true };
  if (CONEXO_FLOAT_DB.has(db)) return { name: db, type: "float", nullable };
  return { name: db, type: CONEXO_TEXT_MAX_DB.has(db) ? "nvarcharmax" : "nvarchar", nullable };
});

// ─── Tipos de linha (SELECT) ─────────────────────────────────────────────────
// Refletem o que o driver mssql devolve: snake→camel via alias, timestamps como
// Date, BIT como boolean, NVARCHAR(MAX) JSON (custom_fields) como string.

export interface ConexoSelectRow {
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

export interface AuditSelectRow {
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

export function toIso(valor: Date | string): string {
  return valor instanceof Date ? valor.toISOString() : String(valor);
}

export function parseCustomFields(
  valor: unknown,
): Record<string, string | number | boolean | null> | undefined {
  if (valor == null || valor === "") return undefined;
  if (typeof valor === "object") return valor as Record<string, string | number | boolean | null>;
  try {
    return JSON.parse(valor as string) as Record<string, string | number | boolean | null>;
  } catch {
    return undefined;
  }
}

export function mapConexo(row: ConexoSelectRow): Conexo {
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
export type CampoAudit = (typeof AUDIT_COLS)[number][0];

/**
 * O `satisfies Record<CampoAudit, unknown>` é o que impede o erro que a coluna
 * "Duração" sofreu: `duracao_ms` era gravada, era selecionada e a tela sabia
 * exibi-la, mas ESTE mapeamento não a copiava — e como o campo é opcional em
 * `ConexoAudit`, nada reclamava. A tela mostrava "—" para todo mundo.
 *
 * Agora omitir qualquer coluna de `AUDIT_COLS` aqui não compila.
 */
export function mapAudit(row: AuditSelectRow): ConexoAudit {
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
export function conexoToRow(conexo: z.infer<typeof conexoSchema>): Record<string, unknown> {
  return {
    id: conexo.id,
    produtoId: conexo.produtoId,
    contratoId: conexo.contratoId || null,
    elencoItemId: conexo.elencoItemId || null,
    pessoaId: conexo.pessoaId || null,
    funcaoId: conexo.funcaoId || null,
    papel: conexo.papel || null,
    origem: conexo.origem,
    licenciamentoId: conexo.licenciamentoId ?? null,
    reexibicaoId: conexo.reexibicaoId ?? null,
    criadoEm: new Date(conexo.criadoEm),
    bloqueado: conexo.bloqueado ?? null,
    complementoDeId: conexo.complementoDeId ?? null,
    motivoComplemento: conexo.motivoComplemento ?? null,
    dataInicioGravacao: conexo.dataInicioGravacao ?? null,
    orcamentoId: conexo.orcamentoId ?? null,
    origemDespesaId: conexo.origemDespesaId ?? null,
    tipoSolicitacaoId: conexo.tipoSolicitacaoId ?? null,
    situacaoPagamentoId: conexo.situacaoPagamentoId ?? null,
    indiceReajusteId: conexo.indiceReajusteId ?? null,
    empresaContratadaId: conexo.empresaContratadaId ?? null,
    favorecidoPessoaId: conexo.favorecidoPessoaId ?? null,
    dataBase: conexo.dataBase ?? null,
    cnpjCpf: conexo.cnpjCpf ?? null,
    numeroAP: conexo.numeroAP ?? null,
    dataSolicitacao: conexo.dataSolicitacao ?? null,
    dataBaseAtualizacao: conexo.dataBaseAtualizacao ?? null,
    territorioExibicaoId: conexo.territorioExibicaoId ?? null,
    observacoes: conexo.observacoes ?? null,
    formaParticipacao: conexo.formaParticipacao ?? null,
    ordem: conexo.ordem ?? null,
    baseCalculoTipo: conexo.baseCalculoTipo ?? null,
    baseCalculo: conexo.baseCalculo ?? null,
    mediaCriacaoDirecao: conexo.mediaCriacaoDirecao ?? null,
    percSobreVenda: conexo.percSobreVenda ?? null,
    percSobreReexibicao: conexo.percSobreReexibicao ?? null,
    percSobreReexibicaoParcial: conexo.percSobreReexibicaoParcial ?? null,
    percCalculado: conexo.percCalculado ?? null,
    mediaUltimas12: conexo.mediaUltimas12 ?? null,
    valorRetribuicaoMensal: conexo.valorRetribuicaoMensal ?? null,
    totalPagoAplicacao: conexo.totalPagoAplicacao ?? null,
    totalPagoAplicacaoElenco: conexo.totalPagoAplicacaoElenco ?? null,
    vendaBruta: conexo.vendaBruta ?? null,
    taxaConversao: conexo.taxaConversao ?? null,
    deducoes: conexo.deducoes ?? null,
    capitulosReexibidos: conexo.capitulosReexibidos ?? null,
    totalMediaAplicacaoPeriodo: conexo.totalMediaAplicacaoPeriodo ?? null,
    aplicacaoInicio: conexo.aplicacaoInicio ?? null,
    aplicacaoTermino: conexo.aplicacaoTermino ?? null,
    totalPagarReexibicao: conexo.totalPagarReexibicao ?? null,
    totalPagarVenda: conexo.totalPagarVenda ?? null,
    valorPagarReexibicaoDirCriacao: conexo.valorPagarReexibicaoDirCriacao ?? null,
    valorPagarReexibicaoElenco: conexo.valorPagarReexibicaoElenco ?? null,
    valorPagarVendaDirCriacao: conexo.valorPagarVendaDirCriacao ?? null,
    valorPagarVendaElenco: conexo.valorPagarVendaElenco ?? null,
    valorPago: conexo.valorPago ?? null,
    valorAtualizadoReexibicao: conexo.valorAtualizadoReexibicao ?? null,
    valorAtualizadoReexibicaoMesCorrente: conexo.valorAtualizadoReexibicaoMesCorrente ?? null,
    valorAtualizadoVenda: conexo.valorAtualizadoVenda ?? null,
    valorVariacaoReexibicao: conexo.valorVariacaoReexibicao ?? null,
    valorVariacaoVenda: conexo.valorVariacaoVenda ?? null,
    variacao: conexo.variacao ?? null,
    dcBruto: conexo.dcBruto ?? null,
    dcAbertoAte: conexo.dcAbertoAte ?? null,
    dcAberto: conexo.dcAberto ?? null,
    dcPagos: conexo.dcPagos ?? null,
    customFields: conexo.customFields ?? null,
  };
}

// Valor de bind para uma coluna: custom_fields vai como JSON serializado.
export function conexoBindValue(camel: string, row: Record<string, unknown>): unknown {
  const valor = row[camel];
  if (camel === "customFields") return valor == null ? null : JSON.stringify(valor);
  if (CONEXO_FLOAT_DB.has(CONEXO_DB_BY_CAMEL[camel] ?? ""))
    return paramDecimal(valor, CONEXO_DB_BY_CAMEL[camel]);
  return valor ?? null;
}

// Linha no formato do bulk copy: chaveada pela coluna física (snake_case).
export function conexoToBulkRow(row: Record<string, unknown>): Record<string, unknown> {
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
/**
 * A data do registro de auditoria (1.4.28). O navegador manda a hora em que a
 * ação aconteceu, e a ordem entre registros do mesmo lote depende dela; mas uma
 * data mais de 5 minutos longe da hora do servidor (registro "retroativo", ou
 * inválida) vira a hora do servidor.
 */
function dataDoRegistro(enviada: string): Date {
  const agora = Date.now();
  const instante = new Date(enviada).getTime();
  return Number.isFinite(instante) && Math.abs(instante - agora) <= 5 * 60_000
    ? new Date(instante)
    : new Date(agora);
}

export function auditToRow(
  auditoria: z.infer<typeof auditSchema>,
  sessao: Sessao,
): Record<string, unknown> {
  return {
    id: auditoria.id,
    produtoId: auditoria.produtoId,
    origem: auditoria.origem,
    quantidade: auditoria.quantidade,
    detalhes: auditoria.detalhes ?? null,
    criadoEm: dataDoRegistro(auditoria.criadoEm),
    usuario: sessao.login,
    usuarioNome: sessao.nome || sessao.login,
    tipo: auditoria.tipo ?? null,
    arquivoNome: auditoria.arquivoNome ?? null,
    arquivoTamanho: auditoria.arquivoTamanho ?? null,
    arquivoHash: auditoria.arquivoHash ?? null,
    erros: auditoria.erros ?? null,
    avisos: auditoria.avisos ?? null,
  };
}

export function chunks<T>(arr: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < arr.length; i += size) result.push(arr.slice(i, i + size));
  return result;
}

export type Exec = (text: string, params?: readonly unknown[]) => Promise<number>;

// Upsert de UM conexo por id: atualiza tudo (menos id/criado_em); se não existe,
// insere.
export function buildConexoUpsert(row: Record<string, unknown>): {
  text: string;
  params: unknown[];
} {
  const bag = new ParamBag();
  const pId = bag.add(conexoBindValue("id", row));
  const updatable = CONEXO_COLS.filter(([coluna]) => coluna !== "id" && coluna !== "criadoEm");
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
export const CONEXO_INSERT_CHUNK = 30;

export async function insertConexosChunked(
  rows: Record<string, unknown>[],
  exec: Exec,
): Promise<void> {
  const cols = CONEXO_COLS.map(([, db]) => db);
  for (const chunk of chunks(rows, CONEXO_INSERT_CHUNK)) {
    const bag = new ParamBag();
    const valuesSql = chunk
      .map(
        (linha) =>
          `(${CONEXO_COLS.map(([camel]) => bag.add(conexoBindValue(camel, linha))).join(", ")})`,
      )
      .join(", ");
    await exec(`insert into conexos (${cols.join(", ")}) values ${valuesSql}`, bag.params);
  }
}

// INSERT de auditoria ignorando ids já existentes (insert-ignore).
export const AUDIT_INSERT_CHUNK = 150;

export async function insertAuditIgnore(
  rows: Record<string, unknown>[],
  exec: Exec,
): Promise<void> {
  const cols = AUDIT_COLS.map(([, db]) => db);
  for (const chunk of chunks(rows, AUDIT_INSERT_CHUNK)) {
    const bag = new ParamBag();
    const valuesSql = chunk
      .map((linha) => `(${AUDIT_COLS.map(([camel]) => bag.add(linha[camel] ?? null)).join(", ")})`)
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
export const CONEXO_FROM = `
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
export const ALL_COL_IDS = Object.keys(CONEXO_COLUMNS);

/**
 * Colunas que a grade sempre precisa, independentemente do que está visível:
 * `id` alimenta o `_raw` usado por edição/estorno/rateio/duplicação.
 */
export const CORE_COL_IDS = ["id"] as const;

/**
 * Normaliza a lista de colunas pedida pelo cliente. Ids desconhecidos (inclusive
 * `cf:*`, que vêm por `_customFields` e não têm expressão própria) são
 * descartados; lista vazia/ausente = todas as colunas (comportamento anterior).
 */
export function resolveCols(cols?: readonly string[]): string[] {
  if (!cols?.length) return ALL_COL_IDS;
  const set = new Set<string>(CORE_COL_IDS);
  for (const id of cols) if (Object.hasOwn(CONEXO_COLUMNS, id)) set.add(id);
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
export const ehNumerica = (id: string) => {
  const tipo = CONEXO_COLUMNS[id]?.type;
  return tipo === "money" || tipo === "number" || tipo === "percent";
};

export function selectListFor(colIds: readonly string[]): string {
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
export function fromFor(colIds: Iterable<string>): string {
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
export function fromPaginado(
  colIds: Iterable<string>,
  ordemBase: string,
  pOff: string,
  pFetch: string,
) {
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
export function ordemSoDaBase(
  sort: { id: string; dir: "asc" | "desc" } | null,
  customColTypes?: Record<string, ColType>,
): string | null {
  if (!sort?.id) return ORDEM_PADRAO;
  const resolvida = resolveColMeta(sort.id, customColTypes?.[sort.id]);
  if (!resolvida || resolvida.kind !== "native" || resolvida.meta.needs?.length) return null;
  const expr = resolvida.meta.sortExpr ?? resolvida.meta.expr;
  // Apenas coluna crua de `conexos` (`c.algo`) — nada de função ou outro alias.
  if (!/^c\.[A-Za-z0-9_]+$/.test(expr)) return null;
  const dir = sort.dir === "desc" ? "desc" : "asc";
  // `c.id` no fim mantém a página estável entre valores repetidos.
  return `order by case when ${expr} is null then 1 else 0 end, ${expr} ${dir}, c.id`;
}

export const ORIGEM_LABEL = (origem: OrigemConexo) => (origem === "VENDA" ? "Venda" : "Reexibição");

export function mapPageRow(row: Record<string, unknown>, colIds: readonly string[]): ConexoRow {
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
    const valor = row[colId];
    const numericOrDate =
      meta.type === "number" ||
      meta.type === "money" ||
      meta.type === "percent" ||
      meta.type === "date";
    out[colId] = valor ?? (numericOrDate ? null : "");
  }
  return out as unknown as ConexoRow;
}

/** Expressão SQL (constante, sem params) de uma coluna nativa ou custom. */
export function colExprFor(
  colId: string,
  customColTypes?: Record<string, ColType>,
): { sql: string; type: ColType } | null {
  const resolvida = resolveColMeta(colId, customColTypes?.[colId]);
  if (!resolvida) return null;
  if (resolvida.kind === "native") return { sql: resolvida.meta.expr, type: resolvida.meta.type };
  // Custom field: nome técnico validado por whitelist (JSON path precisa ser
  // literal no SQL Server 2016). Nome fora do padrão não é coluna válida —
  // devolve `null` para o chamador descartar (e não vira alias no SELECT).
  const safe = /^[A-Za-z0-9_]+$/.test(resolvida.name) ? resolvida.name : null;
  if (!safe) return null;
  const base = `JSON_VALUE(c.custom_fields, '$.${safe}')`;
  const numeric =
    resolvida.type === "number" || resolvida.type === "money" || resolvida.type === "percent";
  return { sql: numeric ? `TRY_CAST(${base} AS FLOAT)` : base, type: resolvida.type };
}

// ─── Totalizadores por coluna ────────────────────────────────────────────────
//
// Espelha `AGREGADOS` da DataTable: os mesmos seis nomes, a mesma regra de qual
// cabe em qual tipo. Divergir aqui faria a tela oferecer uma conta que o
// servidor recusa em silêncio — a coluna simplesmente não apareceria no rodapé.

/** Tipos textuais: "vazio" inclui a string em branco, não só o NULL. */
export const EH_TEXTO = (tipo: ColType) => tipo === "text" || tipo === "enum";

export function agregadoCabe(ag: Agregado, tipo: ColType): boolean {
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
export function sqlDoAgregado(ag: Agregado, ce: { sql: string; type: ColType }): string {
  const expr = ce.sql;
  const temValor = EH_TEXTO(ce.type)
    ? `${expr} is not null and ltrim(rtrim(${expr})) <> ''`
    : `${expr} is not null`;
  switch (ag) {
    case "soma":
      return `coalesce(sum(${expr}), 0)`;
    case "media":
      return `avg(${expr})`;
    case "min":
      return `min(${expr})`;
    case "max":
      return `max(${expr})`;
    case "preenchidos":
      return `sum(case when ${temValor} then 1 else 0 end)`;
    case "vazios":
      return `sum(case when ${temValor} then 0 else 1 end)`;
  }
}

/** O agregado desta coluna volta do banco como texto decimal exato? */
export const totalEmTexto = (id: string, ag: Agregado) =>
  !id.startsWith("cf:") &&
  ehNumerica(id) &&
  (ag === "soma" || ag === "media" || ag === "min" || ag === "max");

/** Devolve o valor como veio (texto de data ou número), nunca `undefined`. */
export function mantemTipo(valor: unknown): number | string {
  if (typeof valor === "number") return valor;
  if (valor instanceof Date) return valor.toISOString().slice(0, 10);
  return valor == null ? "" : String(valor);
}

// A busca lê a COLUNA MATERIALIZADA (ver migration 006). A lista de origem
// vive em columns-sql.ts (`COLUNAS_DE_BUSCA`), de onde `recalcularConexos` monta
// o conteúdo — aqui só se consulta.

// Monta o fragmento WHERE (sem a palavra "where"), acumulando params em `bag`.
export function buildWhere(
  search: string,
  filters: Record<string, FilterValue>,
  bag: ParamBag,
  customColTypes?: Record<string, ColType>,
): string | undefined {
  const conds: string[] = [];
  const busca = (search ?? "").trim();
  if (busca) {
    const padrao = bag.add(`%${escapeLike(busca.toLowerCase())}%`);
    // Antes: OR de oito `like` sobre tabelas juntadas — 19s em 200 mil linhas,
    // não por uma coluna cara (isoladas somam ~4,3s), mas porque o OR impedia
    // índice e explodia o plano. Agora é um LIKE sobre uma coluna estreita da
    // própria `conexos`, coberta por `ix_conexos_busca`.
    conds.push(`c.${COLUNA_BUSCA} like ${padrao} escape '\\'`);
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
export function buildOrder(
  sort: { id: string; dir: "asc" | "desc" } | null,
  customColTypes?: Record<string, ColType>,
): string {
  if (sort?.id) {
    const resolvida = resolveColMeta(sort.id, customColTypes?.[sort.id]);
    if (resolvida) {
      const expr =
        resolvida.kind === "native"
          ? (resolvida.meta.sortExpr ?? resolvida.meta.expr)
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
export const ORDEM_PADRAO = "order by c.id_ordem, c.id";

// Reserva um intervalo contíguo de ids via SEQUENCE conexos_id_seq (substitui o
// nextConexoId baseado em array). sp_sequence_get_range aloca o range numa só ida.
export async function reservarIds(count: number): Promise<string[]> {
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

/** O conexo inteiro, com o texto exato de cada DECIMAL em `_exatos`. */
export async function lerConexoCompleto(id: string): Promise<Conexo | null> {
  const row = await queryOne<ConexoSelectRow & Record<string, unknown>>(
    `select ${CONEXO_SELECT_ALL}, ${CONEXO_SELECT_EXATOS} from conexos where id = @p0`,
    [id],
  );
  if (!row) return null;
  const conexo = mapConexo(row);
  const exatos: Record<string, string> = {};
  for (const [camel] of CONEXO_COLS_DECIMAL) {
    const valor = row[`_x_${camel}`];
    if (typeof valor === "string") exatos[camel] = decimalDoBanco(valor) ?? valor;
  }
  return { ...conexo, _exatos: exatos };
}

/**
 * Situação "Pago" do conexo, pelo mesmo critério do RF007 (`is_pago` em
 * columns-sql.ts): o NOME cadastrado, sem diferenciar maiúsculas.
 */
export async function conexoEstaPago(situacaoPagamentoId: string | undefined): Promise<boolean> {
  if (!situacaoPagamentoId) return false;
  const sp = await queryOne<{ pago: number }>(
    `select case when upper(isnull(nome, N'')) = upper(N'Pago') then 1 else 0 end as pago
       from situacoes_pagamento where id = @p0`,
    [situacaoPagamentoId],
  );
  return sp?.pago === 1;
}

/**
 * O UPDATE condicional de UM conexo, com a trava de presença e a versão. Vive
 * fora do server function porque a gravação em LOTE (colar, desfazer) faz o
 * mesmo por linha e recalcula as `calc_*` uma vez só no fim — `recalcular`
 * desligado devolve `versao: null`, e quem chamou relê as versões depois.
 */
export async function gravarCamposConexo(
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
  for (const [chave, valor] of Object.entries(data.patch)) {
    if (chave === "id" || valor === undefined) continue;
    const db = CONEXO_DB_BY_CAMEL[chave];
    if (!db) continue;
    if (CONEXO_FLOAT_DB.has(db)) {
      sets.push(atribuirDecimal(db, bag.add(paramDecimal(valor, db)), valor));
      continue;
    }
    const val = chave === "customFields" ? (valor == null ? null : JSON.stringify(valor)) : valor;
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
