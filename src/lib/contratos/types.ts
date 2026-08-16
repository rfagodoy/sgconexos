import { arredondar2 } from "@/lib/arredondar";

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

/** Campos financeiros aplicáveis a contratos de Venda. */
export interface FinanceiroVenda {
  vendaBruta: number;
  taxaConversao: number;
  deducoes: number;
  /** Calculado: vendaBruta * (moeda=BRL ? 1 : taxaConversao) */
  valorBrutoContrato: number;
  /** Calculado: valorBrutoContrato - deducoes */
  valorLiquidoRepasse: number;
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

export function calcValorBruto(vendaBruta: number, taxaConversao: number, isBRL: boolean): number {
  const v = Number.isFinite(vendaBruta) ? vendaBruta : 0;
  const t = Number.isFinite(taxaConversao) ? taxaConversao : 0;
  return round2(v * (isBRL ? 1 : t));
}

export function calcValorLiquido(valorBruto: number, deducoes: number): number {
  const d = Number.isFinite(deducoes) ? deducoes : 0;
  return round2(valorBruto - d);
}

/**
 * Arredondamento do sistema. Era `Math.round(n * 100) / 100` aqui, que erra o
 * empate de meio centavo e o sinal — e estes dois valores são GRAVADOS
 * (`valor_bruto_contrato`, `valor_liquido_repasse`). Ver `@/lib/arredondar`.
 */
const round2 = arredondar2;

export const fmtMoney = (n: number | undefined, codigo?: string) =>
  n == null || !Number.isFinite(n)
    ? "—"
    : `${codigo ? codigo + " " : ""}${n.toLocaleString("pt-BR", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;

export const fmtPct = (n: number | undefined) =>
  n == null || !Number.isFinite(n)
    ? "—"
    : `${n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
