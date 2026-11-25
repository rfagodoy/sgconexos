/**
 * Formatação de data e hora para a interface, em pt-BR.
 *
 * Os `Intl.DateTimeFormat` são construídos UMA vez, no módulo. O relógio do
 * cabeçalho reformata a cada segundo, e o caro no `Intl` é montar o
 * formatador — formatar com um pronto é barato.
 */

const FMT_DATA = new Intl.DateTimeFormat("pt-BR", {
  weekday: "short",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

const FMT_HORA = new Intl.DateTimeFormat("pt-BR", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

/**
 * "sex, 18/09/2026".
 *
 * O pt-BR devolve o dia da semana abreviado com ponto ("sex., 18/09/2026"); o
 * ponto colado na vírgula é ruído, então sai.
 */
export function formatarData(data: Date): string {
  return FMT_DATA.format(data).replace("., ", ", ");
}

/** "14:32:07" — 24 horas, sempre com dois dígitos. */
export function formatarHora(data: Date): string {
  return FMT_HORA.format(data);
}

// ─── Leitura de data colada ──────────────────────────────────────────────────

const PIVO_SECULO = 70; // "69" → 2069; "70" → 1970. Mesma convenção do Excel.

/** Monta "aaaa-mm-dd" só se a data existir de verdade (recusa 31/02). */
function iso(ano: number, mes: number, dia: number): string | null {
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;
  const data = new Date(Date.UTC(ano, mes - 1, dia));
  // O Date "acerta" 31/02 virando 03/03; se os campos não voltarem iguais, a
  // data não existia.
  if (
    data.getUTCFullYear() !== ano ||
    data.getUTCMonth() !== mes - 1 ||
    data.getUTCDate() !== dia
  ) {
    return null;
  }
  return `${String(ano).padStart(4, "0")}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

/**
 * Lê uma data escrita de qualquer jeito plausível e devolve "aaaa-mm-dd" — o
 * formato que o `<input type="date">` guarda. Devolve `null` se não reconhecer.
 *
 * Existe por causa do colar: o Chrome copia um campo de data como "15/01/2026",
 * o Excel também, e o banco/URL usam "2026-01-15". Quem cola não deveria ter de
 * saber em qual deles está.
 *
 * Aceita separador `/`, `-` ou `.`; ano de 2 ou 4 dígitos; e ignora o que vier
 * depois da data (hora, fuso, quebra de linha — o Ctrl+C do campo de data vem
 * com `\r\n` no fim).
 *
 * ⚠️ Dia primeiro, sempre, quando o ano não vem na frente: "01/02/2026" é 1º de
 * fevereiro. É pt-BR, e a alternativa (adivinhar pelo valor) faria a mesma
 * cola virar datas diferentes conforme o dia do mês.
 */
export function lerDataFlexivel(texto: string): string | null {
  const limpo = (texto ?? "").trim();
  if (!limpo) return null;

  // "2026-01-15", "2026/01/15", e qualquer coisa depois ("T10:30", " 10:30").
  const iso4 = limpo.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:\D.*)?$/);
  if (iso4) return iso(+iso4[1], +iso4[2], +iso4[3]);

  // "15/01/2026", "15-1-26", "15.01.2026".
  const br = limpo.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})(?:\D.*)?$/);
  if (br) {
    const anoLido = +br[3];
    const ano =
      br[3].length === 4 ? anoLido : anoLido < PIVO_SECULO ? 2000 + anoLido : 1900 + anoLido;
    return iso(ano, +br[2], +br[1]);
  }

  // "15012026" / "150126" — colado de planilha sem formatação.
  const cru = limpo.match(/^(\d{2})(\d{2})(\d{2}|\d{4})$/);
  if (cru) {
    const anoLido = +cru[3];
    const ano =
      cru[3].length === 4 ? anoLido : anoLido < PIVO_SECULO ? 2000 + anoLido : 1900 + anoLido;
    return iso(ano, +cru[2], +cru[1]);
  }

  return null;
}

/**
 * "2026-01-15" → "15/01/2026". Devolve "" se não for uma data ISO.
 *
 * É o par de ida de `lerDataFlexivel`: o que o campo de data ENTREGA quando
 * alguém copia. Feito por fatiamento de string, sem passar por `Date`, de
 * propósito — `new Date("2026-01-15")` é meia-noite em UTC e, no fuso de
 * Brasília, imprimir isso devolveria o dia ANTERIOR.
 */
export function dataIsoParaBr(iso: string): string {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? "");
  return partes ? `${partes[3]}/${partes[2]}/${partes[1]}` : "";
}
