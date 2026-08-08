import type { BaseCalculoTipo } from "./calc";

export type OrigemConexo = "VENDA" | "REEXIBICAO" | "IMPORTACAO";

export const ORIGEM_CONEXO_LABEL: Record<OrigemConexo, string> = {
  VENDA: "Venda",
  REEXIBICAO: "Reexibição",
  IMPORTACAO: "Importação",
};

export interface Conexo {
  id: string;
  produtoId: string;
  /** Contrato de Serviços Artísticos vinculado ao integrante do elenco. */
  contratoId: string;
  /** Identificador do item do elenco que originou o conexo. */
  elencoItemId: string;
  pessoaId: string;
  funcaoId: string;
  papel: string;
  origem: OrigemConexo;
  /** Referência opcional ao licenciamento de venda usado como gatilho. */
  licenciamentoId?: string;
  /** Referência opcional à reexibição usada como gatilho. */
  reexibicaoId?: string;
  criadoEm: string;

  // ===== Bloqueio / complementação =====
  /** Flag manual, hoje sem efeito de travamento na aplicação (a situação de
   *  pagamento "Pago" NÃO trava mais o registro). Mantido no modelo para uso
   *  futuro; nenhuma regra atual impede edição/recálculo com base nele. */
  bloqueado?: boolean;
  /** Se preenchido, este conexo é um COMPLEMENTO do conexo informado. */
  complementoDeId?: string;
  /** Texto explicando o motivo da geração do complemento. */
  motivoComplemento?: string;

  // ===== Datas herdadas do produto (snapshot no momento da geração) =====
  dataInicioGravacao?: string;

  // ===== Operacional =====
  orcamentoId?: string;
  origemDespesaId?: string;
  tipoSolicitacaoId?: string;
  situacaoPagamentoId?: string;
  indiceReajusteId?: string;
  empresaContratadaId?: string;
  cnpjCpf?: string;
  numeroAP?: string;
  dataSolicitacao?: string;
  dataBaseAtualizacao?: string;
  /** Território de exibição (FK para a tabela de países), informado na
   *  manutenção do conexo. */
  territorioExibicaoId?: string;
  observacoes?: string;
  formaParticipacao?: string;
  /** Override manual do campo "Ordem" (vem do produto por padrão). */
  ordem?: string;
  /** Tipo de base de cálculo para Reexibição (Elenco). */
  baseCalculoTipo?: BaseCalculoTipo;

  // ===== Financeiro (informado/complementado) =====
  baseCalculo?: number;
  mediaCriacaoDirecao?: number;
  percSobreVenda?: number;
  percSobreReexibicao?: number;
  percSobreReexibicaoParcial?: number;
  percCalculado?: number;
  mediaUltimas12?: number;

  /**
   * Valores de colunas/campos customizados, indexados pelo `technicalName`
   * cadastrado em "Manutenção de colunas". Estável e desacoplado do rótulo
   * exibido — renomear a coluna NÃO afeta as chaves armazenadas aqui.
   */
  customFields?: Record<string, string | number | boolean | null>;
  valorRetribuicaoMensal?: number;

  totalPagoAplicacao?: number;
  totalPagoAplicacaoElenco?: number;
  /** RF007: base "Total/Média – Aplicação/Período contratual" informada na
   *  manutenção. Insumo de Perc. Calculado e Valor a Pagar - Reexibição
   *  (inclusive Parcial). */
  totalMediaAplicacaoPeriodo?: number;
  /** Data de "Aplicação - Início" (ISO YYYY-MM-DD; informado na manutenção). */
  aplicacaoInicio?: string;
  /** Data de "Aplicação - Término" (ISO YYYY-MM-DD; informado na manutenção). */
  aplicacaoTermino?: string;

  totalPagarReexibicao?: number;
  totalPagarVenda?: number;
  valorPagarReexibicaoDirCriacao?: number;
  valorPagarReexibicaoElenco?: number;
  valorPagarVendaDirCriacao?: number;
  valorPagarVendaElenco?: number;
  valorPago?: number;

  valorAtualizadoReexibicao?: number;
  valorAtualizadoReexibicaoMesCorrente?: number;
  valorAtualizadoVenda?: number;
  valorVariacaoReexibicao?: number;
  valorVariacaoVenda?: number;
  variacao?: number;

  dcBruto?: number;
  dcAbertoAte?: string;
  dcAberto?: number;
  dcPagos?: number;
}

export interface ConexoAudit {
  id: string;
  produtoId: string;
  origem: OrigemConexo;
  quantidade: number;
  detalhes?: string;
  criadoEm: string;
  /** Usuário responsável pela ação (login AD). */
  usuario?: string;
  /** Nome exibido do usuário (quando disponível). */
  usuarioNome?: string;
  /** Tipo de ação para facilitar filtros: GERACAO | IMPORTACAO | COMPLEMENTO. */
  tipo?: "GERACAO" | "IMPORTACAO" | "COMPLEMENTO" | "ATUALIZACAO";
  /** Nome do arquivo da importação histórica, quando aplicável. */
  arquivoNome?: string;
  /** Tamanho do arquivo importado, em bytes. */
  arquivoTamanho?: number;
  /** SHA-256 (hex) do arquivo importado — prova de integridade da carga. */
  arquivoHash?: string;
  /** Quantidade de erros encontrados na pré-validação. */
  erros?: number;
  /** Quantidade de avisos encontrados na pré-validação. */
  avisos?: number;
  /**
   * Tempo da importação em milissegundos: leitura da planilha + aplicação no
   * banco. NÃO inclui o intervalo em que o usuário revisou o diálogo de
   * confirmação — incluí-lo faria o número medir a hesitação, não o sistema.
   * Ausente em cargas anteriores à migration 007 e em ações que não são
   * importação (geração, complemento).
   */
  duracaoMs?: number;
}
