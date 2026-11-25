/**
 * Listas de cadastro paginadas no SERVIDOR (1.1.13).
 *
 * Até a 1.1.12 as telas de Pessoas, Produtos e Contratos baixavam a tabela
 * inteira e filtravam/ordenavam/paginavam no navegador. Depois de uma
 * importação grande (80 mil conexos) isso virou dezenas de MB por tela — e uma
 * resposta JSON grande segura o event loop do Node, então TODA tela esperava.
 *
 * Agora a tabela roda no "modo servidor" da DataTable, como a grade de Conexos:
 * a tela manda página, busca, ordenação, filtros e totalizadores; o servidor
 * devolve só a página e o total. Este arquivo é o contrato entre os dois lados
 * e não importa nada de servidor — a tela o usa para tipar a consulta.
 */
import { z } from "zod";

const filtroExprSchema = z.union([
  z.object({ kind: z.literal("text"), op: z.string(), value: z.string() }),
  z.object({ kind: z.literal("number"), op: z.string(), a: z.string(), b: z.string() }),
  z.object({ kind: z.literal("date"), op: z.string(), a: z.string(), b: z.string() }),
  z.object({ kind: z.literal("enum"), selected: z.array(z.string()) }),
  z.object({
    kind: z.literal("valores"),
    valores: z.array(z.string()).max(20_000),
    vazias: z.boolean(),
    exceto: z.boolean().optional(),
  }),
]);

const filtroSchema = z.union([
  filtroExprSchema,
  z.object({
    kind: z.literal("compound"),
    logic: z.enum(["AND", "OR"]),
    exprs: z.array(filtroExprSchema),
  }),
]);

/** Os mesmos seis agregados da DataTable (`AGREGADOS`). */
export const agregadoSchema = z.enum(["soma", "media", "min", "max", "preenchidos", "vazios"]);

/**
 * Teto de linhas numa página. "Todos" na tela vira este número: é escolha
 * explícita de quem usa, e as linhas da lista são enxutas (sem os filhos), mas
 * um teto impede que um pedido sem limite vire uma resposta sem fim.
 */
export const LIMITE_PAGINA = 1_000_000;

export const consultaPaginaSchema = z.object({
  page: z.number().int().min(0),
  pageSize: z
    .number()
    .int()
    .min(1)
    .transform((tamanho) => Math.min(tamanho, LIMITE_PAGINA)),
  search: z.string().max(500).default(""),
  sort: z
    .object({ id: z.string(), dir: z.enum(["asc", "desc"]) })
    .nullable()
    .default(null),
  filters: z.record(z.string(), filtroSchema.optional()).default({}),
  /** colId → agregado do rodapé. Ver `onTotalizadasChange` da DataTable. */
  totalizadores: z.record(z.string(), agregadoSchema).default({}),
});

export type ConsultaPagina = z.input<typeof consultaPaginaSchema>;

/** Linhas por pedido na exportação: um JSON só com a base inteira pesaria demais. */
export const LOTE_EXPORTACAO = 5000;

/**
 * Todas as linhas de uma consulta, em blocos (exportação, 1.4.13): a mesma busca,
 * os mesmos filtros e a mesma ordem da tela, sem a paginação dela e sem os
 * totalizadores, que ninguém leria aqui.
 */
export async function buscarTodasAsLinhas<T>(
  buscar: (consulta: ConsultaPagina) => Promise<{ rows: T[] }>,
  consulta: ConsultaPagina,
  tamanhoDoLote = LOTE_EXPORTACAO,
): Promise<T[]> {
  const todas: T[] = [];
  for (let page = 0; ; page++) {
    const { rows } = await buscar({
      ...consulta,
      page,
      pageSize: tamanhoDoLote,
      totalizadores: {},
    });
    // Laço, não spread: `push(...muitas)` pode estourar a pilha.
    for (const linha of rows) todas.push(linha);
    if (rows.length < tamanhoDoLote) return todas;
  }
}

/** Resposta de uma lista paginada: a página, o total filtrado e o rodapé. */
export interface PaginaCadastro<T> {
  rows: T[];
  total: number;
  totals: Record<string, number | string>;
}
