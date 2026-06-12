import { createServerFn } from "@tanstack/react-start";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { produtos, elencoItems, licenciamentos, reexibicoes } from "@/db/schema";
import type { Produto, ElencoItem, LicenciamentoItem, ReexibicaoItem, StatusProduto } from "./types";

// ─── Schemas ─────────────────────────────────────────────────────────────────

const elencoItemSchema = z.object({
  id: z.string(),
  contratoId: z.string(),
  pessoaId: z.string(),
  funcaoId: z.string(),
  papel: z.string(),
  fotos: z.array(z.string()).optional().nullable(),
});

const licenciamentoSchema = z.object({
  id: z.string(),
  contratoId: z.string().optional().nullable(),
  orcamentoId: z.string().optional().nullable(),
  ordem: z.string().optional().nullable(),
  dataBase: z.string().optional().nullable(),
  observacoes: z.string().optional().nullable(),
});

const reexibicaoSchema = z.object({
  id: z.string(),
  data: z.string(),
  orcamentoId: z.string().optional().nullable(),
  ordem: z.string().optional().nullable(),
  dataBase: z.string().optional().nullable(),
  capitulosReexibidos: z.number().optional().nullable(),
  canal: z.string().optional().nullable(),
  horario: z.string().optional().nullable(),
  observacoes: z.string().optional().nullable(),
});

const produtoSchema = z.object({
  id: z.string(),
  tipoObraId: z.string(),
  titulo: z.string(),
  numeroCapitulos: z.number(),
  dataInicioGravacao: z.string(),
  dataFimGravacao: z.string(),
  dataInicioExibicao: z.string(),
  dataFimExibicao: z.string(),
  totalPagoElenco: z.number().optional().nullable(),
  elenco: z.array(elencoItemSchema),
  licenciamentos: z.array(licenciamentoSchema),
  reexibicoes: z.array(reexibicaoSchema),
  status: z.enum(["RASCUNHO", "ATIVO", "INATIVO"]),
  criadoEm: z.string(),
  atualizadoEm: z.string(),
});

const idSchema = z.object({ id: z.string() });

// ─── Helpers ─────────────────────────────────────────────────────────────────

function mapElenco(row: typeof elencoItems.$inferSelect): ElencoItem {
  return {
    id: row.id,
    contratoId: row.contratoId,
    pessoaId: row.pessoaId,
    funcaoId: row.funcaoId,
    papel: row.papel,
    fotos: row.fotos.length > 0 ? row.fotos : undefined,
  };
}

function mapLicenciamento(row: typeof licenciamentos.$inferSelect): LicenciamentoItem {
  return {
    id: row.id,
    contratoId: row.contratoId ?? undefined,
    orcamentoId: row.orcamentoId ?? undefined,
    ordem: row.ordem ?? undefined,
    dataBase: row.dataBase ?? undefined,
    observacoes: row.observacoes ?? undefined,
  };
}

function mapReexibicao(row: typeof reexibicoes.$inferSelect): ReexibicaoItem {
  return {
    id: row.id,
    data: row.data,
    orcamentoId: row.orcamentoId ?? undefined,
    ordem: row.ordem ?? undefined,
    dataBase: row.dataBase ?? undefined,
    capitulosReexibidos: row.capitulosReexibidos ?? undefined,
    canal: row.canal ?? undefined,
    horario: row.horario ?? undefined,
    observacoes: row.observacoes ?? undefined,
  };
}

function mapProduto(
  row: typeof produtos.$inferSelect,
  elenco: (typeof elencoItems.$inferSelect)[],
  lics: (typeof licenciamentos.$inferSelect)[],
  reex: (typeof reexibicoes.$inferSelect)[],
): Produto {
  return {
    id: row.id,
    tipoObraId: row.tipoObraId,
    titulo: row.titulo,
    numeroCapitulos: row.numeroCapitulos,
    dataInicioGravacao: row.dataInicioGravacao,
    dataFimGravacao: row.dataFimGravacao,
    dataInicioExibicao: row.dataInicioExibicao,
    dataFimExibicao: row.dataFimExibicao,
    totalPagoElenco: row.totalPagoElenco ?? undefined,
    elenco: elenco.map(mapElenco),
    licenciamentos: lics.map(mapLicenciamento),
    reexibicoes: reex.map(mapReexibicao),
    status: row.status as StatusProduto,
    criadoEm: row.criadoEm.toISOString(),
    atualizadoEm: row.atualizadoEm.toISOString(),
  };
}

// ─── Server functions ─────────────────────────────────────────────────────────

export const listProdutos = createServerFn({ method: "GET" })
  .handler(async () => {
    const [produtoRows, elencoRows, licRows, reexRows] = await Promise.all([
      db.select().from(produtos).orderBy(produtos.criadoEm),
      db.select().from(elencoItems),
      db.select().from(licenciamentos),
      db.select().from(reexibicoes),
    ]);
    return produtoRows.map((p) =>
      mapProduto(
        p,
        elencoRows.filter((e) => e.produtoId === p.id),
        licRows.filter((l) => l.produtoId === p.id),
        reexRows.filter((r) => r.produtoId === p.id),
      ),
    );
  });

export const getProdutoById = createServerFn({ method: "GET" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    const [[row], elencoRows, licRows, reexRows] = await Promise.all([
      db.select().from(produtos).where(eq(produtos.id, data.id)),
      db.select().from(elencoItems).where(eq(elencoItems.produtoId, data.id)),
      db.select().from(licenciamentos).where(eq(licenciamentos.produtoId, data.id)),
      db.select().from(reexibicoes).where(eq(reexibicoes.produtoId, data.id)),
    ]);
    return row ? mapProduto(row, elencoRows, licRows, reexRows) : null;
  });

export const upsertProduto = createServerFn({ method: "POST" })
  .validator(produtoSchema)
  .handler(async ({ data }) => {
    const produtoVals = {
      id: data.id,
      tipoObraId: data.tipoObraId,
      titulo: data.titulo,
      numeroCapitulos: data.numeroCapitulos,
      dataInicioGravacao: data.dataInicioGravacao,
      dataFimGravacao: data.dataFimGravacao,
      dataInicioExibicao: data.dataInicioExibicao,
      dataFimExibicao: data.dataFimExibicao,
      totalPagoElenco: data.totalPagoElenco ?? null,
      status: data.status,
      criadoEm: new Date(data.criadoEm),
      atualizadoEm: new Date(data.atualizadoEm),
    };

    await db.transaction(async (tx) => {
      await tx.insert(produtos).values(produtoVals).onConflictDoUpdate({
        target: produtos.id,
        set: {
          tipoObraId: produtoVals.tipoObraId,
          titulo: produtoVals.titulo,
          numeroCapitulos: produtoVals.numeroCapitulos,
          dataInicioGravacao: produtoVals.dataInicioGravacao,
          dataFimGravacao: produtoVals.dataFimGravacao,
          dataInicioExibicao: produtoVals.dataInicioExibicao,
          dataFimExibicao: produtoVals.dataFimExibicao,
          totalPagoElenco: produtoVals.totalPagoElenco,
          status: produtoVals.status,
          atualizadoEm: produtoVals.atualizadoEm,
        },
      });

      // Substitui sub-itens (delete + insert garante consistência)
      // Filtra itens de elenco incompletos (FKs vazias violam constraints do banco)
      const elencoCompleto = data.elenco.filter(
        (e) => e.contratoId && e.pessoaId && e.funcaoId,
      );
      await tx.delete(elencoItems).where(eq(elencoItems.produtoId, data.id));
      if (elencoCompleto.length > 0) {
        await tx.insert(elencoItems).values(
          elencoCompleto.map((e) => ({
            id: e.id,
            produtoId: data.id,
            contratoId: e.contratoId,
            pessoaId: e.pessoaId,
            funcaoId: e.funcaoId,
            papel: e.papel,
            fotos: e.fotos ?? [],
          })),
        );
      }

      await tx.delete(licenciamentos).where(eq(licenciamentos.produtoId, data.id));
      if (data.licenciamentos.length > 0) {
        await tx.insert(licenciamentos).values(
          data.licenciamentos.map((l) => ({
            id: l.id,
            produtoId: data.id,
            contratoId: l.contratoId ?? null,
            orcamentoId: l.orcamentoId ?? null,
            ordem: l.ordem ?? null,
            dataBase: l.dataBase ?? null,
            observacoes: l.observacoes ?? null,
          })),
        );
      }

      await tx.delete(reexibicoes).where(eq(reexibicoes.produtoId, data.id));
      if (data.reexibicoes.length > 0) {
        await tx.insert(reexibicoes).values(
          data.reexibicoes.map((r) => ({
            id: r.id,
            produtoId: data.id,
            data: r.data,
            orcamentoId: r.orcamentoId ?? null,
            ordem: r.ordem ?? null,
            dataBase: r.dataBase ?? null,
            capitulosReexibidos: r.capitulosReexibidos ?? null,
            canal: r.canal ?? null,
            horario: r.horario ?? null,
            observacoes: r.observacoes ?? null,
          })),
        );
      }
    });
  });

export const deleteProdutoById = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await db.delete(produtos).where(eq(produtos.id, data.id));
  });
