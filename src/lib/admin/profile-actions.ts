import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { AccessProfile } from "./types";
import type { Permissao } from "@/lib/auth/permission-types";
import { exigirPermissao, ErroHttp } from "@/lib/auth/sessao";
import { avisar } from "@/lib/aviso";
import {
  comHistorico,
  fotografar,
  type Executor,
  type OpcoesHistorico,
} from "@/lib/historico/registrar";
import type { Sessao } from "@/lib/auth/sessao";

// ─── Bootstrap ────────────────────────────────────────────────────────────────

type ProfileRow = {
  id: string;
  name: string;
  description: string;
  permissions: string | null;
  isSystem: boolean;
  createdAt: Date;
  updatedAt: Date;
};

function toProfile(linha: ProfileRow): AccessProfile {
  return {
    id: linha.id,
    name: linha.name,
    description: linha.description,
    permissions: (linha.permissions ? JSON.parse(linha.permissions) : []) as Permissao[],
    isSystem: linha.isSystem,
    createdAt: linha.createdAt.toISOString(),
    updatedAt: linha.updatedAt.toISOString(),
  };
}

/**
 * Histórico de alterações (1.4.30). `permissions` é gravado como texto JSON na
 * ordem em que a tela mandou: na fotografia vira lista ORDENADA, para que
 * reordenar não pareça alteração e o antes/depois se leia lado a lado.
 */
async function fotografiaPerfil(executor: Executor, id: string) {
  const perfil = await fotografar(executor, "access_profiles", id);
  if (!perfil) return null;
  let permissoes: unknown = perfil.permissions;
  try {
    const lidas: unknown = JSON.parse(String(perfil.permissions ?? "[]"));
    if (Array.isArray(lidas)) permissoes = lidas.map(String).sort();
  } catch {
    // Texto que não é JSON fica como está: o histórico mostra o que havia.
  }
  return { ...perfil, permissions: permissoes };
}

function historicoPerfil(autor: Sessao, id: string): OpcoesHistorico {
  return { autor, cadastro: "perfis", registroId: id, fotografia: fotografiaPerfil };
}

// ─── Server functions ─────────────────────────────────────────────────────────

export const listProfiles = createServerFn({ method: "GET" }).handler(
  async (): Promise<AccessProfile[]> => {
    const { ensureDefaultProfile } = await import("./perfil-padrao");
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
    const sessao = await exigirPermissao("administracao.acessar");
    const { nanoid } = await import("nanoid");
    const now = new Date();
    const id = nanoid();
    await comHistorico(historicoPerfil(sessao, id), (executor) =>
      executor.execute(
        `INSERT INTO access_profiles (id, name, description, permissions, is_system, created_at, updated_at)
         VALUES (@p0, @p1, @p2, @p3, @p4, @p5, @p6)`,
        [id, data.name, data.description, JSON.stringify(data.permissions), false, now, now],
      ),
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
    const sessao = await exigirPermissao("administracao.acessar");
    const { query } = await import("@/db/client");
    const now = new Date();
    await comHistorico(historicoPerfil(sessao, data.id), (executor) =>
      executor.execute(
        `UPDATE access_profiles
            SET name = @p1, description = @p2, permissions = @p3, updated_at = @p4
          WHERE id = @p0`,
        [data.id, data.name, data.description, JSON.stringify(data.permissions), now],
      ),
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
    } catch (erro) {
      avisar("eventos.aviso_nao_publicado", erro, { aviso: "permissões" });
    }

    return toProfile(rows[0]);
  });

export const deleteProfileAction = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("administracao.acessar");
    const { queryOne } = await import("@/db/client");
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
    await comHistorico(historicoPerfil(sessao, data.id), (executor) =>
      executor.execute(`DELETE FROM access_profiles WHERE id = @p0`, [data.id]),
    );
    return { ok: true };
  });
