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

export function evalExpression(
  type: ColumnType,
  value: unknown,
  expressao: FilterExpression,
): boolean {
  if (expressao.kind === "text") {
    const texto = (value == null ? "" : String(value)).toLowerCase();
    const procurado = expressao.value.toLowerCase();
    switch (expressao.op) {
      case "contains":
        return !procurado || texto.includes(procurado);
      case "notContains":
        return !procurado || !texto.includes(procurado);
      case "equals":
        return texto === procurado;
      case "notEquals":
        return texto !== procurado;
      case "starts":
        return texto.startsWith(procurado);
      case "notStarts":
        return !texto.startsWith(procurado);
      case "ends":
        return texto.endsWith(procurado);
      case "notEnds":
        return !texto.endsWith(procurado);
      case "empty":
        return !texto;
    }
  }
  if (expressao.kind === "number") {
    if (expressao.op === "empty") return value == null || value === "";
    // Corta o valor nas casas DIGITADAS de cada operando antes de comparar — a
    // mesma regra de `numberCondition` no servidor (ver `@/lib/filtro-casas`).
    const decimal =
      typeof value === "number"
        ? decimalDeNumero(value)
        : String(value ?? "").includes(",")
          ? decimalDeTextoBR(String(value))
          : decimalDoBanco(value);
    const da = operandoDecimal(expressao.a);
    if (decimal === null || da === null) return false;
    const numero = Number(cortarDecimal(decimal, casasDigitadas(expressao.a)));
    const operandoA = Number(da);
    switch (expressao.op) {
      case "eq":
        return numero === operandoA;
      case "neq":
        return numero !== operandoA;
      case "gt":
        return numero > operandoA;
      case "gte":
        return numero >= operandoA;
      case "lt":
        return numero < operandoA;
      case "lte":
        return numero <= operandoA;
      case "between": {
        const db = operandoDecimal(expressao.b);
        if (db === null) return false;
        return (
          numero >= operandoA &&
          Number(cortarDecimal(decimal, casasDigitadas(expressao.b))) <= Number(db)
        );
      }
    }
  }
  if (expressao.kind === "date") {
    const texto = value == null ? "" : String(value);
    if (expressao.op === "empty") return !texto;
    if (!texto) return false;
    const instante = new Date(texto).getTime();
    const inicio = expressao.a ? new Date(expressao.a).getTime() : NaN;
    const fim = expressao.b ? new Date(expressao.b).getTime() : NaN;
    const day = texto.slice(0, 10);
    switch (expressao.op) {
      case "eq":
        return day === expressao.a;
      case "neq":
        return day !== expressao.a;
      case "before":
        return instante < inicio;
      case "beforeEq":
        return instante <= inicio;
      case "after":
        return instante > inicio;
      case "afterEq":
        return instante >= inicio;
      case "between":
        return instante >= inicio && instante <= fim;
    }
  }
  if (expressao.kind === "enum") {
    if (!expressao.selected.length) return true;
    return expressao.selected.includes(String(value ?? ""));
  }
  if (expressao.kind === "valores") {
    const chave = chaveDoValor(type, value);
    const naLista = chave === null ? expressao.vazias : expressao.valores.includes(chave);
    return expressao.exceto ? !naLista : naLista;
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
export function rotuloDaChave(type: ColumnType, chave: string | null): string {
  if (chave === null) return "(Vazias)";
  if (ehNumerica(type)) return valorCompleto(type, chave) || chave;
  if (type === "date") return fmtDate(chave);
  return chave;
}

/**
 * Resumo legível de um filtro, para a etiqueta acima da grade (1.1.7):
 * "Tipo de obra: Novela, Série", "Venda bruta > 1.000".
 */
export function resumoDoFiltro(
  col: { id?: string; type: ColumnType; header: string },
  filtro: FilterValue,
): string {
  const um = (expressao: FilterExpression): string => {
    switch (expressao.kind) {
      case "valores": {
        const nomes = [
          ...(expressao.vazias ? ["(Vazias)"] : []),
          ...expressao.valores.map((chave) => rotuloDaChave(col.type, chave)),
        ];
        const lista =
          nomes.length > 3
            ? `${nomes.slice(0, 3).join(", ")} +${nomes.length - 3}`
            : nomes.join(", ");
        if (expressao.exceto) return nomes.length ? `todos, exceto ${lista}` : "todos";
        if (!nomes.length) return "nenhum valor";
        return lista;
      }
      case "enum":
        return expressao.selected.length > 3
          ? `${expressao.selected.slice(0, 3).join(", ")} +${expressao.selected.length - 3}`
          : expressao.selected.join(", ") || "todos";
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
        return expressao.op === "empty" ? "vazio" : `${ops[expressao.op]} "${expressao.value}"`;
      }
      case "number":
      case "date": {
        const fmt = (operando: string) =>
          expressao.kind === "date"
            ? fmtDate(operando)
            : valorCompleto(col.type, operando, casasDoCampo(col.id)) || operando;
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
        if (expressao.op === "empty") return "vazio";
        if (expressao.op === "between") return `entre ${fmt(expressao.a)} e ${fmt(expressao.b)}`;
        return `${ops[expressao.op]} ${fmt(expressao.a)}`;
      }
    }
  };
  const texto =
    filtro.kind === "compound"
      ? filtro.exprs.map(um).join(filtro.logic === "OR" ? " ou " : " e ")
      : um(filtro);
  return `${col.header}: ${texto}`;
}

/** Quantas condições/valores o filtro tem — o número na marca do cabeçalho. */
export function tamanhoDoFiltro(filtro: FilterValue): number {
  if (filtro.kind === "compound") return filtro.exprs.length;
  if (filtro.kind === "valores") return filtro.valores.length + (filtro.vazias ? 1 : 0);
  if (filtro.kind === "enum") return filtro.selected.length;
  return 1;
}

export function matchFilter(
  type: ColumnType,
  value: unknown,
  filtro: FilterValue | undefined,
): boolean {
  if (!filtro) return true;
  if (filtro.kind === "compound") {
    if (!filtro.exprs.length) return true;
    return filtro.logic === "OR"
      ? filtro.exprs.some((expressao) => evalExpression(type, value, expressao))
      : filtro.exprs.every((expressao) => evalExpression(type, value, expressao));
  }
  return evalExpression(type, value, filtro);
}

export function defaultExpression(type: ColumnType): FilterExpression {
  if (type === "number" || type === "money" || type === "percent")
    return { kind: "number", op: "eq", a: "", b: "" };
  if (type === "date") return { kind: "date", op: "eq", a: "", b: "" };
  if (type === "enum") return { kind: "enum", selected: [] };
  return { kind: "text", op: "contains", value: "" };
}

export function toCompound(filtro: FilterValue | undefined, type: ColumnType) {
  if (!filtro) return { logic: "AND" as const, exprs: [defaultExpression(type)] };
  if (filtro.kind === "compound")
    return {
      logic: filtro.logic,
      exprs: filtro.exprs.length ? filtro.exprs : [defaultExpression(type)],
    };
  return { logic: "AND" as const, exprs: [filtro] };
}

// ─── COMPONENTES DE FILTRO ───────────────────────────────────────────────────
