import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query, execute } from "@/db/client";
import type { LookupItem, StatusLookup } from "./types";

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

// ─── Mapeamento de linha ─────────────────────────────────────────────────────
//
// O SQL Server devolve `extra` como NVARCHAR(MAX) (JSON serializado) e os
// timestamps como Date. mapRow reconstrói o LookupItem de domínio.

type LookupRow = {
  id: string;
  codigo: string;
  nome: string;
  status: string;
  extra: string | null; // JSON
  criadoEm: Date;
  atualizadoEm: Date;
};

function mapRow(row: LookupRow): LookupItem {
  return {
    id: row.id,
    codigo: row.codigo,
    nome: row.nome,
    status: row.status as StatusLookup,
    extra: row.extra ? (JSON.parse(row.extra) as Record<string, string>) : undefined,
    criadoEm: row.criadoEm.toISOString(),
    atualizadoEm: row.atualizadoEm.toISOString(),
  };
}

// ─── Helpers de acesso (T-SQL) ───────────────────────────────────────────────
//
// `table`/`orderCol` são identificadores CONSTANTES internos (nunca entrada do
// usuário) — seguros para interpolar. Todo operando vai por bind param @pN.

async function lookupList(table: string, orderCol: string): Promise<LookupItem[]> {
  const rows = await query<LookupRow>(
    `SELECT id, codigo, nome, status, extra,
            criado_em AS criadoEm, atualizado_em AS atualizadoEm
       FROM ${table}
      ORDER BY ${orderCol}`,
  );
  return rows.map(mapRow);
}

// Upsert por id: atualiza as colunas mutáveis (preserva criado_em); se nenhuma
// linha foi afetada, insere. Equivale ao onConflictDoUpdate do Drizzle.
async function lookupUpsert(table: string, data: z.infer<typeof itemSchema>): Promise<void> {
  const extra = data.extra ? JSON.stringify(data.extra) : null;
  await execute(
    `UPDATE ${table}
        SET codigo = @p1, nome = @p2, status = @p3, extra = @p4, atualizado_em = @p6
      WHERE id = @p0;
     IF @@ROWCOUNT = 0
       INSERT INTO ${table} (id, codigo, nome, status, extra, criado_em, atualizado_em)
       VALUES (@p0, @p1, @p2, @p3, @p4, @p5, @p6);`,
    [
      data.id,
      data.codigo,
      data.nome,
      data.status,
      extra,
      new Date(data.criadoEm),
      new Date(data.atualizadoEm),
    ],
  );
}

async function lookupDelete(table: string, id: string): Promise<void> {
  await execute(`DELETE FROM ${table} WHERE id = @p0`, [id]);
}

// ─── tipos_solicitacao ────────────────────────────────────────────────────────

export const listTiposSolicitacao = createServerFn({ method: "GET" }).handler(async () =>
  lookupList("tipos_solicitacao", "nome"),
);

export const upsertTipoSolicitacao = createServerFn({ method: "POST" })
  .validator(itemSchema)
  .handler(async ({ data }) => {
    await lookupUpsert("tipos_solicitacao", data);
  });

export const deleteTipoSolicitacao = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await lookupDelete("tipos_solicitacao", data.id);
  });

// ─── situacoes_pagamento ──────────────────────────────────────────────────────

export const listSituacoesPagamento = createServerFn({ method: "GET" }).handler(async () =>
  lookupList("situacoes_pagamento", "nome"),
);

export const upsertSituacaoPagamento = createServerFn({ method: "POST" })
  .validator(itemSchema)
  .handler(async ({ data }) => {
    await lookupUpsert("situacoes_pagamento", data);
  });

export const deleteSituacaoPagamento = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await lookupDelete("situacoes_pagamento", data.id);
  });

// ─── origem_despesa ───────────────────────────────────────────────────────────

export const listOrigemDespesa = createServerFn({ method: "GET" }).handler(async () =>
  lookupList("origem_despesa", "nome"),
);

export const upsertOrigemDespesa = createServerFn({ method: "POST" })
  .validator(itemSchema)
  .handler(async ({ data }) => {
    await lookupUpsert("origem_despesa", data);
  });

export const deleteOrigemDespesa = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await lookupDelete("origem_despesa", data.id);
  });

// ─── tipos_obra ───────────────────────────────────────────────────────────────

export const listTiposObra = createServerFn({ method: "GET" }).handler(async () =>
  lookupList("tipos_obra", "nome"),
);

export const upsertTipoObra = createServerFn({ method: "POST" })
  .validator(itemSchema)
  .handler(async ({ data }) => {
    await lookupUpsert("tipos_obra", data);
  });

export const deleteTipoObra = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await lookupDelete("tipos_obra", data.id);
  });

// ─── funcoes ──────────────────────────────────────────────────────────────────

export const listFuncoes = createServerFn({ method: "GET" }).handler(async () =>
  lookupList("funcoes", "nome"),
);

export const upsertFuncao = createServerFn({ method: "POST" })
  .validator(itemSchema)
  .handler(async ({ data }) => {
    await lookupUpsert("funcoes", data);
  });

export const deleteFuncao = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await lookupDelete("funcoes", data.id);
  });

// ─── paises ───────────────────────────────────────────────────────────────────

export const listPaises = createServerFn({ method: "GET" }).handler(async () =>
  lookupList("paises", "codigo"),
);

export const upsertPais = createServerFn({ method: "POST" })
  .validator(itemSchema)
  .handler(async ({ data }) => {
    await lookupUpsert("paises", data);
  });

export const deletePais = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await lookupDelete("paises", data.id);
  });

// ─── moedas ───────────────────────────────────────────────────────────────────

export const listMoedas = createServerFn({ method: "GET" }).handler(async () =>
  lookupList("moedas", "nome"),
);

export const upsertMoeda = createServerFn({ method: "POST" })
  .validator(itemSchema)
  .handler(async ({ data }) => {
    await lookupUpsert("moedas", data);
  });

export const deleteMoeda = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await lookupDelete("moedas", data.id);
  });

// ─── indices_reajuste ─────────────────────────────────────────────────────────

export const listIndicesReajuste = createServerFn({ method: "GET" }).handler(async () =>
  lookupList("indices_reajuste", "nome"),
);

export const upsertIndiceReajuste = createServerFn({ method: "POST" })
  .validator(itemSchema)
  .handler(async ({ data }) => {
    await lookupUpsert("indices_reajuste", data);
  });

export const deleteIndiceReajuste = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await lookupDelete("indices_reajuste", data.id);
  });

// ─── orcamento ────────────────────────────────────────────────────────────────

export const listOrcamento = createServerFn({ method: "GET" }).handler(async () =>
  lookupList("orcamento", "nome"),
);

export const upsertOrcamento = createServerFn({ method: "POST" })
  .validator(itemSchema)
  .handler(async ({ data }) => {
    await lookupUpsert("orcamento", data);
  });

export const deleteOrcamento = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await lookupDelete("orcamento", data.id);
  });

// ─── Tipos exportados para o store ───────────────────────────────────────────

export interface LookupTableActions {
  listAll: () => Promise<LookupItem[]>;
  upsert: (opts: { data: LookupItem }) => Promise<void>;
  delete: (opts: { data: { id: string } }) => Promise<void>;
}
