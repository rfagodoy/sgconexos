import type { Permissao } from "@/lib/auth/permission-types";

export type AccessProfile = {
  id: string;
  name: string;
  description: string;
  permissions: Permissao[];
  isSystem: boolean;
  createdAt: string;
  updatedAt: string;
};

export type ManagedUser = {
  id: string;
  name: string;
  email: string;
  login: string;
  /**
   * O perfil EM VIGOR: é o que dá as permissões. Com o login pela conta da
   * empresa, é recalculado a cada entrada pelo grupo do AD.
   */
  profileId: string;
  /**
   * O perfil DO CADASTRO (1.4.33): o escolhido na tela de Usuários, e o que
   * ela edita. Quem não casa com nenhum grupo mapeado fica com ele. Difere de
   * `profileId` enquanto o perfil em vigor vier de um grupo.
   */
  perfilBaseId: string;
  active: boolean;
  adSync: boolean;
  mustChangePassword: boolean;
  createdAt: string;
  updatedAt: string;
  /** Estado do bloqueio por excesso de tentativas de login. */
  bloqueio: BloqueioUsuario;
};

/**
 * O que a tela de Usuários precisa saber sobre o bloqueio por tentativas.
 *
 * Espelha o essencial de `BloqueioLogin` (servidor) sem arrastar a tabela
 * inteira para o cliente. `falhas` aparece mesmo sem bloqueio vigente porque é
 * o sinal de que alguém está errando a senha — útil antes de virar bloqueio.
 */
/**
 * Uma inativação ou reativação do usuário, com o motivo (1.2.2, migração 035).
 * O usuário pode passar por várias; a tela mostra da mais recente para a mais
 * antiga.
 */
export type HistoricoStatusUsuario = {
  id: string;
  acao: "inativacao" | "reativacao";
  motivo: string;
  feitoPorNome: string;
  feitoEm: string;
};

export type BloqueioUsuario = {
  bloqueado: boolean;
  /** Minutos que faltam para liberar sozinho. `null` quando não há bloqueio. */
  minutosRestantes: number | null;
  falhas: number;
};
