/**
 * Motor das listas de cadastro paginadas no servidor (1.1.13). Ver `pagina.ts`.
 *
 * Cada lista (Pessoas, Produtos, Contratos) descreve as SUAS colunas como
 * expressões SQL e chama `consultarPagina`. A tradução dos filtros é a mesma da
 * grade de Conexos (`buildColumnFilter`), de propósito: o painel de filtro da
 * DataTable é um só, e o que ele promete tem de valer igual em qualquer tela.
 *
 * Segurança: as expressões das colunas são constantes do código. Do cliente só
 * chegam IDS de coluna (procurados no mapa — id desconhecido é ignorado) e
 * operandos, que vão todos por parâmetro (@pN).
 */
import { query, queryOne } from "@/db/client";
import {
  buildColumnFilter,
  escapeLike,
  ParamBag,
  type FilterValue,
} from "@/lib/conexos/filter-sql";
import type { ColType } from "@/lib/conexos/columns-sql";
import type { z } from "zod";
import type { agregadoSchema, consultaPaginaSchema, PaginaCadastro } from "./pagina";

type Agregado = z.infer<typeof agregadoSchema>;
type Consulta = z.output<typeof consultaPaginaSchema>;

export interface ColunaCadastro {
  /** Expressão SQL sobre o FROM da lista. Texto/lista/data como texto; número como número. */
  sql: string;
  tipo: ColType;
}

export interface DefinicaoLista {
  /** FROM (sem a palavra), com o alias que as expressões usam. */
  from: string;
  colunas: Record<string, ColunaCadastro>;
  /**
   * Expressões de TEXTO que a busca global percorre. A busca da tela antiga
   * olhava todas as colunas visíveis; aqui a lista é explícita para nenhuma
   * expressão cara (subconsulta) entrar sem querer.
   */
  busca: string[];
  /**
   * Condições de busca que não cabem como "expressão LIKE termo" — recebem o
   * placeholder do termo (já em minúsculas, com %) e devolvem a condição. É
   * por aqui que entra um EXISTS sobre tabela filha.
   */
  buscaCondicoes?: ((param: string) => string)[];
  /** Ordem quando a pessoa não escolheu nenhuma — a mesma da lista antiga. */
  ordemPadrao: string;
  /** Desempate que torna a paginação estável (a chave primária). */
  desempate: string;
}

/**
 * Data AAAA-MM-DD como a tela a mostra (DD/MM/AAAA): quem busca "05/2024"
 * acha a linha, como achava quando a busca rodava sobre o texto formatado.
 */
export const dataComoTela = (e: string) =>
  `substring(${e}, 9, 2) + '/' + substring(${e}, 6, 2) + '/' + left(${e}, 4)`;

/** CASE de um código para o RÓTULO que a tela mostra (o filtro de lista compara rótulos). */
export function rotuloDeCodigo(e: string, rotulos: Record<string, string>): string {
  const q = (s: string) => `N'${s.replace(/'/g, "''")}'`;
  const ramos = Object.entries(rotulos)
    .map(([cod, rot]) => `when ${q(cod)} then ${q(rot)}`)
    .join(" ");
  return `(case ${e} ${ramos} else ${e} end)`;
}

/**
 * A coluna pelo id que veio da tela — só as PRÓPRIAS do mapa. Um id como
 * "constructor" acharia a propriedade herdada do objeto e a consulta montaria
 * `undefined` no lugar da expressão.
 */
function colunaDe(def: DefinicaoLista, id: string): ColunaCadastro | undefined {
  return Object.hasOwn(def.colunas, id) ? def.colunas[id] : undefined;
}

const EH_TEXTO = (t: ColType) => t === "text" || t === "enum";
const EH_NUMERO = (t: ColType) => t === "number" || t === "money" || t === "percent";

/** Mesma regra de `agregadoCabe` da grade de Conexos (e de `AGREGADOS` na tela). */
function agregadoCabe(ag: Agregado, tipo: ColType): boolean {
  if (ag === "preenchidos" || ag === "vazios") return true;
  if (ag === "soma") return tipo === "money" || tipo === "number";
  if (ag === "media") return EH_NUMERO(tipo);
  return EH_NUMERO(tipo) || tipo === "date";
}

/**
 * O agregado sobre `e`, que é a coluna JÁ CALCULADA de uma tabela derivada
 * (ver `consultarPagina`), não a expressão da coluna: o SQL Server recusa
 * agregar sobre subconsulta ("Cannot perform an aggregate function on an
 * expression containing an aggregate or a subquery") — e "Envolvidos", de
 * Contratos, é uma.
 */
function sqlDoAgregado(ag: Agregado, c: ColunaCadastro, e: string): string {
  // Texto em branco e NULL se desenham iguais ("—"): os dois contam como vazio.
  const temValor =
    EH_TEXTO(c.tipo) || c.tipo === "date"
      ? `${e} is not null and ltrim(rtrim(${e})) <> ''`
      : `${e} is not null`;
  switch (ag) {
    case "soma":
      return `coalesce(sum(cast(${e} as float)), 0)`;
    case "media":
      return `avg(cast(${e} as float))`;
    case "min":
      return c.tipo === "date" ? `min(nullif(left(${e}, 10), ''))` : `min(cast(${e} as float))`;
    case "max":
      return c.tipo === "date" ? `max(nullif(left(${e}, 10), ''))` : `max(cast(${e} as float))`;
    case "preenchidos":
      return `sum(case when ${temValor} then 1 else 0 end)`;
    case "vazios":
      return `sum(case when ${temValor} then 0 else 1 end)`;
  }
}

/**
 * Executa a página: as linhas (com `select`, a lista de colunas que a tela
 * precisa), a contagem do conjunto filtrado e os totalizadores pedidos.
 *
 * As três consultas compartilham o MESMO WHERE e os mesmos parâmetros; a
 * contagem e os totais rodam em paralelo com a página.
 */
export async function consultarPagina<R>(
  def: DefinicaoLista,
  select: string,
  q: Consulta,
): Promise<PaginaCadastro<R>> {
  const bag = new ParamBag();
  const conds: string[] = [];

  const termo = q.search.trim().toLowerCase();
  if (termo) {
    const p = bag.add(`%${escapeLike(termo)}%`);
    const ou = [
      ...def.busca.map((e) => `lower(coalesce(${e}, '')) like ${p} escape '\\'`),
      ...(def.buscaCondicoes ?? []).map((f) => f(p)),
    ];
    if (ou.length) conds.push(`(${ou.join(" or ")})`);
  }
  for (const [colId, fv] of Object.entries(q.filters)) {
    const col = colunaDe(def, colId);
    if (!fv || !col) continue;
    const cond = buildColumnFilter(col.sql, col.tipo, fv as FilterValue, bag);
    if (cond) conds.push(cond);
  }
  const where = conds.length ? ` where ${conds.join(" and ")}` : "";
  const whereParams = bag.params.slice();

  // ORDER BY com "vazios por último", como a ordenação da tela antiga (e a de
  // Conexos). T-SQL não tem NULLS LAST.
  const col = q.sort ? colunaDe(def, q.sort.id) : undefined;
  const ordem = col
    ? `case when (${col.sql}) is null then 1 else 0 end, ${col.sql} ${q.sort!.dir === "desc" ? "desc" : "asc"}, ${def.desempate}`
    : `${def.ordemPadrao}, ${def.desempate}`;

  const pOffset = `@p${whereParams.length}`;
  const pFetch = `@p${whereParams.length + 1}`;

  const pedidos = Object.entries(q.totalizadores).filter(([id, ag]) => {
    const c = colunaDe(def, id);
    return c && agregadoCabe(ag, c.tipo);
  });

  const [rows, contagem, totaisRow] = await Promise.all([
    query<R>(
      `select ${select} from ${def.from}${where} order by ${ordem} ` +
        `offset ${pOffset} rows fetch next ${pFetch} rows only`,
      [...whereParams, q.page * q.pageSize, q.pageSize],
    ),
    queryOne<{ n: number }>(`select count(*) as n from ${def.from}${where}`, whereParams),
    pedidos.length
      ? queryOne<Record<string, unknown>>(
          `select ${pedidos
            .map(([id, ag], i) => `${sqlDoAgregado(ag, def.colunas[id], `v${i}`)} as t${i}`)
            .join(", ")} from (select ${pedidos
            .map(([id], i) => `${def.colunas[id].sql} as v${i}`)
            .join(", ")} from ${def.from}${where}) t`,
          whereParams,
        )
      : Promise.resolve(null),
  ]);

  const totals: Record<string, number | string> = {};
  pedidos.forEach(([id, ag], i) => {
    const v = totaisRow?.[`t${i}`];
    const dataMinMax = def.colunas[id].tipo === "date" && (ag === "min" || ag === "max");
    // Mín/máx de data segue em texto (AAAA-MM-DD); sem valor, a tela mostra "—".
    if (dataMinMax) totals[id] = v == null ? "" : String(v);
    else if (v != null) totals[id] = Number(v);
    else if (ag === "soma" || ag === "preenchidos" || ag === "vazios") totals[id] = 0;
  });

  return { rows, total: Number(contagem?.n ?? 0), totals };
}

/**
 * Lista de valores para um `IN (...)` sem esbarrar no teto de 2.100
 * parâmetros: um parâmetro só, aberto por OPENJSON. Usada para buscar os
 * "irmãos" (cadastros de mesmo nome) dos registros da página.
 */
export function listaJson(bag: ParamBag, valores: string[]): string {
  return `(select value from openjson(${bag.add(JSON.stringify(valores))}))`;
}
