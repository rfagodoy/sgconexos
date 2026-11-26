/**
 * CNPJ Alfanumérico — IN RFB nº 2.229/2024
 *
 * Estrutura (14 chars sem máscara):
 *   [0-7]  → raiz  (8 chars alfanuméricos)
 *   [8-11] → ordem (4 chars alfanuméricos)
 *   [12-13]→ DV    (2 dígitos numéricos)
 *
 * Máscara: XX.XXX.XXX/XXXX-DD
 *
 * Valor de cada char para cálculo do DV:
 *   charValue(caractere) = caractere.charCodeAt(0) - 48
 *   '0'→0 … '9'→9 | 'A'→17 … 'Z'→42
 *
 * Compatível com CNPJs numéricos legados (anteriores a jul/2026).
 */

// Pesos para o 1º DV (posições 1-12, índice 0-11 do array base12)
const PESOS_DV1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
// Pesos para o 2º DV (posições 0-12, índice 0-11 do base12 + DV1)
const PESOS_DV2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

/** ASCII - 48: '0'→0, '9'→9, 'A'→17, 'Z'→42 */
function charValue(caractere: string): number {
  return caractere.charCodeAt(0) - 48;
}

/** Remove máscara e converte para maiúsculo. */
export function cnpjStrip(value: string): string {
  return value.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

/**
 * Aplica máscara  XX.XXX.XXX/XXXX-DD
 * Aceita qualquer combinação alfanumérica.
 */
export function cnpjMask(value: string): string {
  const digitos = cnpjStrip(value).slice(0, 14);
  const len = digitos.length;
  if (len <= 2) return digitos;
  if (len <= 5) return `${digitos.slice(0, 2)}.${digitos.slice(2)}`;
  if (len <= 8) return `${digitos.slice(0, 2)}.${digitos.slice(2, 5)}.${digitos.slice(5)}`;
  if (len <= 12)
    return `${digitos.slice(0, 2)}.${digitos.slice(2, 5)}.${digitos.slice(5, 8)}/${digitos.slice(8)}`;
  return `${digitos.slice(0, 2)}.${digitos.slice(2, 5)}.${digitos.slice(5, 8)}/${digitos.slice(8, 12)}-${digitos.slice(12, 14)}`;
}

/** Calcula os dois dígitos verificadores para uma base de 12 chars. */
function calcDV(base12: string): string {
  // 1º DV
  let soma = 0;
  for (let i = 0; i < 12; i++) {
    soma += charValue(base12[i]) * PESOS_DV1[i];
  }
  const resto1 = soma % 11;
  const dv1 = resto1 < 2 ? 0 : 11 - resto1;

  // 2º DV — inclui o 1º DV com peso 2 (último peso de PESOS_DV2)
  soma = 0;
  for (let i = 0; i < 12; i++) {
    soma += charValue(base12[i]) * PESOS_DV2[i];
  }
  soma += dv1 * PESOS_DV2[12];
  const resto2 = soma % 11;
  const dv2 = resto2 < 2 ? 0 : 11 - resto2;

  return `${dv1}${dv2}`;
}

/**
 * Valida CNPJ numérico legado OU alfanumérico novo.
 * - 14 chars sem máscara
 * - 12 primeiros: [A-Z0-9]
 * - 2 últimos: [0-9]
 * - Não aceita todos os caracteres iguais
 * - DV calculado conforme módulo 11
 */
export function cnpjIsValid(value: string): boolean {
  const digitos = cnpjStrip(value);

  if (digitos.length !== 14) return false;

  // Rejeita sequências repetidas (ex: "00000000000000", "AAAAAAAAAAAAAA")
  if (/^(.)\1+$/.test(digitos)) return false;

  // 12 alfanuméricos + 2 dígitos numéricos
  if (!/^[A-Z0-9]{12}\d{2}$/.test(digitos)) return false;

  const base = digitos.slice(0, 12);
  const dvInformado = digitos.slice(12, 14);
  const dvCalculado = calcDV(base);

  return dvInformado === dvCalculado;
}
