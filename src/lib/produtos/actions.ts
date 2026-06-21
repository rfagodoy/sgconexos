import { createServerFn } from "@tanstack/react-start";
import { eq, ilike, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { produtos, elencoItems, licenciamentos, reexibicoes, conexos } from "@/db/schema";

/** Escapa curingas do LIKE para que o termo do usuário case literalmente. */
function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (m) => `\\${m}`);
}
import type {
  Produto,
  ElencoItem,
  LicenciamentoItem,
  ReexibicaoItem,
  StatusProduto,
} from "./types";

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

// Agrupa filhos por produtoId em O(n) — evita .filter() por produto (O(n×m)).
function groupByProduto<T extends { produtoId: string }>(rows: T[]): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const arr = m.get(r.produtoId);
    if (arr) arr.push(r);
    else m.set(r.produtoId, [r]);
  }
  return m;
}

export const listProdutos = createServerFn({ method: "GET" }).handler(async () => {
  const [produtoRows, elencoRows, licRows, reexRows] = await Promise.all([
    db.select().from(produtos).orderBy(produtos.titulo),
    db.select().from(elencoItems),
    db.select().from(licenciamentos),
    db.select().from(reexibicoes),
  ]);
  const elencoByProduto = groupByProduto(elencoRows);
  const licByProduto = groupByProduto(licRows);
  const reexByProduto = groupByProduto(reexRows);
  return produtoRows.map((p) =>
    mapProduto(
      p,
      elencoByProduto.get(p.id) ?? [],
      licByProduto.get(p.id) ?? [],
      reexByProduto.get(p.id) ?? [],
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
      await tx
        .insert(produtos)
        .values(produtoVals)
        .onConflictDoUpdate({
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

      // Sub-itens por DIFF: faz upsert dos que ficam/entram e remove só os que
      // saíram. NÃO apaga tudo para reinserir — apagar um filho referenciado por
      // conexos (elenco_item_id / licenciamento_id / reexibicao_id, FK NO ACTION)
      // abortaria a transação e impediria até editar o título de um produto que
      // já gerou conexos. Remover um filho ainda em uso é bloqueado com mensagem.

      // ── ELENCO ──
      const elencoCompleto = data.elenco.filter((e) => e.contratoId && e.pessoaId && e.funcaoId);
      const incomingElenco = new Set(elencoCompleto.map((e) => e.id));
      const existingElenco = await tx
        .select({ id: elencoItems.id })
        .from(elencoItems)
        .where(eq(elencoItems.produtoId, data.id));
      const removedElenco = existingElenco.map((r) => r.id).filter((id) => !incomingElenco.has(id));
      if (removedElenco.length > 0) {
        const [used] = await tx
          .select({ id: conexos.id })
          .from(conexos)
          .where(inArray(conexos.elencoItemId, removedElenco))
          .limit(1);
        if (used) {
          throw new Error(
            "Não é possível remover um integrante do elenco que já possui conexos vinculados. Estorne ou exclua os conexos correspondentes antes.",
          );
        }
        await tx.delete(elencoItems).where(inArray(elencoItems.id, removedElenco));
      }
      if (elencoCompleto.length > 0) {
        await tx
          .insert(elencoItems)
          .values(
            elencoCompleto.map((e) => ({
              id: e.id,
              produtoId: data.id,
              contratoId: e.contratoId,
              pessoaId: e.pessoaId,
              funcaoId: e.funcaoId,
              papel: e.papel,
              fotos: e.fotos ?? [],
            })),
          )
          .onConflictDoUpdate({
            target: elencoItems.id,
            set: {
              contratoId: sql`excluded.contrato_id`,
              pessoaId: sql`excluded.pessoa_id`,
              funcaoId: sql`excluded.funcao_id`,
              papel: sql`excluded.papel`,
              fotos: sql`excluded.fotos`,
            },
          });
      }

      // ── LICENCIAMENTOS ──
      const incomingLic = new Set(data.licenciamentos.map((l) => l.id));
      const existingLic = await tx
        .select({ id: licenciamentos.id })
        .from(licenciamentos)
        .where(eq(licenciamentos.produtoId, data.id));
      const removedLic = existingLic.map((r) => r.id).filter((id) => !incomingLic.has(id));
      if (removedLic.length > 0) {
        const [used] = await tx
          .select({ id: conexos.id })
          .from(conexos)
          .where(inArray(conexos.licenciamentoId, removedLic))
          .limit(1);
        if (used) {
          throw new Error(
            "Não é possível remover um licenciamento que já possui conexos vinculados. Estorne ou exclua os conexos correspondentes antes.",
          );
        }
        await tx.delete(licenciamentos).where(inArray(licenciamentos.id, removedLic));
      }
      if (data.licenciamentos.length > 0) {
        await tx
          .insert(licenciamentos)
          .values(
            data.licenciamentos.map((l) => ({
              id: l.id,
              produtoId: data.id,
              contratoId: l.contratoId ?? null,
              orcamentoId: l.orcamentoId ?? null,
              ordem: l.ordem ?? null,
              dataBase: l.dataBase ?? null,
              observacoes: l.observacoes ?? null,
            })),
          )
          .onConflictDoUpdate({
            target: licenciamentos.id,
            set: {
              contratoId: sql`excluded.contrato_id`,
              orcamentoId: sql`excluded.orcamento_id`,
              ordem: sql`excluded.ordem`,
              dataBase: sql`excluded.data_base`,
              observacoes: sql`excluded.observacoes`,
            },
          });
      }

      // ── REEXIBIÇÕES ──
      const incomingReex = new Set(data.reexibicoes.map((r) => r.id));
      const existingReex = await tx
        .select({ id: reexibicoes.id })
        .from(reexibicoes)
        .where(eq(reexibicoes.produtoId, data.id));
      const removedReex = existingReex.map((r) => r.id).filter((id) => !incomingReex.has(id));
      if (removedReex.length > 0) {
        const [used] = await tx
          .select({ id: conexos.id })
          .from(conexos)
          .where(inArray(conexos.reexibicaoId, removedReex))
          .limit(1);
        if (used) {
          throw new Error(
            "Não é possível remover uma reexibição que já possui conexos vinculados. Estorne ou exclua os conexos correspondentes antes.",
          );
        }
        await tx.delete(reexibicoes).where(inArray(reexibicoes.id, removedReex));
      }
      if (data.reexibicoes.length > 0) {
        await tx
          .insert(reexibicoes)
          .values(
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
          )
          .onConflictDoUpdate({
            target: reexibicoes.id,
            set: {
              data: sql`excluded.data`,
              orcamentoId: sql`excluded.orcamento_id`,
              ordem: sql`excluded.ordem`,
              dataBase: sql`excluded.data_base`,
              capitulosReexibidos: sql`excluded.capitulos_reexibidos`,
              canal: sql`excluded.canal`,
              horario: sql`excluded.horario`,
              observacoes: sql`excluded.observacoes`,
            },
          });
      }
    });
  });

export const deleteProdutoById = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await db.delete(produtos).where(eq(produtos.id, data.id));
  });

// ── Updates PARCIAIS por id (edição inline a partir do grid de Conexos) ───────
// Atualizam APENAS as colunas escalares informadas, sem tocar nos filhos
// (elenco/licenciamentos/reexibições). O upsert completo faz delete+reinsert
// dos filhos, o que viola a FK conexos→elenco_items (NO ACTION) quando há
// conexos referenciando o elenco — por isso a edição inline usa estes updates.

const produtoFieldsSchema = z
  .object({
    tipoObraId: z.string(),
    titulo: z.string(),
    numeroCapitulos: z.number(),
    dataInicioGravacao: z.string(),
    dataFimGravacao: z.string(),
    dataInicioExibicao: z.string(),
    dataFimExibicao: z.string(),
    totalPagoElenco: z.number().nullable(),
    status: z.enum(["RASCUNHO", "ATIVO", "INATIVO"]),
  })
  .partial();

export const updateProdutoFields = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string(), patch: produtoFieldsSchema }))
  .handler(async ({ data }) => {
    const set: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(data.patch)) if (v !== undefined) set[k] = v;
    if (Object.keys(set).length === 0) return;
    set.atualizadoEm = new Date();
    await db.update(produtos).set(set).where(eq(produtos.id, data.id));
  });

export const updateLicenciamentoFields = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string(), patch: licenciamentoSchema.partial() }))
  .handler(async ({ data }) => {
    const allowed = ["contratoId", "orcamentoId", "ordem", "dataBase", "observacoes"] as const;
    const patch = data.patch as Record<string, unknown>;
    const set: Record<string, unknown> = {};
    for (const k of allowed) if (k in patch) set[k] = patch[k] ?? null;
    if (Object.keys(set).length === 0) return;
    await db.update(licenciamentos).set(set).where(eq(licenciamentos.id, data.id));
  });

export const updateReexibicaoFields = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string(), patch: reexibicaoSchema.partial() }))
  .handler(async ({ data }) => {
    const allowed = [
      "data",
      "orcamentoId",
      "ordem",
      "dataBase",
      "capitulosReexibidos",
      "observacoes",
      "canal",
      "horario",
    ] as const;
    const patch = data.patch as Record<string, unknown>;
    const set: Record<string, unknown> = {};
    for (const k of allowed) if (k in patch) set[k] = patch[k] ?? null;
    if (Object.keys(set).length === 0) return;
    await db.update(reexibicoes).set(set).where(eq(reexibicoes.id, data.id));
  });

// ─── Busca server-side para comboboxes (não carrega a base inteira) ────────────

/** Busca produtos por título (limite pequeno) → opções {value,label}. */
export const searchProdutos = createServerFn({ method: "GET" })
  .validator(z.object({ term: z.string().optional(), limit: z.number().optional() }))
  .handler(async ({ data }) => {
    const term = (data.term ?? "").trim();
    const limit = Math.min(Math.max(data.limit ?? 30, 1), 100);
    const rows = await db
      .select({ id: produtos.id, titulo: produtos.titulo })
      .from(produtos)
      .where(term ? ilike(produtos.titulo, `%${escapeLike(term)}%`) : undefined)
      .orderBy(produtos.titulo)
      .limit(limit);
    return rows.map((r) => ({ value: r.id, label: r.titulo }));
  });

/** Resolve rótulos de vários produtos por id (para exibir seleções já gravadas). */
export const produtosByIds = createServerFn({ method: "POST" })
  .validator(z.object({ ids: z.array(z.string()) }))
  .handler(async ({ data }) => {
    if (data.ids.length === 0) return [];
    const rows = await db
      .select({ id: produtos.id, titulo: produtos.titulo })
      .from(produtos)
      .where(inArray(produtos.id, data.ids));
    return rows.map((r) => ({ value: r.id, label: r.titulo }));
  });

/**
 * Inserção em massa (importação): produtos + elenco + licenciamentos + reexibições.
 *
 * Importante: o PostgreSQL aceita no máximo ~65.535 parâmetros por statement.
 * Por isso cada tabela é inserida em sub-blocos limitados por (linhas × colunas),
 * bem abaixo do teto. Itens de elenco com FKs incompletas são descartados
 * (mesma regra do upsert individual). Ignora conflitos de id (registros novos).
 */
export const bulkInsertProdutos = createServerFn({ method: "POST" })
  .validator(z.array(produtoSchema))
  .handler(async ({ data }) => {
    if (data.length === 0) return;

    const insertChunked = async <T extends Record<string, unknown>>(
      table: typeof produtos | typeof elencoItems | typeof licenciamentos | typeof reexibicoes,
      rows: T[],
      perChunk: number,
    ) => {
      for (let i = 0; i < rows.length; i += perChunk) {
        await db
          .insert(table)
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          .values(rows.slice(i, i + perChunk) as any)
          .onConflictDoNothing();
      }
    };

    // 1) Produtos (FK de elenco/licenciamentos/reexibições) — ~11 colunas
    await insertChunked(
      produtos,
      data.map((d) => ({
        id: d.id,
        tipoObraId: d.tipoObraId,
        titulo: d.titulo,
        numeroCapitulos: d.numeroCapitulos,
        dataInicioGravacao: d.dataInicioGravacao,
        dataFimGravacao: d.dataFimGravacao,
        dataInicioExibicao: d.dataInicioExibicao,
        dataFimExibicao: d.dataFimExibicao,
        totalPagoElenco: d.totalPagoElenco ?? null,
        status: d.status,
        criadoEm: new Date(d.criadoEm),
        atualizadoEm: new Date(d.atualizadoEm),
      })),
      4000,
    );

    // 2) Elenco — 7 colunas → blocos de 8.000 (56k params)
    await insertChunked(
      elencoItems,
      data.flatMap((d) =>
        d.elenco
          .filter((e) => e.contratoId && e.pessoaId && e.funcaoId)
          .map((e) => ({
            id: e.id,
            produtoId: d.id,
            contratoId: e.contratoId,
            pessoaId: e.pessoaId,
            funcaoId: e.funcaoId,
            papel: e.papel,
            fotos: e.fotos ?? [],
          })),
      ),
      8000,
    );

    // 3) Licenciamentos — 6 colunas → blocos de 8.000
    await insertChunked(
      licenciamentos,
      data.flatMap((d) =>
        d.licenciamentos.map((l) => ({
          id: l.id,
          produtoId: d.id,
          contratoId: l.contratoId ?? null,
          orcamentoId: l.orcamentoId ?? null,
          ordem: l.ordem ?? null,
          dataBase: l.dataBase ?? null,
          observacoes: l.observacoes ?? null,
        })),
      ),
      8000,
    );

    // 4) Reexibições — 10 colunas → blocos de 5.000
    await insertChunked(
      reexibicoes,
      data.flatMap((d) =>
        d.reexibicoes.map((r) => ({
          id: r.id,
          produtoId: d.id,
          data: r.data,
          orcamentoId: r.orcamentoId ?? null,
          ordem: r.ordem ?? null,
          dataBase: r.dataBase ?? null,
          capitulosReexibidos: r.capitulosReexibidos ?? null,
          canal: r.canal ?? null,
          horario: r.horario ?? null,
          observacoes: r.observacoes ?? null,
        })),
      ),
      5000,
    );
  });
