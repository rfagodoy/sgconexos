// Tradutor do modelo de filtros do DataTable (FilterValue) para SQL (drizzle).
// Espelha `evalExpression`/`matchFilter` de data-table.tsx, operador a operador.
// Todo operando do usuário vai por bind param; a expressão da coluna (`colSql`)
// é construída pelo chamador a partir de constantes (columns-sql.ts).
import { and, or, sql, type SQL } from "drizzle-orm";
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

// Escapa curingas do LIKE (default ESCAPE '\' do Postgres).
export function escapeLike(s: string): string {
  return s.replace(/([\\%_])/g, "\\$1");
}

/** Texto cru → minúsculo, sem nulos (para comparações de igualdade/LIKE). */
function lowerCoalesce(colSql: SQL): SQL {
  return sql`lower(coalesce(${colSql}, ''))`;
}

function textCondition(colSql: SQL, op: TextOp, value: string): SQL | undefined {
  const q = value.trim().toLowerCase();
  const like = (pat: string) => sql`${lowerCoalesce(colSql)} like ${pat}`;
  switch (op) {
    case "contains":
      return q ? like(`%${escapeLike(q)}%`) : undefined;
    case "notContains":
      return q ? sql`${lowerCoalesce(colSql)} not like ${`%${escapeLike(q)}%`}` : undefined;
    case "equals":
      return sql`${lowerCoalesce(colSql)} = ${q}`;
    case "notEquals":
      return sql`${lowerCoalesce(colSql)} <> ${q}`;
    case "starts":
      return like(`${escapeLike(q)}%`);
    case "notStarts":
      return sql`${lowerCoalesce(colSql)} not like ${`${escapeLike(q)}%`}`;
    case "ends":
      return like(`%${escapeLike(q)}`);
    case "notEnds":
      return sql`${lowerCoalesce(colSql)} not like ${`%${escapeLike(q)}`}`;
    case "empty":
      return sql`(${colSql} is null or ${colSql} = '')`;
  }
}

function numberCondition(numSql: SQL, op: NumberOp, a: string, b: string): SQL | undefined {
  if (op === "empty") return sql`${numSql} is null`;
  const na = Number(a);
  if (!Number.isFinite(na)) return undefined;
  const notNull = sql`${numSql} is not null`;
  switch (op) {
    case "eq":
      return sql`(${notNull} and ${numSql} = ${na})`;
    case "neq":
      return sql`(${notNull} and ${numSql} <> ${na})`;
    case "gt":
      return sql`(${notNull} and ${numSql} > ${na})`;
    case "gte":
      return sql`(${notNull} and ${numSql} >= ${na})`;
    case "lt":
      return sql`(${notNull} and ${numSql} < ${na})`;
    case "lte":
      return sql`(${notNull} and ${numSql} <= ${na})`;
    case "between": {
      const nb = Number(b);
      if (!Number.isFinite(nb)) return undefined;
      return sql`(${notNull} and ${numSql} >= ${na} and ${numSql} <= ${nb})`;
    }
  }
}

// Datas armazenadas como texto (YYYY-MM-DD / ISO) → comparação lexical nos 10
// primeiros caracteres (ordena cronologicamente, sem cast para timestamptz).
function dateCondition(colSql: SQL, op: DateOp, a: string, b: string): SQL | undefined {
  const day = sql`left(${colSql}, 10)`;
  if (op === "empty") return sql`(${colSql} is null or ${colSql} = '')`;
  if (!a) return undefined;
  const notEmpty = sql`(${colSql} is not null and ${colSql} <> '')`;
  switch (op) {
    case "eq":
      return sql`(${notEmpty} and ${day} = ${a})`;
    case "neq":
      return sql`(${notEmpty} and ${day} <> ${a})`;
    case "before":
      return sql`(${notEmpty} and ${day} < ${a})`;
    case "beforeEq":
      return sql`(${notEmpty} and ${day} <= ${a})`;
    case "after":
      return sql`(${notEmpty} and ${day} > ${a})`;
    case "afterEq":
      return sql`(${notEmpty} and ${day} >= ${a})`;
    case "between":
      return b ? sql`(${notEmpty} and ${day} >= ${a} and ${day} <= ${b})` : undefined;
  }
}

function enumCondition(colSql: SQL, selected: string[]): SQL | undefined {
  if (!selected.length) return undefined;
  const list = sql.join(
    selected.map((v) => sql`${v}`),
    sql`, `,
  );
  return sql`coalesce(${colSql}, '') in (${list})`;
}

function exprCondition(colSql: SQL, type: ColType, expr: FilterExpression): SQL | undefined {
  if (expr.kind === "text") return textCondition(colSql, expr.op, expr.value);
  if (expr.kind === "number") return numberCondition(colSql, expr.op, expr.a, expr.b);
  if (expr.kind === "date") return dateCondition(colSql, expr.op, expr.a, expr.b);
  if (expr.kind === "enum") return enumCondition(colSql, expr.selected);
  return undefined;
}

/**
 * Traduz um FilterValue (simples ou composto) em uma condição SQL para a coluna.
 * `colSql` já deve estar no formato adequado ao tipo: texto/enum/data como texto;
 * number/money/percent como expressão numérica.
 */
export function buildColumnFilter(
  colSql: SQL,
  type: ColType,
  filter: FilterValue,
): SQL | undefined {
  if (filter.kind === "compound") {
    const parts = filter.exprs
      .map((e) => exprCondition(colSql, type, e))
      .filter((x): x is SQL => !!x);
    if (!parts.length) return undefined;
    return filter.logic === "OR" ? or(...parts) : and(...parts);
  }
  return exprCondition(colSql, type, filter);
}
