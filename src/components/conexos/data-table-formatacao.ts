/**
 * Grade de Conexos — como cada tipo de valor é mostrado e editado (1.4.25).
 *
 * Saiu de `data-table.tsx`. O código é o mesmo, movido sem alteração.
 */
import {
  CASAS_DECIMAIS_MAX,
  decimalDeNumero,
  decimalDoBanco,
  formatarDecimalBR,
} from "@/lib/decimal";
import { type ColumnType } from "./data-table-tipos";

/**
 * Número da célula como decimal canônico, venha ele como `number` (as demais
 * grades) ou como TEXTO exato (a de Conexos, desde a migração 019 — ver
 * `selectListFor`). `null` para vazio ou lixo, que a célula mostra como "—".
 *
 * A formatação é feita sobre o TEXTO (`formatarDecimalBR`), não com
 * `toLocaleString`: com 10 casas o `number` já não representa um
 * 1.234.567,1234567891, e a barra de valor mostraria outro número.
 */
export const comoDecimal = (valor: unknown) =>
  typeof valor === "number"
    ? Number.isFinite(valor)
      ? decimalDeNumero(valor)
      : null
    : decimalDoBanco(valor);

export const fmtMoney = (valor: unknown, decimals = 2) => {
  const decimal = comoDecimal(valor);
  return decimal === null ? "—" : formatarDecimalBR(decimal, decimals, decimals);
};

/** Sem `decimals`, até 3 casas — o mesmo padrão do `toLocaleString` de antes. */
export const fmtNumber = (valor: unknown, decimals?: number) => {
  const decimal = comoDecimal(valor);
  if (decimal === null) return "—";
  return decimals != null
    ? formatarDecimalBR(decimal, decimals, decimals)
    : formatarDecimalBR(decimal, 0, 3);
};

export const fmtPercent = (valor: unknown, decimals = 2) => {
  const decimal = comoDecimal(valor);
  return decimal === null ? "—" : `${formatarDecimalBR(decimal, decimals, decimals)}%`;
};

export const fmtDate = (valor: unknown) => {
  if (typeof valor !== "string" || !valor) return "—";
  // Datas são date-only ("YYYY-MM-DD"). Formata direto para DD/MM/AAAA SEM
  // new Date()/toLocaleDateString — que interpretam a string como UTC meia-noite
  // e, ao converter para o fuso local, deslocam o dia (ex.: 16/11 → 15/11).
  const partes = valor.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (partes) return `${partes[3]}/${partes[2]}/${partes[1]}`;
  const data = new Date(valor);
  return Number.isNaN(data.getTime()) ? valor : data.toLocaleDateString("pt-BR");
};

export const fmtText = (valor: unknown) => (valor == null || valor === "" ? "—" : String(valor));

/** "Rafael Godoy está editando desde 14:32" — o tooltip da célula ocupada. */
export function textoOcupante(ocupante: { nome: string; desde?: number }): string {
  if (!ocupante.desde) return `${ocupante.nome} está editando esta célula`;
  const hora = new Date(ocupante.desde).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${ocupante.nome} está editando desde ${hora}`;
}

export function defaultFormatter(type: ColumnType, valor: unknown, decimals?: number): string {
  switch (type) {
    case "money":
      return fmtMoney(valor, decimals ?? 2);
    case "number":
      return fmtNumber(valor, decimals);
    case "percent":
      return fmtPercent(valor, decimals ?? 2);
    case "date":
      return fmtDate(valor);
    default:
      return fmtText(valor);
  }
}

export const ehNumerica = (tipo: ColumnType) =>
  tipo === "money" || tipo === "number" || tipo === "percent";

/**
 * O valor com TODAS as casas guardadas (até `casas` — 16 na Taxa de Conversão,
 * 10 nas demais, ver `casasDoCampo`), sem zeros sobrando no fim. É o que a
 * barra de valor e a dica do mouse mostram; a célula continua arredondada pela
 * `decimals` da coluna.
 */
export function valorCompleto(
  type: ColumnType,
  valor: unknown,
  casas = CASAS_DECIMAIS_MAX,
): string {
  const decimal = ehNumerica(type) ? comoDecimal(valor) : null;
  if (decimal !== null) {
    const texto = formatarDecimalBR(decimal, type === "number" ? 0 : 2, casas);
    return type === "percent" ? `${texto}%` : texto;
  }
  const formatado = defaultFormatter(type, valor);
  return formatado === "—" ? "" : formatado;
}

/** Número como o editor o abre: vírgula decimal, sem separador de milhar. */
export function numeroParaEdicao(valor: unknown, casas = CASAS_DECIMAIS_MAX): string {
  const decimal = comoDecimal(valor);
  return decimal === null ? "" : formatarDecimalBR(decimal, 0, casas, false);
}

// ─── LÓGICA DE FILTRO ────────────────────────────────────────────────────────
