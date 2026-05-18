export type OrigemConexo = "VENDA" | "REEXIBICAO";

export const ORIGEM_CONEXO_LABEL: Record<OrigemConexo, string> = {
  VENDA: "Venda",
  REEXIBICAO: "Reexibição",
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
}

export interface ConexoAudit {
  id: string;
  produtoId: string;
  origem: OrigemConexo;
  quantidade: number;
  detalhes?: string;
  criadoEm: string;
}
