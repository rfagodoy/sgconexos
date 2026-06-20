import { createServerFn } from "@tanstack/react-start";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  tiposSolicitacao,
  situacoesPagamento,
  origemDespesa,
  tiposObra,
  funcoes,
  paises,
  moedas,
  indicesReajuste,
  orcamento,
} from "@/db/schema";
import type { LookupItem } from "./types";

// ─── Schemas ─────────────────────────────────────────────────────────────────

const itemSchema = z.object({
  id: z.string(),
  codigo: z.string(),
  nome: z.string(),
  status: z.enum(["ATIVO", "INATIVO"]),
  extra: z.record(z.string()).optional().nullable(),
  criadoEm: z.string(),
  atualizadoEm: z.string(),
});

const idSchema = z.object({ id: z.string() });

// ─── Helpers ─────────────────────────────────────────────────────────────────

type DbRow = {
  id: string;
  codigo: string;
  nome: string;
  status: string;
  extra: Record<string, string> | null;
  criadoEm: Date;
  atualizadoEm: Date;
};

function mapRow(row: DbRow): LookupItem {
  return {
    id: row.id,
    codigo: row.codigo,
    nome: row.nome,
    status: row.status as "ATIVO" | "INATIVO",
    extra: row.extra ?? undefined,
    criadoEm: row.criadoEm.toISOString(),
    atualizadoEm: row.atualizadoEm.toISOString(),
  };
}

function makeVals(d: z.infer<typeof itemSchema>) {
  return {
    id: d.id,
    codigo: d.codigo,
    nome: d.nome,
    status: d.status,
    extra: d.extra ?? null,
    criadoEm: new Date(d.criadoEm),
    atualizadoEm: new Date(d.atualizadoEm),
  };
}

// ─── tipos_solicitacao ────────────────────────────────────────────────────────

export const listTiposSolicitacao = createServerFn({ method: "GET" })
  .handler(async () => {
    const rows = await db.select().from(tiposSolicitacao).orderBy(tiposSolicitacao.nome);
    return rows.map(mapRow);
  });

export const upsertTipoSolicitacao = createServerFn({ method: "POST" })
  .validator(itemSchema)
  .handler(async ({ data }) => {
    const v = makeVals(data);
    await db.insert(tiposSolicitacao).values(v).onConflictDoUpdate({
      target: tiposSolicitacao.id,
      set: { codigo: v.codigo, nome: v.nome, status: v.status, extra: v.extra, atualizadoEm: v.atualizadoEm },
    });
  });

export const deleteTipoSolicitacao = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await db.delete(tiposSolicitacao).where(eq(tiposSolicitacao.id, data.id));
  });

// ─── situacoes_pagamento ──────────────────────────────────────────────────────

export const listSituacoesPagamento = createServerFn({ method: "GET" })
  .handler(async () => {
    const rows = await db.select().from(situacoesPagamento).orderBy(situacoesPagamento.nome);
    return rows.map(mapRow);
  });

export const upsertSituacaoPagamento = createServerFn({ method: "POST" })
  .validator(itemSchema)
  .handler(async ({ data }) => {
    const v = makeVals(data);
    await db.insert(situacoesPagamento).values(v).onConflictDoUpdate({
      target: situacoesPagamento.id,
      set: { codigo: v.codigo, nome: v.nome, status: v.status, extra: v.extra, atualizadoEm: v.atualizadoEm },
    });
  });

export const deleteSituacaoPagamento = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await db.delete(situacoesPagamento).where(eq(situacoesPagamento.id, data.id));
  });

// ─── origem_despesa ───────────────────────────────────────────────────────────

export const listOrigemDespesa = createServerFn({ method: "GET" })
  .handler(async () => {
    const rows = await db.select().from(origemDespesa).orderBy(origemDespesa.nome);
    return rows.map(mapRow);
  });

export const upsertOrigemDespesa = createServerFn({ method: "POST" })
  .validator(itemSchema)
  .handler(async ({ data }) => {
    const v = makeVals(data);
    await db.insert(origemDespesa).values(v).onConflictDoUpdate({
      target: origemDespesa.id,
      set: { codigo: v.codigo, nome: v.nome, status: v.status, extra: v.extra, atualizadoEm: v.atualizadoEm },
    });
  });

export const deleteOrigemDespesa = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await db.delete(origemDespesa).where(eq(origemDespesa.id, data.id));
  });

// ─── tipos_obra ───────────────────────────────────────────────────────────────

export const listTiposObra = createServerFn({ method: "GET" })
  .handler(async () => {
    const rows = await db.select().from(tiposObra).orderBy(tiposObra.nome);
    return rows.map(mapRow);
  });

export const upsertTipoObra = createServerFn({ method: "POST" })
  .validator(itemSchema)
  .handler(async ({ data }) => {
    const v = makeVals(data);
    await db.insert(tiposObra).values(v).onConflictDoUpdate({
      target: tiposObra.id,
      set: { codigo: v.codigo, nome: v.nome, status: v.status, extra: v.extra, atualizadoEm: v.atualizadoEm },
    });
  });

export const deleteTipoObra = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await db.delete(tiposObra).where(eq(tiposObra.id, data.id));
  });

// ─── funcoes ──────────────────────────────────────────────────────────────────

export const listFuncoes = createServerFn({ method: "GET" })
  .handler(async () => {
    const rows = await db.select().from(funcoes).orderBy(funcoes.nome);
    return rows.map(mapRow);
  });

export const upsertFuncao = createServerFn({ method: "POST" })
  .validator(itemSchema)
  .handler(async ({ data }) => {
    const v = makeVals(data);
    await db.insert(funcoes).values(v).onConflictDoUpdate({
      target: funcoes.id,
      set: { codigo: v.codigo, nome: v.nome, status: v.status, extra: v.extra, atualizadoEm: v.atualizadoEm },
    });
  });

export const deleteFuncao = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await db.delete(funcoes).where(eq(funcoes.id, data.id));
  });

// ─── paises ───────────────────────────────────────────────────────────────────

export const listPaises = createServerFn({ method: "GET" })
  .handler(async () => {
    const rows = await db.select().from(paises).orderBy(paises.codigo);
    return rows.map(mapRow);
  });

export const upsertPais = createServerFn({ method: "POST" })
  .validator(itemSchema)
  .handler(async ({ data }) => {
    const v = makeVals(data);
    await db.insert(paises).values(v).onConflictDoUpdate({
      target: paises.id,
      set: { codigo: v.codigo, nome: v.nome, status: v.status, extra: v.extra, atualizadoEm: v.atualizadoEm },
    });
  });

export const deletePais = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await db.delete(paises).where(eq(paises.id, data.id));
  });

// ─── moedas ───────────────────────────────────────────────────────────────────

export const listMoedas = createServerFn({ method: "GET" })
  .handler(async () => {
    // Ordena pela descrição (nome) já no SELECT — a tela exibe ordenada sem
    // depender da ordenação por cabeçalho da tabela.
    const rows = await db.select().from(moedas).orderBy(moedas.nome);
    return rows.map(mapRow);
  });

export const upsertMoeda = createServerFn({ method: "POST" })
  .validator(itemSchema)
  .handler(async ({ data }) => {
    const v = makeVals(data);
    await db.insert(moedas).values(v).onConflictDoUpdate({
      target: moedas.id,
      set: { codigo: v.codigo, nome: v.nome, status: v.status, extra: v.extra, atualizadoEm: v.atualizadoEm },
    });
  });

export const deleteMoeda = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await db.delete(moedas).where(eq(moedas.id, data.id));
  });

// ─── indices_reajuste ─────────────────────────────────────────────────────────

export const listIndicesReajuste = createServerFn({ method: "GET" })
  .handler(async () => {
    const rows = await db.select().from(indicesReajuste).orderBy(indicesReajuste.nome);
    return rows.map(mapRow);
  });

export const upsertIndiceReajuste = createServerFn({ method: "POST" })
  .validator(itemSchema)
  .handler(async ({ data }) => {
    const v = makeVals(data);
    await db.insert(indicesReajuste).values(v).onConflictDoUpdate({
      target: indicesReajuste.id,
      set: { codigo: v.codigo, nome: v.nome, status: v.status, extra: v.extra, atualizadoEm: v.atualizadoEm },
    });
  });

export const deleteIndiceReajuste = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await db.delete(indicesReajuste).where(eq(indicesReajuste.id, data.id));
  });

// ─── orcamento ────────────────────────────────────────────────────────────────

export const listOrcamento = createServerFn({ method: "GET" })
  .handler(async () => {
    const rows = await db.select().from(orcamento).orderBy(orcamento.nome);
    return rows.map(mapRow);
  });

export const upsertOrcamento = createServerFn({ method: "POST" })
  .validator(itemSchema)
  .handler(async ({ data }) => {
    const v = makeVals(data);
    await db.insert(orcamento).values(v).onConflictDoUpdate({
      target: orcamento.id,
      set: { codigo: v.codigo, nome: v.nome, status: v.status, extra: v.extra, atualizadoEm: v.atualizadoEm },
    });
  });

export const deleteOrcamento = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await db.delete(orcamento).where(eq(orcamento.id, data.id));
  });

// ─── Tipos exportados para o store ───────────────────────────────────────────

export interface LookupTableActions {
  listAll: () => Promise<LookupItem[]>;
  upsert: (opts: { data: LookupItem }) => Promise<void>;
  delete: (opts: { data: { id: string } }) => Promise<void>;
}
