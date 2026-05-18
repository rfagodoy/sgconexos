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
  /** Personagem (legado, opcional). */
  personagem?: string;
  /** Valor pago (legado, opcional). */
  valorPago?: number;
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
  paisId?: string;
  janelaInicio?: string;
  janelaFim?: string;
  valor?: number;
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
  tipoObraId: string;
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

export const STATUS_PRODUTO_LABEL: Record<StatusProduto, string> = {
  RASCUNHO: "Rascunho",
  ATIVO: "Ativo",
  INATIVO: "Inativo",
};

export function somaElenco(elenco: ElencoItem[]): number {
  return elenco.reduce((acc, e) => acc + (e.valorPago ?? 0), 0);
}

export function fmtBRL(n: number | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(n);
}
