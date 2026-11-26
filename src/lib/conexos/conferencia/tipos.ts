/**
 * Tipos da Conferência com o SharePoint compartilhados entre tela e servidor
 * (1.1.15). Sem dependência de servidor.
 */

/** As 19 colunas do RF007, no id usado pela grade. Espelha `insumos-rf007.ts`. */
export const CALCULADAS = [
  "origemUnificada",
  "tipoParticipacao",
  "valorBrutoReais",
  "valorLiquidoRepasse",
  "percCalculado",
  "valorPagarVendaElenco",
  "valorPagarVendaDirCriacao",
  "valorPagarReexibicao",
  "valorPagarReexibicaoMedia",
  "valorPagarReexibicaoParcial",
  "totalPagarReexibicao",
  "totalPagarVenda",
  "valorVariacaoReexibicao",
  "valorVariacaoVenda",
  "valorAtualizadoReexibicao",
  "valorAtualizadoVenda",
  "dcOriginal",
  "dcEmAberto",
  "dcPagos",
] as const;

export type CalcId = (typeof CALCULADAS)[number];

/** As calculadas de texto: comparadas como texto, sem soma. */
export const CALCULADAS_TEXTO: ReadonlySet<CalcId> = new Set([
  "origemUnificada",
  "tipoParticipacao",
]);

/**
 * As calculadas numéricas que NÃO são dinheiro. Comparadas nas 10 casas
 * (`igualNumero`); as demais numéricas são R$, comparadas com tolerância de
 * meio centavo (`igualReais`, 1.3.0).
 */
export const CALCULADAS_RAZAO: ReadonlySet<CalcId> = new Set(["percCalculado"]);

/** Onde se corrige o motivo — vira o selo do cartão. */
export type OndeCorrigir =
  /** O valor está assim desde a importação: corrigir na planilha e reimportar. */
  | "planilha"
  /** Foi alterado no sistema depois da importação. */
  | "sistema"
  /** Conferência da base inteira: o dado está diferente, sem saber a origem. */
  | "dados"
  /** O SharePoint segue uma regra que o sistema não tem. */
  | "decisao"
  /** Nenhum insumo explica: precisa de análise. */
  | "analisar"
  /** Só a precisão de cada lado, abaixo de um centavo: nada a corrigir. */
  | "precisao";

export type StatusConferencia = "LENDO" | "COLUNAS" | "COMPARANDO" | "PRONTA" | "ERRO";

/** Soma por coluna: sistema, SharePoint e a diferença (sistema − SharePoint). */
export interface TotalColuna {
  sistema: number;
  sharepoint: number;
  diferenca: number;
  /** Quantos conexos diferem nesta coluna. */
  conexos: number;
}

export interface ExemploMotivo {
  conexoId: string;
  obra: string;
  /** O insumo mostrado no exemplo (o motivo), com o valor de cada lado. */
  insumo?: string;
  sistema?: string;
  sharepoint?: string;
}

export interface Motivo {
  chave: string;
  titulo: string;
  explicacao: string;
  comoCorrigir: string[];
  onde: OndeCorrigir;
  linhas: number;
  /** Efeito em R$ por coluna afetada (sistema − SharePoint). */
  efeito: Partial<Record<CalcId, number>>;
  /** Colunas de texto afetadas (sem soma). */
  textos?: CalcId[];
  exemplo?: ExemploMotivo;
  /** Insumos que o motivo troca — é o que a planilha de correção preenche. */
  insumos?: string[];
  /**
   * Oferecia "Baixar já corrigida com o SharePoint" (1.1.15). Continua gravado,
   * mas desde a 1.2.2 quem decide o botão é `temPlanilhaDeCorrecao`.
   */
  corrigivel?: boolean;
}

/**
 * Insumos que a planilha de correção sabe preencher, e a coluna da grade (id
 * técnico da importação) de cada um: os do próprio conexo, que a importação
 * grava como atualização. Os de produto e de contrato (capítulos do produto,
 * percentuais do contrato, venda bruta) continuam de fora (decisão da 1.1.15).
 *
 * 1.3.0: Total pago ao elenco, Taxa de conversão e Deduções entraram — passaram
 * a ser do conexo (migração 036). Capítulos reexibidos já estava (1.2.3), mas
 * como insumo da reexibição; agora é do conexo como os outros.
 *
 * 1.4.6: a Venda bruta entrou — passou a ser do conexo (migração 040).
 */
export const CORRIGIVEIS_PELA_PLANILHA: Readonly<Record<string, string>> = {
  variacao: "variacao",
  totalMediaAplicacaoPeriodo: "totalMediaAplicacaoPeriodo",
  mediaUltimas12: "mediaUltimas12",
  valorRetribuicaoMensal: "valorRetribuicaoMensal",
  situacaoNome: "situacao",
  capitulosReexibidos: "capitulosReexibidos",
  totalPagoElenco: "totalPagoElenco",
  vendaBruta: "contratoVendaVendaBruta",
  taxaConversao: "contratoVendaTaxaConversao",
  deducoes: "contratoVendaDeducoes",
};

/**
 * Insumos corrigíveis que moram num cadastro COMPARTILHADO (1.2.3), e a coluna
 * de `conexos` que liga o conexo a ele. A importação grava o valor no cadastro,
 * e ele vale para todos os conexos que o usam (a carga recalcula todos).
 *
 * Por isso a planilha só troca (verde) quando o SharePoint é unânime para o
 * cadastro inteiro: todos os conexos dele estão entre os que diferem, todos
 * com o mesmo valor. Senão a célula vem em amarelo, para a pessoa decidir.
 *
 * ⚠️ VAZIO desde a 1.3.0: o único caso eram os Capítulos reexibidos, que
 * passaram a ser do conexo (migração 036). O mecanismo continua — tela,
 * planilha de correção e `decidirCompartilhado` — para o próximo insumo
 * corrigível que for de um cadastro compartilhado.
 */
export const COMPARTILHADOS_PELA_PLANILHA: Readonly<
  Record<string, { ligacao: "reexibicao_id"; cadastro: string; rotulo: string }>
> = {};

/** Os insumos do motivo que mudam um cadastro compartilhado. */
export const insumosCompartilhados = (motivo: { insumos?: readonly string[] }): string[] =>
  (motivo.insumos ?? []).filter((insumo) => insumo in COMPARTILHADOS_PELA_PLANILHA);

/**
 * O cartão oferece a PLANILHA DE CORREÇÃO (1.2.2): os conexos no layout da
 * importação, com o valor do SharePoint já colocado nas células (verde) ou
 * marcado para a pessoa decidir (amarelo, quando o SharePoint está vazio).
 *
 * Vale para o motivo explicado por insumo (um ou uma combinação), todos
 * corrigíveis pela planilha. A precisão ("mais casas", menos de um centavo)
 * não tem o que corrigir. Decide pela CHAVE, e não por um campo gravado: as
 * conferências feitas na 1.1.15 também ganham o botão.
 */
export function temPlanilhaDeCorrecao(motivo: {
  chave: string;
  insumos?: readonly string[];
}): boolean {
  if (!/^(insumo|combinacao):/.test(motivo.chave) || motivo.chave.endsWith(":mais_casas"))
    return false;
  return (
    !!motivo.insumos?.length &&
    motivo.insumos.every((insumo) => insumo in CORRIGIVEIS_PELA_PLANILHA)
  );
}

export interface ResumoConferencia {
  casadas: number;
  soNoSharepoint: number;
  soNoSistema: number;
  comDiferenca: number;
  origens: string[];
  /** Colunas comparadas (as que a planilha trouxe). */
  colunas: CalcId[];
  totais: Partial<Record<CalcId, TotalColuna>>;
  /** Comparação com a conferência anterior do mesmo alcance. */
  anterior?: {
    id: string;
    criadoEm: string;
    motivos: number;
    resolvidos: string[];
    novos: string[];
  };
}
