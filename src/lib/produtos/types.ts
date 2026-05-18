export type StatusProduto = "RASCUNHO" | "ATIVO" | "INATIVO";

export interface ElencoItem {
  id: string;
  pessoaId: string;
  funcaoId?: string;
  personagem?: string;
  valorPago?: number;
}

export interface LicenciamentoItem {
  id: string;
  contratoId?: string;
  paisId?: string;
  janelaInicio?: string;
  janelaFim?: string;
  valor?: number;
  observacoes?: string;
}

export interface ReexibicaoItem {
  id: string;
  data: string;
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
