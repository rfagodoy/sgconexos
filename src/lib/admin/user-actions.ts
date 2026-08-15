import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { ManagedUser } from "./types";
import type { Permissao } from "@/lib/auth/permission-types";
import type { ADUser } from "@/lib/auth";
import {
  criarSessao,
  encerrarSessao,
  exigirPermissao,
  exigirSessao,
  limparSessoesExpiradas,
  revogarSessoesDoUsuario,
  rotaPublica,
  sessaoAtual,
} from "@/lib/auth/sessao";

// ─── Bootstrap ────────────────────────────────────────────────────────────────

export async function ensureDefaultAdmin(): Promise<void> {
  const { queryOne, execute } = await import("@/db/client");

  const existing = await queryOne<{ id: string }>(`SELECT TOP (1) id FROM managed_users`);
  if (existing) return;

  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  const { ensureDefaultProfile } = await import("./profile-actions");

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

  console.log(
    "Usuário padrão criado: login 'admin' / senha 'admin123*' — a troca é exigida no primeiro acesso.",
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

type DbUser = {
  id: string;
  name: string;
  email: string;
  login: string;
  profileId: string;
  active: boolean;
  adSync: boolean;
  mustChangePassword: boolean;
  createdAt: Date;
  updatedAt: Date;
};

function toUser(r: DbUser): ManagedUser {
  return {
    id: r.id,
    name: r.name,
    email: r.email,
    login: r.login,
    profileId: r.profileId,
    active: r.active,
    adSync: r.adSync,
    mustChangePassword: r.mustChangePassword,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

// Projeção padrão de usuário (colunas físicas → camelCase de domínio).
const USER_COLUMNS = `
  id, name, email, login,
  profile_id AS profileId, active, ad_sync AS adSync,
  must_change_password AS mustChangePassword,
  created_at AS createdAt, updated_at AS updatedAt`;

// ─── Auth ─────────────────────────────────────────────────────────────────────

export const loginAction = createServerFn({ method: "POST" })
  .validator(z.object({ username: z.string(), password: z.string() }))
  .handler(async ({ data }): Promise<ADUser> => {
    // Pública por definição: é a porta. Declarada, não esquecida — ver
    // `rotaPublica` e `scripts/verificar-autorizacao.ts`.
    rotaPublica();
    const { queryOne } = await import("@/db/client");
    const bcrypt = await import("bcryptjs");

    await ensureDefaultAdmin();

    const user = await queryOne<{
      id: string;
      name: string;
      email: string;
      login: string;
      passwordHash: string;
      profileId: string;
      active: boolean;
      mustChangePassword: boolean;
    }>(
      `SELECT id, name, email, login,
              password_hash AS passwordHash,
              profile_id AS profileId, active,
              must_change_password AS mustChangePassword
         FROM managed_users
        WHERE login = @p0`,
      [data.username.trim().toLowerCase()],
    );

    if (!user) throw new Error("Usuário não encontrado.");
    if (!user.active) throw new Error("Usuário inativo. Contate o administrador.");

    const valid = await bcrypt.compare(data.password, user.passwordHash);
    if (!valid) throw new Error("Senha incorreta.");

    const profile = await queryOne<{ permissions: string | null }>(
      `SELECT permissions FROM access_profiles WHERE id = @p0`,
      [user.profileId],
    );
    const permissions = (
      profile?.permissions ? JSON.parse(profile.permissions) : []
    ) as Permissao[];

    // A partir daqui existe sessão no SERVIDOR. O que o cliente recebe abaixo é
    // só para desenhar a tela; a autorização não depende mais disso.
    await criarSessao(user.id);

    // Faxina das sessões vencidas, de carona no login: é o único evento que
    // acontece na frequência certa (algumas por dia) e o DELETE é coberto por
    // índice. Um job à parte seria mais uma peça para o cliente operar.
    void limparSessoesExpiradas().catch(() => {
      /* faxina não pode derrubar o login */
    });

    return {
      username: user.login,
      displayName: user.name,
      email: user.email,
      groups: [],
      permissions,
      mustChangePassword: user.mustChangePassword,
    };
  });

/**
 * Quem sou eu, segundo o servidor.
 *
 * É por aqui que a tela reidrata depois de um F5, em vez de reler o JSON que ela
 * mesma tinha escrito no `localStorage`. Devolve `null` quando não há sessão —
 * não é erro, é a resposta.
 */
export const meAction = createServerFn({ method: "GET" }).handler(
  async (): Promise<ADUser | null> => {
    rotaPublica();
    const s = await sessaoAtual();
    if (!s) return null;
    return {
      username: s.login,
      displayName: s.nome,
      email: s.email,
      groups: [],
      permissions: [...s.permissoes],
      mustChangePassword: s.mustChangePassword,
    };
  },
);

export const logoutAction = createServerFn({ method: "POST" }).handler(async () => {
  rotaPublica();
  await encerrarSessao();
  return { ok: true };
});

// ─── CRUD ─────────────────────────────────────────────────────────────────────

export const listUsers = createServerFn({ method: "GET" }).handler(
  async (): Promise<ManagedUser[]> => {
    await exigirPermissao("administracao.acessar");
    const { query } = await import("@/db/client");
    const rows = await query<DbUser>(
      `SELECT ${USER_COLUMNS}
         FROM managed_users
        ORDER BY created_at`,
    );
    return rows.map(toUser);
  },
);

const createUserSchema = z.object({
  name: z.string().min(1),
  email: z.string().email(),
  login: z.string().min(1),
  password: z.string().min(1),
  profileId: z.string().min(1),
  active: z.boolean(),
  adSync: z.boolean(),
});

export const createUserAction = createServerFn({ method: "POST" })
  .validator(createUserSchema)
  .handler(async ({ data }): Promise<ManagedUser> => {
    await exigirPermissao("administracao.acessar");
    const { queryOne, execute } = await import("@/db/client");
    const bcrypt = await import("bcryptjs");
    const { nanoid } = await import("nanoid");

    const existing = await queryOne<{ id: string }>(
      `SELECT TOP (1) id FROM managed_users WHERE login = @p0`,
      [data.login.trim().toLowerCase()],
    );
    if (existing) throw new Error(`Login "${data.login}" já está em uso.`);

    const hash = await bcrypt.hash(data.password, 12);
    const now = new Date();
    const id = nanoid();
    await execute(
      `INSERT INTO managed_users
         (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
       VALUES (@p0, @p1, @p2, @p3, @p4, @p5, @p6, @p7, @p8, @p9, @p10)`,
      [
        id,
        data.name.trim(),
        data.email.trim(),
        data.login.trim().toLowerCase(),
        hash,
        data.profileId,
        data.active,
        data.adSync,
        true,
        now,
        now,
      ],
    );
    return toUser({
      id,
      name: data.name.trim(),
      email: data.email.trim(),
      login: data.login.trim().toLowerCase(),
      profileId: data.profileId,
      active: data.active,
      adSync: data.adSync,
      mustChangePassword: true,
      createdAt: now,
      updatedAt: now,
    });
  });

const updateUserSchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  email: z.string().email(),
  login: z.string().min(1),
  profileId: z.string().min(1),
  active: z.boolean(),
  adSync: z.boolean(),
  newPassword: z.string().optional(),
});

export const updateUserAction = createServerFn({ method: "POST" })
  .validator(updateUserSchema)
  .handler(async ({ data }): Promise<ManagedUser> => {
    await exigirPermissao("administracao.acessar");
    const { query, execute } = await import("@/db/client");
    const bcrypt = await import("bcryptjs");

    // Colunas mutáveis sempre atualizadas; a senha entra só quando informada.
    const cols = [
      "name = @p1",
      "email = @p2",
      "login = @p3",
      "profile_id = @p4",
      "active = @p5",
      "ad_sync = @p6",
      "updated_at = @p7",
    ];
    const params: unknown[] = [
      data.id,
      data.name.trim(),
      data.email.trim(),
      data.login.trim().toLowerCase(),
      data.profileId,
      data.active,
      data.adSync,
      new Date(),
    ];
    if (data.newPassword) {
      cols.push("password_hash = @p8");
      params.push(await bcrypt.hash(data.newPassword, 12));
    }

    await execute(`UPDATE managed_users SET ${cols.join(", ")} WHERE id = @p0`, params);

    // Desativar a conta, trocar o perfil ou a senha tem de valer AGORA. Sem
    // isto, quem já estava logado seguiria com a autorização antiga até a sessão
    // vencer — que é justamente o que a tabela de sessões existe para evitar.
    if (!data.active || data.newPassword) await revogarSessoesDoUsuario(data.id);

    const rows = await query<DbUser>(
      `SELECT ${USER_COLUMNS}
         FROM managed_users
        WHERE id = @p0`,
      [data.id],
    );
    return toUser(rows[0]);
  });

export const deleteUserAction = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data }) => {
    await exigirPermissao("administracao.acessar");
    const { execute } = await import("@/db/client");
    // As sessões caem por `ON DELETE CASCADE` (migration 010).
    await execute(`DELETE FROM managed_users WHERE id = @p0`, [data.id]);
    return { ok: true };
  });

/**
 * Troca a senha do PRÓPRIO usuário da sessão.
 *
 * ⚠️ Antes recebia o `login` como parâmetro e não verificava chamador nenhum: um
 * POST anônimo trocava a senha de qualquer conta, `admin` inclusive, e o passo
 * seguinte era entrar pela tela normalmente. O alvo agora sai da SESSÃO, e o
 * parâmetro deixou de existir — não há como apontar para outra pessoa.
 *
 * Para redefinir a senha de OUTRO usuário existe `resetPasswordAction`, que pede
 * permissão de administração.
 */
export const changePasswordAction = createServerFn({ method: "POST" })
  .validator(z.object({ newPassword: z.string().min(8) }))
  .handler(async ({ data }) => {
    const s = await exigirSessao();
    const { execute } = await import("@/db/client");
    const bcrypt = await import("bcryptjs");
    const hash = await bcrypt.hash(data.newPassword, 12);
    await execute(
      `UPDATE managed_users
          SET password_hash = @p1, must_change_password = @p2, updated_at = @p3
        WHERE id = @p0`,
      [s.userId, hash, false, new Date()],
    );
    return { ok: true };
  });

/** Redefine a senha de outro usuário e obriga a troca no próximo acesso. */
export const resetPasswordAction = createServerFn({ method: "POST" })
  .validator(z.object({ userId: z.string(), newPassword: z.string().min(1) }))
  .handler(async ({ data }) => {
    await exigirPermissao("administracao.acessar");
    const { execute } = await import("@/db/client");
    const bcrypt = await import("bcryptjs");
    const hash = await bcrypt.hash(data.newPassword, 12);
    await execute(
      `UPDATE managed_users
          SET password_hash = @p1, must_change_password = @p2, updated_at = @p3
        WHERE id = @p0`,
      [data.userId, hash, true, new Date()],
    );
    // Quem estava com a senha antiga sai agora.
    await revogarSessoesDoUsuario(data.userId);
    return { ok: true };
  });
