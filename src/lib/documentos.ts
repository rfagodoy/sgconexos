/**
 * CPF e CNPJ: validação e formatação, sem banco e sem React.
 *
 * Funções PURAS de propósito: o servidor as usa para recusar documento
 * inválido antes de gravar (`edicao-cadastros-actions.ts`), e a tela pode usar
 * as mesmas para avisar antes de mandar — a regra não pode divergir entre os
 * dois lados.
 *
 * O cálculo dos dígitos NÃO é reescrito aqui: delega para `pessoas/validators`
 * e `pessoas/cnpj`, que o formulário de Pessoas já usa. O CNPJ, em especial,
 * aceita o formato ALFANUMÉRICO da IN RFB 2.229/2024 — uma validação só de
 * dígitos recusaria os CNPJs emitidos a partir de jul/2026.
 */
import { cnpjIsValid, cnpjMask, cnpjStrip } from "@/lib/pessoas/cnpj";
import { isValidCPF, maskCPF } from "@/lib/pessoas/validators";

/** Só os dígitos de um texto ("123.456.789-09" → "12345678909"). */
export function soDigitos(texto: string | null | undefined): string {
  return (texto ?? "").replace(/\D/g, "");
}

/** CPF com dígitos verificadores corretos. Aceita com ou sem máscara. */
export function cpfValido(texto: string | null | undefined): boolean {
  return isValidCPF(texto ?? "");
}

/** CNPJ (numérico ou alfanumérico) válido. Aceita com ou sem máscara. */
export function cnpjValido(texto: string | null | undefined): boolean {
  return cnpjIsValid(texto ?? "");
}

/**
 * Chave de comparação do CNPJ: sem máscara e em maiúsculas. Não é `soDigitos`
 * porque o CNPJ alfanumérico tem letras na raiz — tirá-las faria dois CNPJs
 * diferentes parecerem o mesmo.
 */
export function chaveCnpj(texto: string | null | undefined): string {
  return cnpjStrip(texto ?? "");
}

/**
 * CPF no formato gravado na base: `000.000.000-00`.
 *
 * É o formato de 923 dos 938 CPFs preenchidos da base de dev (medido em
 * 03/10/2026); os 15 restantes vieram crus de importação. Gravar com máscara
 * mantém a coluna homogênea com o que o formulário de Pessoas já produz.
 */
export function formatarCpf(texto: string | null | undefined): string {
  return maskCPF(texto ?? "");
}

/** CNPJ no formato gravado na base: `00.000.000/0000-00` (419 de 434 na base). */
export function formatarCnpj(texto: string | null | undefined): string {
  return cnpjMask(texto ?? "");
}
