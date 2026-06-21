import { createServerFn } from "@tanstack/react-start";
import { eq, ilike, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { pessoas } from "@/db/schema";
import type { Pessoa } from "./types";

/** Escapa curingas do LIKE para que o termo do usuário case literalmente. */
function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (m) => `\\${m}`);
}

// ─── Schema ───────────────────────────────────────────────────────────────────

const pessoaSchema = z.object({
  id: z.string(),
  tipoCadastro: z.enum(["PF_BRASILEIRA", "PF_ESTRANGEIRA", "PJ_BRASILEIRA", "PJ_ESTRANGEIRA"]),
  nome: z.string(),
  numeroIdentificacao: z.string().optional().nullable(),
  cnpj: z.string().optional().nullable(),
  cpf: z.string().optional().nullable(),
  dataNascimento: z.string().optional().nullable(),
  participanteFalecido: z.string().optional().nullable(),
  codigoSap: z.string(),
  email: z.string(),
  telefonesCelular: z.array(z.string()),
  telefonesFixo: z.array(z.string()),
  status: z.enum(["ATIVO", "INATIVO"]),
  criadoEm: z.string(),
  atualizadoEm: z.string(),
});

const idSchema = z.object({ id: z.string() });

// ─── Helpers ─────────────────────────────────────────────────────────────────

function mapRow(row: typeof pessoas.$inferSelect): Pessoa {
  return {
    id: row.id,
    tipoCadastro: row.tipoCadastro as Pessoa["tipoCadastro"],
    nome: row.nome,
    numeroIdentificacao: row.numeroIdentificacao ?? undefined,
    cnpj: row.cnpj ?? undefined,
    cpf: row.cpf ?? undefined,
    dataNascimento: row.dataNascimento ?? undefined,
    participanteFalecido: row.participanteFalecido ?? undefined,
    codigoSap: row.codigoSap,
    email: row.email,
    telefonesCelular: row.telefonesCelular,
    telefonesFixo: row.telefonesFixo,
    status: row.status as "ATIVO" | "INATIVO",
    criadoEm: row.criadoEm.toISOString(),
    atualizadoEm: row.atualizadoEm.toISOString(),
  };
}

function makeVals(d: z.infer<typeof pessoaSchema>) {
  return {
    id: d.id,
    tipoCadastro: d.tipoCadastro,
    nome: d.nome,
    numeroIdentificacao: d.numeroIdentificacao ?? null,
    cnpj: d.cnpj ?? null,
    cpf: d.cpf ?? null,
    dataNascimento: d.dataNascimento ?? null,
    participanteFalecido: d.participanteFalecido ?? null,
    codigoSap: d.codigoSap,
    email: d.email,
    telefonesCelular: d.telefonesCelular,
    telefonesFixo: d.telefonesFixo,
    status: d.status,
    criadoEm: new Date(d.criadoEm),
    atualizadoEm: new Date(d.atualizadoEm),
  };
}

// ─── Server functions ─────────────────────────────────────────────────────────

export const listPessoas = createServerFn({ method: "GET" }).handler(async () => {
  const rows = await db.select().from(pessoas).orderBy(pessoas.nome);
  return rows.map(mapRow);
});

export const getPessoaById = createServerFn({ method: "GET" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    const [row] = await db.select().from(pessoas).where(eq(pessoas.id, data.id));
    return row ? mapRow(row) : null;
  });

// ─── Busca server-side para comboboxes (não carrega a base inteira) ────────────

/** Busca pessoas por nome (limite pequeno) → opções {value,label} para combobox. */
export const searchPessoas = createServerFn({ method: "GET" })
  .validator(z.object({ term: z.string().optional(), limit: z.number().optional() }))
  .handler(async ({ data }) => {
    const term = (data.term ?? "").trim();
    const limit = Math.min(Math.max(data.limit ?? 30, 1), 100);
    const rows = await db
      .select({ id: pessoas.id, nome: pessoas.nome })
      .from(pessoas)
      .where(term ? ilike(pessoas.nome, `%${escapeLike(term)}%`) : undefined)
      .orderBy(pessoas.nome)
      .limit(limit);
    return rows.map((r) => ({ value: r.id, label: r.nome }));
  });

/** Resolve rótulos de várias pessoas por id (para exibir seleções já gravadas). */
export const pessoasByIds = createServerFn({ method: "POST" })
  .validator(z.object({ ids: z.array(z.string()) }))
  .handler(async ({ data }) => {
    if (data.ids.length === 0) return [];
    const rows = await db
      .select({ id: pessoas.id, nome: pessoas.nome })
      .from(pessoas)
      .where(inArray(pessoas.id, data.ids));
    return rows.map((r) => ({ value: r.id, label: r.nome }));
  });

/** Dados de exibição (nome/tipo/SAP) de várias pessoas por id. */
export const pessoaCardsByIds = createServerFn({ method: "POST" })
  .validator(z.object({ ids: z.array(z.string()) }))
  .handler(async ({ data }) => {
    if (data.ids.length === 0) return [];
    const rows = await db
      .select({
        id: pessoas.id,
        nome: pessoas.nome,
        tipoCadastro: pessoas.tipoCadastro,
        codigoSap: pessoas.codigoSap,
      })
      .from(pessoas)
      .where(inArray(pessoas.id, data.ids));
    return rows.map((r) => ({
      id: r.id,
      nome: r.nome,
      tipoCadastro: r.tipoCadastro as Pessoa["tipoCadastro"],
      codigoSap: r.codigoSap,
    }));
  });

export const upsertPessoa = createServerFn({ method: "POST" })
  .validator(pessoaSchema)
  .handler(async ({ data }) => {
    const v = makeVals(data);
    await db
      .insert(pessoas)
      .values(v)
      .onConflictDoUpdate({
        target: pessoas.id,
        set: {
          tipoCadastro: v.tipoCadastro,
          nome: v.nome,
          numeroIdentificacao: v.numeroIdentificacao,
          cnpj: v.cnpj,
          cpf: v.cpf,
          dataNascimento: v.dataNascimento,
          participanteFalecido: v.participanteFalecido,
          codigoSap: v.codigoSap,
          email: v.email,
          telefonesCelular: v.telefonesCelular,
          telefonesFixo: v.telefonesFixo,
          status: v.status,
          atualizadoEm: v.atualizadoEm,
        },
      });
  });

export const deletePessoaById = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await db.delete(pessoas).where(eq(pessoas.id, data.id));
  });

/** Inserção em massa (importação). Ignora conflitos de id (registros novos). */
export const bulkInsertPessoas = createServerFn({ method: "POST" })
  .validator(z.array(pessoaSchema))
  .handler(async ({ data }) => {
    if (data.length === 0) return;
    const rows = data.map(makeVals);
    // ~14 colunas → 4000 linhas/insert ≈ 56k params.
    for (let i = 0; i < rows.length; i += 4000) {
      await db
        .insert(pessoas)
        .values(rows.slice(i, i + 4000))
        .onConflictDoNothing();
    }
  });
