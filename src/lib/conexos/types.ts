/**
 * Base de cálculo declarada no conexo.
 *
 * Vinha de `calc.ts`, que era o motor de cálculo ANTIGO — 300 linhas com memória
 * de cálculo passo a passo, e nenhuma função chamada em lugar nenhum desde que o
 * RF007 passou a ser feito em `calculados.ts` (TypeScript) e `columns-sql.ts`
 * (T-SQL). O arquivo sobrevivia só porque este tipo morava lá; o próprio
 * cabeçalho dele pedia esta mudança.
 */
export type BaseCalculoTipo =
  | "PERC_TOTAL_RETRIBUICOES"
  | "PERC_MEDIA_12"
  | "PERC_RETRIBUICAO_MENSAL";

/**
 * Origem do conexo. Só existem DUAS: todo conexo nasce de uma venda ou de uma
 * reexibição, e é isso que decide de qual entidade do produto ele lê
 * (licenciamento ou reexibição) — ver as colunas unificadas em columns-sql.ts.
 *
 * Havia uma terceira, `IMPORTACAO`, usada como vala comum: era o padrão da
 * importação histórica e da criação manual. Um conexo com essa origem não
 * pertencia a nenhum dos dois lados, então as colunas unificadas não teriam de
 * onde se resolver. Ela saiu; a importação agora EXIGE a coluna Origem e recusa
 * a linha que não permita decidir.
 *
 * ⚠️ Não confundir com `conexos_audit.tipo`, que também tem um valor
 * "IMPORTACAO" — lá significa "esta carga veio de planilha" e continua valendo.
 */
export type OrigemConexo = "VENDA" | "REEXIBICAO";

export const ORIGEM_CONEXO_LABEL: Record<OrigemConexo, string> = {
  VENDA: "Venda",
  REEXIBICAO: "Reexibição",
};

/**
 * Origem de um REGISTRO DE AUDITORIA — vocabulário próprio, não é a origem de um
 * conexo.
 *
 * Uma geração audita um lote de venda ou de reexibição, e aí os dois valores
 * coincidem com `OrigemConexo`. Já uma importação em massa afeta conexos dos
 * dois lados de uma vez: o registro de lote não tem origem de conexo, e usa
 * `IMPORTACAO` para dizer "veio de planilha". Não é exibido na grade de
 * auditoria (que mostra Quando/Quem/Tipo/Duração); serve de rastro.
 * `ADMINISTRACAO` (1.1.9): ação feita pela Administração, sem conexo de
 * origem — hoje, realinhar ou reiniciar a numeração.
 */
export type OrigemAuditoria = OrigemConexo | "IMPORTACAO" | "ADMINISTRACAO";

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
  /**
   * Favorecido da linha (rateio entre herdeiros, 1.4.13). Preenchido, tem
   * precedência sobre a contratada do contrato, só nesta linha.
   */
  favorecidoPessoaId?: string;
  cnpjCpf?: string;
  numeroAP?: string;
  dataSolicitacao?: string;
  dataBaseAtualizacao?: string;
  /** Data base. Do conexo desde a 1.4.13; não é a "Data base - Atualização". */
  dataBase?: string;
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
  /** "Total pago ao elenco" do conexo (era do produto até a 1.2.4). */
  totalPagoAplicacaoElenco?: number;
  /** Insumos do RF007 que eram do contrato de venda: a venda bruta até a
   *  1.4.5, a taxa e as deduções até a 1.2.4. */
  vendaBruta?: number;
  taxaConversao?: number;
  deducoes?: number;
  /** Insumo do RF007 que era da reexibição até a 1.2.4. */
  capitulosReexibidos?: number;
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
  /**
   * Texto EXATO de cada campo numérico, como o banco guarda (DECIMAL(28,10),
   * migração 019): chave camelCase → "1234.1234567891". Só `getConexoById`
   * preenche. O campo numérico ao lado é `number` e perde a partir do 16º
   * dígito; quem copia o conexo (duplicar, estorno) usa este texto para a
   * cópia sair idêntica. Ver `comValoresExatos` em `store.ts`.
   */
  _exatos?: Record<string, string>;
}

export interface ConexoAudit {
  id: string;
  produtoId: string;
  origem: OrigemAuditoria;
  quantidade: number;
  detalhes?: string;
  criadoEm: string;
  /** Usuário responsável pela ação (login AD). */
  usuario?: string;
  /** Nome exibido do usuário (quando disponível). */
  usuarioNome?: string;
  /**
   * Tipo de ação para facilitar filtros. NUMERACAO (1.1.9): realinhar ou
   * reiniciar a numeração dos conexos, pela Administração.
   */
  tipo?: "GERACAO" | "IMPORTACAO" | "COMPLEMENTO" | "ATUALIZACAO" | "NUMERACAO";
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
  /** Carga que originou o log — é por ela que o "Desfazer" acha o rastro. */
  importId?: string;
  /** Quando a carga foi revertida. Preenchido = o log continua, a carga não. */
  desfeitoEm?: string;
  /** Quem desfez (login e nome). Ver migração 026. */
  desfeitoPor?: string;
  desfeitoPorNome?: string;
  /**
   * A planilha da carga está guardada e pode ser baixada (1.1.15). Antes a tela
   * deduzia isto do hash e do tamanho — e errava com toda carga acima de 25 MB.
   */
  temArquivo?: boolean;
}
