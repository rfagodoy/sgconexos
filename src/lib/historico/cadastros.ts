/**
 * Os cadastros que o histórico de alterações acompanha (1.4.30), com o nome
 * que a tela mostra. A chave é o que fica gravado em
 * `historico_alteracoes.cadastro`: não renomear uma chave existente, porque o
 * histórico antigo deixaria de achar o rótulo.
 */
export const CADASTROS_HISTORICO = {
  tipos_solicitacao: "Tipos de solicitação",
  situacoes_pagamento: "Situações de pagamento",
  origem_despesa: "Origens de despesa",
  tipos_obra: "Tipos de obra",
  funcoes: "Funções",
  paises: "Países",
  moedas: "Moedas",
  indices_reajuste: "Índices de reajuste",
  orcamento: "Orçamento",
  pessoas: "Pessoas",
  contratos: "Contratos",
  produtos: "Produtos",
  usuarios: "Usuários",
  perfis: "Perfis de acesso",
  configuracoes: "Configurações",
} as const;

export type CadastroHistorico = keyof typeof CADASTROS_HISTORICO;

export const ROTULO_ACAO = {
  inclusao: "Inclusão",
  alteracao: "Alteração",
  exclusao: "Exclusão",
} as const;

export const ROTULO_ORIGEM: Record<string, string> = {
  tela: "Tela do cadastro",
  grade: "Grade de conexos",
  importacao: "Importação",
  lote: "Gravação em lote",
  sso: "Entrada pela conta Microsoft",
  zerar_carga: "Zerar dados da carga",
};

/**
 * Nome amigável das colunas mais comuns. O que não estiver aqui aparece com o
 * nome da coluna, que ainda é legível (ex.: `data_assinatura`).
 */
export const ROTULO_CAMPO: Record<string, string> = {
  codigo: "Código",
  nome: "Nome",
  name: "Nome",
  status: "Situação",
  extra: "Dados adicionais",
  descricao: "Descrição",
  description: "Descrição",
  tipo: "Tipo",
  documento: "CPF/CNPJ",
  cpf: "CPF",
  cnpj: "CNPJ",
  email: "E-mail",
  telefone: "Telefone",
  login: "Login",
  active: "Ativo",
  permissions: "Permissões",
  profile_id: "Perfil",
  // 1.4.33: `profile_id` é o perfil em vigor; este é o escolhido no cadastro.
  perfil_base_id: "Perfil do cadastro",
  password_hash: "Senha",
  must_change_password: "Trocar senha no próximo acesso",
  partes: "Partes do contrato",
  elenco: "Elenco",
  licenciamentos: "Licenciamentos",
  reexibicoes: "Reexibições",
  titulo: "Título",
  tipo_obra_id: "Tipo de obra",
  numero_capitulos: "Número de capítulos",
  data_inicio_gravacao: "Início da gravação",
  data_fim_gravacao: "Fim da gravação",
  data_inicio_exibicao: "Início da exibição",
  data_fim_exibicao: "Fim da exibição",
  tipo_contrato: "Tipo de contrato",
  numero_contrato: "Número do contrato",
  numero_contrato_suse: "Número SUSE",
  numero_contrato_suse_licenciamento: "Número SUSE do licenciamento",
  instrumento_licenciamento: "Instrumento de licenciamento",
  inicio_vigencia: "Início da vigência",
  termino_vigencia: "Término da vigência",
  data_assinatura: "Data de assinatura",
  observacoes: "Observações",
  moeda_id: "Moeda",
  pais_origem_id: "País de origem",
  indice_reajuste_id: "Índice de reajuste",
  percentual_sobre_venda: "% sobre venda",
  percentual_sobre_venda_parcial: "% sobre venda (parcial)",
  percentual_sobre_reexibicao: "% sobre reexibição",
  percentual_sobre_reexibicao_parcial: "% sobre reexibição (parcial)",
  tipo_cadastro: "Tipo de cadastro",
  numero_identificacao: "Número de identificação",
  data_nascimento: "Data de nascimento",
  participante_falecido: "Falecido",
  codigo_sap: "Código SAP",
  telefones_celular: "Celulares",
  telefones_fixo: "Telefones fixos",
  ad_sync: "Sincronizado com o AD",
  motivo_status: "Motivo da situação",
  falhas_login: "Tentativas de login erradas",
  bloqueado_ate: "Bloqueado até",
  is_system: "Perfil do sistema",
  habilitado: "Habilitado",
  host: "Servidor",
  port: "Porta",
  user: "Usuário",
  from: "Remetente",
  secure: "Conexão segura",
  tenantId: "ID do diretório",
  clientId: "ID do aplicativo",
  clientSecret: "Segredo do aplicativo",
  rotuloBotao: "Texto do botão",
  urlBase: "Endereço do sistema",
  claimGrupos: "Grupos",
  mapeamentos: "Grupo → perfil",
};

/**
 * Campos com CPF/CNPJ: quem consulta o histórico sem poder ver pessoas recebe
 * o valor oculto, como na grade (1.4.28).
 */
export const CAMPOS_DOCUMENTO = /(^|_)(documento|cpf|cnpj|rg|identidade|identificacao)($|_)/i;

/**
 * Campos que guardam o id de outro cadastro: a tela mostra o nome dele no
 * lugar do id (`conexos:tipos-obra:v1-1` → "Novela"). Tabela e coluna do nome.
 */
export const CAMPOS_REFERENCIA: Record<string, { tabela: string; coluna: string }> = {
  tipo_obra_id: { tabela: "tipos_obra", coluna: "nome" },
  moeda_id: { tabela: "moedas", coluna: "nome" },
  pais_origem_id: { tabela: "paises", coluna: "nome" },
  indice_reajuste_id: { tabela: "indices_reajuste", coluna: "nome" },
  profile_id: { tabela: "access_profiles", coluna: "name" },
  perfil_base_id: { tabela: "access_profiles", coluna: "name" },
};
