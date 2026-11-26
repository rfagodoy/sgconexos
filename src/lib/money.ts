// Utilitários de máscara monetária.
//
// O padrão de digitação é "baseado em centavos": o usuário digita apenas
// números e a pontuação (milhar/decimal) é preenchida automaticamente da
// direita para a esquerda — "1" → 0,01 · "123" → 1,23 · "123456" → 1.234,56.

/**
 * Converte o que o usuário digitou (qualquer texto) no valor numérico "cru"
 * em string, ex.: "1.234,56" digitado → "1234.56". Retorna "" se não houver
 * dígitos. Não usa ponto flutuante (monta a string por fatiamento) para
 * evitar imprecisão com valores grandes.
 */
export function digitsToRaw(input: string): string {
  const digits = (input ?? "").replace(/\D/g, "");
  if (!digits) return "";
  const trimmed = digits.replace(/^0+/, "");
  const padded = trimmed.padStart(3, "0");
  const intPart = padded.slice(0, -2);
  const decPart = padded.slice(-2);
  return `${intPart}.${decPart}`;
}

/**
 * Formata um valor cru (ex.: "1234.56" ou número) para exibição.
 * Se `currency` for um código ISO válido (BRL, USD, EUR…), usa o símbolo da
 * moeda; caso contrário, formata apenas com separadores pt-BR. Valor vazio
 * resulta em "".
 */
export function formatAmount(raw: string | number | null | undefined, currency?: string): string {
  if (raw === "" || raw == null) return "";
  const numero = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(numero)) return "";
  if (currency) {
    try {
      return new Intl.NumberFormat("pt-BR", {
        style: "currency",
        currency,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(numero);
    } catch {
      // Código de moeda não-ISO: cai para o formato com o código como prefixo.
      return `${currency} ${numero.toLocaleString("pt-BR", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;
    }
  }
  return numero.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
