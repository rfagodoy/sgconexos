/**
 * O perfil e o usuário padrão de uma base nova — só SERVIDOR (1.4.25).
 *
 * Moravam nos arquivos de server functions (`profile-actions.ts` e
 * `user-actions.ts`), fora de qualquer handler, e por isso iam para o pacote
 * da tela, com o texto dos INSERTs. O código é o mesmo, movido sem alteração;
 * os handlers o carregam por `import()`.
 */
import { informar } from "@/lib/aviso";

/**
 * Hash bcrypt (custo 12) da senha inicial do `admin`. O mesmo valor está em
 * `installer/redefinir-senha-admin.mjs`; os dois precisam mudar juntos.
 */
export const HASH_SENHA_INICIAL_ADMIN =
  "$2b$12$nrwtSEiza6K8ED1GpgWts.Xy7EzzcZcD3CTZnsYFc2K603Pv5nN4G";

export async function ensureDefaultAdmin(): Promise<void> {
  const { queryOne, execute } = await import("@/db/client");

  const existing = await queryOne<{ id: string }>(`SELECT TOP (1) id FROM managed_users`);
  if (existing) return;

  const { nanoid } = await import("nanoid");
  const { ensureDefaultProfile } = await import("./perfil-padrao");

  await ensureDefaultProfile();

  // Usuário padrão do sistema: login "admin", com a senha inicial informada pelo
  // fornecedor na entrega. Desde a 1.4.28 a senha não aparece em texto em lugar
  // nenhum (código, instalador, manuais): só o hash fica aqui.
  //
  // ⚠️ Nasce com `must_change_password = true`, e o servidor recusa qualquer
  // outra operação até a troca (`exigirSessao`).
  const hash = HASH_SENHA_INICIAL_ADMIN;
  const now = new Date();

  // `perfil_base_id` (1.4.33): o perfil do cadastro nasce igual ao em vigor.
  await execute(
    `INSERT INTO managed_users
       (id, name, email, login, password_hash, profile_id, perfil_base_id, active, ad_sync, must_change_password, created_at, updated_at)
     VALUES (@p0, @p1, @p2, @p3, @p4, @p5, @p5, @p6, @p7, @p8, @p9, @p10)`,
    [nanoid(), "Administrador", "", "admin", hash, "system-admin", true, false, true, now, now],
  );

  informar("usuarios.admin_padrao_criado", { login: "admin", trocaExigida: true });
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
