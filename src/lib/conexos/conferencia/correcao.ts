/**
 * Regras da PLANILHA DE CORREÇÃO da conferência (1.2.2, "Proposta 2"),
 * separadas do arquivo que a grava para poderem ser testadas sem banco.
 *
 * Cada célula que a conferência aponta vira uma de três coisas:
 *
 *   - TROCAR (verde): o valor do SharePoint entra no lugar do valor do sistema;
 *     o comentário guarda o antigo;
 *   - DECIDIR (amarelo): o SharePoint está em branco. O sistema não adivinha
 *     se o certo é apagar ou se é o SharePoint que está errado: a célula fica
 *     com o valor do sistema, para a pessoa decidir. (Na importação, célula
 *     vazia NÃO apaga nada: para apagar, o caminho é a grade);
 *   - MANTER: a diferença está só além da 10ª casa, que o sistema não guarda.
 *     Trocar não mudaria nada.
 */
import type { CalculadosInput } from "../calculados";
import {
  arredondarDecimal,
  CASAS_DECIMAIS_MAX,
  CASAS_TAXA_CONVERSAO,
  casasDoCampo,
  decimalDoBanco,
  DIGITOS_EXCEL,
  digitosSignificativos,
  formatarDecimalBR,
  multiplicarPor100,
} from "@/lib/decimal";
import { classificarInsumo } from "./motivos";

export type DecisaoCelula = "trocar" | "decidir" | "manter";

const TEXTO: ReadonlySet<string> = new Set(["situacaoNome"]);

export function decidirCelula(
  k: keyof CalculadosInput,
  sistema: unknown,
  sharepoint: unknown,
): DecisaoCelula {
  const padrao = classificarInsumo(k, sistema, sharepoint);
  if (padrao === "vazio_no_sharepoint") return "decidir";
  if (padrao === "mais_casas") return "manter";
  return "trocar";
}

/**
 * Número para uma célula que a importação vai ler de volta, como faz a
 * exportação "Dados atuais" (`valorNumericoDaCelula` em `export-xlsx.ts`):
 * NÚMERO do Excel quando cabe nos 15 dígitos dele; senão TEXTO no formato
 * brasileiro, que a importação lê inteiro.
 */
export function numeroParaCelula(d: string): number | string {
  // Teto nas 16 casas da Taxa de Conversão: `d` já vem nas casas do campo.
  return digitosSignificativos(d) <= DIGITOS_EXCEL
    ? Number(d)
    : formatarDecimalBR(d, 0, CASAS_TAXA_CONVERSAO, false);
}

/**
 * O valor do SharePoint na escala da GRADE, que é a que a importação lê: a
 * Variação é fração no cálculo e percentual na planilha (2,32 = 2,32%). Vai
 * arredondado às 10 casas que o sistema guarda: o SharePoint tem mais (a
 * Variação de 09/10 tinha 16), e a importação avisaria "casas arredondadas"
 * em cada linha. A Taxa de Conversão vai com 16 (1.4.9, `casasDoCampo`).
 */
export function valorDoSharepointParaPlanilha(
  k: keyof CalculadosInput,
  v: unknown,
): number | string | null {
  if (v === null || v === undefined || v === "") return null;
  if (TEXTO.has(k)) return String(v);
  const d = decimalDoBanco(v);
  if (d === null) return String(v);
  return numeroParaCelula(
    arredondarDecimal(k === "variacao" ? multiplicarPor100(d) : d, casasDoCampo(k)),
  );
}

/**
 * Insumo de cadastro compartilhado (1.2.3, a reexibição): o valor do SharePoint
 * pode entrar em verde?
 *
 *   - "trocar": todos os conexos do cadastro estão entre os que diferem, e o
 *     SharePoint dá o mesmo valor para todos;
 *   - "divergente": o SharePoint dá valores diferentes para conexos do mesmo
 *     cadastro. Não há um valor certo para gravar;
 *   - "outros": o cadastro tem conexos fora da lista dos que diferem (batem com
 *     o valor de hoje, ou não estão no SharePoint). Trocar mudaria esses também.
 *
 * `valores`: o do SharePoint em cada conexo do cadastro que difere;
 * `noCadastro`: quantos conexos o cadastro tem no sistema.
 */
export type DecisaoCompartilhado = "trocar" | "divergente" | "outros";

export function decidirCompartilhado(
  valores: readonly unknown[],
  noCadastro: number,
): DecisaoCompartilhado {
  const canonico = (v: unknown) => {
    if (v === null || v === undefined || v === "") return "";
    const d = decimalDoBanco(v);
    return d === null ? String(v).trim() : arredondarDecimal(d, CASAS_DECIMAIS_MAX);
  };
  if (new Set(valores.map(canonico)).size > 1) return "divergente";
  if (noCadastro > valores.length) return "outros";
  return "trocar";
}
