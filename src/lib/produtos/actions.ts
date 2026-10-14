import { atribuirDecimal, COLUNAS_DECIMAL } from "@/lib/decimal-sql";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query, execute, withTransaction, bulkInsertRows, type BulkColumn } from "@/db/client";
import { exigirPermissao } from "@/lib/auth/sessao";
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
function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (m) => `\\${m}`);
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
  capitulosReexibidos: z.number().optional().nullable(),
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
  totalPagoElenco: z.number().optional().nullable(),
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
  totalPagoElenco: number | null;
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
  capitulosReexibidos: number | null;
  canal: string | null;
  horario: string | null;
  observacoes: string | null;
};

// Listas de colunas (físico → camelCase) reutilizadas pelas leituras.
const PRODUTO_COLS = `id, tipo_obra_id AS tipoObraId, titulo, numero_capitulos AS numeroCapitulos,
       data_inicio_gravacao AS dataInicioGravacao, data_fim_gravacao AS dataFimGravacao,
       data_inicio_exibicao AS dataInicioExibicao, data_fim_exibicao AS dataFimExibicao,
       total_pago_elenco AS totalPagoElenco, status,
       criado_em AS criadoEm, atualizado_em AS atualizadoEm`;

const ELENCO_COLS = `id, produto_id AS produtoId, contrato_id AS contratoId, pessoa_id AS pessoaId,
       funcao_id AS funcaoId, papel, fotos`;

const LIC_COLS = `id, produto_id AS produtoId, contrato_id AS contratoId, orcamento_id AS orcamentoId,
       ordem, data_base AS [dataBase], observacoes`;

const REEX_COLS = `id, produto_id AS produtoId, data, orcamento_id AS orcamentoId, ordem,
       data_base AS [dataBase], capitulos_reexibidos AS capitulosReexibidos, canal, horario, observacoes`;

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
    capitulosReexibidos: row.capitulosReexibidos ?? undefined,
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
    totalPagoElenco: row.totalPagoElenco ?? undefined,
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
      const rows: ProdutoLinha[] = pagina.rows.map((r) => ({
        ...r,
        tipoObraId: r.tipoObraId ?? undefined,
        tipoObraNome: r.tipoObraNome ?? "",
        criadoEm: r.criadoEm.toISOString(),
      }));

      // Irmãos (obras de mesmo título): antes saíam de agrupar a tabela inteira
      // no navegador. Agora só se buscam os títulos da página.
      const chaves = [
        ...new Set(rows.map((r) => chaveIrmaoProduto(r.titulo)).filter((k): k is string => !!k)),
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
          candidatos.map((c) => ({ ...c, criadoEm: c.criadoEm.toISOString() })),
          (c) => chaveIrmaoProduto(c.titulo),
        );
        for (const r of rows) {
          const g = grupos.get(r.id);
          if (g)
            irmaos[r.id] = g.map((c) => ({
              id: c.id,
              criadoEm: c.criadoEm,
              numeroCapitulos: c.numeroCapitulos,
              tipoObraId: c.tipoObraId ?? undefined,
              dataInicioGravacao: c.dataInicioGravacao,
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
    await exigirPermissao("produtos.incluir", "produtos.alterar");
    await withTransaction(async (tx) => {
      // ── PRODUTO (upsert por id; preserva criado_em) ──
      await tx.execute(
        `UPDATE produtos
            SET tipo_obra_id = @p1, titulo = @p2, ${atribuirDecimal("numero_capitulos", "@p3", 0)},
                data_inicio_gravacao = @p4, data_fim_gravacao = @p5,
                data_inicio_exibicao = @p6, data_fim_exibicao = @p7,
                ${atribuirDecimal("total_pago_elenco", "@p8", 0)}, status = @p9, atualizado_em = @p11
          WHERE id = @p0;
         IF @@ROWCOUNT = 0
           INSERT INTO produtos (id, tipo_obra_id, titulo, numero_capitulos,
                                 data_inicio_gravacao, data_fim_gravacao,
                                 data_inicio_exibicao, data_fim_exibicao,
                                 total_pago_elenco, status, criado_em, atualizado_em)
           VALUES (@p0, @p1, @p2, @p3, @p4, @p5, @p6, @p7, @p8, @p9, @p10, @p11);`,
        [
          data.id,
          data.tipoObraId || null,
          data.titulo,
          data.numeroCapitulos,
          data.dataInicioGravacao,
          data.dataFimGravacao,
          data.dataInicioExibicao,
          data.dataFimExibicao,
          data.totalPagoElenco ?? null,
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
      const elencoCompleto = data.elenco.filter((e) => e.contratoId && e.pessoaId && e.funcaoId);
      const incomingElenco = new Set(elencoCompleto.map((e) => e.id));
      const existingElenco = await tx.query<{ id: string }>(
        `SELECT id FROM elenco_items WHERE produto_id = @p0`,
        [data.id],
      );
      const removedElenco = existingElenco.map((r) => r.id).filter((id) => !incomingElenco.has(id));
      if (removedElenco.length > 0) {
        const used = await tx.query<{ id: string }>(
          `SELECT TOP (1) id FROM conexos WHERE elenco_item_id IN (${inList(removedElenco)})`,
          removedElenco,
        );
        if (used.length > 0) {
          throw new Error(
            "Não é possível remover um integrante do elenco que já possui conexos vinculados. Estorne ou exclua os conexos correspondentes antes.",
          );
        }
        await tx.execute(
          `DELETE FROM elenco_items WHERE id IN (${inList(removedElenco)})`,
          removedElenco,
        );
      }
      for (const e of elencoCompleto) {
        await tx.execute(
          `UPDATE elenco_items
              SET contrato_id = @p1, pessoa_id = @p2, funcao_id = @p3, papel = @p4, fotos = @p5
            WHERE id = @p0;
           IF @@ROWCOUNT = 0
             INSERT INTO elenco_items (id, produto_id, contrato_id, pessoa_id, funcao_id, papel, fotos)
             VALUES (@p0, @p6, @p1, @p2, @p3, @p4, @p5);`,
          [
            e.id,
            e.contratoId,
            e.pessoaId,
            e.funcaoId,
            e.papel,
            JSON.stringify(e.fotos ?? []),
            data.id,
          ],
        );
      }

      // ── LICENCIAMENTOS ──
      const incomingLic = new Set(data.licenciamentos.map((l) => l.id));
      const existingLic = await tx.query<{ id: string }>(
        `SELECT id FROM licenciamentos WHERE produto_id = @p0`,
        [data.id],
      );
      const removedLic = existingLic.map((r) => r.id).filter((id) => !incomingLic.has(id));
      if (removedLic.length > 0) {
        const used = await tx.query<{ id: string }>(
          `SELECT TOP (1) id FROM conexos WHERE licenciamento_id IN (${inList(removedLic)})`,
          removedLic,
        );
        if (used.length > 0) {
          throw new Error(
            "Não é possível remover um licenciamento que já possui conexos vinculados. Estorne ou exclua os conexos correspondentes antes.",
          );
        }
        await tx.execute(
          `DELETE FROM licenciamentos WHERE id IN (${inList(removedLic)})`,
          removedLic,
        );
      }
      for (const l of data.licenciamentos) {
        await tx.execute(
          `UPDATE licenciamentos
              SET contrato_id = @p1, orcamento_id = @p2, ordem = @p3, data_base = @p4, observacoes = @p5
            WHERE id = @p0;
           IF @@ROWCOUNT = 0
             INSERT INTO licenciamentos (id, produto_id, contrato_id, orcamento_id, ordem, data_base, observacoes)
             VALUES (@p0, @p6, @p1, @p2, @p3, @p4, @p5);`,
          [
            l.id,
            l.contratoId ?? null,
            l.orcamentoId ?? null,
            l.ordem ?? null,
            l.dataBase ?? null,
            l.observacoes ?? null,
            data.id,
          ],
        );
      }

      // ── REEXIBIÇÕES ──
      const incomingReex = new Set(data.reexibicoes.map((r) => r.id));
      const existingReex = await tx.query<{ id: string }>(
        `SELECT id FROM reexibicoes WHERE produto_id = @p0`,
        [data.id],
      );
      const removedReex = existingReex.map((r) => r.id).filter((id) => !incomingReex.has(id));
      if (removedReex.length > 0) {
        const used = await tx.query<{ id: string }>(
          `SELECT TOP (1) id FROM conexos WHERE reexibicao_id IN (${inList(removedReex)})`,
          removedReex,
        );
        if (used.length > 0) {
          throw new Error(
            "Não é possível remover uma reexibição que já possui conexos vinculados. Estorne ou exclua os conexos correspondentes antes.",
          );
        }
        await tx.execute(
          `DELETE FROM reexibicoes WHERE id IN (${inList(removedReex)})`,
          removedReex,
        );
      }
      for (const r of data.reexibicoes) {
        await tx.execute(
          `UPDATE reexibicoes
              SET data = @p1, orcamento_id = @p2, ordem = @p3, data_base = @p4,
                  capitulos_reexibidos = @p5, canal = @p6, horario = @p7, observacoes = @p8
            WHERE id = @p0;
           IF @@ROWCOUNT = 0
             INSERT INTO reexibicoes (id, produto_id, data, orcamento_id, ordem, data_base,
                                      capitulos_reexibidos, canal, horario, observacoes)
             VALUES (@p0, @p9, @p1, @p2, @p3, @p4, @p5, @p6, @p7, @p8);`,
          [
            r.id,
            r.data,
            r.orcamentoId ?? null,
            r.ordem ?? null,
            r.dataBase ?? null,
            r.capitulosReexibidos ?? null,
            r.canal ?? null,
            r.horario ?? null,
            r.observacoes ?? null,
            data.id,
          ],
        );
      }
    });
  });

export const deleteProdutoById = createServerFn({ method: "POST" })
  .validator(idSchema)
  .handler(async ({ data }) => {
    await exigirPermissao("produtos.excluir");
    await execute(`DELETE FROM produtos WHERE id = @p0`, [data.id]);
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
    totalPagoElenco: z.number().nullable(),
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
  totalPagoElenco: "total_pago_elenco",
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
  capitulosReexibidos: "capitulos_reexibidos",
  observacoes: "observacoes",
  canal: "canal",
  horario: "horario",
};

export const updateProdutoFields = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string(), patch: produtoFieldsSchema }))
  .handler(async ({ data }) => {
    await exigirPermissao("produtos.alterar");
    const cols: string[] = [];
    const vals: unknown[] = [];
    for (const [k, v] of Object.entries(data.patch)) {
      if (v !== undefined && PRODUTO_COL_MAP[k]) {
        cols.push(PRODUTO_COL_MAP[k]);
        vals.push(v);
      }
    }
    if (cols.length === 0) return;
    cols.push("atualizado_em");
    vals.push(new Date());
    // @p0 = id; demais valores começam em @p1. `total_pago_elenco` e
    // `numero_capitulos` são DECIMAL(28,10): número lido e devolvido sem mudar
    // não arredonda o valor gravado (ver `atribuirDecimal`).
    const assignments = cols
      .map((c, i) =>
        COLUNAS_DECIMAL.has(c) ? atribuirDecimal(c, `@p${i + 1}`, vals[i]) : `${c} = @p${i + 1}`,
      )
      .join(", ");
    await execute(`UPDATE produtos SET ${assignments} WHERE id = @p0`, [data.id, ...vals]);
    // Insumo do RF007: os conexos que dependem deste registro precisam ter as
    // colunas `calc_*` regravadas, senão a grade mostra o valor de antes.
    const { recalcularConexos } = await import("@/lib/conexos/recalculo");
    await recalcularConexos({ tipo: "produto", produtoId: data.id });
  });

export const updateLicenciamentoFields = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string(), patch: licenciamentoSchema.partial() }))
  .handler(async ({ data }) => {
    await exigirPermissao("produtos.alterar");
    const allowed = ["contratoId", "orcamentoId", "ordem", "dataBase", "observacoes"] as const;
    const patch = data.patch as Record<string, unknown>;
    const cols: string[] = [];
    const vals: unknown[] = [];
    for (const k of allowed) {
      if (k in patch) {
        cols.push(LIC_COL_MAP[k]);
        vals.push(patch[k] ?? null);
      }
    }
    if (cols.length === 0) return;
    const assignments = cols.map((c, i) => `${c} = @p${i + 1}`).join(", ");
    await execute(`UPDATE licenciamentos SET ${assignments} WHERE id = @p0`, [data.id, ...vals]);
    // Insumo do RF007: os conexos que dependem deste registro precisam ter as
    // colunas `calc_*` regravadas, senão a grade mostra o valor de antes.
    const { recalcularConexos } = await import("@/lib/conexos/recalculo");
    await recalcularConexos({ tipo: "licenciamento", licenciamentoId: data.id });
  });

/**
 * Cria um licenciamento para o produto e o VINCULA ao conexo, numa transação.
 *
 * Existe por causa da coluna unificada da grade: um conexo de venda cujo produto
 * ainda não tem licenciamento não tem onde gravar Orçamento/Ordem/Data
 * base/Observações. Em vez de recusar a edição, o licenciamento é criado com o
 * campo editado e o conexo passa a apontar para ele.
 *
 * Só existe para o lado da VENDA. A reexibição exige `data` (NOT NULL), que uma
 * edição de célula não tem como fornecer — lá a edição é recusada com mensagem.
 *
 * O conexo é atualizado no MESMO commit: um licenciamento criado sem vínculo
 * seria lixo invisível no cadastro do produto.
 */
export const criarLicenciamentoParaConexo = createServerFn({ method: "POST" })
  .validator(
    z.object({
      conexoId: z.string(),
      produtoId: z.string(),
      patch: licenciamentoSchema.partial(),
    }),
  )
  .handler(async ({ data }) => {
    await exigirPermissao("produtos.alterar");
    const id = `lc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const p = data.patch as Record<string, unknown>;
    await withTransaction(async (tx) => {
      await tx.execute(
        `INSERT INTO licenciamentos (id, produto_id, contrato_id, orcamento_id, ordem, data_base, observacoes)
         VALUES (@p0, @p1, @p2, @p3, @p4, @p5, @p6)`,
        [
          id,
          data.produtoId,
          p.contratoId ?? null,
          p.orcamentoId ?? null,
          p.ordem ?? null,
          p.dataBase ?? null,
          p.observacoes ?? null,
        ],
      );
      await tx.execute(`UPDATE conexos SET licenciamento_id = @p1 WHERE id = @p0`, [
        data.conexoId,
        id,
      ]);
    });
    // O vínculo novo muda os insumos de venda do conexo (contrato via
    // licenciamento), então as colunas `calc_*` precisam ser regravadas.
    const { recalcularConexos } = await import("@/lib/conexos/recalculo");
    await recalcularConexos({ tipo: "conexos", ids: [data.conexoId] });
    return { id };
  });

export const updateReexibicaoFields = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string(), patch: reexibicaoSchema.partial() }))
  .handler(async ({ data }) => {
    await exigirPermissao("produtos.alterar");
    const allowed = [
      "data",
      "orcamentoId",
      "ordem",
      "dataBase",
      "capitulosReexibidos",
      "observacoes",
      "canal",
      "horario",
    ] as const;
    const patch = data.patch as Record<string, unknown>;
    const cols: string[] = [];
    const vals: unknown[] = [];
    for (const k of allowed) {
      if (k in patch) {
        cols.push(REEX_COL_MAP[k]);
        vals.push(patch[k] ?? null);
      }
    }
    if (cols.length === 0) return;
    const assignments = cols.map((c, i) => `${c} = @p${i + 1}`).join(", ");
    await execute(`UPDATE reexibicoes SET ${assignments} WHERE id = @p0`, [data.id, ...vals]);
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
    return rows.map((r) => ({ value: r.id, label: r.titulo }));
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
    return rows.map((r) => ({ value: r.id, label: r.titulo }));
  });

/**
 * Inserção em massa (importação): produtos + elenco + licenciamentos + reexibições.
 *
 * Importante: o SQL Server aceita no máximo 2.100 parâmetros por statement e até
 * 1.000 linhas por VALUES. Por isso cada tabela é inserida em sub-blocos
 * limitados por (linhas × colunas), bem abaixo do teto. Itens de elenco com FKs
 * incompletas são descartados (mesma regra do upsert individual). Ignora ids já
 * existentes via NOT EXISTS (insert-ignore).
 */
async function bulkInsertIgnore(
  table: string,
  columns: string[],
  rows: unknown[][],
  perChunk: number,
): Promise<void> {
  const ncol = columns.length;
  for (let i = 0; i < rows.length; i += perChunk) {
    const chunk = rows.slice(i, i + perChunk);
    if (chunk.length === 0) continue;
    const valuesSql = chunk
      .map((_, r) => `(${columns.map((_, c) => `@p${r * ncol + c}`).join(", ")})`)
      .join(", ");
    const params = chunk.flat();
    // columns[0] é sempre `id` — a 1ª coluna física de cada tabela. Linhas cujo
    // id já existe são ignoradas (não reinsere/atualiza).
    await execute(
      `INSERT INTO ${table} (${columns.join(", ")})
       SELECT ${columns.map((c) => `v.${c}`).join(", ")}
         FROM (VALUES ${valuesSql}) AS v (${columns.join(", ")})
        WHERE NOT EXISTS (SELECT 1 FROM ${table} t WHERE t.id = v.${columns[0]});`,
      params,
    );
  }
}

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
  { name: "total_pago_elenco", type: "float", nullable: true },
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
  { name: "capitulos_reexibidos", type: "decimal", nullable: true },
  { name: "canal", type: "nvarchar", nullable: true },
  { name: "horario", type: "nvarchar", nullable: true },
  { name: "observacoes", type: "nvarcharmax", nullable: true },
];

export const bulkInsertProdutos = createServerFn({ method: "POST" })
  .validator(z.array(produtoSchema))
  .handler(async ({ data }) => {
    await exigirPermissao("conexos.importar");
    if (data.length === 0) return;

    // 1) Produtos (FK de elenco/licenciamentos/reexibições) — bulk copy TDS.
    await bulkInsertRows(
      "produtos",
      PRODUTO_BULK,
      data.map((d) => [
        d.id,
        d.tipoObraId || null,
        d.titulo,
        d.numeroCapitulos,
        d.dataInicioGravacao,
        d.dataFimGravacao,
        d.dataInicioExibicao,
        d.dataFimExibicao,
        d.totalPagoElenco ?? null,
        d.status,
        new Date(d.criadoEm),
        new Date(d.atualizadoEm),
      ]),
    );

    // 2) Elenco — bulk copy TDS.
    await bulkInsertRows(
      "elenco_items",
      ELENCO_BULK,
      data.flatMap((d) =>
        d.elenco
          .filter((e) => e.contratoId && e.pessoaId && e.funcaoId)
          .map((e) => [
            e.id,
            d.id,
            e.contratoId,
            e.pessoaId,
            e.funcaoId,
            e.papel,
            JSON.stringify(e.fotos ?? []),
          ]),
      ),
    );

    // 3) Licenciamentos — bulk copy TDS.
    await bulkInsertRows(
      "licenciamentos",
      LIC_BULK,
      data.flatMap((d) =>
        d.licenciamentos.map((l) => [
          l.id,
          d.id,
          l.contratoId ?? null,
          l.orcamentoId ?? null,
          l.ordem ?? null,
          l.dataBase ?? null,
          l.observacoes ?? null,
        ]),
      ),
    );

    // 4) Reexibições — bulk copy TDS.
    await bulkInsertRows(
      "reexibicoes",
      REEX_BULK,
      data.flatMap((d) =>
        d.reexibicoes.map((r) => [
          r.id,
          d.id,
          r.data,
          r.orcamentoId ?? null,
          r.ordem ?? null,
          r.dataBase ?? null,
          r.capitulosReexibidos ?? null,
          r.canal ?? null,
          r.horario ?? null,
          r.observacoes ?? null,
        ]),
      ),
    );
  });
