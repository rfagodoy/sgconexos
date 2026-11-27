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
import {
  listaDePermissoes,
  permissoesDaoAdmin,
  type UsuarioParaContagem,
} from "./regras-administracao";

export interface EstadoAdministracao {
  usuarios: UsuarioParaContagem[];
  /**
   * `permissoes` (1.4.31): a regra "só concede o que tem" compara o perfil
   * pedido com as permissões do autor, lidas na mesma leitura travada.
   */
  perfis: Map<string, { admin: boolean; sistema: boolean; permissoes: string[] }>;
  perfilEhAdmin: (perfilId: string) => boolean;
}

export async function lerEstadoAdministracao(executor: Executor): Promise<EstadoAdministracao> {
  const { TODAS_PERMISSOES } = await import("@/lib/auth/permissions");
  const perfisLidos = await executor.query<{
    id: string;
    permissions: string | null;
    isSystem: boolean;
  }>(
    `SELECT id, permissions, is_system AS isSystem
       FROM access_profiles WITH (UPDLOCK, HOLDLOCK)`,
  );
  // `perfil_base_id` (1.4.33): o perfil do cadastro. As contagens de
  // administrador continuam pelo perfil em vigor; o do cadastro vem junto para
  // "este perfil está em uso?" enxergar os dois.
  const usuariosLidos = await executor.query<{
    id: string;
    active: boolean;
    profileId: string;
    perfilBaseId: string | null;
  }>(
    `SELECT id, active, profile_id AS profileId, perfil_base_id AS perfilBaseId
       FROM managed_users WITH (UPDLOCK, HOLDLOCK)`,
  );
  const perfis = new Map(
    perfisLidos.map((perfil) => [
      perfil.id,
      {
        admin: permissoesDaoAdmin(perfil.permissions),
        sistema: !!perfil.isSystem,
        // Só as chaves que o sistema conhece (revisão da 1.4.31): uma
        // aposentada no JSON não deixa o usuário "acima" de todo mundo.
        permissoes: listaDePermissoes(perfil.permissions, TODAS_PERMISSOES),
      },
    ]),
  );
  return {
    perfis,
    usuarios: usuariosLidos.map((usuario) => ({
      id: usuario.id,
      ativo: !!usuario.active,
      perfilId: usuario.profileId,
      perfilBaseId: usuario.perfilBaseId ?? usuario.profileId,
    })),
    perfilEhAdmin: (perfilId) => perfis.get(perfilId)?.admin ?? false,
  };
}
