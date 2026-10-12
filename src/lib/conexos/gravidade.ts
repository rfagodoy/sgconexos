/**
 * O nome de cada gravidade da conferência da importação, para quem lê — o
 * mesmo na tela e na planilha de inconsistências (1.1.12; até a 1.1.11 eram
 * "Impede a carga", "Linha recusada", "Vira cadastro separado", "Confira" e
 * "Ajuste automático").
 *
 * Módulo à parte, sem dependência: a tela o importa, e buscá-lo em
 * `planilha-inconsistencias.ts` levaria o ExcelJS para o carregamento da tela.
 */
import type { Gravidade } from "./import-inconsistencias";

export const GRAVIDADE_ROTULO: Record<Gravidade, string> = {
  impede: "Precisa corrigir antes",
  recusa: "Fica de fora",
  desdobra: "Cria cadastro a mais",
  confira: "Vale conferir",
  ajuste: "O sistema ajusta sozinho",
};

/** Na ordem da tela: o mais grave primeiro (a mesma do servidor). */
export const ORDEM_GRAVIDADE: Gravidade[] = ["impede", "recusa", "desdobra", "confira", "ajuste"];
