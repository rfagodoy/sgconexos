/**
 * O perfil e o usuário padrão de uma base nova — só SERVIDOR (1.4.25).
 *
 * Moravam nos arquivos de server functions (`profile-actions.ts` e
 * `user-actions.ts`), fora de qualquer handler, e por isso iam para o pacote
 * da tela, com o texto dos INSERTs. O código é o mesmo, movido sem alteração;
 * os handlers o carregam por `import()`.
 */
import { TODAS_PERMISSOES } from "@/lib/auth/permissions";

export async function ensureDefaultProfile(): Promise<void> {
  const { queryOne, execute } = await import("@/db/client");

  const existing = await queryOne<{ id: string }>(`SELECT TOP (1) id FROM access_profiles`);
  if (existing) return;

  const now = new Date();
  await execute(
    `INSERT INTO access_profiles (id, name, description, permissions, is_system, created_at, updated_at)
     VALUES (@p0, @p1, @p2, @p3, @p4, @p5, @p6)`,
    [
      "system-admin",
      "Administrador",
      "Acesso completo a todos os módulos do sistema.",
      JSON.stringify(TODAS_PERMISSOES as string[]),
      true,
      now,
      now,
    ],
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
//
// O SQL Server devolve `permissions` como NVARCHAR(MAX) (JSON array de strings)
// e os timestamps como Date. toProfile reconstrói o AccessProfile de domínio.
