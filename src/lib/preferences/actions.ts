import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query, execute } from "@/db/client";
import type { JsonValue } from "@/db/schema";
import { exigirSessao } from "@/lib/auth/sessao";
import { recusar, validar } from "@/lib/admin/entrada";
import { LIMITES_PREFERENCIA, bytesDoTexto } from "@/lib/admin/regras-administracao";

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
  const sessao = await exigirSessao();
  const rows = await query<PreferenceRow>(
    `SELECT [key], value FROM user_preferences WHERE user_id = @p0`,
    [sessao.login],
  );
  return Object.fromEntries(
    rows.map((linha) => [linha.key, JSON.parse(linha.value) as JsonValue] as const),
  ) as Record<string, JsonValue>;
});

/**
 * Chaves que só o SERVIDOR grava (1.4.28). Pela tela, um usuário sem
 * `conexos.salvar_visao` montava uma "visão pessoal" em `conexos:views:v1`,
 * zerava a marca de migração e chamava `migrarVisoesDoUsuario`: a visão virava
 * COMPARTILHADA, para todos (auditoria de 24/11/2026).
 */
const SO_O_SERVIDOR_GRAVA = new Set(["conexos:views:v1", "conexos:layout-na-visao:v1"]);
/** A tela só marca esta como `true`; voltar a `false` reabria a migração. */
const SO_VERDADEIRO = "conexos:visoes-compartilhadas:v1";

/** Grava uma preferência do usuário da sessão. */
export const setUserPreference = createServerFn({ method: "POST" })
  .validator(
    validar(
      z.object({
        // Formato das chaves da tela ("conexos:col-order:v1"): sem espaço nem aspas.
        key: z
          .string()
          .min(1)
          .max(120)
          .regex(/^[A-Za-z0-9:._-]+$/),
        // Sem valor (1.4.31): `JSON.stringify(undefined)` não é texto, e o
        // INSERT estourava no banco com erro genérico em vez de recusar.
        value: z.unknown().refine((valor) => valor !== undefined, "Informe o valor."),
      }),
      { key: "Chave", value: "Valor" },
    ),
  )
  .handler(async ({ data }) => {
    const sessao = await exigirSessao();
    if (SO_O_SERVIDOR_GRAVA.has(data.key) || (data.key === SO_VERDADEIRO && data.value !== true))
      recusar(400, "Esta preferência não pode ser gravada pela tela.");
    const id = `${sessao.login}:${data.key}`;
    const value = JSON.stringify(data.value);
    // Tetos (1.4.31): a preferência é lida a cada abertura da tela, e antes
    // qualquer sessão gravava megabytes ou milhares de chaves. Os valores
    // reais ficam muito abaixo (ver `LIMITES_PREFERENCIA`).
    if (bytesDoTexto(value) > LIMITES_PREFERENCIA.valorBytes)
      recusar(
        400,
        `Dados inválidos. Valor: a preferência passou de ${LIMITES_PREFERENCIA.valorBytes / 1024} KB.`,
      );
    const [contagem] = await query<{ total: number; existe: number }>(
      `SELECT COUNT(*) AS total, SUM(CASE WHEN id = @p1 THEN 1 ELSE 0 END) AS existe
         FROM user_preferences WHERE user_id = @p0`,
      [sessao.login, id],
    );
    if (!contagem?.existe && (contagem?.total ?? 0) >= LIMITES_PREFERENCIA.chavesPorUsuario)
      recusar(
        400,
        `Dados inválidos. Limite de ${LIMITES_PREFERENCIA.chavesPorUsuario} preferências por usuário.`,
      );
    const updatedAt = new Date();
    // Upsert por id (PK): atualiza se já existe, senão insere.
    await execute(
      `UPDATE user_preferences SET value = @p1, updated_at = @p2 WHERE id = @p0;
       IF @@ROWCOUNT = 0
         INSERT INTO user_preferences (id, user_id, [key], value, updated_at)
         VALUES (@p0, @p3, @p4, @p1, @p2);`,
      [id, value, updatedAt, sessao.login, data.key],
    );
  });
