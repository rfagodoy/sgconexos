import { useAuth } from "@/lib/auth";
export type { Permissao, Perfil } from "./permission-types";
import type { Permissao, Perfil } from "./permission-types";

export const TODAS_PERMISSOES: Permissao[] = [
  "administracao.acessar",
  "administracao.configuracoes",
  "cadastros.pessoas.visualizar",
  "cadastros.pessoas.incluir",
  "cadastros.pessoas.alterar",
  "cadastros.pessoas.excluir",
  "cadastros.tipos_solicitacao.visualizar",
  "cadastros.tipos_solicitacao.incluir",
  "cadastros.tipos_solicitacao.alterar",
  "cadastros.tipos_solicitacao.excluir",
  "cadastros.situacoes_pagamento.visualizar",
  "cadastros.situacoes_pagamento.incluir",
  "cadastros.situacoes_pagamento.alterar",
  "cadastros.situacoes_pagamento.excluir",
  "cadastros.origem_despesa.visualizar",
  "cadastros.origem_despesa.incluir",
  "cadastros.origem_despesa.alterar",
  "cadastros.origem_despesa.excluir",
  "cadastros.tipos_obra.visualizar",
  "cadastros.tipos_obra.incluir",
  "cadastros.tipos_obra.alterar",
  "cadastros.tipos_obra.excluir",
  "cadastros.funcoes.visualizar",
  "cadastros.funcoes.incluir",
  "cadastros.funcoes.alterar",
  "cadastros.funcoes.excluir",
  "cadastros.paises.visualizar",
  "cadastros.paises.incluir",
  "cadastros.paises.alterar",
  "cadastros.paises.excluir",
  "cadastros.moedas.visualizar",
  "cadastros.moedas.incluir",
  "cadastros.moedas.alterar",
  "cadastros.moedas.excluir",
  "cadastros.indices.visualizar",
  "cadastros.indices.incluir",
  "cadastros.indices.alterar",
  "cadastros.indices.excluir",
  "cadastros.orcamento.visualizar",
  "cadastros.orcamento.incluir",
  "cadastros.orcamento.alterar",
  "cadastros.orcamento.excluir",
  "contratos.visualizar",
  "contratos.incluir",
  "contratos.alterar",
  "contratos.excluir",
  "produtos.visualizar",
  "produtos.incluir",
  "produtos.alterar",
  "produtos.excluir",
  "conexos.editar",
  "conexos.exportar",
  "conexos.importar",
  "conexos.gerenciar_colunas",
];

export const PERFIL_LABEL: Record<Perfil, string> = {
  ADMINISTRADOR: "Administrador",
  FLUXO_CONTAS: "Fluxo de Contas",
  DVD: "DVD / Licenciamento",
  CONSULTA: "Consulta",
};

export const PERFIS_ORDEM: Perfil[] = ["ADMINISTRADOR", "FLUXO_CONTAS", "DVD", "CONSULTA"];

// usePermissions lê as permissões diretamente do usuário logado (vindas do perfil cadastrado)
export function usePermissions() {
  const { user } = useAuth();
  const perms = new Set<Permissao>((user?.permissions ?? []) as Permissao[]);
  return {
    has: (p: Permissao) => perms.has(p),
    all: perms,
  };
}
