import { createServerFn } from "@tanstack/react-start";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { pessoas } from "@/db/schema";
import type { Pessoa } from "./types";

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

export const listPessoas = createServerFn({ method: "GET" })
  .handler(async () => {
    const rows = await db.select().from(pessoas).orderBy(pessoas.criadoEm);
    return rows.map(mapRow);
  });

export const getPessoaById = createServerFn({ method: "GET" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    const [row] = await db.select().from(pessoas).where(eq(pessoas.id, data.id));
    return row ? mapRow(row) : null;
  });

export const upsertPessoa = createServerFn({ method: "POST" })
  .validator(pessoaSchema)
  .handler(async ({ data }) => {
    const v = makeVals(data);
    await db.insert(pessoas).values(v).onConflictDoUpdate({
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
      await db.insert(pessoas).values(rows.slice(i, i + 4000)).onConflictDoNothing();
    }
  });
