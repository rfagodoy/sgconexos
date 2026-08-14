import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query, execute } from "@/db/client";
import type { JsonValue } from "@/db/schema";
import { exigirSessao } from "@/lib/auth/sessao";

// `user_preferences.value` é NVARCHAR(MAX) com JSON serializado. A leitura
// reconstrói o valor de domínio (JSON.parse) e a escrita serializa
// (JSON.stringify). A coluna chave é `[key]` (palavra reservada no T-SQL).
//
// ⚠️ O DONO da preferência sai da SESSÃO, nunca de parâmetro.
//
// As três funções recebiam `userId` do cliente. Autenticar sozinho não
// resolveria: qualquer usuário continuaria lendo e escrevendo a configuração de
// outro — inclusive `conexos:columns-config:v1` do `admin`, que é onde vive o
// TIPO das colunas de usuário (o schema das colunas personalizadas). Quem
// escrevesse ali mudaria como a importação converte data e número para todo
// mundo.
//
// `user_preferences.user_id` guarda o LOGIN, não o id — mantido assim para não
// invalidar as preferências que já existem.

type PreferenceRow = {
  key: string;
  value: string; // JSON
};

/** Todas as preferências do usuário da sessão, como mapa chave→valor. */
export const getUserPreferences = createServerFn({ method: "GET" }).handler(async () => {
  const s = await exigirSessao();
  const rows = await query<PreferenceRow>(
    `SELECT [key], value FROM user_preferences WHERE user_id = @p0`,
    [s.login],
  );
  return Object.fromEntries(
    rows.map((r) => [r.key, JSON.parse(r.value) as JsonValue] as const),
  ) as Record<string, JsonValue>;
});

/** Grava uma preferência do usuário da sessão. */
export const setUserPreference = createServerFn({ method: "POST" })
  .validator(
    z.object({
      key: z.string().min(1),
      value: z.unknown(),
    }),
  )
  .handler(async ({ data }) => {
    const s = await exigirSessao();
    const id = `${s.login}:${data.key}`;
    const value = JSON.stringify(data.value);
    const updatedAt = new Date();
    // Upsert por id (PK): atualiza se já existe, senão insere.
    await execute(
      `UPDATE user_preferences SET value = @p1, updated_at = @p2 WHERE id = @p0;
       IF @@ROWCOUNT = 0
         INSERT INTO user_preferences (id, user_id, [key], value, updated_at)
         VALUES (@p0, @p3, @p4, @p1, @p2);`,
      [id, value, updatedAt, s.login, data.key],
    );
  });

/** Apaga uma preferência do usuário da sessão. */
export const deleteUserPreference = createServerFn({ method: "POST" })
  .validator(z.object({ key: z.string().min(1) }))
  .handler(async ({ data }) => {
    const s = await exigirSessao();
    await execute(`DELETE FROM user_preferences WHERE user_id = @p0 AND [key] = @p1`, [
      s.login,
      data.key,
    ]);
  });
