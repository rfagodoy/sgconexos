import { atribuirDecimal, paramDecimal } from "@/lib/decimal-sql";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query, queryOne } from "@/db/client";
import {
  TIPO_CONTRATO_LABEL,
  type Contrato,
  type ContratoLinha,
  type IrmaoContrato,
  type ParteContratoPapel,
  type TipoContrato,
  type StatusContrato,
} from "./types";
import { exigirPermissao, exigirInclusaoOuAlteracao, ErroHttp } from "@/lib/auth/sessao";
import { comHistorico } from "@/lib/historico/registrar";
import { historicoDoContrato } from "./historico";
import {
  CAMPOS_CONTRATO,
  REGRAS_CRUZADAS_CONTRATO,
  ROTULOS_CONTRATO,
  planificarContrato,
  validarContrato,
  type ContratoPlano,
} from "./schema";
import {
  exigirAlteradosValidos,
  exigirAtivo,
  exigirSoCampos,
  recusarSeHouverFalhas,
} from "@/lib/validacao/servidor";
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
function escapeLike(texto: string): string {
  return texto.replace(/[\\%_]/g, (caractere) => `\\${caractere}`);
}

// ─── Schemas ─────────────────────────────────────────────────────────────────

const parteSchema = z.object({
  pessoaId: z.string(),
  papel: z.enum(["CONTRATADA", "INTERVENIENTE", "CONTRATANTE"]),
});

// Taxa de conversão e Deduções são de cada conexo desde a 1.3.0 (migração 036).
const financeiroVendaSchema = z.object({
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
  // Aceitos e IGNORADOS (1.4.31): as datas de criação e alteração são do
  // servidor. Continuam no schema porque a tela manda o objeto inteiro.
  criadoEm: z.string().optional(),
  atualizadoEm: z.string().optional(),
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
       percentual_sobre_venda             AS percentualSobreVenda,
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
    partes: partes.map((parte) => ({
      pessoaId: parte.pessoaId,
      papel: parte.papel as ParteContratoPapel,
    })),
    inicioVigencia: row.inicioVigencia,
    terminoVigencia: row.terminoVigencia,
    indiceReajusteId: row.indiceReajusteId ?? undefined,
    moedaId: row.moedaId,
    paisOrigemId: row.paisOrigemId ?? undefined,
    dataAssinatura: row.dataAssinatura,
    observacoes: row.observacoes ?? undefined,
    status: row.status as StatusContrato,
    // Até a 1.4.5 a presença era a da venda bruta, que foi para o conexo
    // (1.4.6); o % sobre venda é o que sobrou do financeiro de venda.
    financeiroVenda:
      row.percentualSobreVenda != null || row.tipoContrato === "VENDA"
        ? {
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
// Tupla ordenada com os valores físicos de um contrato, na ordem do UPSERT.
// Sai do contrato JÁ CONFERIDO (`validarContrato`), e as datas de criação e
// alteração são do servidor (1.4.31): até a 1.4.30 vinham do pedido, e uma
// chamada direta gravava a data que quisesse.

function contratoParams(id: string, contrato: ContratoPlano, agora: Date): unknown[] {
  return [
    id, //                                                     @p0  id
    contrato.tipoContrato, //                                  @p1  tipo_contrato
    contrato.numeroContrato ?? "", //                          @p2  numero_contrato
    contrato.instrumentoLicenciamento || null, //              @p3  instrumento_licenciamento
    contrato.numeroContratoSUseLicenciamento || null, //       @p4  numero_contrato_suse_licenciamento
    contrato.numeroContratoSUse || null, //                    @p5  numero_contrato_suse
    contrato.inicioVigencia, //                                @p6  inicio_vigencia
    contrato.terminoVigencia, //                               @p7  termino_vigencia
    contrato.indiceReajusteId || null, //                      @p8  indice_reajuste_id
    contrato.moedaId, //                                       @p9  moeda_id
    contrato.paisOrigemId || null, //                          @p10 pais_origem_id
    contrato.dataAssinatura, //                                @p11 data_assinatura
    contrato.observacoes || null, //                           @p12 observacoes
    contrato.status, //                                        @p13 status
    contrato.percentualSobreVenda ?? null, //                  @p14 percentual_sobre_venda
    contrato.percentualSobreVendaParcial ?? null, //           @p15 percentual_sobre_venda_parcial
    contrato.percentualSobreReexibicao ?? null, //             @p16 percentual_sobre_reexibicao
    contrato.percentualSobreReexibicaoParcial ?? null, //      @p17 percentual_sobre_reexibicao_parcial
    agora, //                                                  @p18 criado_em (só na inclusão)
    agora, //                                                  @p19 atualizado_em
  ];
}

/**
 * Campo de domínio → coluna física, para a atualização por CAMPOS.
 *
 * O financeiro é aninhado no domínio (`financeiroVenda.percentualSobreVenda`) e
 * PLANO na tabela (`percentual_sobre_venda`); aqui só entram as chaves planas, que é o que a edição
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
  percentualSobreVenda: "percentual_sobre_venda",
  percentualSobreVendaParcial: "percentual_sobre_venda_parcial",
  percentualSobreReexibicao: "percentual_sobre_reexibicao",
  percentualSobreReexibicaoParcial: "percentual_sobre_reexibicao_parcial",
};

/** Colunas DECIMAL do financeiro: gravadas com `atribuirDecimal`. */
const CONTRATO_FLOAT = new Set([
  "percentual_sobre_venda",
  "percentual_sobre_venda_parcial",
  "percentual_sobre_reexibicao",
  "percentual_sobre_reexibicao_parcial",
]);

/** O contrato gravado, na forma das regras (`schema.ts`), ou `null`. */
async function lerContratoPlano(id: string): Promise<ContratoPlano | null> {
  const [row, partes] = await Promise.all([
    queryOne<ContratoRow>(`SELECT ${CONTRATO_COLS} FROM contratos WHERE id = @p0`, [id]),
    query<ParteRow>(
      `SELECT pessoa_id AS pessoaId, papel FROM contrato_partes WHERE contrato_id = @p0`,
      [id],
    ),
  ]);
  return row ? planificarContrato(mapContrato(row, partes)) : null;
}

/** Moeda, país e índice: existem e estão ativos quando o vínculo é NOVO. */
async function exigirCadastrosDeApoio(
  antes: Partial<ContratoPlano> | null,
  novo: Partial<ContratoPlano>,
): Promise<void> {
  const apoio = [
    ["moedaId", "moedas", "Moeda"],
    ["paisOrigemId", "paises", "País de origem"],
    ["indiceReajusteId", "indices_reajuste", "Índice de reajuste"],
  ] as const;
  for (const [campo, tabela, rotulo] of apoio) {
    if (!(campo in novo)) continue;
    await exigirAtivo(tabela, novo[campo] || null, rotulo, antes ? (antes[campo] ?? null) : null);
  }
}

/**
 * Pessoas que ENTRAM no contrato existem e estão ativas. As que já estavam
 * continuam, mesmo inativas (decisão de 26/11/2026: o que já aponta para um
 * inativo continua salvando).
 */
async function exigirPartesNovasAtivas(
  antes: ContratoPlano | null,
  novo: ContratoPlano,
): Promise<void> {
  const ja = new Set((antes?.partes ?? []).map((parte) => parte.pessoaId));
  const entram = [...new Set(novo.partes.map((parte) => parte.pessoaId))].filter(
    (id) => !ja.has(id),
  );
  if (!entram.length) return;
  const linhas = await query<{ id: string; status: string }>(
    `SELECT id, status FROM pessoas WHERE id IN (SELECT value FROM OPENJSON(@p0))`,
    [JSON.stringify(entram)],
  );
  const status = new Map(linhas.map((linha) => [linha.id, linha.status]));
  const faltam = entram.filter((id) => !status.has(id));
  if (faltam.length)
    throw new ErroHttp(400, `Envolvidos: pessoa não encontrada (${faltam.join(", ")}).`);
  if (entram.some((id) => status.get(id) !== "ATIVO"))
    throw new ErroHttp(400, "Envolvidos: pessoa inativa não pode ser incluída no contrato.");
}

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
    (marcador) => `exists (SELECT 1 FROM contrato_partes cp JOIN pessoas pe ON pe.id = cp.pessoa_id
                     WHERE cp.contrato_id = c.id AND lower(pe.nome) like ${marcador} escape '\\')`,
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
function chaveIrmaoContrato(contrato: {
  tipoContrato: string;
  numeroContrato: string;
  contratadaId: string | null;
}): string | null {
  const numero = contrato.numeroContrato.trim().toLowerCase();
  if (!numero || /^s\s*\/?\s*n\.?(º|o)?$/.test(numero) || numero === "sn" || numero === "-")
    return null;
  const contratada =
    contrato.tipoContrato === "SERVICOS_ARTISTICOS" ? (contrato.contratadaId ?? "") : "";
  return `${contrato.tipoContrato}|${numero}|${contratada}`;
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
      const rows: ContratoLinha[] = pagina.rows.map((linha) => ({
        id: linha.id,
        tipoContrato: linha.tipoContrato,
        numeroContrato: linha.numeroContrato,
        numeroContratoSUse: linha.numeroContratoSUse ?? undefined,
        numeroContratoSUseLicenciamento: linha.numeroContratoSUseLicenciamento ?? undefined,
        envolvidos: linha.envolvidos ?? "",
        inicioVigencia: linha.inicioVigencia,
        terminoVigencia: linha.terminoVigencia,
        dataAssinatura: linha.dataAssinatura,
        moedaCodigo: linha.moedaCodigo ?? "",
        paisNome: linha.paisNome ?? "",
        status: linha.status,
        criadoEm: linha.criadoEm.toISOString(),
      }));

      // Irmãos: só os números da página são procurados; o agrupamento final é
      // o de sempre, em TS, com a chave exata.
      const numeros = [
        ...new Set(
          pagina.rows
            .filter((linha) => chaveIrmaoContrato(linha))
            .map((linha) => linha.numeroContrato.trim().toLowerCase()),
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
          candidatos.map((candidato) => ({
            ...candidato,
            criadoEm: candidato.criadoEm.toISOString(),
          })),
          chaveIrmaoContrato,
        );
        for (const linha of rows) {
          const grupo = grupos.get(linha.id);
          if (grupo)
            irmaos[linha.id] = grupo.map((irmao) => ({
              id: irmao.id,
              criadoEm: irmao.criadoEm,
              dataAssinatura: irmao.dataAssinatura,
              numeroContratoSUse: irmao.numeroContratoSUse ?? undefined,
              numeroContratoSUseLicenciamento: irmao.numeroContratoSUseLicenciamento ?? undefined,
              contratadaNome: irmao.contratadaNome ?? undefined,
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
    return rows.map((linha) => ({ value: linha.id, label: linha.numero }));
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
      .filter(
        (linha) =>
          linha.tipoCadastro === "PF_BRASILEIRA" || linha.tipoCadastro === "PF_ESTRANGEIRA",
      )
      .map((linha) => ({ value: linha.pessoaId, label: linha.nome }));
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
      .filter(
        (linha) =>
          linha.tipoCadastro === "PF_BRASILEIRA" || linha.tipoCadastro === "PF_ESTRANGEIRA",
      )
      .map((linha) => ({ contratoId: linha.contratoId, value: linha.pessoaId, label: linha.nome }));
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
    return rows.map((linha) => ({ value: linha.id, label: linha.numero }));
  });

/** Campos que a grade (e o ativar/inativar) grava por aqui. */
const CAMPOS_POR_CAMPO = Object.keys(CONTRATO_DB_COL).filter((campo) => campo !== "tipoContrato");

const PERCENTUAIS = new Set([
  "percentualSobreVenda",
  "percentualSobreVendaParcial",
  "percentualSobreReexibicao",
  "percentualSobreReexibicaoParcial",
]);

/**
 * O percentual chega como número (lido do banco) ou como TEXTO exato
 * ("12.3456789012", ver `gravar-celula.ts`). A regra lê o número; a gravação
 * continua com o valor como veio, sem perder casas.
 */
function percentualParaRegra(valor: unknown): unknown {
  if (valor === null || valor === "") return null;
  if (typeof valor === "string") {
    const texto = valor.trim();
    return /^-?\d+(\.\d+)?$/.test(texto) ? Number(texto) : Number.NaN;
  }
  return valor;
}

/**
 * Atualiza CAMPOS de um contrato, sem exigir o objeto inteiro.
 *
 * Espelha `updateProdutoFields` e `updatePessoaFields`, que já existiam. O
 * contrato não tinha equivalente, então a edição pela grade precisava do objeto
 * completo — e por isso a tela de Conexos carregava `listContratos()` inteiro só
 * para achar um por id. Ver F7.1 da auditoria.
 *
 * Vários destes campos são INSUMO do RF007 (venda bruta, percentuais,
 * instrumento). Quando um deles muda, os conexos do contrato são recalculados
 * aqui mesmo, como em `upsertContrato`. Até a 1.2.1 isso ficava "a cargo de
 * quem chama", e a grade, que é quem chama, não recalculava: a Taxa de
 * conversão (então do contrato) mudava na célula e o Valor bruto em R$ (e tudo
 * o que vem dele) seguia com a taxa antiga.
 *
 * 1.4.31: as regras do formulário valem aqui também, só para os campos que
 * mudam (e as cruzadas que eles tocam, lidas com o contrato atual). A grade
 * passa a recusar o que o formulário recusa.
 */
export const updateContratoFields = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().min(1), patch: z.record(z.string(), z.unknown()) }))
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("contratos.alterar");
    // O tipo muda o papel das partes e o financeiro; na grade ele passa por
    // `alterarTipoContratoDoConexo`, que trata tudo isso. Até a 1.4.30 este
    // patch trocava só a coluna.
    if (Object.hasOwn(data.patch, "tipoContrato"))
      throw new ErroHttp(
        400,
        "O tipo do contrato não é alterado por aqui: use o cadastro do contrato ou a coluna de tipo na grade.",
      );
    // Até a 1.4.30 a chave desconhecida era ignorada em silêncio; agora é
    // recusada, para quem chama saber que nada foi gravado.
    exigirSoCampos(data.patch, CAMPOS_POR_CAMPO, "Contrato");
    const patch = Object.fromEntries(
      Object.entries(data.patch).filter(([, valor]) => valor !== undefined),
    );
    if (!Object.keys(patch).length) return { ok: true, campos: 0 };

    const antes = await lerContratoPlano(data.id);
    if (!antes) throw new ErroHttp(404, "Contrato não encontrado.");
    if (antes.tipoContrato === "VENDA" && Object.hasOwn(patch, "numeroContrato"))
      throw new ErroHttp(
        400,
        "Em contrato de venda o número é o instrumento de licenciamento: altere o instrumento.",
      );
    const paraRegra: Record<string, unknown> = {};
    for (const [campo, valor] of Object.entries(patch))
      paraRegra[campo] = PERCENTUAIS.has(campo) ? percentualParaRegra(valor) : valor;
    const { valores } = exigirAlteradosValidos<ContratoPlano>(
      CAMPOS_CONTRATO,
      antes,
      { ...antes, ...(paraRegra as Partial<ContratoPlano>) },
      { cruzadas: REGRAS_CRUZADAS_CONTRATO, rotulos: ROTULOS_CONTRATO },
    );
    await exigirCadastrosDeApoio(antes, paraRegra as Partial<ContratoPlano>);

    const gravar: Record<string, unknown> = {};
    for (const campo of Object.keys(patch)) {
      // Percentual: o valor exato do pedido. Texto: o aparado pela regra.
      gravar[campo] = PERCENTUAIS.has(campo)
        ? patch[campo]
        : ((valores as Record<string, unknown>)[campo] ?? null);
    }
    // Na venda o número acompanha o instrumento, como no cadastro.
    if (antes.tipoContrato === "VENDA" && typeof gravar.instrumentoLicenciamento === "string")
      gravar.numeroContrato = gravar.instrumentoLicenciamento;

    const sets: string[] = [];
    const params: unknown[] = [data.id];
    const colunas: string[] = [];
    for (const [chave, valor] of Object.entries(gravar)) {
      const col = CONTRATO_DB_COL[chave];
      colunas.push(col);
      if (CONTRATO_FLOAT.has(col)) {
        params.push(paramDecimal(valor));
        sets.push(atribuirDecimal(col, `@p${params.length - 1}`, valor));
        continue;
      }
      params.push(valor);
      sets.push(`${col} = @p${params.length - 1}`);
    }
    params.push(new Date());
    sets.push(`atualizado_em = @p${params.length - 1}`);
    // Gravação e histórico na mesma transação (1.4.30); o recálculo fica fora.
    // Origem padrão ("tela"): esta função serve à grade E ao ativar/inativar da
    // lista de contratos, e o pedido não diz de qual veio.
    await comHistorico(historicoDoContrato(sessao, data.id), (executor) =>
      executor.execute(`UPDATE contratos SET ${sets.join(", ")} WHERE id = @p0`, params),
    );
    // Só quando o campo entra no cálculo: trocar a vigência ou o status não
    // custa um recálculo de todos os conexos do contrato.
    const { COLUNAS_DE_CONTRATO_NO_CALCULO } = await import("@/lib/conexos/insumos-rf007");
    if (colunas.some((coluna) => COLUNAS_DE_CONTRATO_NO_CALCULO.has(coluna))) {
      const { recalcularConexos } = await import("@/lib/conexos/recalculo");
      await recalcularConexos({ tipo: "contrato", contratoId: data.id });
    }
    return { ok: true, campos: sets.length - 1 };
  });

/**
 * O financeiro no UPDATE do upsert (@p14..@p17, na ordem de `contratoParams`).
 *
 * O formulário manda TODOS os campos, inclusive os que a pessoa não tocou — e
 * manda como `number`, lido do banco. `atribuirDecimal` mantém o valor exato
 * gravado quando o número é o mesmo na precisão do `number`; sem isso, abrir e
 * salvar o contrato arredondaria no 16º dígito (DECIMAL(28,10), migração 019).
 * Os parâmetros são números aqui, então a guarda vale para todos.
 */
const FINANCEIRO_SET = [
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
    const { sessao, existe } = await exigirInclusaoOuAlteracao(
      "contratos",
      data.id,
      "contratos.incluir",
      "contratos.alterar",
    );
    // As regras do formulário (1.4.31): na inclusão, todas; na edição, só os
    // campos alterados — o contrato da carga sem vigência continua editável
    // em tudo o que não for a vigência.
    const antes = existe ? await lerContratoPlano(data.id) : null;
    const { contrato, falhas } = validarContrato(antes, data);
    recusarSeHouverFalhas(falhas, ROTULOS_CONTRATO);
    await exigirCadastrosDeApoio(antes, contrato);
    await exigirPartesNovasAtivas(antes, contrato);

    const valores = contratoParams(data.id, contrato, new Date());
    // A mesma transação de sempre, agora com o histórico (1.4.30): contrato e
    // partes fotografados antes e depois, para a troca de partes aparecer.
    await comHistorico(historicoDoContrato(sessao, data.id), async (tx) => {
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
                atualizado_em = @p19
          WHERE id = @p0;
         IF @@ROWCOUNT = 0
           INSERT INTO contratos
             (id, tipo_contrato, numero_contrato, instrumento_licenciamento,
              numero_contrato_suse_licenciamento, numero_contrato_suse,
              inicio_vigencia, termino_vigencia, indice_reajuste_id, moeda_id,
              pais_origem_id, data_assinatura, observacoes, status,
              percentual_sobre_venda, percentual_sobre_venda_parcial,
              percentual_sobre_reexibicao, percentual_sobre_reexibicao_parcial,
              criado_em, atualizado_em)
           VALUES
             (@p0, @p1, @p2, @p3, @p4, @p5, @p6, @p7, @p8, @p9, @p10, @p11, @p12,
              @p13, @p14, @p15, @p16, @p17, @p18, @p19);`,
        valores,
      );
      // Substitui as partes do contrato (mesma lógica do original: apaga e reinsere).
      await tx.execute(`DELETE FROM contrato_partes WHERE contrato_id = @p0`, [data.id]);
      if (contrato.partes.length > 0) {
        const params: unknown[] = [];
        const valuesSql = contrato.partes
          .map((parte, i) => {
            const base = params.length;
            params.push(`cp-${data.id}-${i}`, data.id, parte.pessoaId, parte.papel);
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
    const sessao = await exigirPermissao("contratos.excluir");
    // Em uso: recusa dizendo POR QUEM (1.4.31). Antes o banco recusava pela
    // chave estrangeira, e a tela só sabia que "está em uso em algum lugar".
    const uso = await queryOne<{ conexos: number; elenco: number; licenciamentos: number }>(
      `SELECT (SELECT count(*) FROM conexos c
                WHERE c.contrato_id = @p0
                   OR c.licenciamento_id IN (SELECT l.id FROM licenciamentos l
                                              WHERE l.contrato_id = @p0)) AS conexos,
              (SELECT count(*) FROM elenco_items WHERE contrato_id = @p0) AS elenco,
              (SELECT count(*) FROM licenciamentos WHERE contrato_id = @p0) AS licenciamentos`,
      [data.id],
    );
    const usos = (
      [
        [uso?.conexos, "conexo(s)"],
        [uso?.elenco, "integrante(s) de elenco"],
        [uso?.licenciamentos, "licenciamento(s) de produto"],
      ] as const
    )
      .filter(([quantidade]) => Number(quantidade ?? 0) > 0)
      .map(([quantidade, rotulo]) => `${Number(quantidade).toLocaleString("pt-BR")} ${rotulo}`);
    if (usos.length)
      throw new ErroHttp(
        409,
        `Não é possível excluir: o contrato está em uso por ${usos.join(", ")}. Inative-o em vez de excluir.`,
      );
    // contrato_partes tem ON DELETE CASCADE → os filhos somem junto. O "antes"
    // do histórico já traz as partes, então a exclusão registra quem eram.
    await comHistorico(historicoDoContrato(sessao, data.id), (executor) =>
      executor.execute(`DELETE FROM contratos WHERE id = @p0`, [data.id]),
    );
  });

// `bulkInsertContratos` saiu na 1.4.31: ninguém chamava (a importação grava
// por `conexos/import-contratos.ts`), e era uma porta para gravar contratos em
// massa sem regra nenhuma.
