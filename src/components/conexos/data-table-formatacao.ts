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
export const comoDecimal = (n: unknown) =>
  typeof n === "number" ? (Number.isFinite(n) ? decimalDeNumero(n) : null) : decimalDoBanco(n);

export const fmtMoney = (n: unknown, decimals = 2) => {
  const d = comoDecimal(n);
  return d === null ? "—" : formatarDecimalBR(d, decimals, decimals);
};

/** Sem `decimals`, até 3 casas — o mesmo padrão do `toLocaleString` de antes. */
export const fmtNumber = (n: unknown, decimals?: number) => {
  const d = comoDecimal(n);
  if (d === null) return "—";
  return decimals != null ? formatarDecimalBR(d, decimals, decimals) : formatarDecimalBR(d, 0, 3);
};

export const fmtPercent = (n: unknown, decimals = 2) => {
  const d = comoDecimal(n);
  return d === null ? "—" : `${formatarDecimalBR(d, decimals, decimals)}%`;
};

export const fmtDate = (s: unknown) => {
  if (typeof s !== "string" || !s) return "—";
  // Datas são date-only ("YYYY-MM-DD"). Formata direto para DD/MM/AAAA SEM
  // new Date()/toLocaleDateString — que interpretam a string como UTC meia-noite
  // e, ao converter para o fuso local, deslocam o dia (ex.: 16/11 → 15/11).
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toLocaleDateString("pt-BR");
};

export const fmtText = (s: unknown) => (s == null || s === "" ? "—" : String(s));

/** "Rafael Godoy está editando desde 14:32" — o tooltip da célula ocupada. */
export function textoOcupante(o: { nome: string; desde?: number }): string {
  if (!o.desde) return `${o.nome} está editando esta célula`;
  const hora = new Date(o.desde).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${o.nome} está editando desde ${hora}`;
}

export function defaultFormatter(type: ColumnType, v: unknown, decimals?: number): string {
  switch (type) {
    case "money":
      return fmtMoney(v, decimals ?? 2);
    case "number":
      return fmtNumber(v, decimals);
    case "percent":
      return fmtPercent(v, decimals ?? 2);
    case "date":
      return fmtDate(v);
    default:
      return fmtText(v);
  }
}

export const ehNumerica = (t: ColumnType) => t === "money" || t === "number" || t === "percent";

/**
 * O valor com TODAS as casas guardadas (até `casas` — 16 na Taxa de Conversão,
 * 10 nas demais, ver `casasDoCampo`), sem zeros sobrando no fim. É o que a
 * barra de valor e a dica do mouse mostram; a célula continua arredondada pela
 * `decimals` da coluna.
 */
export function valorCompleto(type: ColumnType, v: unknown, casas = CASAS_DECIMAIS_MAX): string {
  const d = ehNumerica(type) ? comoDecimal(v) : null;
  if (d !== null) {
    const s = formatarDecimalBR(d, type === "number" ? 0 : 2, casas);
    return type === "percent" ? `${s}%` : s;
  }
  const f = defaultFormatter(type, v);
  return f === "—" ? "" : f;
}

/** Número como o editor o abre: vírgula decimal, sem separador de milhar. */
export function numeroParaEdicao(v: unknown, casas = CASAS_DECIMAIS_MAX): string {
  const d = comoDecimal(v);
  return d === null ? "" : formatarDecimalBR(d, 0, casas, false);
}

// ─── LÓGICA DE FILTRO ────────────────────────────────────────────────────────
