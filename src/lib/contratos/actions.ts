import { createServerFn } from "@tanstack/react-start";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { contratos, contratoPartes } from "@/db/schema";
import type { Contrato, ParteContratoPapel, TipoContrato, StatusContrato } from "./types";

// ─── Schemas ─────────────────────────────────────────────────────────────────

const parteSchema = z.object({
  pessoaId: z.string(),
  papel: z.enum(["CONTRATADA", "INTERVENIENTE", "CONTRATANTE"]),
});

const financeiroVendaSchema = z.object({
  vendaBruta: z.number(),
  taxaConversao: z.number(),
  deducoes: z.number(),
  valorBrutoContrato: z.number(),
  valorLiquidoRepasse: z.number(),
  percentualSobreVenda: z.number(),
  percentualSobreVendaParcial: z.number().optional().nullable(),
});

const financeiroServicosSchema = z.object({
  percentualSobreReexibicao: z.number(),
  percentualSobreReexibicaoParcial: z.number().optional().nullable(),
});

const contratoSchema = z.object({
  id: z.string(),
  tipoContrato: z.enum(["VENDA", "SERVICOS_ARTISTICOS"]),
  numeroContrato: z.string(),
  instrumentoLicenciamento: z.string().optional().nullable(),
  numeroContratoSUseLicenciamento: z.string().optional().nullable(),
  numeroContratoSUse: z.string().optional().nullable(),
  partes: z.array(parteSchema),
  inicioVigencia: z.string(),
  terminoVigencia: z.string(),
  indiceReajusteId: z.string().optional().nullable(),
  moedaId: z.string(),
  paisOrigemId: z.string().optional().nullable(),
  dataAssinatura: z.string(),
  observacoes: z.string().optional().nullable(),
  status: z.enum(["ATIVO", "INATIVO"]),
  financeiroVenda: financeiroVendaSchema.optional().nullable(),
  financeiroServicos: financeiroServicosSchema.optional().nullable(),
  criadoEm: z.string(),
  atualizadoEm: z.string(),
});

const idSchema = z.object({ id: z.string() });

// ─── Helpers ─────────────────────────────────────────────────────────────────

function mapContrato(
  row: typeof contratos.$inferSelect,
  partes: (typeof contratoPartes.$inferSelect)[],
): Contrato {
  return {
    id: row.id,
    tipoContrato: row.tipoContrato as TipoContrato,
    numeroContrato: row.numeroContrato,
    instrumentoLicenciamento: row.instrumentoLicenciamento ?? undefined,
    numeroContratoSUseLicenciamento: row.numeroContratoSUseLicenciamento ?? undefined,
    numeroContratoSUse: row.numeroContratoSUse ?? undefined,
    partes: partes.map((p) => ({
      pessoaId: p.pessoaId,
      papel: p.papel as ParteContratoPapel,
    })),
    inicioVigencia: row.inicioVigencia,
    terminoVigencia: row.terminoVigencia,
    indiceReajusteId: row.indiceReajusteId ?? undefined,
    moedaId: row.moedaId,
    paisOrigemId: row.paisOrigemId ?? undefined,
    dataAssinatura: row.dataAssinatura,
    observacoes: row.observacoes ?? undefined,
    status: row.status as StatusContrato,
    financeiroVenda:
      row.vendaBruta != null
        ? {
            vendaBruta: row.vendaBruta,
            taxaConversao: row.taxaConversao ?? 0,
            deducoes: row.deducoes ?? 0,
            valorBrutoContrato: row.valorBrutoContrato ?? 0,
            valorLiquidoRepasse: row.valorLiquidoRepasse ?? 0,
            percentualSobreVenda: row.percentualSobreVenda ?? 0,
            percentualSobreVendaParcial: row.percentualSobreVendaParcial ?? undefined,
          }
        : undefined,
    financeiroServicos:
      row.percentualSobreReexibicao != null
        ? {
            percentualSobreReexibicao: row.percentualSobreReexibicao,
            percentualSobreReexibicaoParcial: row.percentualSobreReexibicaoParcial ?? undefined,
          }
        : undefined,
    criadoEm: row.criadoEm.toISOString(),
    atualizadoEm: row.atualizadoEm.toISOString(),
  };
}

function contratoToDbVals(c: z.infer<typeof contratoSchema>) {
  return {
    id: c.id,
    tipoContrato: c.tipoContrato,
    numeroContrato: c.numeroContrato,
    instrumentoLicenciamento: c.instrumentoLicenciamento ?? null,
    numeroContratoSUseLicenciamento: c.numeroContratoSUseLicenciamento ?? null,
    numeroContratoSUse: c.numeroContratoSUse ?? null,
    inicioVigencia: c.inicioVigencia,
    terminoVigencia: c.terminoVigencia,
    indiceReajusteId: c.indiceReajusteId ?? null,
    moedaId: c.moedaId,
    paisOrigemId: c.paisOrigemId ?? null,
    dataAssinatura: c.dataAssinatura,
    observacoes: c.observacoes ?? null,
    status: c.status,
    vendaBruta: c.financeiroVenda?.vendaBruta ?? null,
    taxaConversao: c.financeiroVenda?.taxaConversao ?? null,
    deducoes: c.financeiroVenda?.deducoes ?? null,
    valorBrutoContrato: c.financeiroVenda?.valorBrutoContrato ?? null,
    valorLiquidoRepasse: c.financeiroVenda?.valorLiquidoRepasse ?? null,
    percentualSobreVenda: c.financeiroVenda?.percentualSobreVenda ?? null,
    percentualSobreVendaParcial: c.financeiroVenda?.percentualSobreVendaParcial ?? null,
    percentualSobreReexibicao: c.financeiroServicos?.percentualSobreReexibicao ?? null,
    percentualSobreReexibicaoParcial:
      c.financeiroServicos?.percentualSobreReexibicaoParcial ?? null,
    criadoEm: new Date(c.criadoEm),
    atualizadoEm: new Date(c.atualizadoEm),
  };
}

// ─── Server functions ─────────────────────────────────────────────────────────

export const listContratos = createServerFn({ method: "GET" }).handler(async () => {
  const [contratoRows, partesRows] = await Promise.all([
    db.select().from(contratos).orderBy(contratos.numeroContrato),
    db.select().from(contratoPartes),
  ]);
  // Agrupa partes por contratoId uma vez (O(n)), evitando .filter() por contrato.
  const partesByContrato = new Map<string, typeof partesRows>();
  for (const p of partesRows) {
    const arr = partesByContrato.get(p.contratoId);
    if (arr) arr.push(p);
    else partesByContrato.set(p.contratoId, [p]);
  }
  return contratoRows.map((c) => mapContrato(c, partesByContrato.get(c.id) ?? []));
});

export const getContratoById = createServerFn({ method: "GET" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    const [[row], partes] = await Promise.all([
      db.select().from(contratos).where(eq(contratos.id, data.id)),
      db.select().from(contratoPartes).where(eq(contratoPartes.contratoId, data.id)),
    ]);
    return row ? mapContrato(row, partes) : null;
  });

export const upsertContrato = createServerFn({ method: "POST" })
  .validator(contratoSchema)
  .handler(async ({ data }) => {
    const v = contratoToDbVals(data);
    await db.transaction(async (tx) => {
      await tx
        .insert(contratos)
        .values(v)
        .onConflictDoUpdate({
          target: contratos.id,
          set: {
            tipoContrato: v.tipoContrato,
            numeroContrato: v.numeroContrato,
            instrumentoLicenciamento: v.instrumentoLicenciamento,
            numeroContratoSUseLicenciamento: v.numeroContratoSUseLicenciamento,
            numeroContratoSUse: v.numeroContratoSUse,
            inicioVigencia: v.inicioVigencia,
            terminoVigencia: v.terminoVigencia,
            indiceReajusteId: v.indiceReajusteId,
            moedaId: v.moedaId,
            paisOrigemId: v.paisOrigemId,
            dataAssinatura: v.dataAssinatura,
            observacoes: v.observacoes,
            status: v.status,
            vendaBruta: v.vendaBruta,
            taxaConversao: v.taxaConversao,
            deducoes: v.deducoes,
            valorBrutoContrato: v.valorBrutoContrato,
            valorLiquidoRepasse: v.valorLiquidoRepasse,
            percentualSobreVenda: v.percentualSobreVenda,
            percentualSobreVendaParcial: v.percentualSobreVendaParcial,
            percentualSobreReexibicao: v.percentualSobreReexibicao,
            percentualSobreReexibicaoParcial: v.percentualSobreReexibicaoParcial,
            atualizadoEm: v.atualizadoEm,
          },
        });
      await tx.delete(contratoPartes).where(eq(contratoPartes.contratoId, data.id));
      if (data.partes.length > 0) {
        await tx.insert(contratoPartes).values(
          data.partes.map((p, i) => ({
            id: `cp-${data.id}-${i}`,
            contratoId: data.id,
            pessoaId: p.pessoaId,
            papel: p.papel,
          })),
        );
      }
    });
  });

export const deleteContratoById = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await db.delete(contratos).where(eq(contratos.id, data.id));
  });

/** Inserção em massa (importação). Ignora conflitos de id (registros novos). */
export const bulkInsertContratos = createServerFn({ method: "POST" })
  .validator(z.array(contratoSchema))
  .handler(async ({ data }) => {
    if (data.length === 0) return;
    const rows = data.map(contratoToDbVals);
    // ~25 colunas → 2000 linhas/insert ≈ 50k params.
    for (let i = 0; i < rows.length; i += 2000) {
      await db
        .insert(contratos)
        .values(rows.slice(i, i + 2000))
        .onConflictDoNothing();
    }
    const partes = data.flatMap((c) =>
      c.partes.map((p, i) => ({
        id: `cp-${c.id}-${i}`,
        contratoId: c.id,
        pessoaId: p.pessoaId,
        papel: p.papel,
      })),
    );
    for (let i = 0; i < partes.length; i += 8000) {
      await db
        .insert(contratoPartes)
        .values(partes.slice(i, i + 8000))
        .onConflictDoNothing();
    }
  });
