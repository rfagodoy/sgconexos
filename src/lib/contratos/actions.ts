import { atribuirDecimal, paramDecimal } from "@/lib/decimal-sql";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  query,
  queryOne,
  execute,
  withTransaction,
  bulkInsertRows,
  type BulkColumn,
} from "@/db/client";
import {
  TIPO_CONTRATO_LABEL,
  type Contrato,
  type ContratoLinha,
  type IrmaoContrato,
  type ParteContratoPapel,
  type TipoContrato,
  type StatusContrato,
} from "./types";
import { exigirPermissao } from "@/lib/auth/sessao";
import { consultaPaginaSchema, type PaginaCadastro } from "@/lib/cadastros/pagina";
import {
  consultarPagina,
  dataComoTela,
  listaJson,
  rotuloDeCodigo,
  type DefinicaoLista,
} from "@/lib/cadastros/pagina-sql";
import { ParamBag } from "@/lib/conexos/filter-sql";
import { agruparIrmaos } from "@/lib/irmaos";

/** Escapa curingas do LIKE para que o termo do usuário case literalmente. */
function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (m) => `\\${m}`);
}

// ─── Schemas ─────────────────────────────────────────────────────────────────

const parteSchema = z.object({
  pessoaId: z.string(),
  papel: z.enum(["CONTRATADA", "INTERVENIENTE", "CONTRATANTE"]),
});

const financeiroVendaSchema = z.object({
  vendaBruta: z.number(),
  taxaConversao: z.number(),
  deducoes: z.number(),
  valorBrutoContrato: z.number(),
  valorLiquidoRepasse: z.number(),
  percentualSobreVenda: z.number(),
  percentualSobreVendaParcial: z.number().optional().nullable(),
});

const financeiroServicosSchema = z.object({
  percentualSobreReexibicao: z.number(),
  percentualSobreReexibicaoParcial: z.number().optional().nullable(),
});

const contratoSchema = z.object({
  id: z.string(),
  tipoContrato: z.enum(["VENDA", "SERVICOS_ARTISTICOS"]),
  numeroContrato: z.string(),
  instrumentoLicenciamento: z.string().optional().nullable(),
  numeroContratoSUseLicenciamento: z.string().optional().nullable(),
  numeroContratoSUse: z.string().optional().nullable(),
  partes: z.array(parteSchema),
  inicioVigencia: z.string(),
  terminoVigencia: z.string(),
  indiceReajusteId: z.string().optional().nullable(),
  moedaId: z.string(),
  paisOrigemId: z.string().optional().nullable(),
  dataAssinatura: z.string(),
  observacoes: z.string().optional().nullable(),
  status: z.enum(["ATIVO", "INATIVO"]),
  financeiroVenda: financeiroVendaSchema.optional().nullable(),
  financeiroServicos: financeiroServicosSchema.optional().nullable(),
  criadoEm: z.string(),
  atualizadoEm: z.string(),
});

const idSchema = z.object({ id: z.string() });

// ─── Mapeamento de linha ─────────────────────────────────────────────────────
//
// SELECT com ALIAS snake → camelCase. FLOAT volta como number|null, texto como
// string|null, timestamps como Date.

type ContratoRow = {
  id: string;
  tipoContrato: string;
  numeroContrato: string;
  instrumentoLicenciamento: string | null;
  numeroContratoSUseLicenciamento: string | null;
  numeroContratoSUse: string | null;
  inicioVigencia: string;
  terminoVigencia: string;
  dataAssinatura: string;
  observacoes: string | null;
  status: string;
  indiceReajusteId: string | null;
  moedaId: string;
  paisOrigemId: string | null;
  vendaBruta: number | null;
  taxaConversao: number | null;
  deducoes: number | null;
  valorBrutoContrato: number | null;
  valorLiquidoRepasse: number | null;
  percentualSobreVenda: number | null;
  percentualSobreVendaParcial: number | null;
  percentualSobreReexibicao: number | null;
  percentualSobreReexibicaoParcial: number | null;
  criadoEm: Date;
  atualizadoEm: Date;
};

type ParteRow = { pessoaId: string; papel: string };

/** Lista de colunas (snake → camelCase) reutilizada nos SELECTs de Contrato. */
const CONTRATO_COLS = `id,
       tipo_contrato                       AS tipoContrato,
       numero_contrato                     AS numeroContrato,
       instrumento_licenciamento           AS instrumentoLicenciamento,
       numero_contrato_suse_licenciamento  AS numeroContratoSUseLicenciamento,
       numero_contrato_suse                AS numeroContratoSUse,
       inicio_vigencia                     AS inicioVigencia,
       termino_vigencia                    AS terminoVigencia,
       data_assinatura                     AS dataAssinatura,
       observacoes,
       status,
       indice_reajuste_id                  AS indiceReajusteId,
       moeda_id                            AS moedaId,
       pais_origem_id                      AS paisOrigemId,
       venda_bruta                         AS vendaBruta,
       taxa_conversao                      AS taxaConversao,
       deducoes,
       valor_bruto_contrato                AS valorBrutoContrato,
       valor_liquido_repasse               AS valorLiquidoRepasse,
       percentual_sobre_venda              AS percentualSobreVenda,
       percentual_sobre_venda_parcial      AS percentualSobreVendaParcial,
       percentual_sobre_reexibicao         AS percentualSobreReexibicao,
       percentual_sobre_reexibicao_parcial AS percentualSobreReexibicaoParcial,
       criado_em                           AS criadoEm,
       atualizado_em                       AS atualizadoEm`;

function mapContrato(row: ContratoRow, partes: ParteRow[]): Contrato {
  return {
    id: row.id,
    tipoContrato: row.tipoContrato as TipoContrato,
    numeroContrato: row.numeroContrato,
    instrumentoLicenciamento: row.instrumentoLicenciamento ?? undefined,
    numeroContratoSUseLicenciamento: row.numeroContratoSUseLicenciamento ?? undefined,
    numeroContratoSUse: row.numeroContratoSUse ?? undefined,
    partes: partes.map((p) => ({
      pessoaId: p.pessoaId,
      papel: p.papel as ParteContratoPapel,
    })),
    inicioVigencia: row.inicioVigencia,
    terminoVigencia: row.terminoVigencia,
    indiceReajusteId: row.indiceReajusteId ?? undefined,
    moedaId: row.moedaId,
    paisOrigemId: row.paisOrigemId ?? undefined,
    dataAssinatura: row.dataAssinatura,
    observacoes: row.observacoes ?? undefined,
    status: row.status as StatusContrato,
    financeiroVenda:
      row.vendaBruta != null
        ? {
            vendaBruta: row.vendaBruta,
            taxaConversao: row.taxaConversao ?? 0,
            deducoes: row.deducoes ?? 0,
            valorBrutoContrato: row.valorBrutoContrato ?? 0,
            valorLiquidoRepasse: row.valorLiquidoRepasse ?? 0,
            percentualSobreVenda: row.percentualSobreVenda ?? 0,
            percentualSobreVendaParcial: row.percentualSobreVendaParcial ?? undefined,
          }
        : undefined,
    financeiroServicos:
      row.percentualSobreReexibicao != null
        ? {
            percentualSobreReexibicao: row.percentualSobreReexibicao,
            percentualSobreReexibicaoParcial: row.percentualSobreReexibicaoParcial ?? undefined,
          }
        : undefined,
    criadoEm: row.criadoEm.toISOString(),
    atualizadoEm: row.atualizadoEm.toISOString(),
  };
}

// ─── Parâmetros de escrita ───────────────────────────────────────────────────
//
// Tupla ordenada com os valores físicos de um contrato. A ordem casa com a
// lista de colunas usada no UPSERT e no bulk insert.

function contratoParams(c: z.infer<typeof contratoSchema>): unknown[] {
  return [
    c.id, //                                            @p0  id
    c.tipoContrato, //                                  @p1  tipo_contrato
    c.numeroContrato, //                                @p2  numero_contrato
    c.instrumentoLicenciamento ?? null, //              @p3  instrumento_licenciamento
    c.numeroContratoSUseLicenciamento ?? null, //       @p4  numero_contrato_suse_licenciamento
    c.numeroContratoSUse ?? null, //                    @p5  numero_contrato_suse
    c.inicioVigencia, //                                @p6  inicio_vigencia
    c.terminoVigencia, //                               @p7  termino_vigencia
    c.indiceReajusteId ?? null, //                      @p8  indice_reajuste_id
    c.moedaId, //                                       @p9  moeda_id
    c.paisOrigemId ?? null, //                          @p10 pais_origem_id
    c.dataAssinatura, //                                @p11 data_assinatura
    c.observacoes ?? null, //                           @p12 observacoes
    c.status, //                                        @p13 status
    c.financeiroVenda?.vendaBruta ?? null, //           @p14 venda_bruta
    c.financeiroVenda?.taxaConversao ?? null, //        @p15 taxa_conversao
    c.financeiroVenda?.deducoes ?? null, //             @p16 deducoes
    c.financeiroVenda?.valorBrutoContrato ?? null, //   @p17 valor_bruto_contrato
    c.financeiroVenda?.valorLiquidoRepasse ?? null, //  @p18 valor_liquido_repasse
    c.financeiroVenda?.percentualSobreVenda ?? null, // @p19 percentual_sobre_venda
    c.financeiroVenda?.percentualSobreVendaParcial ?? null, // @p20 percentual_sobre_venda_parcial
    c.financeiroServicos?.percentualSobreReexibicao ?? null, // @p21 percentual_sobre_reexibicao
    c.financeiroServicos?.percentualSobreReexibicaoParcial ?? null, // @p22 percentual_sobre_reexibicao_parcial
    new Date(c.criadoEm), //                            @p23 criado_em
    new Date(c.atualizadoEm), //                        @p24 atualizado_em
  ];
}

/** Colunas físicas de contratos, na mesma ordem de `contratoParams`. */
const CONTRATO_INSERT_COLS = [
  "id",
  "tipo_contrato",
  "numero_contrato",
  "instrumento_licenciamento",
  "numero_contrato_suse_licenciamento",
  "numero_contrato_suse",
  "inicio_vigencia",
  "termino_vigencia",
  "indice_reajuste_id",
  "moeda_id",
  "pais_origem_id",
  "data_assinatura",
  "observacoes",
  "status",
  "venda_bruta",
  "taxa_conversao",
  "deducoes",
  "valor_bruto_contrato",
  "valor_liquido_repasse",
  "percentual_sobre_venda",
  "percentual_sobre_venda_parcial",
  "percentual_sobre_reexibicao",
  "percentual_sobre_reexibicao_parcial",
  "criado_em",
  "atualizado_em",
];

const PARTE_INSERT_COLS = ["id", "contrato_id", "pessoa_id", "papel"];

/**
 * Campo de domínio → coluna física, para a atualização por CAMPOS.
 *
 * O financeiro é aninhado no domínio (`financeiroVenda.vendaBruta`) e PLANO na
 * tabela (`venda_bruta`); aqui só entram as chaves planas, que é o que a edição
 * pela grade mexe uma de cada vez.
 */
const CONTRATO_DB_COL: Record<string, string> = {
  tipoContrato: "tipo_contrato",
  numeroContrato: "numero_contrato",
  instrumentoLicenciamento: "instrumento_licenciamento",
  numeroContratoSUseLicenciamento: "numero_contrato_suse_licenciamento",
  numeroContratoSUse: "numero_contrato_suse",
  inicioVigencia: "inicio_vigencia",
  terminoVigencia: "termino_vigencia",
  indiceReajusteId: "indice_reajuste_id",
  moedaId: "moeda_id",
  paisOrigemId: "pais_origem_id",
  dataAssinatura: "data_assinatura",
  observacoes: "observacoes",
  status: "status",
  vendaBruta: "venda_bruta",
  taxaConversao: "taxa_conversao",
  deducoes: "deducoes",
  valorBrutoContrato: "valor_bruto_contrato",
  valorLiquidoRepasse: "valor_liquido_repasse",
  percentualSobreVenda: "percentual_sobre_venda",
  percentualSobreVendaParcial: "percentual_sobre_venda_parcial",
  percentualSobreReexibicao: "percentual_sobre_reexibicao",
  percentualSobreReexibicaoParcial: "percentual_sobre_reexibicao_parcial",
};

// Tipos para o bulk copy (mesma ordem das listas *_INSERT_COLS). Colunas
// FLOAT/observacoes/timestamps tratadas à parte; demais NVARCHAR.
const CONTRATO_FLOAT = new Set([
  "venda_bruta",
  "taxa_conversao",
  "deducoes",
  "valor_bruto_contrato",
  "valor_liquido_repasse",
  "percentual_sobre_venda",
  "percentual_sobre_venda_parcial",
  "percentual_sobre_reexibicao",
  "percentual_sobre_reexibicao_parcial",
]);
// O flag `nullable` precisa bater com a coluna real (bulk copy TDS rejeita
// NOT NULL declarado como nullable).
const CONTRATO_NOT_NULL = new Set([
  "id",
  "tipo_contrato",
  "numero_contrato",
  "inicio_vigencia",
  "termino_vigencia",
  "data_assinatura",
  "status",
  "moeda_id",
  "criado_em",
  "atualizado_em",
]);
const CONTRATO_BULK: BulkColumn[] = CONTRATO_INSERT_COLS.map((name) => ({
  name,
  type: CONTRATO_FLOAT.has(name)
    ? "float"
    : name === "observacoes"
      ? "nvarcharmax"
      : name === "criado_em" || name === "atualizado_em"
        ? "datetimeoffset"
        : "nvarchar",
  nullable: !CONTRATO_NOT_NULL.has(name),
}));
const PARTE_BULK: BulkColumn[] = PARTE_INSERT_COLS.map((name) => ({
  name,
  type: "nvarchar",
  nullable: false, // id, contrato_id, pessoa_id, papel são todos NOT NULL
}));

// ─── Server functions ─────────────────────────────────────────────────────────

// ─── Lista paginada no servidor (1.1.13) ─────────────────────────────────────
//
// Substitui `listContratos`, que devolvia todos os contratos com todas as
// partes — e obrigava a tela a baixar TODAS as pessoas só para escrever os
// nomes da coluna "Envolvidos". Os nomes, a moeda e o país vêm resolvidos aqui.

/**
 * Nomes das partes separados por vírgula. FOR XML PATH, e não STRING_AGG: o
 * sistema exige SQL Server 2016, e STRING_AGG só existe a partir do 2017. O
 * `.value(...)` desfaz o escape de XML (um "&" no nome voltaria "&amp;").
 */
const ENVOLVIDOS_SQL = `stuff((SELECT N', ' + pe.nome
      FROM contrato_partes cp JOIN pessoas pe ON pe.id = cp.pessoa_id
     WHERE cp.contrato_id = c.id
     ORDER BY cp.id
       FOR XML PATH(''), TYPE).value('.', 'nvarchar(max)'), 1, 2, N'')`;

const LISTA_CONTRATOS: DefinicaoLista = {
  from: `contratos c
    LEFT JOIN moedas m ON m.id = c.moeda_id
    LEFT JOIN paises pa ON pa.id = c.pais_origem_id`,
  colunas: {
    numeroContrato: { sql: "c.numero_contrato", tipo: "text" },
    numeroSUse: {
      sql: "coalesce(nullif(c.numero_contrato_suse, ''), nullif(c.numero_contrato_suse_licenciamento, ''))",
      tipo: "text",
    },
    tipoContrato: { sql: rotuloDeCodigo("c.tipo_contrato", TIPO_CONTRATO_LABEL), tipo: "enum" },
    envolvidos: { sql: ENVOLVIDOS_SQL, tipo: "text" },
    inicioVigencia: { sql: "c.inicio_vigencia", tipo: "date" },
    terminoVigencia: { sql: "c.termino_vigencia", tipo: "date" },
    dataAssinatura: { sql: "c.data_assinatura", tipo: "date" },
    moeda: { sql: "m.codigo", tipo: "enum" },
    paisOrigem: { sql: "pa.nome", tipo: "enum" },
    status: { sql: "c.status", tipo: "enum" },
  },
  busca: [
    "c.numero_contrato",
    "c.numero_contrato_suse",
    "c.numero_contrato_suse_licenciamento",
    rotuloDeCodigo("c.tipo_contrato", TIPO_CONTRATO_LABEL),
    "m.codigo",
    "pa.nome",
    "c.status",
    dataComoTela("c.inicio_vigencia"),
    dataComoTela("c.termino_vigencia"),
    dataComoTela("c.data_assinatura"),
  ],
  // Os envolvidos entram na busca por EXISTS, não pela lista montada: montar a
  // string de cada contrato só para testar um LIKE custaria uma subconsulta
  // com FOR XML por linha da tabela.
  buscaCondicoes: [
    (p) => `exists (SELECT 1 FROM contrato_partes cp JOIN pessoas pe ON pe.id = cp.pessoa_id
                     WHERE cp.contrato_id = c.id AND lower(pe.nome) like ${p} escape '\\')`,
  ],
  ordemPadrao: "c.numero_contrato",
  desempate: "c.id",
};

const CONTRATADA_SQL = `(SELECT TOP (1) cp.pessoa_id FROM contrato_partes cp
                          WHERE cp.contrato_id = c.id AND cp.papel = 'CONTRATADA')`;

const CONTRATO_LINHA_COLS = `c.id, c.tipo_contrato AS tipoContrato, c.numero_contrato AS numeroContrato,
       c.numero_contrato_suse AS numeroContratoSUse,
       c.numero_contrato_suse_licenciamento AS numeroContratoSUseLicenciamento,
       ${ENVOLVIDOS_SQL} AS envolvidos,
       c.inicio_vigencia AS inicioVigencia, c.termino_vigencia AS terminoVigencia,
       c.data_assinatura AS dataAssinatura, m.codigo AS moedaCodigo, pa.nome AS paisNome,
       c.status, c.criado_em AS criadoEm, ${CONTRATADA_SQL} AS contratadaId`;

/**
 * Chave dos "irmãos" — a MESMA da lista antiga: número aparado e, no de
 * serviços artísticos, a contratada. "RPCI" de 661 pessoas diferentes não são
 * irmãos, e "s/n" não é número (vários contratos diferentes o usam).
 */
function chaveIrmaoContrato(c: {
  tipoContrato: string;
  numeroContrato: string;
  contratadaId: string | null;
}): string | null {
  const n = c.numeroContrato.trim().toLowerCase();
  if (!n || /^s\s*\/?\s*n\.?(º|o)?$/.test(n) || n === "sn" || n === "-") return null;
  const contratada = c.tipoContrato === "SERVICOS_ARTISTICOS" ? (c.contratadaId ?? "") : "";
  return `${c.tipoContrato}|${n}|${contratada}`;
}

export const listContratosPagina = createServerFn({ method: "POST" })
  .validator(consultaPaginaSchema)
  .handler(
    async ({
      data,
    }): Promise<PaginaCadastro<ContratoLinha> & { irmaos: Record<string, IrmaoContrato[]> }> => {
      await exigirPermissao("contratos.visualizar");
      type Linha = {
        id: string;
        tipoContrato: TipoContrato;
        numeroContrato: string;
        numeroContratoSUse: string | null;
        numeroContratoSUseLicenciamento: string | null;
        envolvidos: string | null;
        inicioVigencia: string;
        terminoVigencia: string;
        dataAssinatura: string;
        moedaCodigo: string | null;
        paisNome: string | null;
        status: StatusContrato;
        criadoEm: Date;
        contratadaId: string | null;
      };
      const pagina = await consultarPagina<Linha>(LISTA_CONTRATOS, CONTRATO_LINHA_COLS, data);
      const rows: ContratoLinha[] = pagina.rows.map((r) => ({
        id: r.id,
        tipoContrato: r.tipoContrato,
        numeroContrato: r.numeroContrato,
        numeroContratoSUse: r.numeroContratoSUse ?? undefined,
        numeroContratoSUseLicenciamento: r.numeroContratoSUseLicenciamento ?? undefined,
        envolvidos: r.envolvidos ?? "",
        inicioVigencia: r.inicioVigencia,
        terminoVigencia: r.terminoVigencia,
        dataAssinatura: r.dataAssinatura,
        moedaCodigo: r.moedaCodigo ?? "",
        paisNome: r.paisNome ?? "",
        status: r.status,
        criadoEm: r.criadoEm.toISOString(),
      }));

      // Irmãos: só os números da página são procurados; o agrupamento final é
      // o de sempre, em TS, com a chave exata.
      const numeros = [
        ...new Set(
          pagina.rows
            .filter((r) => chaveIrmaoContrato(r))
            .map((r) => r.numeroContrato.trim().toLowerCase()),
        ),
      ];
      const irmaos: Record<string, IrmaoContrato[]> = {};
      if (numeros.length) {
        const bag = new ParamBag();
        const candidatos = await query<{
          id: string;
          tipoContrato: string;
          numeroContrato: string;
          criadoEm: Date;
          dataAssinatura: string;
          numeroContratoSUse: string | null;
          numeroContratoSUseLicenciamento: string | null;
          contratadaId: string | null;
          contratadaNome: string | null;
        }>(
          `SELECT c.id, c.tipo_contrato AS tipoContrato, c.numero_contrato AS numeroContrato,
                  c.criado_em AS criadoEm, c.data_assinatura AS dataAssinatura,
                  c.numero_contrato_suse AS numeroContratoSUse,
                  c.numero_contrato_suse_licenciamento AS numeroContratoSUseLicenciamento,
                  ct.pessoa_id AS contratadaId, pe.nome AS contratadaNome
             FROM contratos c
             OUTER APPLY (SELECT TOP (1) cp.pessoa_id FROM contrato_partes cp
                           WHERE cp.contrato_id = c.id AND cp.papel = 'CONTRATADA') ct
             LEFT JOIN pessoas pe ON pe.id = ct.pessoa_id
            WHERE lower(ltrim(rtrim(c.numero_contrato))) IN ${listaJson(bag, numeros)}`,
          bag.params,
        );
        const grupos = agruparIrmaos(
          candidatos.map((c) => ({ ...c, criadoEm: c.criadoEm.toISOString() })),
          chaveIrmaoContrato,
        );
        for (const r of rows) {
          const g = grupos.get(r.id);
          if (g)
            irmaos[r.id] = g.map((c) => ({
              id: c.id,
              criadoEm: c.criadoEm,
              dataAssinatura: c.dataAssinatura,
              numeroContratoSUse: c.numeroContratoSUse ?? undefined,
              numeroContratoSUseLicenciamento: c.numeroContratoSUseLicenciamento ?? undefined,
              contratadaNome: c.contratadaNome ?? undefined,
            }));
        }
      }
      return { ...pagina, rows, irmaos };
    },
  );

export const getContratoById = createServerFn({ method: "GET" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await exigirPermissao("contratos.visualizar");
    const [row, partes] = await Promise.all([
      queryOne<ContratoRow>(`SELECT ${CONTRATO_COLS} FROM contratos WHERE id = @p0`, [data.id]),
      query<ParteRow>(
        `SELECT pessoa_id AS pessoaId, papel FROM contrato_partes WHERE contrato_id = @p0`,
        [data.id],
      ),
    ]);
    return row ? mapContrato(row, partes) : null;
  });

// ─── Busca server-side para comboboxes (não carrega a base inteira) ────────────

/** Busca contratos ATIVOS por número (filtra por tipo) → opções {value,label}. */
export const searchContratos = createServerFn({ method: "GET" })
  .validator(
    z.object({
      term: z.string().optional(),
      tipo: z.enum(["VENDA", "SERVICOS_ARTISTICOS"]).optional(),
      limit: z.number().optional(),
    }),
  )
  .handler(async ({ data }) => {
    await exigirPermissao("contratos.visualizar");
    const term = (data.term ?? "").trim();
    const limit = Math.min(Math.max(Math.floor(data.limit ?? 30), 1), 100);
    const params: unknown[] = ["ATIVO"];
    let where = "status = @p0";
    if (data.tipo) {
      params.push(data.tipo);
      where += ` AND tipo_contrato = @p${params.length - 1}`;
    }
    if (term) {
      params.push(`%${escapeLike(term)}%`);
      where += ` AND numero_contrato LIKE @p${params.length - 1} ESCAPE '\\'`;
    }
    const rows = await query<{ id: string; numero: string }>(
      `SELECT TOP (${limit}) id, numero_contrato AS numero
         FROM contratos
        WHERE ${where}
        ORDER BY numero_contrato`,
      params,
    );
    return rows.map((r) => ({ value: r.id, label: r.numero }));
  });

/**
 * Partes PF (pessoa física) de um contrato → opções {value,label} para o select
 * de pessoa do elenco (que lista só as PFs vinculadas ao contrato escolhido).
 */
export const contratoPartesPF = createServerFn({ method: "GET" })
  .validator(z.object({ contratoId: z.string() }))
  .handler(async ({ data }) => {
    await exigirPermissao("contratos.visualizar");
    if (!data.contratoId) return [];
    const rows = await query<{ pessoaId: string; nome: string; tipoCadastro: string }>(
      `SELECT cp.pessoa_id AS pessoaId, p.nome, p.tipo_cadastro AS tipoCadastro
         FROM contrato_partes cp
         INNER JOIN pessoas p ON p.id = cp.pessoa_id
        WHERE cp.contrato_id = @p0`,
      [data.contratoId],
    );
    return rows
      .filter((r) => r.tipoCadastro === "PF_BRASILEIRA" || r.tipoCadastro === "PF_ESTRANGEIRA")
      .map((r) => ({ value: r.pessoaId, label: r.nome }));
  });

/**
 * Partes PF de VÁRIOS contratos de uma vez (uma ida ao servidor) → para o
 * produto-form pré-carregar as opções de pessoa de todo o elenco sem disparar
 * uma requisição por linha.
 */
export const contratoPartesPFBatch = createServerFn({ method: "POST" })
  .validator(z.object({ contratoIds: z.array(z.string()) }))
  .handler(async ({ data }) => {
    await exigirPermissao("contratos.visualizar");
    const ids = [...new Set(data.contratoIds.filter(Boolean))];
    if (ids.length === 0) return [];
    const placeholders = ids.map((_, i) => `@p${i}`).join(", ");
    const rows = await query<{
      contratoId: string;
      pessoaId: string;
      nome: string;
      tipoCadastro: string;
    }>(
      `SELECT cp.contrato_id AS contratoId, cp.pessoa_id AS pessoaId,
              p.nome, p.tipo_cadastro AS tipoCadastro
         FROM contrato_partes cp
         INNER JOIN pessoas p ON p.id = cp.pessoa_id
        WHERE cp.contrato_id IN (${placeholders})`,
      ids,
    );
    return rows
      .filter((r) => r.tipoCadastro === "PF_BRASILEIRA" || r.tipoCadastro === "PF_ESTRANGEIRA")
      .map((r) => ({ contratoId: r.contratoId, value: r.pessoaId, label: r.nome }));
  });

/** Resolve rótulos de vários contratos por id (para exibir seleções já gravadas). */
export const contratosByIds = createServerFn({ method: "POST" })
  .validator(z.object({ ids: z.array(z.string()) }))
  .handler(async ({ data }) => {
    await exigirPermissao("contratos.visualizar");
    if (data.ids.length === 0) return [];
    const placeholders = data.ids.map((_, i) => `@p${i}`).join(", ");
    const rows = await query<{ id: string; numero: string }>(
      `SELECT id, numero_contrato AS numero FROM contratos WHERE id IN (${placeholders})`,
      data.ids,
    );
    return rows.map((r) => ({ value: r.id, label: r.numero }));
  });

/**
 * Atualiza CAMPOS de um contrato, sem exigir o objeto inteiro.
 *
 * Espelha `updateProdutoFields` e `updatePessoaFields`, que já existiam. O
 * contrato não tinha equivalente, então a edição pela grade precisava do objeto
 * completo — e por isso a tela de Conexos carregava `listContratos()` inteiro só
 * para achar um por id. Ver F7.1 da auditoria.
 *
 * ⚠️ Vários destes campos são INSUMO do RF007 (`percentual_sobre_venda`,
 * `percentual_sobre_reexibicao`, `venda_bruta`, `taxa_conversao`, `deducoes`).
 * Quem chama tem de disparar o recálculo dos conexos afetados — é o mesmo
 * contrato de `upsertContrato`, e a rede de segurança segue sendo
 * `npm run check:rf007`.
 */
export const updateContratoFields = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().min(1), patch: z.record(z.unknown()) }))
  .handler(async ({ data }) => {
    await exigirPermissao("contratos.alterar");
    const sets: string[] = [];
    const params: unknown[] = [data.id];
    for (const [chave, valor] of Object.entries(data.patch)) {
      const col = CONTRATO_DB_COL[chave];
      // Chave desconhecida é ignorada em silêncio de propósito: o mapa é a
      // whitelist que impede a coluna vir do cliente.
      if (!col || valor === undefined) continue;
      if (CONTRATO_FLOAT.has(col)) {
        params.push(paramDecimal(valor));
        sets.push(atribuirDecimal(col, `@p${params.length - 1}`, valor));
        continue;
      }
      params.push(valor);
      sets.push(`${col} = @p${params.length - 1}`);
    }
    if (!sets.length) return { ok: true, campos: 0 };
    params.push(new Date());
    sets.push(`atualizado_em = @p${params.length - 1}`);
    await execute(`UPDATE contratos SET ${sets.join(", ")} WHERE id = @p0`, params);
    return { ok: true, campos: sets.length - 1 };
  });

/**
 * O financeiro no UPDATE do upsert (@p14..@p22, na ordem de `contratoParams`).
 *
 * O formulário manda TODOS os campos, inclusive os que a pessoa não tocou — e
 * manda como `number`, lido do banco. `atribuirDecimal` mantém o valor exato
 * gravado quando o número é o mesmo na precisão do `number`; sem isso, abrir e
 * salvar o contrato arredondaria no 16º dígito (DECIMAL(28,10), migração 019).
 * Os parâmetros são números aqui, então a guarda vale para todos.
 */
const FINANCEIRO_SET = [
  "venda_bruta",
  "taxa_conversao",
  "deducoes",
  "valor_bruto_contrato",
  "valor_liquido_repasse",
  "percentual_sobre_venda",
  "percentual_sobre_venda_parcial",
  "percentual_sobre_reexibicao",
  "percentual_sobre_reexibicao_parcial",
]
  .map((col, i) => atribuirDecimal(col, `@p${14 + i}`, 0))
  .join(", ");

export const upsertContrato = createServerFn({ method: "POST" })
  .validator(contratoSchema)
  .handler(async ({ data }) => {
    await exigirPermissao("contratos.incluir", "contratos.alterar");
    const v = contratoParams(data);
    await withTransaction(async (tx) => {
      // Upsert por id: atualiza colunas mutáveis (preserva criado_em); se nenhuma
      // linha foi afetada, insere.
      await tx.execute(
        `UPDATE contratos
            SET tipo_contrato = @p1, numero_contrato = @p2,
                instrumento_licenciamento = @p3,
                numero_contrato_suse_licenciamento = @p4,
                numero_contrato_suse = @p5, inicio_vigencia = @p6,
                termino_vigencia = @p7, indice_reajuste_id = @p8, moeda_id = @p9,
                pais_origem_id = @p10, data_assinatura = @p11, observacoes = @p12,
                status = @p13, ${FINANCEIRO_SET},
                atualizado_em = @p24
          WHERE id = @p0;
         IF @@ROWCOUNT = 0
           INSERT INTO contratos
             (id, tipo_contrato, numero_contrato, instrumento_licenciamento,
              numero_contrato_suse_licenciamento, numero_contrato_suse,
              inicio_vigencia, termino_vigencia, indice_reajuste_id, moeda_id,
              pais_origem_id, data_assinatura, observacoes, status, venda_bruta,
              taxa_conversao, deducoes, valor_bruto_contrato, valor_liquido_repasse,
              percentual_sobre_venda, percentual_sobre_venda_parcial,
              percentual_sobre_reexibicao, percentual_sobre_reexibicao_parcial,
              criado_em, atualizado_em)
           VALUES
             (@p0, @p1, @p2, @p3, @p4, @p5, @p6, @p7, @p8, @p9, @p10, @p11, @p12,
              @p13, @p14, @p15, @p16, @p17, @p18, @p19, @p20, @p21, @p22, @p23, @p24);`,
        v,
      );
      // Substitui as partes do contrato (mesma lógica do original: apaga e reinsere).
      await tx.execute(`DELETE FROM contrato_partes WHERE contrato_id = @p0`, [data.id]);
      if (data.partes.length > 0) {
        const params: unknown[] = [];
        const valuesSql = data.partes
          .map((p, i) => {
            const base = params.length;
            params.push(`cp-${data.id}-${i}`, data.id, p.pessoaId, p.papel);
            return `(@p${base}, @p${base + 1}, @p${base + 2}, @p${base + 3})`;
          })
          .join(", ");
        await tx.execute(
          `INSERT INTO contrato_partes (id, contrato_id, pessoa_id, papel)
           VALUES ${valuesSql};`,
          params,
        );
      }
    });
    // Percentuais e financeiro do contrato são insumo do RF007 — os conexos que
    // o usam (pelo contrato de serviços artísticos OU pelo licenciamento de
    // venda) precisam ter as colunas `calc_*` regravadas.
    const { recalcularConexos } = await import("@/lib/conexos/recalculo");
    await recalcularConexos({ tipo: "contrato", contratoId: data.id });
  });

export const deleteContratoById = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await exigirPermissao("contratos.excluir");
    // contrato_partes tem ON DELETE CASCADE → os filhos somem junto.
    await execute(`DELETE FROM contratos WHERE id = @p0`, [data.id]);
  });

/** Inserção em massa (importação). Ignora conflitos de id (registros novos). */
export const bulkInsertContratos = createServerFn({ method: "POST" })
  .validator(z.array(contratoSchema))
  .handler(async ({ data }) => {
    await exigirPermissao("conexos.importar");
    if (data.length === 0) return;
    const contratoRows = data.map(contratoParams);
    await bulkInsertRows("contratos", CONTRATO_BULK, contratoRows);

    const parteRows = data.flatMap((c) =>
      c.partes.map((p, i) => [`cp-${c.id}-${i}`, c.id, p.pessoaId, p.papel] as unknown[]),
    );
    await bulkInsertRows("contrato_partes", PARTE_BULK, parteRows);
  });

// ─── Bulk insert "ignore" (T-SQL) ─────────────────────────────────────────────
//
// Insert-ignore: insere apenas as linhas cujo id
// ainda não existe na tabela. Cada lote respeita o teto de ~2100 parâmetros do
// SQL Server (≈ 2000/colunas linhas por statement).

async function bulkInsertIgnore(
  table: string,
  columns: string[],
  idCol: string,
  rows: unknown[][],
): Promise<void> {
  if (rows.length === 0) return;
  const colList = columns.join(", ");
  const aliasList = columns.map((_, i) => `a${i}`).join(", ");
  const idAlias = `a${columns.indexOf(idCol)}`;
  const maxRows = Math.max(1, Math.floor(2000 / columns.length));
  for (let i = 0; i < rows.length; i += maxRows) {
    const batch = rows.slice(i, i + maxRows);
    const params: unknown[] = [];
    const valuesSql = batch
      .map((row) => {
        const ph = row
          .map((val) => {
            const idx = params.length;
            params.push(val);
            return `@p${idx}`;
          })
          .join(", ");
        return `(${ph})`;
      })
      .join(", ");
    await execute(
      `INSERT INTO ${table} (${colList})
       SELECT ${aliasList}
         FROM (VALUES ${valuesSql}) AS v(${aliasList})
        WHERE NOT EXISTS (SELECT 1 FROM ${table} t WHERE t.${idCol} = v.${idAlias});`,
      params,
    );
  }
}
