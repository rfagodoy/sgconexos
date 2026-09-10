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
  profileId: string;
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
export type BloqueioUsuario = {
  bloqueado: boolean;
  /** Minutos que faltam para liberar sozinho. `null` quando não há bloqueio. */
  minutosRestantes: number | null;
  falhas: number;
};
