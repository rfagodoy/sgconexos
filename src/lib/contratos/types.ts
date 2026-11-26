export type TipoContrato = "VENDA" | "SERVICOS_ARTISTICOS";

export const TIPO_CONTRATO_LABEL: Record<TipoContrato, string> = {
  VENDA: "Venda",
  SERVICOS_ARTISTICOS: "Serviços artísticos",
};

export type StatusContrato = "ATIVO" | "INATIVO";

export type ParteContratoPapel = "CONTRATADA" | "INTERVENIENTE" | "CONTRATANTE";

export const PAPEL_LABEL: Record<ParteContratoPapel, string> = {
  CONTRATADA: "Contratada",
  INTERVENIENTE: "Interveniente",
  CONTRATANTE: "Contratante",
};

export interface ParteContrato {
  pessoaId: string;
  papel: ParteContratoPapel;
}

/**
 * Campos financeiros aplicáveis a contratos de Venda.
 *
 * Taxa de conversão e Deduções saíram daqui na 1.3.0 (migração 036), e a Venda
 * bruta, com o valor bruto do contrato que era ela em Real, na 1.4.6 (040): são
 * de cada CONEXO, porque a planilha do cliente traz um valor por participante,
 * e uma reexibição, sem contrato de venda, não tinha onde guardar a sua.
 */
export interface FinanceiroVenda {
  percentualSobreVenda: number;
  percentualSobreVendaParcial?: number;
}

/** Campos financeiros aplicáveis a contratos de Serviços Artísticos. */
export interface FinanceiroServicos {
  percentualSobreReexibicao: number;
  percentualSobreReexibicaoParcial?: number;
}

export interface Contrato {
  id: string;
  tipoContrato: TipoContrato;
  numeroContrato: string;
  /** Disponível apenas em contratos do tipo Venda. */
  instrumentoLicenciamento?: string;
  /** Disponível apenas em contratos do tipo Venda. */
  numeroContratoSUseLicenciamento?: string;
  /** Disponível apenas em contratos do tipo Serviços Artísticos. */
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
  financeiroVenda?: FinanceiroVenda;
  financeiroServicos?: FinanceiroServicos;
  criadoEm: string;
  atualizadoEm: string;
}

/**
 * Linha da LISTA de contratos (1.1.13): os nomes dos envolvidos, a moeda e o
 * país chegam resolvidos do servidor, em vez de a tela baixar todas as pessoas
 * para montar a coluna "Envolvidos".
 */
export interface ContratoLinha {
  id: string;
  tipoContrato: TipoContrato;
  numeroContrato: string;
  numeroContratoSUse?: string;
  numeroContratoSUseLicenciamento?: string;
  /** Nomes das partes, separados por vírgula. */
  envolvidos: string;
  inicioVigencia: string;
  terminoVigencia: string;
  dataAssinatura: string;
  moedaCodigo: string;
  paisNome: string;
  status: StatusContrato;
  criadoEm: string;
}

/** Contrato "irmão" (mesmo número e, no de serviços artísticos, mesma contratada). */
export interface IrmaoContrato {
  id: string;
  criadoEm: string;
  dataAssinatura: string;
  numeroContratoSUse?: string;
  numeroContratoSUseLicenciamento?: string;
  contratadaNome?: string;
}

export const fmtMoney = (valor: number | undefined, codigo?: string) =>
  valor == null || !Number.isFinite(valor)
    ? "—"
    : `${codigo ? codigo + " " : ""}${valor.toLocaleString("pt-BR", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;

export const fmtPct = (valor: number | undefined) =>
  valor == null || !Number.isFinite(valor)
    ? "—"
    : `${valor.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
