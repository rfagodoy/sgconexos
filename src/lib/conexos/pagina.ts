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
  // Exceção de "Total pago ao elenco" deste conexo. Vem NULA na maioria das
  // linhas; é o que distingue "valor próprio" de "herdado do produto" — sem
  // ela a grade não teria como marcar a célula nem saber o que limpar.
  _tpaElenco: "total_pago_aplicacao_elenco",
  // Exceções de percentual do conexo (1.1.5): nulas quando vale o do contrato.
  // Mesmo papel da `_tpaElenco` — marcar a célula e saber o que limpar.
  _pctVenda: "perc_sobre_venda",
  _pctReex: "perc_sobre_reexibicao",
  _pctReexParcial: "perc_sobre_reexibicao_parcial",
};

/**
 * Aliases cuja origem NÃO é uma coluna crua de `conexos` — por isso não cabem
 * em `LEAN_RAW`, cujos valores são prefixados com `c.` no SELECT.
 */
export const LEAN_EXPR: Record<string, string> = {
  // Valor do PRODUTO, sempre, mesmo quando o conexo tem exceção: é o que a
  // dica da célula mostra como "valor herdado". Não dá para tirar da própria
  // coluna, que exibe o COALESCE — nela o valor do produto já sumiu.
  // Em TEXTO, como toda coluna numérica da página (ver `selectListFor`).
  _tpElencoProduto: "convert(varchar(50), p.total_pago_elenco)",
  // Os percentuais do CONTRATO, para a dica da célula que tem exceção.
  _pctVendaContrato: "convert(varchar(50), cv.percentual_sobre_venda)",
  _pctReexContrato: "convert(varchar(50), csa.percentual_sobre_reexibicao)",
  _pctReexParcialContrato: "convert(varchar(50), csa.percentual_sobre_reexibicao_parcial)",

  /**
   * Versão da linha (migração 014). A edição de célula devolve esta marca ao
   * servidor, que só grava se a linha ainda estiver nela — é o que impede a
   * segunda pessoa de apagar o valor da primeira sem ninguém notar.
   *
   * ⚠️ Vai CONVERTIDA PARA TEXTO no SQL, e é por isso que está aqui e não em
   * `LEAN_RAW`. Como coluna crua, o driver a entregaria como `Date`, e um
   * `Date` no meio do caminho é uma aposta: quem serializa a resposta decide
   * se ele vira ISO ou o formato local ("Fri Sep 18 2026 …"). O segundo não
   * volta a ser data no SQL, e a comparação silenciosamente nunca casaria —
   * toda gravação viraria "conflito".
   *
   * O estilo 127 é ISO 8601 em UTC (`2026-09-18T23:23:34.432Z`), e a ida e
   * volta com `convert(datetimeoffset(3), …, 127)` é exata. Assim a versão é
   * uma STRING opaca do começo ao fim: ninguém no caminho precisa entendê-la.
   */
  _versao: "convert(varchar(33), c.atualizado_em, 127)",
};

const LEAN_RAW_IDS = Object.keys(LEAN_RAW);
const LEAN_EXPR_IDS = Object.keys(LEAN_EXPR);

/** Posição de cada campo dentro do array de uma linha. */
export function ordemDaLinha(colIds: readonly string[]): string[] {
  return [...LEAN_RAW_IDS, ...LEAN_EXPR_IDS, ...colIds, "_bloqueado"];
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
  /** Agregado por coluna. Texto quando é mín/máx de data. */
  totals: Record<string, number | string>;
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
  for (const id of LEAN_EXPR_IDS) bruto[id] = valores[i++];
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
    totalPagoAplicacaoElenco: (bruto._tpaElenco as number | null) ?? undefined,
    percSobreVenda: (bruto._pctVenda as number | null) ?? undefined,
    percSobreReexibicao: (bruto._pctReex as number | null) ?? undefined,
    percSobreReexibicaoParcial: (bruto._pctReexParcial as number | null) ?? undefined,
  } as unknown as Conexo;

  const out: Record<string, unknown> = {
    origem,
    origemLabel: ORIGEM_LABEL(origem),
    origemUnificada: "",
    bloqueado: bloqueado === true || bloqueado === 1,
    totalPagoElencoProduto: (bruto._tpElencoProduto as number | null) ?? null,
    percDoContrato: {
      venda: (bruto._pctVendaContrato as string | null) ?? null,
      reexibicao: (bruto._pctReexContrato as string | null) ?? null,
      reexibicaoParcial: (bruto._pctReexParcialContrato as string | null) ?? null,
    },
    // Fica FORA do `_raw` de propósito: `_raw` é o conexo como o formulário o
    // conhece, e a versão não é campo do domínio — é marca de transporte, lida
    // só na hora de gravar uma célula.
    versao: bruto._versao == null ? null : String(bruto._versao),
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
