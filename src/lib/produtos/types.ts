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
  // Capítulos reexibidos saiu daqui na 1.3.0: é de cada CONEXO (migração 036).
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
  // Total pago ao elenco saiu daqui na 1.3.0: é de cada CONEXO (migração 036).
  // Relacionamentos
  elenco: ElencoItem[];
  licenciamentos: LicenciamentoItem[];
  reexibicoes: ReexibicaoItem[];
  status: StatusProduto;
  criadoEm: string;
  atualizadoEm: string;
}

/**
 * Linha da LISTA de produtos (1.1.13): só o que a tabela mostra, sem elenco,
 * licenciamentos e reexibições. A lista antiga trazia os filhos de todos os
 * produtos — 4 consultas sem WHERE, 46 MB com 200 mil conexos.
 */
export interface ProdutoLinha {
  id: string;
  titulo: string;
  tipoObraId?: string;
  /** Nome do tipo de obra, já resolvido no servidor (é por ele que se filtra e ordena). */
  tipoObraNome: string;
  numeroCapitulos: number;
  dataInicioGravacao: string;
  dataFimGravacao: string;
  dataInicioExibicao: string;
  dataFimExibicao: string;
  status: StatusProduto;
  criadoEm: string;
}

/** Obra de mesmo título que uma da página — o que o indicador "1 de N" descreve. */
export interface IrmaoProduto {
  id: string;
  criadoEm: string;
  numeroCapitulos: number;
  tipoObraId?: string;
  dataInicioGravacao: string;
}

/** Número de capítulos em pt-BR, com as casas que tiver (2,2863; 120). */
export function fmtCapitulos(valor: number | undefined | null): string {
  return (valor ?? 0).toLocaleString("pt-BR", { maximumFractionDigits: 10 });
}

export function fmtBRL(valor: number | undefined): string {
  if (valor == null || !Number.isFinite(valor)) return "—";
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(valor);
}
