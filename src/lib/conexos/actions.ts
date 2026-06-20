import { createServerFn } from "@tanstack/react-start";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { conexos as conexosTable, conexosAudit as auditTable } from "@/db/schema";
import type { Conexo, ConexoAudit, OrigemConexo } from "./types";
import type { BaseCalculoTipo } from "./calc";

// ─── Schemas Zod ─────────────────────────────────────────────────────────────

const conexoSchema = z.object({
  id: z.string(),
  produtoId: z.string(),
  contratoId: z.string().optional().nullable(),
  elencoItemId: z.string().optional().nullable(),
  pessoaId: z.string().optional().nullable(),
  funcaoId: z.string().optional().nullable(),
  papel: z.string().optional().nullable(),
  origem: z.enum(["VENDA", "REEXIBICAO", "IMPORTACAO"]),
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
  cnpjCpf: z.string().optional().nullable(),
  numeroAP: z.string().optional().nullable(),
  dataSolicitacao: z.string().optional().nullable(),
  dataBaseAtualizacao: z.string().optional().nullable(),
  observacoes: z.string().optional().nullable(),
  formaParticipacao: z.string().optional().nullable(),
  ordem: z.string().optional().nullable(),
  baseCalculoTipo: z.string().optional().nullable(),
  baseCalculo: z.number().optional().nullable(),
  mediaCriacaoDirecao: z.number().optional().nullable(),
  percSobreVenda: z.number().optional().nullable(),
  percSobreReexibicao: z.number().optional().nullable(),
  percSobreReexibicaoParcial: z.number().optional().nullable(),
  percCalculado: z.number().optional().nullable(),
  mediaUltimas12: z.number().optional().nullable(),
  valorRetribuicaoMensal: z.number().optional().nullable(),
  totalPagoAplicacao: z.number().optional().nullable(),
  totalPagoAplicacaoElenco: z.number().optional().nullable(),
  totalPagarReexibicao: z.number().optional().nullable(),
  totalPagarVenda: z.number().optional().nullable(),
  valorPagarReexibicaoDirCriacao: z.number().optional().nullable(),
  valorPagarReexibicaoElenco: z.number().optional().nullable(),
  valorPagarVendaDirCriacao: z.number().optional().nullable(),
  valorPagarVendaElenco: z.number().optional().nullable(),
  valorPago: z.number().optional().nullable(),
  valorAtualizadoReexibicao: z.number().optional().nullable(),
  valorAtualizadoReexibicaoMesCorrente: z.number().optional().nullable(),
  valorAtualizadoVenda: z.number().optional().nullable(),
  valorVariacaoReexibicao: z.number().optional().nullable(),
  valorVariacaoVenda: z.number().optional().nullable(),
  variacao: z.number().optional().nullable(),
  dcBruto: z.number().optional().nullable(),
  dcAbertoAte: z.string().optional().nullable(),
  dcAberto: z.number().optional().nullable(),
  dcPagos: z.number().optional().nullable(),
  customFields: z.record(z.union([z.string(), z.number(), z.boolean(), z.null()])).optional().nullable(),
});

const auditSchema = z.object({
  id: z.string(),
  produtoId: z.string(),
  origem: z.enum(["VENDA", "REEXIBICAO", "IMPORTACAO"]),
  quantidade: z.number().int(),
  detalhes: z.string().optional().nullable(),
  criadoEm: z.string(),
  usuario: z.string().optional().nullable(),
  usuarioNome: z.string().optional().nullable(),
  tipo: z.enum(["GERACAO", "IMPORTACAO", "COMPLEMENTO", "ATUALIZACAO"]).optional().nullable(),
  arquivoNome: z.string().optional().nullable(),
  erros: z.number().int().optional().nullable(),
  avisos: z.number().int().optional().nullable(),
});

// ─── Helpers ─────────────────────────────────────────────────────────────────

function mapConexo(row: typeof conexosTable.$inferSelect): Conexo {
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
    criadoEm: row.criadoEm instanceof Date ? row.criadoEm.toISOString() : String(row.criadoEm),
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
    cnpjCpf: row.cnpjCpf ?? undefined,
    numeroAP: row.numeroAP ?? undefined,
    dataSolicitacao: row.dataSolicitacao ?? undefined,
    dataBaseAtualizacao: row.dataBaseAtualizacao ?? undefined,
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
    customFields: (row.customFields as Record<string, string | number | boolean | null>) ?? undefined,
  };
}

function mapAudit(row: typeof auditTable.$inferSelect): ConexoAudit {
  return {
    id: row.id,
    produtoId: row.produtoId,
    origem: row.origem as OrigemConexo,
    quantidade: row.quantidade,
    detalhes: row.detalhes ?? undefined,
    criadoEm: row.criadoEm instanceof Date ? row.criadoEm.toISOString() : String(row.criadoEm),
    usuario: row.usuario ?? undefined,
    usuarioNome: row.usuarioNome ?? undefined,
    tipo: (row.tipo as ConexoAudit["tipo"]) ?? undefined,
    arquivoNome: row.arquivoNome ?? undefined,
    erros: row.erros ?? undefined,
    avisos: row.avisos ?? undefined,
  };
}

function conexoToRow(c: z.infer<typeof conexoSchema>) {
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
    cnpjCpf: c.cnpjCpf ?? null,
    numeroAP: c.numeroAP ?? null,
    dataSolicitacao: c.dataSolicitacao ?? null,
    dataBaseAtualizacao: c.dataBaseAtualizacao ?? null,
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

// Colunas que podem ser atualizadas no upsert (exclui id e criadoEm)
const CONEXO_UPDATE_SET = {
  produtoId:                            sql`excluded.produto_id`,
  contratoId:                           sql`excluded.contrato_id`,
  elencoItemId:                         sql`excluded.elenco_item_id`,
  pessoaId:                             sql`excluded.pessoa_id`,
  funcaoId:                             sql`excluded.funcao_id`,
  papel:                                sql`excluded.papel`,
  origem:                               sql`excluded.origem`,
  licenciamentoId:                      sql`excluded.licenciamento_id`,
  reexibicaoId:                         sql`excluded.reexibicao_id`,
  bloqueado:                            sql`excluded.bloqueado`,
  complementoDeId:                      sql`excluded.complemento_de_id`,
  motivoComplemento:                    sql`excluded.motivo_complemento`,
  dataInicioGravacao:                   sql`excluded.data_inicio_gravacao`,
  orcamentoId:                          sql`excluded.orcamento_id`,
  origemDespesaId:                      sql`excluded.origem_despesa_id`,
  tipoSolicitacaoId:                    sql`excluded.tipo_solicitacao_id`,
  situacaoPagamentoId:                  sql`excluded.situacao_pagamento_id`,
  indiceReajusteId:                     sql`excluded.indice_reajuste_id`,
  empresaContratadaId:                  sql`excluded.empresa_contratada_id`,
  cnpjCpf:                              sql`excluded.cnpj_cpf`,
  numeroAP:                             sql`excluded.numero_ap`,
  dataSolicitacao:                      sql`excluded.data_solicitacao`,
  dataBaseAtualizacao:                  sql`excluded.data_base_atualizacao`,
  observacoes:                          sql`excluded.observacoes`,
  formaParticipacao:                    sql`excluded.forma_participacao`,
  ordem:                                sql`excluded.ordem`,
  baseCalculoTipo:                      sql`excluded.base_calculo_tipo`,
  baseCalculo:                          sql`excluded.base_calculo`,
  mediaCriacaoDirecao:                  sql`excluded.media_criacao_direcao`,
  percSobreVenda:                       sql`excluded.perc_sobre_venda`,
  percSobreReexibicao:                  sql`excluded.perc_sobre_reexibicao`,
  percSobreReexibicaoParcial:           sql`excluded.perc_sobre_reexibicao_parcial`,
  percCalculado:                        sql`excluded.perc_calculado`,
  mediaUltimas12:                       sql`excluded.media_ultimas_12`,
  valorRetribuicaoMensal:               sql`excluded.valor_retribuicao_mensal`,
  totalPagoAplicacao:                   sql`excluded.total_pago_aplicacao`,
  totalPagoAplicacaoElenco:             sql`excluded.total_pago_aplicacao_elenco`,
  totalPagarReexibicao:                 sql`excluded.total_pagar_reexibicao`,
  totalPagarVenda:                      sql`excluded.total_pagar_venda`,
  valorPagarReexibicaoDirCriacao:       sql`excluded.valor_pagar_reexibicao_dir_criacao`,
  valorPagarReexibicaoElenco:           sql`excluded.valor_pagar_reexibicao_elenco`,
  valorPagarVendaDirCriacao:            sql`excluded.valor_pagar_venda_dir_criacao`,
  valorPagarVendaElenco:                sql`excluded.valor_pagar_venda_elenco`,
  valorPago:                            sql`excluded.valor_pago`,
  valorAtualizadoReexibicao:            sql`excluded.valor_atualizado_reexibicao`,
  valorAtualizadoReexibicaoMesCorrente: sql`excluded.valor_atualizado_reexibicao_mes_corrente`,
  valorAtualizadoVenda:                 sql`excluded.valor_atualizado_venda`,
  valorVariacaoReexibicao:              sql`excluded.valor_variacao_reexibicao`,
  valorVariacaoVenda:                   sql`excluded.valor_variacao_venda`,
  variacao:                             sql`excluded.variacao`,
  dcBruto:                              sql`excluded.dc_bruto`,
  dcAbertoAte:                          sql`excluded.dc_aberto_ate`,
  dcAberto:                             sql`excluded.dc_aberto`,
  dcPagos:                              sql`excluded.dc_pagos`,
  customFields:                         sql`excluded.custom_fields`,
};

function chunks<T>(arr: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < arr.length; i += size) result.push(arr.slice(i, i + size));
  return result;
}

// ─── Server functions ─────────────────────────────────────────────────────────

export const listConexos = createServerFn({ method: "GET" }).handler(async () => {
  // Ordena por ID numérico (os IDs são inteiros sequenciais em texto): ordena
  // por comprimento e depois pelo valor, evitando ordem lexicográfica (1,10,2…).
  const rows = await db.select().from(conexosTable).orderBy(sql`length(${conexosTable.id}), ${conexosTable.id}`);
  return rows.map(mapConexo);
});

export const listConexosAudit = createServerFn({ method: "GET" }).handler(async () => {
  const rows = await db.select().from(auditTable).orderBy(auditTable.criadoEm);
  return rows.map(mapAudit);
});

export const upsertConexo = createServerFn({ method: "POST" })
  .validator(conexoSchema)
  .handler(async ({ data }) => {
    const row = conexoToRow(data);
    await db.insert(conexosTable).values(row).onConflictDoUpdate({
      target: conexosTable.id,
      set: CONEXO_UPDATE_SET,
    });
  });

export const upsertConexosBatch = createServerFn({ method: "POST" })
  .validator(z.array(conexoSchema))
  .handler(async ({ data }) => {
    if (data.length === 0) return;
    const rows = data.map(conexoToRow);
    // ~57 colunas → 1000 linhas/insert ≈ 57k params (< 65.535 do Postgres).
    for (const chunk of chunks(rows, 1000)) {
      await db.insert(conexosTable).values(chunk).onConflictDoUpdate({
        target: conexosTable.id,
        set: CONEXO_UPDATE_SET,
      });
    }
  });

export const deleteConexoById = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data }) => {
    await db.delete(conexosTable).where(eq(conexosTable.id, data.id));
  });

/** Inserção em massa de registros de auditoria (importação). */
export const bulkInsertAudit = createServerFn({ method: "POST" })
  .validator(z.array(auditSchema))
  .handler(async ({ data }) => {
    if (data.length === 0) return;
    const rows = data.map((a) => ({
      id: a.id,
      produtoId: a.produtoId,
      origem: a.origem,
      quantidade: a.quantidade,
      detalhes: a.detalhes ?? null,
      criadoEm: new Date(a.criadoEm),
      usuario: a.usuario ?? null,
      usuarioNome: a.usuarioNome ?? null,
      tipo: a.tipo ?? null,
      arquivoNome: a.arquivoNome ?? null,
      erros: a.erros ?? null,
      avisos: a.avisos ?? null,
    }));
    for (const chunk of chunks(rows, 4000)) {
      await db.insert(auditTable).values(chunk).onConflictDoNothing();
    }
  });

export const deleteConexosByIds = createServerFn({ method: "POST" })
  .validator(z.object({ ids: z.array(z.string()) }))
  .handler(async ({ data }) => {
    if (data.ids.length === 0) return;
    for (const chunk of chunks(data.ids, 500)) {
      await db.delete(conexosTable).where(inArray(conexosTable.id, chunk));
    }
  });

/**
 * Remove conexos de um produto por origem (e opcionalmente por reexibicaoId)
 * e insere os novos — tudo em uma única transação para garantir atomicidade.
 */
export const substituirConexos = createServerFn({ method: "POST" })
  .validator(z.object({
    produtoId: z.string(),
    origem: z.enum(["VENDA", "REEXIBICAO", "IMPORTACAO"]),
    reexibicaoId: z.string().optional().nullable(),
    novos: z.array(conexoSchema),
    auditEntry: auditSchema,
  }))
  .handler(async ({ data }) => {
    await db.transaction(async (tx) => {
      const cond = data.reexibicaoId
        ? and(
            eq(conexosTable.produtoId, data.produtoId),
            eq(conexosTable.origem, data.origem),
            eq(conexosTable.reexibicaoId, data.reexibicaoId),
          )
        : and(
            eq(conexosTable.produtoId, data.produtoId),
            eq(conexosTable.origem, data.origem),
          );

      await tx.delete(conexosTable).where(cond);

      if (data.novos.length > 0) {
        const rows = data.novos.map(conexoToRow);
        for (const chunk of chunks(rows, 200)) {
          await tx.insert(conexosTable).values(chunk);
        }
      }

      await tx.insert(auditTable).values({
        id: data.auditEntry.id,
        produtoId: data.auditEntry.produtoId,
        origem: data.auditEntry.origem,
        quantidade: data.auditEntry.quantidade,
        detalhes: data.auditEntry.detalhes ?? null,
        criadoEm: new Date(data.auditEntry.criadoEm),
        usuario: data.auditEntry.usuario ?? null,
        usuarioNome: data.auditEntry.usuarioNome ?? null,
        tipo: data.auditEntry.tipo ?? null,
        arquivoNome: data.auditEntry.arquivoNome ?? null,
        erros: data.auditEntry.erros ?? null,
        avisos: data.auditEntry.avisos ?? null,
      });
    });
  });

export const upsertConexoAudit = createServerFn({ method: "POST" })
  .validator(auditSchema)
  .handler(async ({ data }) => {
    await db.insert(auditTable).values({
      id: data.id,
      produtoId: data.produtoId,
      origem: data.origem,
      quantidade: data.quantidade,
      detalhes: data.detalhes ?? null,
      criadoEm: new Date(data.criadoEm),
      usuario: data.usuario ?? null,
      usuarioNome: data.usuarioNome ?? null,
      tipo: data.tipo ?? null,
      arquivoNome: data.arquivoNome ?? null,
      erros: data.erros ?? null,
      avisos: data.avisos ?? null,
    }).onConflictDoNothing();
  });
