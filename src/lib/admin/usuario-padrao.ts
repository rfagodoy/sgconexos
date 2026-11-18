/**
 * O perfil e o usuário padrão de uma base nova — só SERVIDOR (1.4.25).
 *
 * Moravam nos arquivos de server functions (`profile-actions.ts` e
 * `user-actions.ts`), fora de qualquer handler, e por isso iam para o pacote
 * da tela, com o texto dos INSERTs. O código é o mesmo, movido sem alteração;
 * os handlers o carregam por `import()`.
 */
import { informar } from "@/lib/aviso";

export async function ensureDefaultAdmin(): Promise<void> {
  const { queryOne, execute } = await import("@/db/client");

  const existing = await queryOne<{ id: string }>(`SELECT TOP (1) id FROM managed_users`);
  if (existing) return;

  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  const { ensureDefaultProfile } = await import("./perfil-padrao");

  await ensureDefaultProfile();

  // Usuário padrão do sistema: login "admin", senha "admin123*".
  //
  // ⚠️ Nasce com `must_change_password = true`. A senha inicial está no código,
  // e portanto é pública: quem lê o repositório a conhece. Era a ÚNICA conta
  // isenta da troca obrigatória que `createUserAction` impõe a todo usuário
  // novo — justamente a mais poderosa do sistema.
  const hash = await bcrypt.hash("admin123*", 12);
  const now = new Date();

  await execute(
    `INSERT INTO managed_users
       (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     VALUES (@p0, @p1, @p2, @p3, @p4, @p5, @p6, @p7, @p8, @p9, @p10)`,
    [nanoid(), "Administrador", "", "admin", hash, "system-admin", true, false, true, now, now],
  );

  informar("usuarios.admin_padrao_criado", { login: "admin", trocaExigida: true });
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
