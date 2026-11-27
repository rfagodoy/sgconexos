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
import { parseDateISO } from "./import";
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
import { executorDireto, registrarVarias } from "@/lib/historico/registrar";
import type { Fotografia } from "@/lib/historico/diferencas";
import { fotografiasDeProdutos } from "@/lib/produtos/historico";
import {
  autorDaCarga,
  descricaoDeProduto,
  ORIGEM_IMPORTACAO,
  registrarInclusoesDaCarga,
} from "./import-historico";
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
  { name: "canal", type: "nvarchar" },
  { name: "horario", type: "nvarchar" },
  { name: "observacoes", type: "nvarcharmax" },
];

const dataISO = (texto?: string): string | undefined =>
  parseDateISO((texto ?? "").trim()) ?? undefined;

export interface ResultadoProdutos {
  criados: number;
  elenco: number;
  licenciamentos: number;
  reexibicoes: number;
  linhasComProduto: number;
}

/**
 * Histórico dos produtos da carga (1.4.30), na MESMA fotografia da tela e da
 * grade (`fotografiasDeProdutos`: a linha mais licenciamentos e reexibições
 * com os nomes resolvidos; o elenco só pela QUANTIDADE, ver `ModoElenco`):
 *
 * - obra NOVA → uma inclusão, lida de volta depois de a obra e os filhos
 *   entrarem;
 * - obra que JÁ existia e ganhou licenciamento ou reexibição → uma alteração:
 *   `antes` lido antes do bulk copy dos filhos, `depois` lido depois.
 *
 * A leitura é por blocos de 1.000 ids (OPENJSON), nunca registro a registro.
 */
async function fotosAntesDasObrasExistentes(
  produtosNovos: Set<string>,
  lics: unknown[][],
  reexs: unknown[][],
): Promise<Map<string, Fotografia>> {
  // Coluna 1 é o `produto_id` em COLS_LIC e COLS_REEX.
  const tocadas = [...new Set([...lics, ...reexs].map((linha) => String(linha[1])))].filter(
    (id) => !produtosNovos.has(id),
  );
  return fotografiasDeProdutos(executorDireto, tocadas, "contagem");
}

async function registrarHistoricoDeProdutos(
  importId: string,
  novosIds: string[],
  existentesAntes: Map<string, Fotografia>,
): Promise<void> {
  if (!novosIds.length && !existentesAntes.size) return;
  const autor = await autorDaCarga(importId);
  const novos = await fotografiasDeProdutos(executorDireto, novosIds, "contagem");
  await registrarInclusoesDaCarga(
    autor,
    "produtos",
    [...novos].map(([id, foto]) => ({ id, foto, descricao: descricaoDeProduto(foto) })),
  );
  const depois = await fotografiasDeProdutos(
    executorDireto,
    [...existentesAntes.keys()],
    "contagem",
  );
  await registrarVarias(
    executorDireto,
    [...existentesAntes].map(([id, antes]) => ({
      autor,
      cadastro: "produtos" as const,
      registroId: id,
      antes,
      depois: depois.get(id) ?? null,
      origem: ORIGEM_IMPORTACAO,
    })),
  );
}

export async function aplicarProdutos(importId: string): Promise<ResultadoProdutos> {
  const agora = new Date();

  const mapaTipoObra = new Map(
    (
      await query<{ chave: string; valor: string }>(
        `select chave, valor from conexos_import_mapa where import_id = @p0 and tipo = 'tipoObra'`,
        [importId],
      )
    ).map((linha) => [linha.chave, linha.valor] as const),
  );
  const mapaOrcamento = new Map(
    (
      await query<{ chave: string; valor: string }>(
        `select chave, valor from conexos_import_mapa where import_id = @p0 and tipo = 'orcamento'`,
        [importId],
      )
    ).map((linha) => [linha.chave, linha.valor] as const),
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
  for (const existente of await existentesDe(importId, PRODUTO)) {
    const lista = existentes.get(existente.chave) ?? [];
    lista.push({ campos: existente.campos, existente: true, dado: existente.id });
    existentes.set(existente.chave, lista);
  }

  const combinacoes = await query<
    Record<string, string | null> & { k: string; nome: string; hh: string }
  >(
    `select v.k, min(v.nome) as nome, v.hh, ${PRODUTO.campos
      .map((campo) => `min(v.[${campo.id}]) as [${campo.id}]`)
      .join(", ")}, min(v.linha) as primeira
       from (select ${sqlDaChave(PRODUTO)} as k, ${sqlDoNome(PRODUTO)} as nome, l.linha,
                    ${PRODUTO.campos.map((campo) => `${sqlDoCampo(campo)} as [${campo.id}]`).join(", ")},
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
    let variante = varianteDaLinha(variantes, campos);
    if (!variante) {
      variante = { campos: { ...campos }, existente: false, dado: novoId("pr") };
      variantes.push(variante);
      novos.push({ id: variante.dado, titulo: (cb.nome ?? "").trim(), campos: variante.campos });
    }
    produtoPorAssinatura.push([cb.hh, variante.dado]);
  }

  // Os campos da obra saem da VARIANTE, já completada por todas as linhas dela
  // — não de uma linha só.
  const linhasProduto: unknown[][] = novos.map(({ id, titulo, campos: camposDoNovo }) => [
    id,
    // Tipo de obra é OPCIONAL: sem ele o produto nasce sem tipo (NULL).
    (camposDoNovo.tipoObra ? mapaTipoObra.get(camposDoNovo.tipoObra) : undefined) ?? null,
    titulo,
    // Texto EXATO para o DECIMAL(28,10) (migração 024: capítulos fracionados).
    camposDoNovo.numeroCapitulos ?? "0",
    camposDoNovo.dataInicioGravacao ?? "",
    camposDoNovo.dataFimGravacao ?? "",
    camposDoNovo.dataInicioExibicao ?? "",
    camposDoNovo.dataFimExibicao ?? "",
    "ATIVO",
    agora,
    agora,
  ]);

  // O mapa do que a carga CRIA é gravado ANTES da inclusão (1.4.33). Até a
  // 1.4.32 vinha depois: uma queda entre os dois deixava registros criados
  // que o desfazer não reconhecia como da carga. Mapa de um registro que não
  // chegou a entrar é inofensivo — o desfazer só não acha o que apagar.
  // Só os CRIADOS: é o que o desfazer apaga. Chave e valor são o id.
  await gravarMapa(
    importId,
    "produtoNovo",
    novos.map((produto) => [produto.id, produto.id] as [string, string]),
  );
  for (let i = 0; i < linhasProduto.length; i += 5_000) {
    await bulkInsertRows("produtos", COLS_PRODUTO, linhasProduto.slice(i, i + 5_000));
  }
  await gravarMapa(importId, "produtoPorAssinatura", produtoPorAssinatura);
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
  // eles — sem data da reexibição, ordem, data base,
  // orçamento e observações, que a grade lê daí. Na obra existente, o registro
  // igual que já estiver lá é reaproveitado; o diferente é criado.
  const produtosNovos = new Set(novos.map((produto) => produto.id));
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
    for (const licenciamento of await query<{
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
      const chave = `${licenciamento.produto_id}|${[licenciamento.contrato_id, licenciamento.orcamento_id, licenciamento.ordem, licenciamento.data_base, licenciamento.observacoes].map((parte) => parte ?? "").join("|")}`;
      if (!licPorChave.has(chave)) licPorChave.set(chave, licenciamento.id);
    }
    for (const reexibicao of await query<{
      id: string;
      produto_id: string;
      data: string;
      ordem: string | null;
      orcamento_id: string | null;
      data_base: string | null;
      observacoes: string | null;
    }>(
      `select id, produto_id, data, ordem, orcamento_id, data_base, observacoes
         from reexibicoes where produto_id in (${marcadores}) order by id`,
      ids,
    )) {
      const chave = `${reexibicao.produto_id}|${[reexibicao.data, reexibicao.ordem, reexibicao.orcamento_id, reexibicao.data_base, reexibicao.observacoes ?? ""].map((parte) => parte ?? "").join("|")}`;
      if (!reexPorChave.has(chave)) reexPorChave.set(chave, reexibicao.id);
    }
  }

  // Leitura por CHAVE (1.4.21): cada lote começa depois da última linha lida,
  // pela chave primária (import_id, linha). Com OFFSET o banco relia e
  // descartava tudo o que já tinha passado — o lote 8 de uma carga de 168 mil
  // linhas percorria 140 mil para entregar 20 mil.
  const LOTE = 20_000;
  for (let ultimaLinha = 0; ; ) {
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
        where l.import_id = @p0 and l.linha > @p1
          and l.r_produto_id is not null and ${SQL_LINHA_DE_INCLUSAO}
        order by l.linha offset 0 rows fetch next ${LOTE} rows only`,
      [importId, ultimaLinha],
    );
    if (!linhas.length) break;
    ultimaLinha = linhas[linhas.length - 1].linha;

    for (const linha of linhas) {
      const celulas = JSON.parse(linha.celulas) as Record<string, string>;
      const produtoId = linha.r_produto_id;
      if (!produtoId) continue;

      // Elenco: só obra nova; exige contrato de serviços, pessoa e função.
      if (
        produtosNovos.has(produtoId) &&
        linha.r_contrato_sa_id &&
        linha.r_pessoa_id &&
        linha.r_funcao_id
      ) {
        const eid = novoId("el");
        elenco.push([
          eid,
          produtoId,
          linha.r_contrato_sa_id,
          linha.r_pessoa_id,
          linha.r_funcao_id,
          celulas.papel ?? "",
          "[]",
        ]);
        elencoPorLinha.push([String(linha.linha), eid]);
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
      const origemLinha = origemBaseDeRotulo((linha.origem_despesa ?? "").trim());

      // Licenciamento — só em linha de VENDA.
      const orcId = mapaOrcamento.get((celulas.orcamento ?? "").trim().toLowerCase());
      const ordem = celulas.ordem || undefined;
      const dataBase = celulas.dataBase ? dataISO(celulas.dataBase) : undefined;
      const obs = celulas.observacoes || undefined;
      if (
        origemLinha === "VENDA" &&
        (linha.contrato_venda_id || orcId || ordem || dataBase || obs)
      ) {
        const chave = `${produtoId}|${[linha.contrato_venda_id, orcId, ordem, dataBase, obs].map((parte) => parte ?? "").join("|")}`;
        let lid = licPorChave.get(chave);
        if (!lid) {
          lid = novoId("lc");
          licPorChave.set(chave, lid);
          lics.push([
            lid,
            produtoId,
            linha.contrato_venda_id ?? null,
            orcId ?? null,
            ordem ?? null,
            dataBase ?? null,
            obs ?? null,
          ]);
        }
        licPorLinha.push([String(linha.linha), lid]);
      }

      // Reexibição — só em linha de REEXIBICAO, e só com Data da reexibição
      // (a coluna `data` é NOT NULL: sem ela não há reexibição a registrar).
      const rxData = celulas.dataReexibicao ? dataISO(celulas.dataReexibicao) : undefined;
      if (origemLinha === "REEXIBICAO" && rxData) {
        const rxOrc = mapaOrcamento.get((celulas.orcamento ?? "").trim().toLowerCase());
        const rxOrdem = celulas.ordem || undefined;
        const rxDataBase = celulas.dataBase ? dataISO(celulas.dataBase) : undefined;
        // As observações entram na chave, como no licenciamento acima. Sem
        // elas, linhas da mesma reexibição com observações diferentes
        // dividiam um registro só e ficava a observação da PRIMEIRA — 219
        // conexos da carga do cliente mostravam a observação de outra pessoa.
        // Os Capítulos reexibidos SAÍRAM da chave na 1.3.0: são do conexo
        // (`import-conexos.ts`), e não desdobram mais a reexibição.
        const chave = `${produtoId}|${[rxData, rxOrdem, rxOrc, rxDataBase, celulas.observacoes || ""].map((parte) => parte ?? "").join("|")}`;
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
            null,
            null,
            celulas.observacoes || null,
          ]);
        }
        reexPorLinha.push([String(linha.linha), rid]);
      }
    }
  }

  // "Antes" das obras já cadastradas que vão ganhar licenciamento/reexibição.
  const existentesAntes = await fotosAntesDasObrasExistentes(produtosNovos, lics, reexs);
  // Só os CRIADOS — o desfazer apaga por estes, porque a carga também registra
  // licenciamento e reexibição em obra que já existia. Gravados ANTES da
  // inclusão (1.4.33): ver a nota dos produtos, acima.
  await gravarMapa(
    importId,
    "licNovo",
    lics.map((linha) => [String(linha[0]), String(linha[0])] as [string, string]),
  );
  await gravarMapa(
    importId,
    "reexNovo",
    reexs.map((linha) => [String(linha[0]), String(linha[0])] as [string, string]),
  );
  for (let i = 0; i < elenco.length; i += 20_000)
    await bulkInsertRows("elenco_items", COLS_ELENCO, elenco.slice(i, i + 20_000));
  for (let i = 0; i < lics.length; i += 20_000)
    await bulkInsertRows("licenciamentos", COLS_LIC, lics.slice(i, i + 20_000));
  for (let i = 0; i < reexs.length; i += 20_000)
    await bulkInsertRows("reexibicoes", COLS_REEX, reexs.slice(i, i + 20_000));

  // Histórico (1.4.30), depois de a obra e os filhos estarem gravados.
  await registrarHistoricoDeProdutos(importId, [...produtosNovos], existentesAntes);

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
