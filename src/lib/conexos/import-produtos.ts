/**
 * Etapa de PRODUTOS da importação, com elenco, licenciamentos e reexibições.
 *
 * Desde a 1.1.6 a obra é escolhida por COMBINAÇÃO de valores, não só pelo
 * título: linhas com número de capítulos (ou qualquer outro campo da obra)
 * diferente ficam em obras diferentes, com o mesmo título. Ver
 * `import-variantes.ts`.
 *
 * Elenco só é criado para obra NOVA — a importação não acrescenta participante
 * à ficha de uma obra já cadastrada. Licenciamento e reexibição valem para toda
 * linha (ver o comentário da etapa).
 */
import { bulkInsertRows, query, execute, type BulkColumn } from "@/db/client";
import { decimalDoBanco } from "@/lib/decimal";
import { lerDecimal } from "@/lib/decimal-sql";
import { parseNumberBR, parseDateISO } from "./import";
import { gravarMapa } from "./import-resolver";
import {
  FROM_LINHAS,
  PRODUTO,
  SQL_LINHA_DE_INCLUSAO,
  camposDaLinha,
  existentesDe,
  sqlDaAssinatura,
  sqlDaChave,
  sqlDoCampo,
  sqlDoNome,
} from "./import-cadastros";
import { varianteDaLinha, type Campos, type Variante } from "./import-variantes";
import { novoId } from "./import-apply";
import { origemBaseDeRotulo } from "./import-xlsx";

const COLS_PRODUTO: BulkColumn[] = [
  { name: "id", type: "nvarchar", nullable: false },
  { name: "tipo_obra_id", type: "nvarchar" },
  { name: "titulo", type: "nvarchar", nullable: false },
  { name: "numero_capitulos", type: "float", nullable: false },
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

  // ── Produtos: uma obra por COMBINAÇÃO de valores ──────────────────────────
  //
  // Até a 1.1.5 a obra casava pelo título e ficava com os valores da primeira
  // linha. Agora a linha só reaproveita a obra (nova ou do banco) quando nenhum
  // campo discorda; senão ganha outra, com o mesmo título. Ver
  // `import-variantes.ts`.
  //
  // O banco agrupa as linhas por combinação de valores (`assinatura`) — são
  // poucas mesmo em 200 mil linhas —, e a decisão roda aqui, sobre elas, na
  // ordem da primeira linha de cada uma.
  const existentes = new Map<string, Variante<string>[]>();
  for (const e of await existentesDe(importId, PRODUTO)) {
    const lista = existentes.get(e.chave) ?? [];
    lista.push({ campos: e.campos, existente: true, dado: e.id });
    existentes.set(e.chave, lista);
  }

  const combinacoes = await query<
    Record<string, string | null> & { k: string; nome: string; hh: string }
  >(
    `select v.k, min(v.nome) as nome, v.hh, ${PRODUTO.campos
      .map((f) => `min(v.[${f.id}]) as [${f.id}]`)
      .join(", ")}, min(v.linha) as primeira
       from (select ${sqlDaChave(PRODUTO)} as k, ${sqlDoNome(PRODUTO)} as nome, l.linha,
                    ${PRODUTO.campos.map((f) => `${sqlDoCampo(f)} as [${f.id}]`).join(", ")},
                    ${sqlDaAssinatura(PRODUTO)} as hh
               from ${FROM_LINHAS}
              where l.import_id = @p0 and ${SQL_LINHA_DE_INCLUSAO}) v
      where v.k is not null
      group by v.k, v.hh
      order by min(v.linha)`,
    [importId],
  );

  const produtoPorAssinatura: Array<[string, string]> = [];
  const novos: Array<{ id: string; titulo: string; campos: Campos }> = [];
  for (const cb of combinacoes) {
    const variantes = existentes.get(cb.k) ?? [];
    existentes.set(cb.k, variantes);
    const campos = camposDaLinha(PRODUTO, cb as Record<string, string>);
    let v = varianteDaLinha(variantes, campos);
    if (!v) {
      v = { campos: { ...campos }, existente: false, dado: novoId("pr") };
      variantes.push(v);
      novos.push({ id: v.dado, titulo: (cb.nome ?? "").trim(), campos: v.campos });
    }
    produtoPorAssinatura.push([cb.hh, v.dado]);
  }

  // Os campos da obra saem da VARIANTE, já completada por todas as linhas dela
  // — não de uma linha só.
  const linhasProduto: unknown[][] = novos.map(({ id, titulo, campos: c }) => [
    id,
    // Tipo de obra é OPCIONAL: sem ele o produto nasce sem tipo (NULL).
    (c.tipoObra ? mapaTipoObra.get(c.tipoObra) : undefined) ?? null,
    titulo,
    // Texto EXATO para o DECIMAL(28,10) (migração 024: capítulos fracionados).
    c.numeroCapitulos ?? "0",
    c.dataInicioGravacao ?? "",
    c.dataFimGravacao ?? "",
    c.dataInicioExibicao ?? "",
    c.dataFimExibicao ?? "",
    // Texto EXATO para o DECIMAL(28,10).
    c.totalPagoElenco ?? null,
    "ATIVO",
    agora,
    agora,
  ]);

  for (let i = 0; i < linhasProduto.length; i += 5_000) {
    await bulkInsertRows("produtos", COLS_PRODUTO, linhasProduto.slice(i, i + 5_000));
  }
  await gravarMapa(importId, "produtoPorAssinatura", produtoPorAssinatura);
  // Só os CRIADOS: é o que o desfazer apaga. Chave e valor são o id.
  await gravarMapa(
    importId,
    "produtoNovo",
    novos.map((p) => [p.id, p.id] as [string, string]),
  );
  const linhasComProduto = await execute(
    `update l set l.r_produto_id = m.valor
       from ${FROM_LINHAS}
       join conexos_import_mapa m
         on m.import_id = l.import_id and m.tipo = 'produtoPorAssinatura'
        and m.chave = ${sqlDaAssinatura(PRODUTO)}
      where l.import_id = @p0 and ${SQL_LINHA_DE_INCLUSAO}`,
    [importId],
  );

  // ── Elenco / licenciamentos / reexibições ─────────────────────────────────
  //
  // ELENCO continua só para obra NOVA: a ficha de uma obra já cadastrada não
  // ganha participante pela importação.
  //
  // LICENCIAMENTO e REEXIBIÇÃO valem para toda linha. Até a 1.1.5 também eram
  // só da obra nova, e a linha que caía numa obra já cadastrada entrava sem
  // eles — sem data da reexibição, capítulos reexibidos, ordem, data base,
  // orçamento e observações, que a grade lê daí. Na obra existente, o registro
  // igual que já estiver lá é reaproveitado; o diferente é criado.
  const produtosNovos = new Set(novos.map((p) => p.id));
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

  const obrasExistentes = [...new Set(produtoPorAssinatura.map(([, id]) => id))].filter(
    (id) => !produtosNovos.has(id),
  );
  for (let i = 0; i < obrasExistentes.length; i += 1_000) {
    const ids = obrasExistentes.slice(i, i + 1_000);
    const marcadores = ids.map((_, j) => `@p${j}`).join(", ");
    for (const r of await query<{
      id: string;
      produto_id: string;
      contrato_id: string | null;
      orcamento_id: string | null;
      ordem: string | null;
      data_base: string | null;
      observacoes: string | null;
    }>(
      `select id, produto_id, contrato_id, orcamento_id, ordem, data_base, observacoes
         from licenciamentos where produto_id in (${marcadores}) order by id`,
      ids,
    )) {
      const chave = `${r.produto_id}|${[r.contrato_id, r.orcamento_id, r.ordem, r.data_base, r.observacoes].map((x) => x ?? "").join("|")}`;
      if (!licPorChave.has(chave)) licPorChave.set(chave, r.id);
    }
    for (const r of await query<{
      id: string;
      produto_id: string;
      data: string;
      ordem: string | null;
      orcamento_id: string | null;
      data_base: string | null;
      cap: string | null;
      observacoes: string | null;
    }>(
      `select id, produto_id, data, ordem, orcamento_id, data_base,
              ${lerDecimal("capitulos_reexibidos")} as cap, observacoes
         from reexibicoes where produto_id in (${marcadores}) order by id`,
      ids,
    )) {
      const cap = decimalDoBanco(r.cap);
      const chave = `${r.produto_id}|${[r.data, r.ordem, r.orcamento_id, r.data_base, cap == null ? null : Number(cap), r.observacoes ?? ""].map((x) => x ?? "").join("|")}`;
      if (!reexPorChave.has(chave)) reexPorChave.set(chave, r.id);
    }
  }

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
      origem_despesa: string | null;
    }>(
      `select l.linha, l.celulas, l.r_produto_id, l.r_pessoa_id, l.r_funcao_id,
              l.r_contrato_sa_id, l.origem_despesa, mv.valor as contrato_venda_id
         from conexos_import_linhas l
         left join conexos_import_mapa mv
           on mv.import_id = l.import_id and mv.tipo = 'contratoVendaPorLinha'
          and mv.chave = cast(l.linha as nvarchar(350))
        where l.import_id = @p0 and l.r_produto_id is not null and ${SQL_LINHA_DE_INCLUSAO}
        order by l.linha offset ${offset} rows fetch next ${LOTE} rows only`,
      [importId],
    );
    if (!linhas.length) break;

    for (const l of linhas) {
      const c = JSON.parse(l.celulas) as Record<string, string>;
      const produtoId = l.r_produto_id;
      if (!produtoId) continue;

      // Elenco: só obra nova; exige contrato de serviços, pessoa e função.
      if (produtosNovos.has(produtoId) && l.r_contrato_sa_id && l.r_pessoa_id && l.r_funcao_id) {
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

      // ── A ORIGEM DA LINHA DECIDE QUAL ENTIDADE É CRIADA ────────────────────
      //
      // Antes, licenciamento e reexibição eram criados por condições
      // INDEPENDENTES: a mesma linha podia produzir os dois, e o conexo saía com
      // `licenciamento_id` E `reexibicao_id`. Isso não é o que o cadastro do
      // produto permite, e tinha efeito no dinheiro: o licenciamento aponta para
      // o contrato de VENDA, que alimenta `Valor a Pagar - Venda (Dir/Criação)`
      // — e `calculados.ts` calcula essa coluna sem olhar a origem. Resultado:
      // um conexo de reexibição IMPORTADO vinha com valores de venda que o mesmo
      // conexo GERADO pelo sistema não tem (`store.ts` só preenche um dos dois).
      //
      // Agora a importação espelha o cadastro: linha de venda registra
      // licenciamento, linha de reexibição registra reexibição, nunca as duas.
      // Linha cuja origem não dá para decidir não registra nenhuma — ela já vira
      // pendência em `import-conexos.ts` e não gera conexo.
      const origemLinha = origemBaseDeRotulo((l.origem_despesa ?? "").trim());

      // Licenciamento — só em linha de VENDA.
      const orcId = mapaOrcamento.get((c.orcamento ?? "").trim().toLowerCase());
      const ordem = c.ordem || undefined;
      const dataBase = c.dataBase ? dataISO(c.dataBase) : undefined;
      const obs = c.observacoes || undefined;
      if (origemLinha === "VENDA" && (l.contrato_venda_id || orcId || ordem || dataBase || obs)) {
        const chave = `${produtoId}|${[l.contrato_venda_id, orcId, ordem, dataBase, obs].map((x) => x ?? "").join("|")}`;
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

      // Reexibição — só em linha de REEXIBICAO, e só com Data da reexibição
      // (a coluna `data` é NOT NULL: sem ela não há reexibição a registrar).
      const rxData = c.dataReexibicao ? dataISO(c.dataReexibicao) : undefined;
      if (origemLinha === "REEXIBICAO" && rxData) {
        const rxOrc = mapaOrcamento.get((c.orcamento ?? "").trim().toLowerCase());
        const rxOrdem = c.ordem || undefined;
        const rxDataBase = c.dataBase ? dataISO(c.dataBase) : undefined;
        const rxCap = num(c.capitulosReexibidos);
        // As observações entram na chave, como no licenciamento acima. Sem
        // elas, linhas da mesma reexibição com observações diferentes
        // dividiam um registro só e ficava a observação da PRIMEIRA — 219
        // conexos da carga do cliente mostravam a observação de outra pessoa.
        const chave = `${produtoId}|${[rxData, rxOrdem, rxOrc, rxDataBase, rxCap, c.observacoes || ""].map((x) => x ?? "").join("|")}`;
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
            c.observacoes || null,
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
  // Só os CRIADOS — o desfazer apaga por estes, porque agora a carga também
  // registra licenciamento e reexibição em obra que já existia.
  await gravarMapa(
    importId,
    "licNovo",
    lics.map((r) => [String(r[0]), String(r[0])] as [string, string]),
  );
  await gravarMapa(
    importId,
    "reexNovo",
    reexs.map((r) => [String(r[0]), String(r[0])] as [string, string]),
  );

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
