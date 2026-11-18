/**
 * Grade de Conexos — a lógica dos filtros de coluna, sem tela (1.4.25).
 *
 * Saiu de `data-table.tsx`. O código é o mesmo, movido sem alteração.
 */
import { casasDoCampo, decimalDeNumero, decimalDeTextoBR, decimalDoBanco } from "@/lib/decimal";
import { casasDigitadas, cortarDecimal, operandoDecimal } from "@/lib/filtro-casas";
import {
  type ColumnType,
  type FilterExpression,
  type FilterValue,
  type TextOp,
} from "./data-table-tipos";
import { comoDecimal, ehNumerica, fmtDate, valorCompleto } from "./data-table-formatacao";

export function evalExpression(type: ColumnType, value: unknown, f: FilterExpression): boolean {
  if (f.kind === "text") {
    const s = (value == null ? "" : String(value)).toLowerCase();
    const q = f.value.toLowerCase();
    switch (f.op) {
      case "contains":
        return !q || s.includes(q);
      case "notContains":
        return !q || !s.includes(q);
      case "equals":
        return s === q;
      case "notEquals":
        return s !== q;
      case "starts":
        return s.startsWith(q);
      case "notStarts":
        return !s.startsWith(q);
      case "ends":
        return s.endsWith(q);
      case "notEnds":
        return !s.endsWith(q);
      case "empty":
        return !s;
    }
  }
  if (f.kind === "number") {
    if (f.op === "empty") return value == null || value === "";
    // Corta o valor nas casas DIGITADAS de cada operando antes de comparar — a
    // mesma regra de `numberCondition` no servidor (ver `@/lib/filtro-casas`).
    const d =
      typeof value === "number"
        ? decimalDeNumero(value)
        : String(value ?? "").includes(",")
          ? decimalDeTextoBR(String(value))
          : decimalDoBanco(value);
    const da = operandoDecimal(f.a);
    if (d === null || da === null) return false;
    const n = Number(cortarDecimal(d, casasDigitadas(f.a)));
    const a = Number(da);
    switch (f.op) {
      case "eq":
        return n === a;
      case "neq":
        return n !== a;
      case "gt":
        return n > a;
      case "gte":
        return n >= a;
      case "lt":
        return n < a;
      case "lte":
        return n <= a;
      case "between": {
        const db = operandoDecimal(f.b);
        if (db === null) return false;
        return n >= a && Number(cortarDecimal(d, casasDigitadas(f.b))) <= Number(db);
      }
    }
  }
  if (f.kind === "date") {
    const s = value == null ? "" : String(value);
    if (f.op === "empty") return !s;
    if (!s) return false;
    const t = new Date(s).getTime();
    const a = f.a ? new Date(f.a).getTime() : NaN;
    const b = f.b ? new Date(f.b).getTime() : NaN;
    const day = s.slice(0, 10);
    switch (f.op) {
      case "eq":
        return day === f.a;
      case "neq":
        return day !== f.a;
      case "before":
        return t < a;
      case "beforeEq":
        return t <= a;
      case "after":
        return t > a;
      case "afterEq":
        return t >= a;
      case "between":
        return t >= a && t <= b;
    }
  }
  if (f.kind === "enum") {
    if (!f.selected.length) return true;
    return f.selected.includes(String(value ?? ""));
  }
  if (f.kind === "valores") {
    const k = chaveDoValor(type, value);
    const naLista = k === null ? f.vazias : f.valores.includes(k);
    return f.exceto ? !naLista : naLista;
  }
  return true;
}

/**
 * Chave de um valor para a lista do filtro — a mesma de `chaveDeValor` no
 * servidor (filter-sql.ts): texto como está, número como decimal canônico,
 * data AAAA-MM-DD; vazio é `null`.
 */
export function chaveDoValor(type: ColumnType, value: unknown): string | null {
  if (value == null || value === "" || value === "—") return null;
  if (ehNumerica(type)) return comoDecimal(value);
  if (type === "date") return String(value).slice(0, 10) || null;
  return String(value);
}

/** Como a lista do filtro escreve uma chave. */
export function rotuloDaChave(type: ColumnType, k: string | null): string {
  if (k === null) return "(Vazias)";
  if (ehNumerica(type)) return valorCompleto(type, k) || k;
  if (type === "date") return fmtDate(k);
  return k;
}

/**
 * Resumo legível de um filtro, para a etiqueta acima da grade (1.1.7):
 * "Tipo de obra: Novela, Série", "Venda bruta > 1.000".
 */
export function resumoDoFiltro(
  col: { id?: string; type: ColumnType; header: string },
  f: FilterValue,
): string {
  const um = (e: FilterExpression): string => {
    switch (e.kind) {
      case "valores": {
        const nomes = [
          ...(e.vazias ? ["(Vazias)"] : []),
          ...e.valores.map((v) => rotuloDaChave(col.type, v)),
        ];
        const lista =
          nomes.length > 3
            ? `${nomes.slice(0, 3).join(", ")} +${nomes.length - 3}`
            : nomes.join(", ");
        if (e.exceto) return nomes.length ? `todos, exceto ${lista}` : "todos";
        if (!nomes.length) return "nenhum valor";
        return lista;
      }
      case "enum":
        return e.selected.length > 3
          ? `${e.selected.slice(0, 3).join(", ")} +${e.selected.length - 3}`
          : e.selected.join(", ") || "todos";
      case "text": {
        const ops: Record<TextOp, string> = {
          contains: "contém",
          notContains: "não contém",
          equals: "=",
          notEquals: "≠",
          starts: "começa com",
          notStarts: "não começa com",
          ends: "termina com",
          notEnds: "não termina com",
          empty: "vazio",
        };
        return e.op === "empty" ? "vazio" : `${ops[e.op]} "${e.value}"`;
      }
      case "number":
      case "date": {
        const fmt = (x: string) =>
          e.kind === "date" ? fmtDate(x) : valorCompleto(col.type, x, casasDoCampo(col.id)) || x;
        const ops: Record<string, string> = {
          eq: "=",
          neq: "≠",
          gt: ">",
          gte: "≥",
          lt: "<",
          lte: "≤",
          before: "<",
          beforeEq: "≤",
          after: ">",
          afterEq: "≥",
        };
        if (e.op === "empty") return "vazio";
        if (e.op === "between") return `entre ${fmt(e.a)} e ${fmt(e.b)}`;
        return `${ops[e.op]} ${fmt(e.a)}`;
      }
    }
  };
  const texto =
    f.kind === "compound" ? f.exprs.map(um).join(f.logic === "OR" ? " ou " : " e ") : um(f);
  return `${col.header}: ${texto}`;
}

/** Quantas condições/valores o filtro tem — o número na marca do cabeçalho. */
export function tamanhoDoFiltro(f: FilterValue): number {
  if (f.kind === "compound") return f.exprs.length;
  if (f.kind === "valores") return f.valores.length + (f.vazias ? 1 : 0);
  if (f.kind === "enum") return f.selected.length;
  return 1;
}

export function matchFilter(type: ColumnType, value: unknown, f: FilterValue | undefined): boolean {
  if (!f) return true;
  if (f.kind === "compound") {
    if (!f.exprs.length) return true;
    return f.logic === "OR"
      ? f.exprs.some((e) => evalExpression(type, value, e))
      : f.exprs.every((e) => evalExpression(type, value, e));
  }
  return evalExpression(type, value, f);
}

export function defaultExpression(type: ColumnType): FilterExpression {
  if (type === "number" || type === "money" || type === "percent")
    return { kind: "number", op: "eq", a: "", b: "" };
  if (type === "date") return { kind: "date", op: "eq", a: "", b: "" };
  if (type === "enum") return { kind: "enum", selected: [] };
  return { kind: "text", op: "contains", value: "" };
}

export function toCompound(f: FilterValue | undefined, type: ColumnType) {
  if (!f) return { logic: "AND" as const, exprs: [defaultExpression(type)] };
  if (f.kind === "compound")
    return { logic: f.logic, exprs: f.exprs.length ? f.exprs : [defaultExpression(type)] };
  return { logic: "AND" as const, exprs: [f] };
}

// ─── COMPONENTES DE FILTRO ───────────────────────────────────────────────────
