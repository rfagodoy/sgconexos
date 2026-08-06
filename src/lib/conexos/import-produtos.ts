/**
 * Etapa de PRODUTOS da importação, com elenco, licenciamentos e reexibições.
 *
 * Regra herdada da tela que é fácil perder de vista: elenco, licenciamentos e
 * reexibições só são criados para produtos NOVOS. Quando a obra já existe no
 * cadastro, o conexo apenas aponta para ela e fica sem item de elenco, sem
 * licenciamento e sem reexibição — a importação não mexe na ficha de um produto
 * já cadastrado.
 *
 * Os atributos do produto (tipo de obra, capítulos, datas, total pago ao
 * elenco) vêm da PRIMEIRA linha em que a obra aparece.
 */
import { bulkInsertRows, query, execute, type BulkColumn } from "@/db/client";
import { parseNumberBR, parseDateISO } from "./import";
import { gravarMapa, aplicarMapa, titulosDeProduto } from "./import-resolver";
import { novoId } from "./import-apply";

const COLS_PRODUTO: BulkColumn[] = [
  { name: "id", type: "nvarchar", nullable: false },
  { name: "tipo_obra_id", type: "nvarchar" },
  { name: "titulo", type: "nvarchar", nullable: false },
  { name: "numero_capitulos", type: "int", nullable: false },
  { name: "data_inicio_gravacao", type: "nvarchar", nullable: false },
  { name: "data_fim_gravacao", type: "nvarchar", nullable: false },
  { name: "data_inicio_exibicao", type: "nvarchar", nullable: false },
  { name: "data_fim_exibicao", type: "nvarchar", nullable: false },
  { name: "total_pago_elenco", type: "float" },
  { name: "status", type: "nvarchar", nullable: false },
  { name: "criado_em", type: "datetimeoffset", nullable: false },
  { name: "atualizado_em", type: "datetimeoffset", nullable: false },
];

const COLS_ELENCO: BulkColumn[] = [
  { name: "id", type: "nvarchar", nullable: false },
  { name: "produto_id", type: "nvarchar", nullable: false },
  { name: "contrato_id", type: "nvarchar", nullable: false },
  { name: "pessoa_id", type: "nvarchar", nullable: false },
  { name: "funcao_id", type: "nvarchar", nullable: false },
  { name: "papel", type: "nvarchar", nullable: false },
  { name: "fotos", type: "nvarcharmax", nullable: false },
];

const COLS_LIC: BulkColumn[] = [
  { name: "id", type: "nvarchar", nullable: false },
  { name: "produto_id", type: "nvarchar", nullable: false },
  { name: "contrato_id", type: "nvarchar" },
  { name: "orcamento_id", type: "nvarchar" },
  { name: "ordem", type: "nvarchar" },
  { name: "data_base", type: "nvarchar" },
  { name: "observacoes", type: "nvarcharmax" },
];

const COLS_REEX: BulkColumn[] = [
  { name: "id", type: "nvarchar", nullable: false },
  { name: "produto_id", type: "nvarchar", nullable: false },
  { name: "data", type: "nvarchar", nullable: false },
  { name: "orcamento_id", type: "nvarchar" },
  { name: "ordem", type: "nvarchar" },
  { name: "data_base", type: "nvarchar" },
  { name: "capitulos_reexibidos", type: "decimal" },
  { name: "canal", type: "nvarchar" },
  { name: "horario", type: "nvarchar" },
  { name: "observacoes", type: "nvarcharmax" },
];

const num = (s?: string): number | undefined => {
  const v = (s ?? "").trim();
  if (!v) return undefined;
  const n = parseNumberBR(v);
  return Number.isFinite(n) ? n : undefined;
};
const dataISO = (s?: string): string | undefined => parseDateISO((s ?? "").trim()) ?? undefined;

export interface ResultadoProdutos {
  criados: number;
  elenco: number;
  licenciamentos: number;
  reexibicoes: number;
  linhasComProduto: number;
}

export async function aplicarProdutos(importId: string): Promise<ResultadoProdutos> {
  const agora = new Date();

  const mapaTipoObra = new Map(
    (
      await query<{ chave: string; valor: string }>(
        `select chave, valor from conexos_import_mapa where import_id = @p0 and tipo = 'tipoObra'`,
        [importId],
      )
    ).map((l) => [l.chave, l.valor] as const),
  );
  const mapaOrcamento = new Map(
    (
      await query<{ chave: string; valor: string }>(
        `select chave, valor from conexos_import_mapa where import_id = @p0 and tipo = 'orcamento'`,
        [importId],
      )
    ).map((l) => [l.chave, l.valor] as const),
  );

  // ── Produtos: casa por título; o que falta é criado ───────────────────────
  const titulos = await titulosDeProduto(importId);
  const mapaProduto: Array<[string, string]> = [];
  const mapaProdutoNovo: Array<[string, string]> = [];
  const linhasProduto: unknown[][] = [];

  for (const t of titulos) {
    const chave = t.titulo.trim().toLowerCase();
    if (t.existenteId) {
      mapaProduto.push([chave, t.existenteId]);
      continue;
    }
    const id = novoId("pr");
    mapaProduto.push([chave, id]);
    mapaProdutoNovo.push([chave, id]);

    const c = t.celulas;
    const cap = num(c.numeroCapitulos);
    linhasProduto.push([
      id,
      // Tipo de obra é OPCIONAL: sem ele o produto nasce sem tipo (NULL).
      mapaTipoObra.get((c.tipoObra ?? "").trim().toLowerCase()) ?? null,
      t.titulo,
      Number.isFinite(cap ?? NaN) ? Math.round(cap as number) : 0,
      dataISO(c.dataInicioGravacao) ?? "",
      dataISO(c.dataFimGravacao) ?? "",
      dataISO(c.dataInicioExibicao) ?? "",
      dataISO(c.dataFimExibicao) ?? "",
      num(c.totalPagoElenco) ?? null,
      "ATIVO",
      agora,
      agora,
    ]);
  }

  for (let i = 0; i < linhasProduto.length; i += 5_000) {
    await bulkInsertRows("produtos", COLS_PRODUTO, linhasProduto.slice(i, i + 5_000));
  }
  await gravarMapa(importId, "produto", mapaProduto);
  await gravarMapa(importId, "produtoNovo", mapaProdutoNovo);
  const linhasComProduto = await aplicarMapa(importId, "produto", "produto", "r_produto_id");

  // ── Elenco / licenciamentos / reexibições: SÓ dos produtos novos ──────────
  const elenco: unknown[][] = [];
  const lics: unknown[][] = [];
  const reexs: unknown[][] = [];
  // Deduplicação por produto: a mesma combinação repetida em várias linhas da
  // planilha vira UM licenciamento (ou UMA reexibição).
  const licPorChave = new Map<string, string>();
  const reexPorChave = new Map<string, string>();
  const elencoPorLinha: Array<[string, string]> = [];
  const licPorLinha: Array<[string, string]> = [];
  const reexPorLinha: Array<[string, string]> = [];

  const LOTE = 20_000;
  for (let offset = 0; ; offset += LOTE) {
    const linhas = await query<{
      linha: number;
      celulas: string;
      r_produto_id: string | null;
      r_pessoa_id: string | null;
      r_funcao_id: string | null;
      r_contrato_sa_id: string | null;
      contrato_venda_id: string | null;
    }>(
      `select l.linha, l.celulas, l.r_produto_id, l.r_pessoa_id, l.r_funcao_id,
              l.r_contrato_sa_id, mv.valor as contrato_venda_id
         from conexos_import_linhas l
         join conexos_import_mapa mn
           on mn.import_id = l.import_id and mn.tipo = 'produtoNovo'
          and mn.chave = lower(ltrim(rtrim(l.produto)))
         left join conexos_import_mapa mv
           on mv.import_id = l.import_id and mv.tipo = 'contratoVendaPorLinha'
          and mv.chave = cast(l.linha as nvarchar(350))
        where l.import_id = @p0
        order by l.linha offset ${offset} rows fetch next ${LOTE} rows only`,
      [importId],
    );
    if (!linhas.length) break;

    for (const l of linhas) {
      const c = JSON.parse(l.celulas) as Record<string, string>;
      const produtoId = l.r_produto_id;
      if (!produtoId) continue;

      // Elenco: exige contrato de serviços, pessoa e função.
      if (l.r_contrato_sa_id && l.r_pessoa_id && l.r_funcao_id) {
        const eid = novoId("el");
        elenco.push([
          eid,
          produtoId,
          l.r_contrato_sa_id,
          l.r_pessoa_id,
          l.r_funcao_id,
          c.papel ?? "",
          "[]",
        ]);
        elencoPorLinha.push([String(l.linha), eid]);
      }

      // Licenciamento
      const orcId = mapaOrcamento.get((c.licenciamentoOrcamento ?? "").trim().toLowerCase());
      const ordem = c.licenciamentoOrdem || undefined;
      const dataBase = c.licenciamentoDataBase ? dataISO(c.licenciamentoDataBase) : undefined;
      const obs = c.licenciamentoObservacoes || undefined;
      if (l.contrato_venda_id || orcId || ordem || dataBase || obs) {
        const chave = `${produtoId}|${[l.contrato_venda_id, orcId, ordem, dataBase, obs].join("|")}`;
        let lid = licPorChave.get(chave);
        if (!lid) {
          lid = novoId("lc");
          licPorChave.set(chave, lid);
          lics.push([
            lid,
            produtoId,
            l.contrato_venda_id ?? null,
            orcId ?? null,
            ordem ?? null,
            dataBase ?? null,
            obs ?? null,
          ]);
        }
        licPorLinha.push([String(l.linha), lid]);
      }

      // Reexibição: só existe quando há Data da reexibição.
      const rxData = c.dataReexibicao ? dataISO(c.dataReexibicao) : undefined;
      if (rxData) {
        const rxOrc = mapaOrcamento.get((c.reexibicaoOrcamento ?? "").trim().toLowerCase());
        const rxOrdem = c.reexibicaoOrdem || undefined;
        const rxDataBase = c.reexibicaoDataBase ? dataISO(c.reexibicaoDataBase) : undefined;
        const rxCap = num(c.capitulosReexibidos);
        const chave = `${produtoId}|${[rxData, rxOrdem, rxOrc, rxDataBase, rxCap].join("|")}`;
        let rid = reexPorChave.get(chave);
        if (!rid) {
          rid = novoId("rx");
          reexPorChave.set(chave, rid);
          reexs.push([
            rid,
            produtoId,
            rxData,
            rxOrc ?? null,
            rxOrdem ?? null,
            rxDataBase ?? null,
            rxCap ?? null,
            null,
            null,
            c.reexibicaoObservacoes || null,
          ]);
        }
        reexPorLinha.push([String(l.linha), rid]);
      }
    }
  }

  for (let i = 0; i < elenco.length; i += 20_000)
    await bulkInsertRows("elenco_items", COLS_ELENCO, elenco.slice(i, i + 20_000));
  for (let i = 0; i < lics.length; i += 20_000)
    await bulkInsertRows("licenciamentos", COLS_LIC, lics.slice(i, i + 20_000));
  for (let i = 0; i < reexs.length; i += 20_000)
    await bulkInsertRows("reexibicoes", COLS_REEX, reexs.slice(i, i + 20_000));

  await gravarMapa(importId, "elencoPorLinha", elencoPorLinha);
  await gravarMapa(importId, "licPorLinha", licPorLinha);
  await gravarMapa(importId, "reexPorLinha", reexPorLinha);

  const porLinha = async (tipo: string, coluna: string) =>
    execute(
      `update l set l.${coluna} = m.valor
         from conexos_import_linhas l
         join conexos_import_mapa m on m.import_id = l.import_id and m.tipo = @p1
          and m.chave = cast(l.linha as nvarchar(350))
        where l.import_id = @p0`,
      [importId, tipo],
    );
  await porLinha("elencoPorLinha", "r_elenco_item_id");
  await porLinha("licPorLinha", "r_licenciamento_id");
  await porLinha("reexPorLinha", "r_reexibicao_id");

  return {
    criados: linhasProduto.length,
    elenco: elenco.length,
    licenciamentos: lics.length,
    reexibicoes: reexs.length,
    linhasComProduto,
  };
}
