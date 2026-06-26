import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query, execute } from "@/db/client";
import type { JsonValue } from "@/db/schema";

// `user_preferences.value` é NVARCHAR(MAX) com JSON serializado. A leitura
// reconstrói o valor de domínio (JSON.parse) e a escrita serializa
// (JSON.stringify). A coluna chave é `[key]` (palavra reservada no T-SQL).

type PreferenceRow = {
  key: string;
  value: string; // JSON
};

/** Returns all preferences for a user as a key→value map. */
export const getUserPreferences = createServerFn({ method: "GET" })
  .validator(z.object({ userId: z.string().min(1) }))
  .handler(async ({ data }) => {
    const rows = await query<PreferenceRow>(
      `SELECT [key], value FROM user_preferences WHERE user_id = @p0`,
      [data.userId],
    );
    return Object.fromEntries(
      rows.map((r) => [r.key, JSON.parse(r.value) as JsonValue] as const),
    ) as Record<string, JsonValue>;
  });

/** Upserts a single preference for a user. */
export const setUserPreference = createServerFn({ method: "POST" })
  .validator(
    z.object({
      userId: z.string().min(1),
      key: z.string().min(1),
      value: z.unknown(),
    }),
  )
  .handler(async ({ data }) => {
    const id = `${data.userId}:${data.key}`;
    const value = JSON.stringify(data.value);
    const updatedAt = new Date();
    // Upsert por id: atualiza se já existe, senão insere (equivale ao
    // onConflictDoUpdate do Drizzle, alvo na PK `id`).
    await execute(
      `UPDATE user_preferences SET value = @p1, updated_at = @p2 WHERE id = @p0;
       IF @@ROWCOUNT = 0
         INSERT INTO user_preferences (id, user_id, [key], value, updated_at)
         VALUES (@p0, @p3, @p4, @p1, @p2);`,
      [id, value, updatedAt, data.userId, data.key],
    );
  });

/** Deletes a single preference for a user. */
export const deleteUserPreference = createServerFn({ method: "POST" })
  .validator(z.object({ userId: z.string().min(1), key: z.string().min(1) }))
  .handler(async ({ data }) => {
    await execute(`DELETE FROM user_preferences WHERE user_id = @p0 AND [key] = @p1`, [
      data.userId,
      data.key,
    ]);
  });
