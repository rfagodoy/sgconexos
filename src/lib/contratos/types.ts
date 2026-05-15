export type TipoContrato = "VENDA" | "SERVICOS_ARTISTICOS";

export const TIPO_CONTRATO_LABEL: Record<TipoContrato, string> = {
  VENDA: "Venda",
  SERVICOS_ARTISTICOS: "Serviços artísticos",
};

export type StatusContrato = "ATIVO" | "INATIVO";

export type ParteContratoPapel = "CONTRATADA" | "INTERVENIENTE" | "CLIENTE";

export const PAPEL_LABEL: Record<ParteContratoPapel, string> = {
  CONTRATADA: "Contratada",
  INTERVENIENTE: "Interveniente",
  CLIENTE: "Cliente",
};

export interface ParteContrato {
  pessoaId: string;
  papel: ParteContratoPapel;
}

export interface Contrato {
  id: string;
  tipoContrato: TipoContrato;
  numeroContrato: string;
  numeroContratoSUse?: string;
  partes: ParteContrato[];
  inicioVigencia: string; // ISO date (YYYY-MM-DD)
  terminoVigencia: string;
  indiceReajusteId?: string;
  moedaId: string;
  paisOrigemId?: string;
  dataAssinatura: string;
  observacoes?: string;
  status: StatusContrato;
  criadoEm: string;
  atualizadoEm: string;
}
