/**
 * Recálculo das colunas do RF007 materializadas em `conexos` (`calc_*`).
 *
 * As 19 colunas do RF007 eram calculadas a cada leitura. Somar UMA delas sobre
 * 200 mil conexos custava 6,68s (o dashboard, que soma quatro, custava 13,94s):
 * o otimizador inlineia a cadeia de CROSS APPLY, então cada linha reavalia a
 * árvore inteira. Materializadas, as mesmas somas custam 0,12s.
 *
 * ⚠️ Este módulo é o ÚNICO lugar que escreve as colunas `calc_*`. Quem alterar
 * qualquer INSUMO delas tem de chamar `recalcularConexos` com o escopo do que
 * mudou — e os insumos não estão só no conexo:
 *
 *   conexo ......... total_media_aplicacao_periodo, media_ultimas_12,
 *                    valor_retribuicao_mensal, variacao, total_pago_aplicacao_elenco,
 *                    taxa_conversao, deducoes, capitulos_reexibidos (1.3.0),
 *                    venda_bruta (1.4.6),
 *                    funcao_id, situacao_pagamento_id, origem_despesa_id
 *   produto ........ numero_capitulos
 *   contrato SA .... percentual_sobre_reexibicao (e parcial)
 *   contrato venda . percentual_sobre_venda
 *   reexibição ..... data (só a Origem Unificada, que não é materializada)
 *   licenciamento .. qual contrato de venda o conexo enxerga
 *   função ......... extra.considerar
 *   LOOKUPS ........ o NOME de origem_despesa e de situacoes_pagamento entra em
 *                    comparação ("Venda", "Pago"), então renomear um deles muda
 *                    o cálculo de todos os conexos que o usam — daí o escopo
 *                    "todos" existir.
 *
 * A rede de segurança é `npm run check:rf007`: ele compara o cálculo em
 * TypeScript com o que está GRAVADO, linha a linha. Valor velho reprova igual a
 * erro de fórmula.
 */
import { execute, query } from "@/db/client";
import { CALC_PERSISTIDAS, COLUNA_BUSCA, buildCalcApplies, buscaExpr } from "./columns-sql";

/**
 * JOINs de que a cadeia precisa. É um subconjunto do FROM da grade: os níveis
 * k0..k6 só tocam c, p, csa, cv, lic, rx, fn, sp e od.
 */
/** Só os JOINs, sem o `from` — o UPDATE por escopo amplo entra pela temporária. */
const JOINS_CALC = `
  join produtos p on p.id = c.produto_id
  left join contratos csa on csa.id = c.contrato_id
  left join funcoes fn on fn.id = c.funcao_id
  left join reexibicoes rx on rx.id = c.reexibicao_id
  left join licenciamentos lic on lic.id = c.licenciamento_id
  left join contratos cv on cv.id = lic.contrato_id
  left join situacoes_pagamento sp on sp.id = c.situacao_pagamento_id
  left join origem_despesa od on od.id = c.origem_despesa_id
  left join pessoas pe on pe.id = c.pessoa_id
  left join tipos_obra tob on tob.id = p.tipo_obra_id`;

const FROM_CALC = `from conexos c${JOINS_CALC}`;

const SETS = [
  ...Object.values(CALC_PERSISTIDAS).map(
    (persistida) => `${persistida.coluna} = ${persistida.alias}`,
  ),
  // Texto pesquisável: mesma passada, mesmo escopo (ver migration 006).
  `${COLUNA_BUSCA} = ${buscaExpr()}`,
].join(", ");

export type EscopoRecalculo =
  | { tipo: "todos" }
  | { tipo: "conexos"; ids: readonly string[] }
  | { tipo: "importacao"; importId: string }
  | { tipo: "importacaoCompleta"; importId: string }
  /** Só o que usa um registro ALTERADO pela carga — o recálculo do desfazer (1.4.21). */
  | { tipo: "alteradosPelaImportacao"; importId: string }
  | { tipo: "produto"; produtoId: string }
  | { tipo: "contrato"; contratoId: string }
  | { tipo: "reexibicao"; reexibicaoId: string }
  | { tipo: "licenciamento"; licenciamentoId: string }
  | { tipo: "funcao"; funcaoId: string }
  | { tipo: "pessoa"; pessoaId: string }
  /** Conexos com valor na coluna de usuário — a busca muda ao criá-la ou removê-la. */
  | { tipo: "colunaUsuario"; nomeTecnico: string };

/**
 * Os conexos que usam um registro que a carga `@p0` ALTEROU, lidos do rastro
 * (`conexos_import_alteracoes`). Um contrato alterado vale pelos dois caminhos
 * (serviços artísticos direto, venda pelo licenciamento), como no escopo
 * "contrato"; pessoa entra pela busca (migration 006).
 */
const USAM_REGISTRO_ALTERADO = `
          select c.id from conexos c
            join conexos_import_alteracoes a on a.import_id = @p0 and a.registro_id = c.id
                                            and a.entidade = 'conexo'
          union
          select c.id from conexos c
            join conexos_import_alteracoes a on a.import_id = @p0 and a.registro_id = c.produto_id
                                            and a.entidade = 'produto'
          union
          select c.id from conexos c
            join conexos_import_alteracoes a on a.import_id = @p0 and a.registro_id = c.contrato_id
                                            and a.entidade in ('contratoSa', 'contratoVenda')
          union
          select c.id from conexos c
            join licenciamentos l on l.id = c.licenciamento_id
            join conexos_import_alteracoes a on a.import_id = @p0 and a.registro_id = l.contrato_id
                                            and a.entidade in ('contratoSa', 'contratoVenda')
          union
          select c.id from conexos c
            join conexos_import_alteracoes a on a.import_id = @p0
                                            and a.registro_id = c.licenciamento_id
                                            and a.entidade = 'licenciamento'
          union
          select c.id from conexos c
            join conexos_import_alteracoes a on a.import_id = @p0
                                            and a.registro_id = c.reexibicao_id
                                            and a.entidade = 'reexibicao'
          union
          select c.id from conexos c
            join conexos_import_alteracoes a on a.import_id = @p0 and a.registro_id = c.funcao_id
                                            and a.entidade = 'funcao'
          union
          select c.id from conexos c
            join conexos_import_alteracoes a on a.import_id = @p0 and a.registro_id = c.pessoa_id
                                            and a.entidade = 'pessoa'`;

/**
 * Condição que seleciona os conexos do escopo, sobre o alias `z` de uma
 * subconsulta em `conexos` (não sobre o `c` do UPDATE).
 */
function condicaoDoEscopo(escopo: EscopoRecalculo): { cond: string; params: unknown[] } {
  switch (escopo.tipo) {
    case "todos":
      return { cond: "", params: [] };
    case "conexos":
      return {
        cond: `z.id in (${escopo.ids.map((_, i) => `@p${i}`).join(", ")})`,
        params: [...escopo.ids],
      };
    case "importacao":
      // Só o que a carga criou — o mapa `conexoNovo` guarda exatamente isso.
      return {
        cond: `z.id in (select valor from conexos_import_mapa
                         where import_id = @p0 and tipo = 'conexoNovo')`,
        params: [escopo.importId],
      };
    case "importacaoCompleta":
      // O que a carga CRIOU mais tudo o que usa um registro que ela ALTEROU,
      // numa consulta só.
      return {
        cond: `z.id in (
          select valor from conexos_import_mapa where import_id = @p0 and tipo = 'conexoNovo'
          union
          ${USAM_REGISTRO_ALTERADO})`,
        params: [escopo.importId],
      };
    case "alteradosPelaImportacao":
      return { cond: `z.id in (${USAM_REGISTRO_ALTERADO})`, params: [escopo.importId] };
    case "produto":
      return { cond: "z.produto_id = @p0", params: [escopo.produtoId] };
    case "contrato":
      // O contrato pode ser o de serviços artísticos do conexo OU o de venda,
      // que o conexo enxerga através do licenciamento.
      return {
        cond: `(z.contrato_id = @p0 or z.licenciamento_id in
                 (select id from licenciamentos where contrato_id = @p0))`,
        params: [escopo.contratoId],
      };
    case "reexibicao":
      return { cond: "z.reexibicao_id = @p0", params: [escopo.reexibicaoId] };
    case "licenciamento":
      return { cond: "z.licenciamento_id = @p0", params: [escopo.licenciamentoId] };
    case "funcao":
      return { cond: "z.funcao_id = @p0", params: [escopo.funcaoId] };
    case "pessoa":
      // Só a BUSCA depende do nome da pessoa; nenhuma fórmula do RF007 depende.
      return { cond: "z.pessoa_id = @p0", params: [escopo.pessoaId] };
    case "colunaUsuario":
      // Só a BUSCA depende das colunas de usuário. O caminho JSON tem de ser
      // literal; o nome técnico só tem [a-z0-9_] (validado na criação), e é
      // conferido de novo aqui.
      if (!/^[A-Za-z0-9_]+$/.test(escopo.nomeTecnico)) return { cond: "1 = 0", params: [] };
      return {
        cond: `z.custom_fields is not null and json_value(z.custom_fields, '$.${escopo.nomeTecnico}') is not null`,
        params: [],
      };
  }
}

/** Ids por UPDATE no escopo "conexos" — teto de parâmetros do T-SQL é 2.100. */
const LOTE_IDS = 1_000;
/** Linhas por UPDATE numa varredura ampla, para não segurar lock longo. */
const LOTE_LINHAS = 20_000;

/**
 * Recalcula e grava as colunas `calc_*`. Devolve quantas linhas foram escritas.
 *
 * Escopos amplos vão em LOTES: um UPDATE único sobre 200 mil linhas segura lock
 * e infla o log de transação. A janela de cada lote sai de um OFFSET/FETCH
 * ordenado por `(id_ordem, id)` — como o UPDATE não altera essas duas colunas, a
 * ordem não muda no meio da varredura e nenhuma linha é pulada ou repetida.
 */
export async function recalcularConexos(
  escopo: EscopoRecalculo = { tipo: "todos" },
): Promise<number> {
  // A FÓRMULA vem da cadeia, não da coluna gravada — é ela que produz o valor.
  const applies = buildCalcApplies();

  // Poucos ids conhecidos: vai direto, sem varredura.
  if (escopo.tipo === "conexos") {
    if (!escopo.ids.length) return 0;
    let recalculados = 0;
    for (let i = 0; i < escopo.ids.length; i += LOTE_IDS) {
      const lote = [...escopo.ids].slice(i, i + LOTE_IDS);
      const params = lote;
      const lista = lote.map((_, j) => `@p${j}`).join(", ");
      recalculados += await execute(
        `update c set ${SETS} ${FROM_CALC}${applies} where c.id in (${lista})`,
        params,
      );
    }
    return recalculados;
  }

  const { cond, params } = condicaoDoEscopo(escopo);

  // O escopo é MATERIALIZADO numa tabela temporária antes do UPDATE, e o laço
  // dos lotes roda dentro do próprio lote de SQL.
  //
  // ⚠️ Isto não é estilo: é a diferença entre segundos e minutos. A forma
  // anterior — `where c.id in (select … order by … offset/fetch)` — fazia o
  // otimizador avaliar a cadeia de CROSS APPLY sobre a tabela INTEIRA e só
  // depois filtrar. Medido com 10 mil conexos numa base de 10 mil:
  //
  //     UPDATE … where c.id in (janela), 200 linhas ...... 263s
  //     UPDATE … where c.id in (janela), 800 linhas ...... 277s   ← não é o volume
  //     UPDATE … join #alvo, 10.000 linhas ................ 2,6s
  //
  // O tempo quase não mudava entre 200 e 800 linhas, o que denuncia que o custo
  // não vinha das linhas escritas. Com a temporária (chave primária em `n`,
  // cardinalidade conhecida) o plano vira um seek dirigido pelo alvo.
  //
  // O laço fica no servidor porque a temporária vive na CONEXÃO: um laço em
  // TypeScript mandaria cada lote pelo pool, e o segundo poderia cair noutra
  // conexão, onde `#alvo` não existe. Cada UPDATE é autocommit — nenhuma
  // transação longa segurando lock, que é o que o lote sempre evitou.
  const [linha] = await query<{ total: number }>(
    `if object_id('tempdb..#alvo') is not null drop table #alvo;
     create table #alvo (n bigint not null primary key, id nvarchar(150) not null unique);
     insert into #alvo (n, id)
       select row_number() over (order by z.id_ordem, z.id), z.id
         from conexos z${cond ? ` where ${cond}` : ""};

     -- O laço anda pelo TAMANHO DO ALVO, não pelo que cada lote escreveu.
     -- Parar no primeiro lote que escreve menos que o pedido parece equivalente
     -- e não é: o join com produtos é INNER, então um conexo sem produto faria
     -- a varredura terminar no meio, deixando o resto com valor velho -- em
     -- silêncio, que e o pior jeito de errar aqui.
     declare @off bigint = 0, @total bigint = 0;
     declare @max bigint = (select isnull(max(n), 0) from #alvo);
     while @off < @max
     begin
       update c set ${SETS}
         from conexos c
         join #alvo a on a.id = c.id and a.n > @off and a.n <= @off + ${LOTE_LINHAS}
         ${JOINS_CALC}${applies};
       set @total = @total + @@rowcount;
       set @off = @off + ${LOTE_LINHAS};
     end
     drop table #alvo;
     select @total as total;`,
    params,
  );
  return linha?.total ?? 0;
}

/**
 * Recalcula o que uma IMPORTAÇÃO afetou: o que ela criou mais o que ela alterou.
 *
 * A parte alterada não se resume aos conexos da planilha — a etapa de atualização
 * mexe em produto, contrato, licenciamento, reexibição e cadastro de funções, e
 * um contrato alterado muda o cálculo de TODOS os conexos que o usam, inclusive
 * os que não estavam no arquivo. O escopo sai de `conexos_import_alteracoes`,
 * que já registra exatamente qual registro de qual entidade foi tocado.
 */
export async function recalcularPorImportacao(importId: string): Promise<number> {
  // UMA passada sobre a união de tudo o que a carga tocou. Era uma chamada por
  // registro alterado — numa atualização de 1.683 linhas, milhares de chamadas
  // e 235 s (medido); o conexo que usa três registros alterados era
  // recalculado três vezes.
  return recalcularConexos({ tipo: "importacaoCompleta", importId });
}
