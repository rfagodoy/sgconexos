// Tradutor do modelo de filtros do DataTable (FilterValue) para T-SQL (SQL Server).
// Espelha `evalExpression`/`matchFilter` de data-table.tsx, operador a operador.
// Todo operando do usuário vai por bind param (@pN, acumulados num ParamBag); a
// expressão da coluna (`colSql`) é construída pelo chamador a partir de
// constantes (columns-sql.ts) — nunca contém entrada do usuário.
import type { ColType } from "./columns-sql";

export type TextOp =
  | "contains"
  | "notContains"
  | "equals"
  | "notEquals"
  | "starts"
  | "notStarts"
  | "ends"
  | "notEnds"
  | "empty";
export type NumberOp = "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "between" | "empty";
export type DateOp =
  | "eq"
  | "neq"
  | "before"
  | "beforeEq"
  | "after"
  | "afterEq"
  | "between"
  | "empty";

export type FilterExpression =
  | { kind: "text"; op: TextOp; value: string }
  | { kind: "number"; op: NumberOp; a: string; b: string }
  | { kind: "date"; op: DateOp; a: string; b: string }
  | { kind: "enum"; selected: string[] };

export type FilterValue =
  | FilterExpression
  | { kind: "compound"; logic: "AND" | "OR"; exprs: FilterExpression[] };

/**
 * Acumulador de parâmetros posicionais. `add(v)` registra o valor e devolve o
 * placeholder (@p0, @p1, …) para inserir no texto SQL. O array `params` é
 * passado ao driver na ordem.
 */
export class ParamBag {
  readonly params: unknown[] = [];
  add(value: unknown): string {
    this.params.push(value);
    return `@p${this.params.length - 1}`;
  }
}

// Escapa curingas do LIKE do T-SQL. Diferença em relação ao Postgres: o SQL
// Server também trata `[` como metacaractere de classe — por isso ele é
// escapado aqui (com ESCAPE '\' nas cláusulas LIKE, abaixo).
export function escapeLike(s: string): string {
  return s.replace(/([\\%_[])/g, "\\$1");
}

/** Texto cru → minúsculo, sem nulos (para comparações de igualdade/LIKE). */
function lowerCoalesce(colSql: string): string {
  return `lower(coalesce(${colSql}, ''))`;
}

function textCondition(
  colSql: string,
  op: TextOp,
  value: string,
  bag: ParamBag,
): string | undefined {
  const q = value.trim().toLowerCase();
  const lc = lowerCoalesce(colSql);
  const like = (pat: string) => `${lc} like ${bag.add(pat)} escape '\\'`;
  const notLike = (pat: string) => `${lc} not like ${bag.add(pat)} escape '\\'`;
  switch (op) {
    case "contains":
      return q ? like(`%${escapeLike(q)}%`) : undefined;
    case "notContains":
      return q ? notLike(`%${escapeLike(q)}%`) : undefined;
    case "equals":
      return `${lc} = ${bag.add(q)}`;
    case "notEquals":
      return `${lc} <> ${bag.add(q)}`;
    case "starts":
      return like(`${escapeLike(q)}%`);
    case "notStarts":
      return notLike(`${escapeLike(q)}%`);
    case "ends":
      return like(`%${escapeLike(q)}`);
    case "notEnds":
      return notLike(`%${escapeLike(q)}`);
    case "empty":
      return `(${colSql} is null or ${colSql} = '')`;
  }
}

function numberCondition(
  numSql: string,
  op: NumberOp,
  a: string,
  b: string,
  bag: ParamBag,
): string | undefined {
  if (op === "empty") return `${numSql} is null`;
  const na = Number(a);
  if (!Number.isFinite(na)) return undefined;
  const notNull = `${numSql} is not null`;
  switch (op) {
    case "eq":
      return `(${notNull} and ${numSql} = ${bag.add(na)})`;
    case "neq":
      return `(${notNull} and ${numSql} <> ${bag.add(na)})`;
    case "gt":
      return `(${notNull} and ${numSql} > ${bag.add(na)})`;
    case "gte":
      return `(${notNull} and ${numSql} >= ${bag.add(na)})`;
    case "lt":
      return `(${notNull} and ${numSql} < ${bag.add(na)})`;
    case "lte":
      return `(${notNull} and ${numSql} <= ${bag.add(na)})`;
    case "between": {
      const nb = Number(b);
      if (!Number.isFinite(nb)) return undefined;
      return `(${notNull} and ${numSql} >= ${bag.add(na)} and ${numSql} <= ${bag.add(nb)})`;
    }
  }
}

// Datas armazenadas como texto (YYYY-MM-DD / ISO) → comparação lexical nos 10
// primeiros caracteres (ordena cronologicamente, sem cast para datetime).
function dateCondition(
  colSql: string,
  op: DateOp,
  a: string,
  b: string,
  bag: ParamBag,
): string | undefined {
  const day = `left(${colSql}, 10)`;
  if (op === "empty") return `(${colSql} is null or ${colSql} = '')`;
  if (!a) return undefined;
  const notEmpty = `(${colSql} is not null and ${colSql} <> '')`;
  switch (op) {
    case "eq":
      return `(${notEmpty} and ${day} = ${bag.add(a)})`;
    case "neq":
      return `(${notEmpty} and ${day} <> ${bag.add(a)})`;
    case "before":
      return `(${notEmpty} and ${day} < ${bag.add(a)})`;
    case "beforeEq":
      return `(${notEmpty} and ${day} <= ${bag.add(a)})`;
    case "after":
      return `(${notEmpty} and ${day} > ${bag.add(a)})`;
    case "afterEq":
      return `(${notEmpty} and ${day} >= ${bag.add(a)})`;
    case "between":
      return b
        ? `(${notEmpty} and ${day} >= ${bag.add(a)} and ${day} <= ${bag.add(b)})`
        : undefined;
  }
}

function enumCondition(colSql: string, selected: string[], bag: ParamBag): string | undefined {
  if (!selected.length) return undefined;
  const list = selected.map((v) => bag.add(v)).join(", ");
  return `coalesce(${colSql}, '') in (${list})`;
}

function exprCondition(
  colSql: string,
  type: ColType,
  expr: FilterExpression,
  bag: ParamBag,
): string | undefined {
  if (expr.kind === "text") return textCondition(colSql, expr.op, expr.value, bag);
  if (expr.kind === "number") return numberCondition(colSql, expr.op, expr.a, expr.b, bag);
  if (expr.kind === "date") return dateCondition(colSql, expr.op, expr.a, expr.b, bag);
  if (expr.kind === "enum") return enumCondition(colSql, expr.selected, bag);
  return undefined;
}

/**
 * Traduz um FilterValue (simples ou composto) numa condição T-SQL para a coluna,
 * acumulando os operandos em `bag`. `colSql` já deve estar no formato adequado ao
 * tipo: texto/enum/data como texto; number/money/percent como expressão numérica.
 * Devolve o texto da condição (string) ou undefined quando não há condição.
 */
export function buildColumnFilter(
  colSql: string,
  type: ColType,
  filter: FilterValue,
  bag: ParamBag,
): string | undefined {
  if (filter.kind === "compound") {
    const parts = filter.exprs
      .map((e) => exprCondition(colSql, type, e, bag))
      .filter((x): x is string => !!x);
    if (!parts.length) return undefined;
    const joined = parts.join(filter.logic === "OR" ? " or " : " and ");
    return `(${joined})`;
  }
  return exprCondition(colSql, type, filter, bag);
}
