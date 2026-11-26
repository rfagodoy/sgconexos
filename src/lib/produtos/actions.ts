import { atribuirDecimal, COLUNAS_DECIMAL } from "@/lib/decimal-sql";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query, queryOne, execute, bulkInsertRows, type BulkColumn } from "@/db/client";
import {
  exigirPermissao,
  ErroHttp,
  exigirInclusaoOuAlteracao,
  type Sessao,
} from "@/lib/auth/sessao";
import { comHistorico, executorDireto, registrarInclusoes } from "@/lib/historico/registrar";
import { fotografiasDeProdutos, historicoDoProduto } from "./historico";
import type {
  Produto,
  ProdutoLinha,
  IrmaoProduto,
  ElencoItem,
  LicenciamentoItem,
  ReexibicaoItem,
  StatusProduto,
} from "./types";
import { consultaPaginaSchema, type PaginaCadastro } from "@/lib/cadastros/pagina";
import {
  consultarPagina,
  dataComoTela,
  listaJson,
  type DefinicaoLista,
} from "@/lib/cadastros/pagina-sql";
import { ParamBag } from "@/lib/conexos/filter-sql";
import { agruparIrmaos } from "@/lib/irmaos";

/** Escapa curingas do LIKE para que o termo do usuário case literalmente. */
function escapeLike(texto: string): string {
  return texto.replace(/[\\%_]/g, (caractere) => `\\${caractere}`);
}

// ─── Schemas ─────────────────────────────────────────────────────────────────

const elencoItemSchema = z.object({
  id: z.string(),
  contratoId: z.string(),
  pessoaId: z.string(),
  funcaoId: z.string(),
  papel: z.string(),
  fotos: z.array(z.string()).optional().nullable(),
});

const licenciamentoSchema = z.object({
  id: z.string(),
  contratoId: z.string().optional().nullable(),
  orcamentoId: z.string().optional().nullable(),
  ordem: z.string().optional().nullable(),
  dataBase: z.string().optional().nullable(),
  observacoes: z.string().optional().nullable(),
});

const reexibicaoSchema = z.object({
  id: z.string(),
  data: z.string(),
  orcamentoId: z.string().optional().nullable(),
  ordem: z.string().optional().nullable(),
  dataBase: z.string().optional().nullable(),
  canal: z.string().optional().nullable(),
  horario: z.string().optional().nullable(),
  observacoes: z.string().optional().nullable(),
});

const produtoSchema = z.object({
  id: z.string(),
  // Opcional: importação pode criar produto sem tipo de obra (vazio/null).
  tipoObraId: z.string().optional().nullable(),
  titulo: z.string(),
  numeroCapitulos: z.number(),
  dataInicioGravacao: z.string(),
  dataFimGravacao: z.string(),
  dataInicioExibicao: z.string(),
  dataFimExibicao: z.string(),
  elenco: z.array(elencoItemSchema),
  licenciamentos: z.array(licenciamentoSchema),
  reexibicoes: z.array(reexibicaoSchema),
  status: z.enum(["RASCUNHO", "ATIVO", "INATIVO"]),
  criadoEm: z.string(),
  atualizadoEm: z.string(),
});

const idSchema = z.object({ id: z.string() });

// ─── Tipos de linha (resultado das SELECTs com alias para camelCase) ───────────
//
// As colunas físicas (snake_case do init.sql) são aliased no SQL para o
// camelCase que o domínio espera. Os timestamps DATETIMEOFFSET voltam como Date;
// INT/FLOAT como number; `fotos` é NVARCHAR(MAX) com JSON serializado.

type ProdutoRow = {
  id: string;
  tipoObraId: string | null;
  titulo: string;
  numeroCapitulos: number;
  dataInicioGravacao: string;
  dataFimGravacao: string;
  dataInicioExibicao: string;
  dataFimExibicao: string;
  status: string;
  criadoEm: Date;
  atualizadoEm: Date;
};

type ElencoRow = {
  id: string;
  produtoId: string;
  contratoId: string;
  pessoaId: string;
  funcaoId: string;
  papel: string;
  fotos: string | null; // JSON array
};

type LicRow = {
  id: string;
  produtoId: string;
  contratoId: string | null;
  orcamentoId: string | null;
  ordem: string | null;
  dataBase: string | null;
  observacoes: string | null;
};

type ReexRow = {
  id: string;
  produtoId: string;
  data: string;
  orcamentoId: string | null;
  ordem: string | null;
  dataBase: string | null;
  canal: string | null;
  horario: string | null;
  observacoes: string | null;
};

// Listas de colunas (físico → camelCase) reutilizadas pelas leituras.
const PRODUTO_COLS = `id, tipo_obra_id AS tipoObraId, titulo, numero_capitulos AS numeroCapitulos,
       data_inicio_gravacao AS dataInicioGravacao, data_fim_gravacao AS dataFimGravacao,
       data_inicio_exibicao AS dataInicioExibicao, data_fim_exibicao AS dataFimExibicao,
       status,
       criado_em AS criadoEm, atualizado_em AS atualizadoEm`;

const ELENCO_COLS = `id, produto_id AS produtoId, contrato_id AS contratoId, pessoa_id AS pessoaId,
       funcao_id AS funcaoId, papel, fotos`;

const LIC_COLS = `id, produto_id AS produtoId, contrato_id AS contratoId, orcamento_id AS orcamentoId,
       ordem, data_base AS [dataBase], observacoes`;

const REEX_COLS = `id, produto_id AS produtoId, data, orcamento_id AS orcamentoId, ordem,
       data_base AS [dataBase], canal, horario, observacoes`;

// ─── Helpers ─────────────────────────────────────────────────────────────────

function mapElenco(row: ElencoRow): ElencoItem {
  const fotos: string[] = row.fotos ? (JSON.parse(row.fotos) as string[]) : [];
  return {
    id: row.id,
    contratoId: row.contratoId,
    pessoaId: row.pessoaId,
    funcaoId: row.funcaoId,
    papel: row.papel,
    fotos: fotos.length > 0 ? fotos : undefined,
  };
}

function mapLicenciamento(row: LicRow): LicenciamentoItem {
  return {
    id: row.id,
    contratoId: row.contratoId ?? undefined,
    orcamentoId: row.orcamentoId ?? undefined,
    ordem: row.ordem ?? undefined,
    dataBase: row.dataBase ?? undefined,
    observacoes: row.observacoes ?? undefined,
  };
}

function mapReexibicao(row: ReexRow): ReexibicaoItem {
  return {
    id: row.id,
    data: row.data,
    orcamentoId: row.orcamentoId ?? undefined,
    ordem: row.ordem ?? undefined,
    dataBase: row.dataBase ?? undefined,
    canal: row.canal ?? undefined,
    horario: row.horario ?? undefined,
    observacoes: row.observacoes ?? undefined,
  };
}

function mapProduto(
  row: ProdutoRow,
  elenco: ElencoRow[],
  lics: LicRow[],
  reex: ReexRow[],
): Produto {
  return {
    id: row.id,
    tipoObraId: row.tipoObraId ?? undefined,
    titulo: row.titulo,
    numeroCapitulos: row.numeroCapitulos,
    dataInicioGravacao: row.dataInicioGravacao,
    dataFimGravacao: row.dataFimGravacao,
    dataInicioExibicao: row.dataInicioExibicao,
    dataFimExibicao: row.dataFimExibicao,
    elenco: elenco.map(mapElenco),
    licenciamentos: lics.map(mapLicenciamento),
    reexibicoes: reex.map(mapReexibicao),
    status: row.status as StatusProduto,
    criadoEm: row.criadoEm.toISOString(),
    atualizadoEm: row.atualizadoEm.toISOString(),
  };
}

// ─── Server functions ─────────────────────────────────────────────────────────

// ─── Lista paginada no servidor (1.1.13) ─────────────────────────────────────
//
// Substitui `listProdutos`, que trazia TODOS os produtos com TODOS os filhos —
// 4 consultas sem WHERE, 11,35 s e 46,4 MB com 200 mil conexos importados. A
// lista não mostra elenco, licenciamentos nem reexibições: quem precisa deles é
// o detalhe, que lê um produto só (`getProdutoById`).

const LISTA_PRODUTOS: DefinicaoLista = {
  from: "produtos pr LEFT JOIN tipos_obra t ON t.id = pr.tipo_obra_id",
  colunas: {
    titulo: { sql: "pr.titulo", tipo: "text" },
    tipoObra: { sql: "t.nome", tipo: "enum" },
    numeroCapitulos: { sql: "pr.numero_capitulos", tipo: "number" },
    dataInicioGravacao: { sql: "pr.data_inicio_gravacao", tipo: "date" },
    dataFimGravacao: { sql: "pr.data_fim_gravacao", tipo: "date" },
    dataInicioExibicao: { sql: "pr.data_inicio_exibicao", tipo: "date" },
    dataFimExibicao: { sql: "pr.data_fim_exibicao", tipo: "date" },
    status: { sql: "pr.status", tipo: "enum" },
  },
  busca: [
    "pr.titulo",
    "t.nome",
    "pr.status",
    // "120" acha a obra de 120 capítulos, como na busca antiga (sobre o texto).
    "convert(nvarchar(60), cast(pr.numero_capitulos as float))",
    dataComoTela("pr.data_inicio_gravacao"),
    dataComoTela("pr.data_fim_gravacao"),
    dataComoTela("pr.data_inicio_exibicao"),
    dataComoTela("pr.data_fim_exibicao"),
  ],
  ordemPadrao: "pr.titulo",
  desempate: "pr.id",
};

const PRODUTO_LINHA_COLS = `pr.id, pr.titulo, pr.tipo_obra_id AS tipoObraId, t.nome AS tipoObraNome,
       pr.numero_capitulos AS numeroCapitulos,
       pr.data_inicio_gravacao AS dataInicioGravacao, pr.data_fim_gravacao AS dataFimGravacao,
       pr.data_inicio_exibicao AS dataInicioExibicao, pr.data_fim_exibicao AS dataFimExibicao,
       pr.status, pr.criado_em AS criadoEm`;

/** Chave dos "irmãos": a MESMA da lista antiga (título aparado, em minúsculas). */
const chaveIrmaoProduto = (titulo: string) => titulo.trim().toLowerCase() || null;

export const listProdutosPagina = createServerFn({ method: "POST" })
  .validator(consultaPaginaSchema)
  .handler(
    async ({
      data,
    }): Promise<PaginaCadastro<ProdutoLinha> & { irmaos: Record<string, IrmaoProduto[]> }> => {
      await exigirPermissao("produtos.visualizar");
      type Linha = Omit<ProdutoLinha, "criadoEm" | "tipoObraId" | "tipoObraNome"> & {
        tipoObraId: string | null;
        tipoObraNome: string | null;
        criadoEm: Date;
      };
      const pagina = await consultarPagina<Linha>(LISTA_PRODUTOS, PRODUTO_LINHA_COLS, data);
      const rows: ProdutoLinha[] = pagina.rows.map((linha) => ({
        ...linha,
        tipoObraId: linha.tipoObraId ?? undefined,
        tipoObraNome: linha.tipoObraNome ?? "",
        criadoEm: linha.criadoEm.toISOString(),
      }));

      // Irmãos (obras de mesmo título): antes saíam de agrupar a tabela inteira
      // no navegador. Agora só se buscam os títulos da página.
      const chaves = [
        ...new Set(
          rows
            .map((linha) => chaveIrmaoProduto(linha.titulo))
            .filter((chave): chave is string => !!chave),
        ),
      ];
      const irmaos: Record<string, IrmaoProduto[]> = {};
      if (chaves.length) {
        const bag = new ParamBag();
        const candidatos = await query<{
          id: string;
          titulo: string;
          criadoEm: Date;
          numeroCapitulos: number;
          tipoObraId: string | null;
          dataInicioGravacao: string;
        }>(
          `SELECT id, titulo, criado_em AS criadoEm, numero_capitulos AS numeroCapitulos,
                  tipo_obra_id AS tipoObraId, data_inicio_gravacao AS dataInicioGravacao
             FROM produtos
            WHERE lower(ltrim(rtrim(titulo))) IN ${listaJson(bag, chaves)}`,
          bag.params,
        );
        // O agrupamento final é o de sempre, em TS, com a chave exata: o SQL só
        // trouxe os candidatos.
        const grupos = agruparIrmaos(
          candidatos.map((candidato) => ({
            ...candidato,
            criadoEm: candidato.criadoEm.toISOString(),
          })),
          (candidato) => chaveIrmaoProduto(candidato.titulo),
        );
        for (const linha of rows) {
          const grupo = grupos.get(linha.id);
          if (grupo)
            irmaos[linha.id] = grupo.map((irmao) => ({
              id: irmao.id,
              criadoEm: irmao.criadoEm,
              numeroCapitulos: irmao.numeroCapitulos,
              tipoObraId: irmao.tipoObraId ?? undefined,
              dataInicioGravacao: irmao.dataInicioGravacao,
            }));
        }
      }
      return { ...pagina, rows, irmaos };
    },
  );

export const getProdutoById = createServerFn({ method: "GET" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await exigirPermissao("produtos.visualizar");
    const [produtoRows, elencoRows, licRows, reexRows] = await Promise.all([
      query<ProdutoRow>(`SELECT ${PRODUTO_COLS} FROM produtos WHERE id = @p0`, [data.id]),
      query<ElencoRow>(`SELECT ${ELENCO_COLS} FROM elenco_items WHERE produto_id = @p0`, [data.id]),
      query<LicRow>(`SELECT ${LIC_COLS} FROM licenciamentos WHERE produto_id = @p0`, [data.id]),
      query<ReexRow>(`SELECT ${REEX_COLS} FROM reexibicoes WHERE produto_id = @p0`, [data.id]),
    ]);
    const row = produtoRows[0];
    return row ? mapProduto(row, elencoRows, licRows, reexRows) : null;
  });

export const upsertProduto = createServerFn({ method: "POST" })
  .validator(produtoSchema)
  .handler(async ({ data }) => {
    const { sessao } = await exigirInclusaoOuAlteracao(
      "produtos",
      data.id,
      "produtos.incluir",
      "produtos.alterar",
    );
    // A mesma transação de sempre, agora com o histórico (1.4.30): produto e
    // filhos fotografados antes e depois. Se a remoção de um filho em uso for
    // recusada (409), nada é gravado — nem o histórico.
    await comHistorico(historicoDoProduto(sessao, data.id), async (tx) => {
      // ── PRODUTO (upsert por id; preserva criado_em) ──
      await tx.execute(
        `UPDATE produtos
            SET tipo_obra_id = @p1, titulo = @p2, ${atribuirDecimal("numero_capitulos", "@p3", 0)},
                data_inicio_gravacao = @p4, data_fim_gravacao = @p5,
                data_inicio_exibicao = @p6, data_fim_exibicao = @p7,
                status = @p8, atualizado_em = @p10
          WHERE id = @p0;
         IF @@ROWCOUNT = 0
           INSERT INTO produtos (id, tipo_obra_id, titulo, numero_capitulos,
                                 data_inicio_gravacao, data_fim_gravacao,
                                 data_inicio_exibicao, data_fim_exibicao,
                                 status, criado_em, atualizado_em)
           VALUES (@p0, @p1, @p2, @p3, @p4, @p5, @p6, @p7, @p8, @p9, @p10);`,
        [
          data.id,
          data.tipoObraId || null,
          data.titulo,
          data.numeroCapitulos,
          data.dataInicioGravacao,
          data.dataFimGravacao,
          data.dataInicioExibicao,
          data.dataFimExibicao,
          data.status,
          new Date(data.criadoEm),
          new Date(data.atualizadoEm),
        ],
      );

      // Sub-itens por DIFF: faz upsert dos que ficam/entram e remove só os que
      // saíram. NÃO apaga tudo para reinserir — apagar um filho referenciado por
      // conexos (elenco_item_id / licenciamento_id / reexibicao_id, FK NO ACTION)
      // abortaria a transação e impediria até editar o título de um produto que
      // já gerou conexos. Remover um filho ainda em uso é bloqueado com mensagem.

      // Monta a lista de placeholders @p0..@pN para um IN (...) com `items`.
      const inList = (items: readonly unknown[]) =>
        items.length > 0 ? items.map((_, i) => `@p${i}`).join(", ") : "NULL";

      // ── ELENCO ──
      const elencoCompleto = data.elenco.filter(
        (membro) => membro.contratoId && membro.pessoaId && membro.funcaoId,
      );
      const incomingElenco = new Set(elencoCompleto.map((membro) => membro.id));
      const existingElenco = await tx.query<{ id: string }>(
        `SELECT id FROM elenco_items WHERE produto_id = @p0`,
        [data.id],
      );
      const removedElenco = existingElenco
        .map((linha) => linha.id)
        .filter((id) => !incomingElenco.has(id));
      if (removedElenco.length > 0) {
        const used = await tx.query<{ id: string }>(
          `SELECT TOP (1) id FROM conexos WHERE elenco_item_id IN (${inList(removedElenco)})`,
          removedElenco,
        );
        if (used.length > 0) {
          throw new ErroHttp(
            409,
            "Não é possível remover um integrante do elenco que já possui conexos vinculados. Estorne ou exclua os conexos correspondentes antes.",
          );
        }
        await tx.execute(
          `DELETE FROM elenco_items WHERE id IN (${inList(removedElenco)})`,
          removedElenco,
        );
      }
      for (const membro of elencoCompleto) {
        await tx.execute(
          `UPDATE elenco_items
              SET contrato_id = @p1, pessoa_id = @p2, funcao_id = @p3, papel = @p4, fotos = @p5
            WHERE id = @p0;
           IF @@ROWCOUNT = 0
             INSERT INTO elenco_items (id, produto_id, contrato_id, pessoa_id, funcao_id, papel, fotos)
             VALUES (@p0, @p6, @p1, @p2, @p3, @p4, @p5);`,
          [
            membro.id,
            membro.contratoId,
            membro.pessoaId,
            membro.funcaoId,
            membro.papel,
            JSON.stringify(membro.fotos ?? []),
            data.id,
          ],
        );
      }

      // ── LICENCIAMENTOS ──
      const incomingLic = new Set(data.licenciamentos.map((lic) => lic.id));
      const existingLic = await tx.query<{ id: string }>(
        `SELECT id FROM licenciamentos WHERE produto_id = @p0`,
        [data.id],
      );
      const removedLic = existingLic.map((linha) => linha.id).filter((id) => !incomingLic.has(id));
      if (removedLic.length > 0) {
        const used = await tx.query<{ id: string }>(
          `SELECT TOP (1) id FROM conexos WHERE licenciamento_id IN (${inList(removedLic)})`,
          removedLic,
        );
        if (used.length > 0) {
          throw new ErroHttp(
            409,
            "Não é possível remover um licenciamento que já possui conexos vinculados. Estorne ou exclua os conexos correspondentes antes.",
          );
        }
        await tx.execute(
          `DELETE FROM licenciamentos WHERE id IN (${inList(removedLic)})`,
          removedLic,
        );
      }
      for (const lic of data.licenciamentos) {
        await tx.execute(
          `UPDATE licenciamentos
              SET contrato_id = @p1, orcamento_id = @p2, ordem = @p3, data_base = @p4, observacoes = @p5
            WHERE id = @p0;
           IF @@ROWCOUNT = 0
             INSERT INTO licenciamentos (id, produto_id, contrato_id, orcamento_id, ordem, data_base, observacoes)
             VALUES (@p0, @p6, @p1, @p2, @p3, @p4, @p5);`,
          [
            lic.id,
            lic.contratoId ?? null,
            lic.orcamentoId ?? null,
            lic.ordem ?? null,
            lic.dataBase ?? null,
            lic.observacoes ?? null,
            data.id,
          ],
        );
      }

      // ── REEXIBIÇÕES ──
      const incomingReex = new Set(data.reexibicoes.map((reexibicao) => reexibicao.id));
      const existingReex = await tx.query<{ id: string }>(
        `SELECT id FROM reexibicoes WHERE produto_id = @p0`,
        [data.id],
      );
      const removedReex = existingReex
        .map((linha) => linha.id)
        .filter((id) => !incomingReex.has(id));
      if (removedReex.length > 0) {
        const used = await tx.query<{ id: string }>(
          `SELECT TOP (1) id FROM conexos WHERE reexibicao_id IN (${inList(removedReex)})`,
          removedReex,
        );
        if (used.length > 0) {
          throw new ErroHttp(
            409,
            "Não é possível remover uma reexibição que já possui conexos vinculados. Estorne ou exclua os conexos correspondentes antes.",
          );
        }
        await tx.execute(
          `DELETE FROM reexibicoes WHERE id IN (${inList(removedReex)})`,
          removedReex,
        );
      }
      for (const reexibicao of data.reexibicoes) {
        await tx.execute(
          `UPDATE reexibicoes
              SET data = @p1, orcamento_id = @p2, ordem = @p3, data_base = @p4,
                  canal = @p5, horario = @p6, observacoes = @p7
            WHERE id = @p0;
           IF @@ROWCOUNT = 0
             INSERT INTO reexibicoes (id, produto_id, data, orcamento_id, ordem, data_base,
                                      canal, horario, observacoes)
             VALUES (@p0, @p8, @p1, @p2, @p3, @p4, @p5, @p6, @p7);`,
          [
            reexibicao.id,
            reexibicao.data,
            reexibicao.orcamentoId ?? null,
            reexibicao.ordem ?? null,
            reexibicao.dataBase ?? null,
            reexibicao.canal ?? null,
            reexibicao.horario ?? null,
            reexibicao.observacoes ?? null,
            data.id,
          ],
        );
      }
    });
  });

export const deleteProdutoById = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("produtos.excluir");
    // Os filhos somem por ON DELETE CASCADE; o "antes" do histórico os registra.
    await comHistorico(historicoDoProduto(sessao, data.id), (executor) =>
      executor.execute(`DELETE FROM produtos WHERE id = @p0`, [data.id]),
    );
  });

// ── Updates PARCIAIS por id (edição inline a partir do grid de Conexos) ───────
// Atualizam APENAS as colunas escalares informadas, sem tocar nos filhos
// (elenco/licenciamentos/reexibições). O upsert completo faz delete+reinsert
// dos filhos, o que viola a FK conexos→elenco_items (NO ACTION) quando há
// conexos referenciando o elenco — por isso a edição inline usa estes updates.

const produtoFieldsSchema = z
  .object({
    tipoObraId: z.string(),
    titulo: z.string(),
    numeroCapitulos: z.number(),
    dataInicioGravacao: z.string(),
    dataFimGravacao: z.string(),
    dataInicioExibicao: z.string(),
    dataFimExibicao: z.string(),
    status: z.enum(["RASCUNHO", "ATIVO", "INATIVO"]),
  })
  .partial();

// Mapas camelCase (chave do patch) → coluna física, por tabela.
const PRODUTO_COL_MAP: Record<string, string> = {
  tipoObraId: "tipo_obra_id",
  titulo: "titulo",
  numeroCapitulos: "numero_capitulos",
  dataInicioGravacao: "data_inicio_gravacao",
  dataFimGravacao: "data_fim_gravacao",
  dataInicioExibicao: "data_inicio_exibicao",
  dataFimExibicao: "data_fim_exibicao",
  status: "status",
};

const LIC_COL_MAP: Record<string, string> = {
  contratoId: "contrato_id",
  orcamentoId: "orcamento_id",
  ordem: "ordem",
  dataBase: "data_base",
  observacoes: "observacoes",
};

const REEX_COL_MAP: Record<string, string> = {
  data: "data",
  orcamentoId: "orcamento_id",
  ordem: "ordem",
  dataBase: "data_base",
  observacoes: "observacoes",
  canal: "canal",
  horario: "horario",
};

/**
 * Grava um filho (licenciamento/reexibição) com o histórico no PRODUTO dono
 * (1.4.30): é o produto que a pessoa reconhece, e a fotografia dele já traz os
 * filhos. Filho que não existe: grava como antes (não afeta linha) e não há
 * produto onde registrar.
 */
async function gravarFilhoComHistorico(
  sessao: Sessao,
  tabela: "licenciamentos" | "reexibicoes",
  id: string,
  comando: string,
  params: unknown[],
): Promise<void> {
  const dono = await queryOne<{ produtoId: string }>(
    `SELECT produto_id AS produtoId FROM ${tabela} WHERE id = @p0`,
    [id],
  );
  if (!dono) {
    await execute(comando, params);
    return;
  }
  await comHistorico(historicoDoProduto(sessao, dono.produtoId), (executor) =>
    executor.execute(comando, params),
  );
}

export const updateProdutoFields = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string(), patch: produtoFieldsSchema }))
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("produtos.alterar");
    const cols: string[] = [];
    const vals: unknown[] = [];
    for (const [campo, valor] of Object.entries(data.patch)) {
      if (valor !== undefined && PRODUTO_COL_MAP[campo]) {
        cols.push(PRODUTO_COL_MAP[campo]);
        vals.push(valor);
      }
    }
    if (cols.length === 0) return;
    cols.push("atualizado_em");
    vals.push(new Date());
    // @p0 = id; demais valores começam em @p1. `numero_capitulos` é
    // DECIMAL(28,10): número lido e devolvido sem mudar não arredonda o valor
    // gravado (ver `atribuirDecimal`).
    const assignments = cols
      .map((coluna, i) =>
        COLUNAS_DECIMAL.has(coluna)
          ? atribuirDecimal(coluna, `@p${i + 1}`, vals[i])
          : `${coluna} = @p${i + 1}`,
      )
      .join(", ");
    // Gravação e histórico na mesma transação (1.4.30); o recálculo fica fora.
    // Origem padrão ("tela"): serve à grade E ao ativar/inativar da lista.
    await comHistorico(historicoDoProduto(sessao, data.id), (executor) =>
      executor.execute(`UPDATE produtos SET ${assignments} WHERE id = @p0`, [data.id, ...vals]),
    );
    // Insumo do RF007: os conexos que dependem deste registro precisam ter as
    // colunas `calc_*` regravadas, senão a grade mostra o valor de antes.
    const { recalcularConexos } = await import("@/lib/conexos/recalculo");
    await recalcularConexos({ tipo: "produto", produtoId: data.id });
  });

export const updateLicenciamentoFields = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string(), patch: licenciamentoSchema.partial() }))
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("produtos.alterar");
    const allowed = ["contratoId", "orcamentoId", "ordem", "dataBase", "observacoes"] as const;
    const patch = data.patch as Record<string, unknown>;
    const cols: string[] = [];
    const vals: unknown[] = [];
    for (const campo of allowed) {
      if (campo in patch) {
        cols.push(LIC_COL_MAP[campo]);
        vals.push(patch[campo] ?? null);
      }
    }
    if (cols.length === 0) return;
    const assignments = cols.map((coluna, i) => `${coluna} = @p${i + 1}`).join(", ");
    await gravarFilhoComHistorico(
      sessao,
      "licenciamentos",
      data.id,
      `UPDATE licenciamentos SET ${assignments} WHERE id = @p0`,
      [data.id, ...vals],
    );
    // Insumo do RF007: os conexos que dependem deste registro precisam ter as
    // colunas `calc_*` regravadas, senão a grade mostra o valor de antes.
    const { recalcularConexos } = await import("@/lib/conexos/recalculo");
    await recalcularConexos({ tipo: "licenciamento", licenciamentoId: data.id });
  });

export const updateReexibicaoFields = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string(), patch: reexibicaoSchema.partial() }))
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("produtos.alterar");
    const allowed = [
      "data",
      "orcamentoId",
      "ordem",
      "dataBase",
      "observacoes",
      "canal",
      "horario",
    ] as const;
    const patch = data.patch as Record<string, unknown>;
    const cols: string[] = [];
    const vals: unknown[] = [];
    for (const campo of allowed) {
      if (campo in patch) {
        cols.push(REEX_COL_MAP[campo]);
        vals.push(patch[campo] ?? null);
      }
    }
    if (cols.length === 0) return;
    const assignments = cols.map((coluna, i) => `${coluna} = @p${i + 1}`).join(", ");
    await gravarFilhoComHistorico(
      sessao,
      "reexibicoes",
      data.id,
      `UPDATE reexibicoes SET ${assignments} WHERE id = @p0`,
      [data.id, ...vals],
    );
    // Insumo do RF007: os conexos que dependem deste registro precisam ter as
    // colunas `calc_*` regravadas, senão a grade mostra o valor de antes.
    const { recalcularConexos } = await import("@/lib/conexos/recalculo");
    await recalcularConexos({ tipo: "reexibicao", reexibicaoId: data.id });
  });

// ─── Busca server-side para comboboxes (não carrega a base inteira) ────────────

/** Busca produtos por título (limite pequeno) → opções {value,label}. */
export const searchProdutos = createServerFn({ method: "GET" })
  .validator(z.object({ term: z.string().optional(), limit: z.number().optional() }))
  .handler(async ({ data }) => {
    await exigirPermissao("produtos.visualizar");
    const term = (data.term ?? "").trim();
    const limit = Math.min(Math.max(data.limit ?? 30, 1), 100);
    // `limit` é um inteiro clamp 1..100 (constante segura) → pode ir no TOP (n).
    // O termo do usuário vai por bind param; ESCAPE '\' reproduz o escape de
    // curingas que o ilike do Postgres fazia (collation do SQL Server já é
    // case-insensitive).
    const rows = term
      ? await query<{ id: string; titulo: string }>(
          `SELECT TOP (${limit}) id, titulo FROM produtos
            WHERE titulo LIKE @p0 ESCAPE '\\'
            ORDER BY titulo`,
          [`%${escapeLike(term)}%`],
        )
      : await query<{ id: string; titulo: string }>(
          `SELECT TOP (${limit}) id, titulo FROM produtos ORDER BY titulo`,
        );
    return rows.map((linha) => ({ value: linha.id, label: linha.titulo }));
  });

/** Resolve rótulos de vários produtos por id (para exibir seleções já gravadas). */
export const produtosByIds = createServerFn({ method: "POST" })
  .validator(z.object({ ids: z.array(z.string()) }))
  .handler(async ({ data }) => {
    await exigirPermissao("produtos.visualizar");
    if (data.ids.length === 0) return [];
    const placeholders = data.ids.map((_, i) => `@p${i}`).join(", ");
    const rows = await query<{ id: string; titulo: string }>(
      `SELECT id, titulo FROM produtos WHERE id IN (${placeholders})`,
      data.ids,
    );
    return rows.map((linha) => ({ value: linha.id, label: linha.titulo }));
  });

// Specs de tipo para o bulk copy TDS (mesma ordem das colunas de cada tabela).
// `nullable` PRECISA bater com a coluna real (o bulk copy rejeita NOT NULL
// declarado como nullable).
const PRODUTO_BULK: BulkColumn[] = [
  { name: "id", type: "nvarchar", nullable: false },
  { name: "tipo_obra_id", type: "nvarchar", nullable: true },
  { name: "titulo", type: "nvarchar", nullable: false },
  { name: "numero_capitulos", type: "float", nullable: false },
  { name: "data_inicio_gravacao", type: "nvarchar", nullable: false },
  { name: "data_fim_gravacao", type: "nvarchar", nullable: false },
  { name: "data_inicio_exibicao", type: "nvarchar", nullable: false },
  { name: "data_fim_exibicao", type: "nvarchar", nullable: false },
  { name: "status", type: "nvarchar", nullable: false },
  { name: "criado_em", type: "datetimeoffset", nullable: false },
  { name: "atualizado_em", type: "datetimeoffset", nullable: false },
];
const ELENCO_BULK: BulkColumn[] = [
  { name: "id", type: "nvarchar", nullable: false },
  { name: "produto_id", type: "nvarchar", nullable: false },
  { name: "contrato_id", type: "nvarchar", nullable: false },
  { name: "pessoa_id", type: "nvarchar", nullable: false },
  { name: "funcao_id", type: "nvarchar", nullable: false },
  { name: "papel", type: "nvarchar", nullable: false },
  { name: "fotos", type: "nvarcharmax", nullable: false },
];
const LIC_BULK: BulkColumn[] = [
  { name: "id", type: "nvarchar", nullable: false },
  { name: "produto_id", type: "nvarchar", nullable: false },
  { name: "contrato_id", type: "nvarchar", nullable: true },
  { name: "orcamento_id", type: "nvarchar", nullable: true },
  { name: "ordem", type: "nvarchar", nullable: true },
  { name: "data_base", type: "nvarchar", nullable: true },
  { name: "observacoes", type: "nvarcharmax", nullable: true },
];
const REEX_BULK: BulkColumn[] = [
  { name: "id", type: "nvarchar", nullable: false },
  { name: "produto_id", type: "nvarchar", nullable: false },
  { name: "data", type: "nvarchar", nullable: false },
  { name: "orcamento_id", type: "nvarchar", nullable: true },
  { name: "ordem", type: "nvarchar", nullable: true },
  { name: "data_base", type: "nvarchar", nullable: true },
  { name: "canal", type: "nvarchar", nullable: true },
  { name: "horario", type: "nvarchar", nullable: true },
  { name: "observacoes", type: "nvarcharmax", nullable: true },
];

export const bulkInsertProdutos = createServerFn({ method: "POST" })
  .validator(z.array(produtoSchema))
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("conexos.importar");
    if (data.length === 0) return;

    // 1) Produtos (FK de elenco/licenciamentos/reexibições) — bulk copy TDS.
    await bulkInsertRows(
      "produtos",
      PRODUTO_BULK,
      data.map((produto) => [
        produto.id,
        produto.tipoObraId || null,
        produto.titulo,
        produto.numeroCapitulos,
        produto.dataInicioGravacao,
        produto.dataFimGravacao,
        produto.dataInicioExibicao,
        produto.dataFimExibicao,
        produto.status,
        new Date(produto.criadoEm),
        new Date(produto.atualizadoEm),
      ]),
    );

    // 2) Elenco — bulk copy TDS.
    await bulkInsertRows(
      "elenco_items",
      ELENCO_BULK,
      data.flatMap((produto) =>
        produto.elenco
          .filter((membro) => membro.contratoId && membro.pessoaId && membro.funcaoId)
          .map((membro) => [
            membro.id,
            produto.id,
            membro.contratoId,
            membro.pessoaId,
            membro.funcaoId,
            membro.papel,
            JSON.stringify(membro.fotos ?? []),
          ]),
      ),
    );

    // 3) Licenciamentos — bulk copy TDS.
    await bulkInsertRows(
      "licenciamentos",
      LIC_BULK,
      data.flatMap((produto) =>
        produto.licenciamentos.map((lic) => [
          lic.id,
          produto.id,
          lic.contratoId ?? null,
          lic.orcamentoId ?? null,
          lic.ordem ?? null,
          lic.dataBase ?? null,
          lic.observacoes ?? null,
        ]),
      ),
    );

    // 4) Reexibições — bulk copy TDS.
    await bulkInsertRows(
      "reexibicoes",
      REEX_BULK,
      data.flatMap((produto) =>
        produto.reexibicoes.map((reexibicao) => [
          reexibicao.id,
          produto.id,
          reexibicao.data,
          reexibicao.orcamentoId ?? null,
          reexibicao.ordem ?? null,
          reexibicao.dataBase ?? null,
          reexibicao.canal ?? null,
          reexibicao.horario ?? null,
          reexibicao.observacoes ?? null,
        ]),
      ),
    );

    // Histórico (1.4.30) DEPOIS do bulk copy, e não junto: `bulkInsertRows`
    // roda no pool, fora de transação nossa (o executor da transação não dá
    // acesso ao `Request` que o bulk aceitaria). Se o registro falhar aqui, os
    // produtos já entraram — mas a importação inteira acusa o erro.
    const fotos = await fotografiasDeProdutos(
      executorDireto,
      data.map((produto) => produto.id),
    );
    await registrarInclusoes(
      executorDireto,
      sessao,
      "produtos",
      [...fotos].map(([id, foto]) => ({ id, foto })),
      "importacao",
    );
  });
