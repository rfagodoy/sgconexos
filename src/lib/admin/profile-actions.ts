import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { AccessProfile } from "./types";
import type { Permissao } from "@/lib/auth/permission-types";
import { TODAS_PERMISSOES } from "@/lib/auth/permissions";
import { exigirPermissao, ErroHttp } from "@/lib/auth/sessao";
import { avisar } from "@/lib/aviso";

// ─── Bootstrap ────────────────────────────────────────────────────────────────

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

type ProfileRow = {
  id: string;
  name: string;
  description: string;
  permissions: string | null;
  isSystem: boolean;
  createdAt: Date;
  updatedAt: Date;
};

function toProfile(r: ProfileRow): AccessProfile {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    permissions: (r.permissions ? JSON.parse(r.permissions) : []) as Permissao[],
    isSystem: r.isSystem,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

// ─── Server functions ─────────────────────────────────────────────────────────

export const listProfiles = createServerFn({ method: "GET" }).handler(
  async (): Promise<AccessProfile[]> => {
    await exigirPermissao("administracao.acessar");
    const { query } = await import("@/db/client");
    await ensureDefaultProfile();
    const rows = await query<ProfileRow>(
      `SELECT id, name, description, permissions,
              is_system AS isSystem,
              created_at AS createdAt, updated_at AS updatedAt
         FROM access_profiles
        ORDER BY created_at`,
    );
    return rows.map(toProfile);
  },
);

const profileSchema = z.object({
  name: z.string().min(1),
  description: z.string().default(""),
  permissions: z.array(z.string()),
});

export const createProfileAction = createServerFn({ method: "POST" })
  .validator(profileSchema)
  .handler(async ({ data }): Promise<AccessProfile> => {
    await exigirPermissao("administracao.acessar");
    const { execute } = await import("@/db/client");
    const { nanoid } = await import("nanoid");
    const now = new Date();
    const id = nanoid();
    await execute(
      `INSERT INTO access_profiles (id, name, description, permissions, is_system, created_at, updated_at)
       VALUES (@p0, @p1, @p2, @p3, @p4, @p5, @p6)`,
      [id, data.name, data.description, JSON.stringify(data.permissions), false, now, now],
    );
    return {
      id,
      name: data.name,
      description: data.description,
      permissions: data.permissions as Permissao[],
      isSystem: false,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
  });

export const updateProfileAction = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string(), ...profileSchema.shape }))
  .handler(async ({ data }): Promise<AccessProfile> => {
    await exigirPermissao("administracao.acessar");
    const { query, execute } = await import("@/db/client");
    const now = new Date();
    await execute(
      `UPDATE access_profiles
          SET name = @p1, description = @p2, permissions = @p3, updated_at = @p4
        WHERE id = @p0`,
      [data.id, data.name, data.description, JSON.stringify(data.permissions), now],
    );
    const rows = await query<ProfileRow>(
      `SELECT id, name, description, permissions,
              is_system AS isSystem,
              created_at AS createdAt, updated_at AS updatedAt
         FROM access_profiles
        WHERE id = @p0`,
      [data.id],
    );

    // Avisa quem está com o sistema aberto e usa este perfil. A autorização já
    // valia a partir do UPDATE acima — `sessaoAtual()` relê o perfil a cada
    // requisição; o que o aviso conserta é a TELA, que até então só se ajustava
    // no próximo login ou num F5. Falhar aqui não pode derrubar o salvamento:
    // o perfil já está gravado, e o pior caso sem o aviso é a tela do usuário
    // ficar velha por até 60 s, que é o intervalo do poll do cliente.
    try {
      const { publicarParaPerfil, EVENTO_PERMISSOES } = await import("@/lib/eventos/hub");
      await publicarParaPerfil(data.id, EVENTO_PERMISSOES);
    } catch (e) {
      avisar("eventos.aviso_nao_publicado", e, { aviso: "permissões" });
    }

    return toProfile(rows[0]);
  });

export const deleteProfileAction = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data }) => {
    await exigirPermissao("administracao.acessar");
    const { queryOne, execute } = await import("@/db/client");
    // Bloqueia a exclusão de um perfil em uso (a FK do banco rejeitaria de
    // qualquer forma; aqui devolvemos uma mensagem clara antes de tentar).
    const inUse = await queryOne<{ n: number }>(
      `SELECT COUNT(*) AS n FROM managed_users WHERE profile_id = @p0`,
      [data.id],
    );
    if ((inUse?.n ?? 0) > 0) {
      throw new ErroHttp(
        409,
        `Não é possível excluir: há ${inUse!.n} usuário(s) usando este perfil.`,
      );
    }
    await execute(`DELETE FROM access_profiles WHERE id = @p0`, [data.id]);
    return { ok: true };
  });
