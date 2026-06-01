import { useAuth } from "@/lib/auth";

/**
 * Perfis funcionais do sistema (mapeados a partir dos grupos de AD).
 * A matriz de permissões é consolidada em uma única fonte de verdade
 * para que sidebar, telas e ações sigam exatamente o mesmo critério.
 */
export type Perfil =
  | "ADMINISTRADOR"
  | "FLUXO_CONTAS"
  | "DVD"
  | "CONSULTA";

export type Permissao =
  | "cadastros.ver"
  | "cadastros.editar"
  | "contratos.ver"
  | "contratos.editar"
  | "produtos.ver"
  | "produtos.editar"
  | "produtos.gerar_conexos"
  | "conexos.ver"
  | "conexos.editar"
  | "conexos.gerar_complemento"
  | "conexos.importar"
  | "conexos.atualizar_em_massa"
  | "conexos.exportar"
  | "conexos.gerenciar_colunas"
  | "administracao.ver";

const GROUP_TO_PERFIL: Record<string, Perfil> = {
  "GP-CONEXOS-ADMIN": "ADMINISTRADOR",
  "GP-FLUXO-CONTAS": "FLUXO_CONTAS",
  "GP-DVD": "DVD",
  "GP-CONEXOS-USERS": "CONSULTA",
};

export const PERFIL_LABEL: Record<Perfil, string> = {
  ADMINISTRADOR: "Administrador",
  FLUXO_CONTAS: "Fluxo de Contas",
  DVD: "DVD / Licenciamento",
  CONSULTA: "Consulta",
};

const MATRIX: Record<Perfil, Permissao[]> = {
  ADMINISTRADOR: [
    "cadastros.ver",
    "cadastros.editar",
    "contratos.ver",
    "contratos.editar",
    "produtos.ver",
    "produtos.editar",
    "produtos.gerar_conexos",
    "conexos.ver",
    "conexos.editar",
    "conexos.gerar_complemento",
    "conexos.importar",
    "conexos.atualizar_em_massa",
    "conexos.exportar",
    "conexos.gerenciar_colunas",
    "administracao.ver",
  ],
  FLUXO_CONTAS: [
    "cadastros.ver",
    "contratos.ver",
    "produtos.ver",
    "conexos.ver",
    "conexos.editar",
    "conexos.gerar_complemento",
    "conexos.atualizar_em_massa",
    "conexos.exportar",
  ],
  DVD: [
    "cadastros.ver",
    "contratos.ver",
    "contratos.editar",
    "produtos.ver",
    "produtos.editar",
    "produtos.gerar_conexos",
    "conexos.ver",
    "conexos.importar",
    "conexos.exportar",
  ],
  CONSULTA: ["cadastros.ver", "contratos.ver", "produtos.ver", "conexos.ver"],
};

export function perfisDeGrupos(groups: string[]): Perfil[] {
  const set = new Set<Perfil>();
  for (const g of groups) {
    const p = GROUP_TO_PERFIL[g];
    if (p) set.add(p);
  }
  if (set.size === 0 && groups.includes("GP-CONEXOS-USERS")) set.add("CONSULTA");
  return Array.from(set);
}

export function permissoesDoUsuario(groups: string[]): Set<Permissao> {
  const perms = new Set<Permissao>();
  for (const p of perfisDeGrupos(groups)) {
    for (const perm of MATRIX[p]) perms.add(perm);
  }
  return perms;
}

export function usePermissions() {
  const { user } = useAuth();
  const groups = user?.groups ?? [];
  const perfis = perfisDeGrupos(groups);
  const perms = permissoesDoUsuario(groups);
  return {
    perfis,
    has: (p: Permissao) => perms.has(p),
    all: perms,
  };
}

export const PERMISSAO_LABEL: Record<Permissao, string> = {
  "cadastros.ver": "Cadastros — visualizar",
  "cadastros.editar": "Cadastros — editar",
  "contratos.ver": "Contratos — visualizar",
  "contratos.editar": "Contratos — editar",
  "produtos.ver": "Produtos — visualizar",
  "produtos.editar": "Produtos — editar",
  "produtos.gerar_conexos": "Produtos — gerar conexos",
  "conexos.ver": "Conexos — visualizar",
  "conexos.editar": "Conexos — editar",
  "conexos.gerar_complemento": "Conexos — gerar complemento",
  "conexos.importar": "Conexos — importar histórico",
  "conexos.atualizar_em_massa": "Conexos — atualizar em massa",
  "conexos.exportar": "Conexos — exportar",
  "conexos.gerenciar_colunas": "Conexos — gerenciar colunas",
  "administracao.ver": "Administração — acessar",
};

export const PERMISSOES_ORDEM: Permissao[] = [
  "cadastros.ver",
  "cadastros.editar",
  "contratos.ver",
  "contratos.editar",
  "produtos.ver",
  "produtos.editar",
  "produtos.gerar_conexos",
  "conexos.ver",
  "conexos.editar",
  "conexos.gerar_complemento",
  "conexos.importar",
  "conexos.atualizar_em_massa",
  "conexos.exportar",
  "conexos.gerenciar_colunas",
  "administracao.ver",
];

export const PERFIS_ORDEM: Perfil[] = [
  "ADMINISTRADOR",
  "FLUXO_CONTAS",
  "DVD",
  "CONSULTA",
];

export function matrizPermissoes(): Record<Perfil, Set<Permissao>> {
  return Object.fromEntries(
    PERFIS_ORDEM.map((p) => [p, new Set(MATRIX[p])]),
  ) as Record<Perfil, Set<Permissao>>;
}
