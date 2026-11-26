// Tradutor do modelo de filtros do DataTable (FilterValue) para T-SQL (SQL Server).
// Espelha `evalExpression`/`matchFilter` de data-table.tsx, operador a operador.
// Todo operando do usuário vai por bind param (@pN, acumulados num ParamBag); a
// expressão da coluna (`colSql`) é construída pelo chamador a partir de
// constantes (columns-sql.ts) — nunca contém entrada do usuário.
import { casasDigitadas, operandoDecimal } from "@/lib/filtro-casas";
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
  /**
   * Lista de valores marcados (1.1.7) — ver `valoresCondition`. Com `exceto`
   * (1.4.7), `valores`/`vazias` são os DESMARCADOS.
   */
  | { kind: "valores"; valores: string[]; vazias: boolean; exceto?: boolean };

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
export function escapeLike(texto: string): string {
  return texto.replace(/([\\%_[])/g, "\\$1");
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
  const busca = value.trim().toLowerCase();
  const lc = lowerCoalesce(colSql);
  const like = (pat: string) => `${lc} like ${bag.add(pat)} escape '\\'`;
  const notLike = (pat: string) => `${lc} not like ${bag.add(pat)} escape '\\'`;
  switch (op) {
    case "contains":
      return busca ? like(`%${escapeLike(busca)}%`) : undefined;
    case "notContains":
      return busca ? notLike(`%${escapeLike(busca)}%`) : undefined;
    case "equals":
      return `${lc} = ${bag.add(busca)}`;
    case "notEquals":
      return `${lc} <> ${bag.add(busca)}`;
    case "starts":
      return like(`${escapeLike(busca)}%`);
    case "notStarts":
      return notLike(`${escapeLike(busca)}%`);
    case "ends":
      return like(`%${escapeLike(busca)}`);
    case "notEnds":
      return notLike(`%${escapeLike(busca)}`);
    case "empty":
      return `(${colSql} is null or ${colSql} = '')`;
  }
}

/**
 * Condição numérica pelas casas DIGITADAS: o valor gravado é cortado (ROUND com
 * o terceiro argumento 1 trunca, não arredonda) na quantidade de casas de cada
 * operando antes de comparar. Ver `@/lib/filtro-casas`, que tem a mesma regra
 * para o filtro em memória da tela.
 *
 * O operando vai como TEXTO e vira DECIMAL no banco: "2315.40" como `number`
 * já chegaria sem o zero, e como FLOAT a comparação de igualdade com um DECIMAL
 * cortado dependeria do binário. `casas` é um inteiro calculado aqui (0 a 10),
 * nunca o texto do usuário.
 */
function numberCondition(
  numSql: string,
  op: NumberOp,
  operandoA: string,
  operandoB: string,
  bag: ParamBag,
): string | undefined {
  if (op === "empty") return `${numSql} is null`;
  const da = operandoDecimal(operandoA);
  if (da === null) return undefined;
  const cortado = (texto: string) =>
    `round(cast(${numSql} as decimal(38,10)), ${casasDigitadas(texto)}, 1)`;
  const valor = (decimal: string) => `cast(${bag.add(decimal)} as decimal(38,10))`;
  const notNull = `${numSql} is not null`;
  const ca = cortado(operandoA);
  switch (op) {
    case "eq":
      return `(${notNull} and ${ca} = ${valor(da)})`;
    case "neq":
      return `(${notNull} and ${ca} <> ${valor(da)})`;
    case "gt":
      return `(${notNull} and ${ca} > ${valor(da)})`;
    case "gte":
      return `(${notNull} and ${ca} >= ${valor(da)})`;
    case "lt":
      return `(${notNull} and ${ca} < ${valor(da)})`;
    case "lte":
      return `(${notNull} and ${ca} <= ${valor(da)})`;
    case "between": {
      const db = operandoDecimal(operandoB);
      if (db === null) return undefined;
      // Cada limite corta pelas SUAS casas: "entre 100 e 2315,04".
      return `(${notNull} and ${ca} >= ${valor(da)} and ${cortado(operandoB)} <= ${valor(db)})`;
    }
  }
}

// Datas armazenadas como texto (YYYY-MM-DD / ISO) → comparação lexical nos 10
// primeiros caracteres (ordena cronologicamente, sem cast para datetime).
function dateCondition(
  colSql: string,
  op: DateOp,
  operandoA: string,
  operandoB: string,
  bag: ParamBag,
): string | undefined {
  const day = `left(${colSql}, 10)`;
  if (op === "empty") return `(${colSql} is null or ${colSql} = '')`;
  if (!operandoA) return undefined;
  const notEmpty = `(${colSql} is not null and ${colSql} <> '')`;
  switch (op) {
    case "eq":
      return `(${notEmpty} and ${day} = ${bag.add(operandoA)})`;
    case "neq":
      return `(${notEmpty} and ${day} <> ${bag.add(operandoA)})`;
    case "before":
      return `(${notEmpty} and ${day} < ${bag.add(operandoA)})`;
    case "beforeEq":
      return `(${notEmpty} and ${day} <= ${bag.add(operandoA)})`;
    case "after":
      return `(${notEmpty} and ${day} > ${bag.add(operandoA)})`;
    case "afterEq":
      return `(${notEmpty} and ${day} >= ${bag.add(operandoA)})`;
    case "between":
      return operandoB
        ? `(${notEmpty} and ${day} >= ${bag.add(operandoA)} and ${day} <= ${bag.add(operandoB)})`
        : undefined;
  }
}

function enumCondition(colSql: string, selected: string[], bag: ParamBag): string | undefined {
  if (!selected.length) return undefined;
  const list = selected.map((valor) => bag.add(valor)).join(", ");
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
  exceto = false,
): string | undefined {
  const chave = chaveDeValor(colSql, type);
  const numerica = type === "number" || type === "money" || type === "percent";
  const dentroDaLista = (lista: string) =>
    numerica
      ? `${chave} in (select try_cast(value as decimal(38,10)) from openjson(${lista}))`
      : `${chave} in (select value from openjson(${lista}))`;
  if (exceto) {
    // "Tudo, exceto os desmarcados" (1.4.7): é como fica o filtro quando a
    // lista do painel não trouxe todos os valores — os que a pessoa nem viu
    // continuam valendo. O NULL fica de fora do NOT IN (daria UNKNOWN) e é
    // decidido só por `vazias`.
    const naoVazio = valores.length
      ? `(${chave} is not null and not ${dentroDaLista(bag.add(JSON.stringify(valores)))})`
      : `${chave} is not null`;
    return vazias ? naoVazio : `(${chave} is null or ${naoVazio})`;
  }
  const partes: string[] = [];
  if (valores.length) partes.push(dentroDaLista(bag.add(JSON.stringify(valores))));
  if (vazias) partes.push(`${chave} is null`);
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
    return valoresCondition(colSql, type, expr.valores, expr.vazias, bag, expr.exceto);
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
      .map((expressao) => exprCondition(colSql, type, expressao, bag))
      .filter((condicao): condicao is string => !!condicao);
    if (!parts.length) return undefined;
    const joined = parts.join(filter.logic === "OR" ? " or " : " and ");
    return `(${joined})`;
  }
  return exprCondition(colSql, type, filter, bag);
}
