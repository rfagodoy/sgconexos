/**
 * Formato de transporte de uma página da grade de Conexos.
 *
 * A grade manda até 107 colunas. Como ARRAY DE OBJETOS, cada linha repete os
 * ~120 NOMES de campo — para 200 mil linhas isso são centenas de MB só de nomes
 * de chave. Aqui a linha vai como ARRAY DE VALORES e os nomes vão UMA vez, em
 * `cols`.
 *
 * ⚠️ O ganho principal NÃO é tráfego: com a compressão gzip ligada (ver
 * `src/server.ts`), o payload já cai de 668 MB para 28 MB, e o array só leva a
 * 20 MB. O que o array resolve é o lado do NAVEGADOR: `JSON.parse` deixa de
 * alocar 200 mil objetos de ~120 propriedades cada — que é onde a aba
 * engasgava — e passa a alocar arrays densos.
 *
 * A ORDEM é o contrato entre os dois lados e vive só aqui: `codificarLinha` no
 * servidor e `decodificarLinha` no cliente leem a mesma constante.
 */
import type { Conexo, OrigemConexo } from "./types";
import type { ConexoRow } from "./derive";
import { CONEXO_COLUMNS } from "./columns-sql";

/**
 * Campos do conexo que a grade sempre carrega, fora das colunas visíveis:
 * alimentam o `_raw` usado por edição, estorno, rateio e duplicação.
 * Chave = alias no SELECT; valor = coluna física.
 */
export const LEAN_RAW: Record<string, string> = {
  _produtoId: "produto_id",
  _contratoId: "contrato_id",
  _pessoaId: "pessoa_id",
  _funcaoId: "funcao_id",
  _elencoItemId: "elenco_item_id",
  _licenciamentoId: "licenciamento_id",
  _reexibicaoId: "reexibicao_id",
  _origem: "origem",
  _customFields: "custom_fields",
};

const LEAN_RAW_IDS = Object.keys(LEAN_RAW);

/** Posição de cada campo dentro do array de uma linha. */
export function ordemDaLinha(colIds: readonly string[]): string[] {
  return [...LEAN_RAW_IDS, ...colIds, "_bloqueado"];
}

/**
 * Valor de uma célula no transporte. Tipado de propósito (e não `unknown`): o
 * TanStack valida em tempo de compilação se o retorno de uma server function é
 * serializável, e `unknown` não passa nessa checagem.
 */
export type ValorCelula = string | number | boolean | null;

/** Uma página da grade, no formato de transporte. */
export interface PaginaConexos {
  /** Ids das colunas, na ordem em que aparecem em cada linha. */
  cols: string[];
  /** Uma linha = um array de valores, na ordem de `ordemDaLinha(cols)`. */
  rows: ValorCelula[][];
  total: number;
  totals: Record<string, number>;
}

/** Linha do driver (objeto por alias) → array na ordem do contrato. */
export function codificarLinha(
  row: Record<string, unknown>,
  ordem: readonly string[],
): ValorCelula[] {
  const out = new Array<ValorCelula>(ordem.length);
  for (let i = 0; i < ordem.length; i++) out[i] = (row[ordem[i]] ?? null) as ValorCelula;
  return out;
}

const ORIGEM_LABEL = (o: OrigemConexo) =>
  o === "VENDA" ? "Venda" : o === "REEXIBICAO" ? "Reexibição" : "Importação";

function parseCustomFields(v: unknown): Record<string, string | number | boolean | null> {
  if (v == null || v === "") return {};
  if (typeof v === "object") return v as Record<string, string | number | boolean | null>;
  try {
    return JSON.parse(v as string) as Record<string, string | number | boolean | null>;
  } catch {
    return {};
  }
}

/**
 * Array de valores → a linha que a grade consome. Espelha `ordemDaLinha`; rodava
 * no servidor (`mapPageRow`) e veio para cá para o objeto ser montado UMA vez,
 * no lado que realmente o usa.
 */
export function decodificarLinha(
  valores: readonly ValorCelula[],
  colIds: readonly string[],
): ConexoRow {
  let i = 0;
  const bruto: Record<string, unknown> = {};
  for (const id of LEAN_RAW_IDS) bruto[id] = valores[i++];
  const base = i;
  const bloqueado = valores[base + colIds.length];

  const origem = bruto._origem as OrigemConexo;
  const raw = {
    id: valores[base + colIds.indexOf("id")] as string,
    produtoId: (bruto._produtoId as string | null) ?? "",
    contratoId: (bruto._contratoId as string | null) ?? "",
    elencoItemId: (bruto._elencoItemId as string | null) ?? "",
    pessoaId: (bruto._pessoaId as string | null) ?? "",
    funcaoId: (bruto._funcaoId as string | null) ?? "",
    papel: "",
    origem,
    licenciamentoId: (bruto._licenciamentoId as string | null) ?? undefined,
    reexibicaoId: (bruto._reexibicaoId as string | null) ?? undefined,
    criadoEm: "",
    customFields: parseCustomFields(bruto._customFields),
  } as unknown as Conexo;

  const out: Record<string, unknown> = {
    origem,
    origemLabel: ORIGEM_LABEL(origem),
    origemUnificada: "",
    bloqueado: bloqueado === true || bloqueado === 1,
    _raw: raw,
  };
  for (let c = 0; c < colIds.length; c++) {
    const colId = colIds[c];
    const meta = CONEXO_COLUMNS[colId];
    const v = valores[base + c];
    const numericoOuData =
      meta?.type === "number" ||
      meta?.type === "money" ||
      meta?.type === "percent" ||
      meta?.type === "date";
    out[colId] = v ?? (numericoOuData ? null : "");
  }
  // `papel` é coluna visível E campo do `_raw` (a edição inline lê de lá).
  if (colIds.includes("papel"))
    (raw as unknown as { papel: string }).papel = String(out.papel ?? "");
  return out as unknown as ConexoRow;
}
