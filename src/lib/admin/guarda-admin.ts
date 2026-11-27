/**
 * Leitura que a guarda do último administrador precisa (1.4.31) — só SERVIDOR.
 *
 * Roda DENTRO da transação da gravação e trava as linhas lidas (UPDLOCK,
 * HOLDLOCK) até o fim dela: dois administradores inativando um ao outro ao
 * mesmo tempo não podem ambos contar "ainda sobra um". O segundo espera o
 * primeiro, relê e é recusado. As tabelas são pequenas (dezenas de usuários e
 * perfis), então travar a leitura inteira custa nada.
 */
import type { Executor } from "@/lib/historico/registrar";
import { permissoesDaoAdmin, type UsuarioParaContagem } from "./regras-administracao";

export interface EstadoAdministracao {
  usuarios: UsuarioParaContagem[];
  perfis: Map<string, { admin: boolean; sistema: boolean }>;
  perfilEhAdmin: (perfilId: string) => boolean;
}

export async function lerEstadoAdministracao(executor: Executor): Promise<EstadoAdministracao> {
  const perfisLidos = await executor.query<{
    id: string;
    permissions: string | null;
    isSystem: boolean;
  }>(
    `SELECT id, permissions, is_system AS isSystem
       FROM access_profiles WITH (UPDLOCK, HOLDLOCK)`,
  );
  const usuariosLidos = await executor.query<{ id: string; active: boolean; profileId: string }>(
    `SELECT id, active, profile_id AS profileId
       FROM managed_users WITH (UPDLOCK, HOLDLOCK)`,
  );
  const perfis = new Map(
    perfisLidos.map((perfil) => [
      perfil.id,
      { admin: permissoesDaoAdmin(perfil.permissions), sistema: !!perfil.isSystem },
    ]),
  );
  return {
    perfis,
    usuarios: usuariosLidos.map((usuario) => ({
      id: usuario.id,
      ativo: !!usuario.active,
      perfilId: usuario.profileId,
    })),
    perfilEhAdmin: (perfilId) => perfis.get(perfilId)?.admin ?? false,
  };
}
