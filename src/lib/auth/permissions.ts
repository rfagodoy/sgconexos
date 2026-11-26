import { useAuth } from "@/lib/auth";
import { useSomenteConsulta } from "@/hooks/use-somente-consulta";
import { ehPermissaoDeGravacao } from "./somente-consulta-regra";
export type { Permissao, Perfil } from "./permission-types";
import type { Permissao, Perfil } from "./permission-types";

export const TODAS_PERMISSOES: Permissao[] = [
  "administracao.acessar",
  "administracao.configuracoes",
  "administracao.historico",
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
  "conexos.visualizar",
  "conexos.editar",
  "conexos.exportar",
  "conexos.importar",
  "conexos.salvar_visao",
  "conexos.gerenciar_colunas",
  "conexos.conferir_sharepoint",
];

// `PERFIL_LABEL` e `PERFIS_ORDEM` viviam aqui, com os quatro perfis fixos do
// desenho antigo. Saíram na limpeza da auditoria: nenhuma tela os usava, porque
// os perfis passaram a ser CADASTRÁVEIS (`access_profiles`) e a tela lê a lista
// do banco. Uma constante com quatro nomes fixos ao lado de um cadastro livre só
// serviria para divergir.

// usePermissions lê as permissões diretamente do usuário logado (vindas do perfil cadastrado)
//
// Durante uma importação (1.4.7) `has` nega as permissões de GRAVAÇÃO: a grade
// fica só leitura e os botões de incluir, alterar e excluir somem em todas as
// telas de uma vez. `doPerfil` responde pelo perfil, sem a importação — é o que
// as guardas de rota usam, para quem está no meio de um formulário não perder o
// que digitou (a tela fica, e o Salvar é recusado com a frase do servidor).
export function usePermissions() {
  const { user } = useAuth();
  const importacao = useSomenteConsulta();
  const perms = new Set<Permissao>((user?.permissions ?? []) as Permissao[]);
  return {
    has: (permissao: Permissao) =>
      perms.has(permissao) && !(importacao && ehPermissaoDeGravacao(permissao)),
    doPerfil: (permissao: Permissao) => perms.has(permissao),
    all: perms,
  };
}
