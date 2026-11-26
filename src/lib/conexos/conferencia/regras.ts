/**
 * Regras que o SharePoint tem e o sistema não (1.1.15).
 *
 * Decisão de 15/10/2026: elas viram MOTIVO CONHECIDO da conferência — com nome
 * de negócio e explicação —, e o cálculo do sistema (RF007) não muda. Cada
 * análise nova que achar uma regra dessas vira uma entrada aqui.
 *
 * As duas primeiras saíram da análise SharePoint × Sistema de 09/10/2026:
 *   - 155 conexos "Bloqueado – Pagamento não compensado": o SharePoint tira o
 *     valor de D.C. Pagos E de D.C. em Aberto (e põe numa coluna própria);
 *   - 334 conexos com Situação "Pago" e relatório gerencial "Em aberto –
 *     Repasse previsto": o SharePoint mantém o valor em aberto.
 */
import type { CalculadosInput } from "../calculados";
import type { CalcId } from "./tipos";
import { comoNumero, normalizarTexto } from "./valores";

export interface RegraConhecida {
  id: string;
  titulo: string;
  explicacao: string;
  comoCorrigir: string[];
  /** A linha do SharePoint é desta regra? */
  aplica: (sp: { situacaoGerencial?: string | null; insumos: Partial<CalculadosInput> }) => boolean;
  /** O que a regra muda nos insumos antes de recalcular. */
  ajustar?: (i: CalculadosInput) => CalculadosInput;
  /** Colunas que a regra trata por conta própria (não entram na comparação). */
  ignora?: readonly CalcId[];
  /** Conferência do que a regra faz nas colunas ignoradas. */
  confere?: (spCalc: Partial<Record<CalcId, unknown>>) => boolean;
}

const gerencial = (situacao?: string | null) =>
  normalizarTexto(situacao)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

export const REGRAS_CONHECIDAS: readonly RegraConhecida[] = [
  {
    id: "nao_compensado",
    titulo: "Pagamento não compensado",
    explicacao:
      "O SharePoint marca estes conexos como “Bloqueado – Pagamento não compensado” e deixa o " +
      "valor fora de D.C. Pagos e de D.C. em Aberto. O sistema não tem essa situação e conta " +
      "como Pago.",
    comoCorrigir: [
      "Esta diferença vem de uma regra que só o SharePoint tem.",
      "Decida se o sistema deve ganhar essa situação, ou se a diferença é aceita.",
    ],
    // No SharePoint real o texto é "Bloqueado - Pagamento Ñ compensado" (com Ñ,
    // como no cabeçalho "Valor Bloqueado Ñ compensado"); sem o acento, "N".
    aplica: (sp) => /(^|\s)N(AO)?\s+COMPENSADO/.test(gerencial(sp.situacaoGerencial)),
    ignora: ["dcPagos", "dcEmAberto"],
    confere: (calculados) =>
      comoNumero(calculados.dcPagos) === 0 && comoNumero(calculados.dcEmAberto) === 0,
  },
  {
    id: "repasse_previsto",
    titulo: "Pago com repasse ainda previsto",
    explicacao:
      "No SharePoint a Situação é “Pago”, mas o relatório gerencial diz “Em aberto – Repasse " +
      "previsto”, sem documento nem data de pagamento. O SharePoint mantém o valor em aberto; " +
      "o sistema segue a Situação.",
    comoCorrigir: [
      "Confira com a área se o pagamento já aconteceu.",
      "Se ainda não, a Situação deve ser “Em aberto” na planilha de importação.",
    ],
    aplica: (sp) =>
      normalizarTexto(sp.insumos.situacaoNome) === "PAGO" &&
      gerencial(sp.situacaoGerencial).startsWith("EM ABERTO"),
    ajustar: (i) => ({ ...i, situacaoNome: "Em aberto" }),
  },
];
