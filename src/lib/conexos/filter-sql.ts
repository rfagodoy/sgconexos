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
  | { kind: "enum"; selected: string[] }
  /** Lista de valores marcados (1.1.7) — ver `valoresCondition`. */
  | { kind: "valores"; valores: string[]; vazias: boolean };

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

/**
 * CHAVE de uma coluna para a lista de valores do filtro (1.1.7): o que a lista
 * mostra e o que o filtro compara têm de ser A MESMA expressão, senão marcar
 * um valor da lista não casaria com a linha de onde ele veio.
 *
 *  - texto e lista: o próprio texto, com o vazio virando NULL — '' e NULL se
 *    desenham igual ("—") e a lista os junta em "(Vazias)";
 *  - número: DECIMAL(38,10), para um FLOAT de coluna de usuário e um DECIMAL
 *    nativo compararem pelo valor, não pelo texto;
 *  - data: os 10 primeiros caracteres (AAAA-MM-DD), como `dateCondition`.
 */
export function chaveDeValor(colSql: string, type: ColType): string {
  if (type === "number" || type === "money" || type === "percent")
    return `cast(${colSql} as decimal(38,10))`;
  if (type === "date") return `nullif(left(${colSql}, 10), '')`;
  return `nullif(${colSql}, '')`;
}

/**
 * Valores marcados na lista. A lista vai num parâmetro só, como JSON, e é
 * aberta por OPENJSON: um parâmetro por valor esbarraria no teto de 2.100
 * parâmetros do SQL Server quando alguém marcasse "Selecionar tudo" numa coluna
 * com milhares de valores.
 */
function valoresCondition(
  colSql: string,
  type: ColType,
  valores: string[],
  vazias: boolean,
  bag: ParamBag,
): string | undefined {
  const k = chaveDeValor(colSql, type);
  const partes: string[] = [];
  if (valores.length) {
    const lista = bag.add(JSON.stringify(valores));
    const numerica = type === "number" || type === "money" || type === "percent";
    partes.push(
      numerica
        ? `${k} in (select try_cast(value as decimal(38,10)) from openjson(${lista}))`
        : `${k} in (select value from openjson(${lista}))`,
    );
  }
  if (vazias) partes.push(`${k} is null`);
  // Nada marcado = nenhuma linha. É o que o Excel faz ao desmarcar tudo, e a
  // tela não deixa aplicar assim — mas, se chegar, a resposta certa é vazio.
  if (!partes.length) return "1 = 0";
  return partes.length === 1 ? partes[0] : `(${partes.join(" or ")})`;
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
  if (expr.kind === "valores")
    return valoresCondition(colSql, type, expr.valores, expr.vazias, bag);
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
