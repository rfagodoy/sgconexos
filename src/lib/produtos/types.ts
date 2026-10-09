export type StatusProduto = "RASCUNHO" | "ATIVO" | "INATIVO";

export interface ElencoItem {
  id: string;
  /** Contrato de Serviços Artísticos vinculado. Obrigatório. */
  contratoId: string;
  /** Pessoa física (BR ou estrangeira) participante do contrato. Obrigatório. */
  pessoaId: string;
  /** Função do cadastro de funções. Obrigatório. */
  funcaoId: string;
  /** Papel exercido na obra (texto livre 50). Obrigatório. */
  papel: string;
  /** Fotos da pessoa caracterizada (data URLs). */
  fotos?: string[];
}

export interface LicenciamentoItem {
  id: string;
  /** Contrato de Venda vinculado. */
  contratoId?: string;
  /** Item do cadastro de orçamento (opcional). */
  orcamentoId?: string;
  /** Ordem (numérico até 10 caracteres). */
  ordem?: string;
  /** Data base — liquidação/fechamento de câmbio. */
  dataBase?: string;
  observacoes?: string;
}

export interface ReexibicaoItem {
  id: string;
  /** Data da reexibição. Obrigatória. */
  data: string;
  /** Item do cadastro de orçamento (opcional). */
  orcamentoId?: string;
  /** Ordem (numérico até 10 caracteres). */
  ordem?: string;
  /** Data base — último dia de gravação da obra. Obrigatória. */
  dataBase?: string;
  /** Capítulos reexibidos (1..99999). Obrigatório. */
  capitulosReexibidos?: number;
  canal?: string;
  horario?: string;
  observacoes?: string;
}

export interface Produto {
  id: string;
  // Seção Produto
  /** Tipo de obra (FK). Opcional: a importação pode criar o produto sem tipo
   *  quando a planilha não o informa; o cadastro manual continua exigindo. */
  tipoObraId?: string;
  titulo: string;
  numeroCapitulos: number;
  dataInicioGravacao: string;
  dataFimGravacao: string;
  dataInicioExibicao: string;
  dataFimExibicao: string;
  totalPagoElenco?: number;
  // Relacionamentos
  elenco: ElencoItem[];
  licenciamentos: LicenciamentoItem[];
  reexibicoes: ReexibicaoItem[];
  status: StatusProduto;
  criadoEm: string;
  atualizadoEm: string;
}

/** Número de capítulos em pt-BR, com as casas que tiver (2,2863; 120). */
export function fmtCapitulos(n: number | undefined | null): string {
  return (n ?? 0).toLocaleString("pt-BR", { maximumFractionDigits: 10 });
}

export function fmtBRL(n: number | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(n);
}
