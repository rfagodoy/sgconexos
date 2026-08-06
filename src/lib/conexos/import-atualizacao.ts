/**
 * Etapa de ATUALIZAÇÃO da importação: linhas com ID de conexo preenchido.
 *
 * ⚠️ É a única etapa que ALTERA dado existente. As demais só criam, e criar
 * errado se desfaz com `importar-planilha.ts --desfazer`. Aqui, sobrescrever
 * errado não tem rastro — por isso o valor ANTERIOR de cada campo é guardado no
 * mapa (`campoAnterior`) antes de gravar.
 *
 * ROTEAMENTO (extraído de `applyEdit` em _app.conexos.tsx). Cada coluna da
 * planilha pertence a uma entidade:
 *
 *   conexo ......... papel, funcao, origemDespesa, situacao, tipoSolicitacao,
 *                    totalMediaAplicacaoPeriodo, territorioExibicao,
 *                    dataBaseAtualizacao, aplicacaoInicio, aplicacaoTermino,
 *                    variacao, mediaUltimas12, valorRetribuicaoMensal
 *   produto ........ produto, numeroCapitulos, totalPagoElenco, dataInicio/Fim
 *                    Gravacao, dataInicio/FimExibicao, tipoObra
 *   contrato SA .... numeroContrato, numeroContratoSUse, vigências, moeda,
 *                    índice, país, observações, 2 percentuais
 *   contrato venda . instrumento, sUse, vigências, moeda, índice, país, obs,
 *                    financeiro (recalcula valor bruto e líquido)
 *   licenciamento .. ordem, dataBase, observações, orçamento
 *   reexibição ..... data, dataBase, ordem, observações, orçamento, capítulos
 *   pessoa ......... participante
 *   lookup função .. considerarFuncao
 *
 * ESTA VERSÃO cobre apenas o grupo do CONEXO. As demais colunas de uma linha de
 * atualização são registradas como pendência, NÃO aplicadas em silêncio — quem
 * lê o relatório sabe exatamente o que entrou e o que não entrou.
 */
import { bulkInsertRows, query, execute, type BulkColumn } from "@/db/client";
import { camposEscalaresDeCelulas } from "./import-xlsx";
import { gravarMapa } from "./import-resolver";

/** Colunas da planilha que pertencem ao PRÓPRIO conexo → coluna física. */
const CAMPOS_DO_CONEXO: Record<string, { coluna: string; tipo: "texto" | "numero" | "lookup" }> = {
  papel: { coluna: "papel", tipo: "texto" },
  dataBaseAtualizacao: { coluna: "data_base_atualizacao", tipo: "texto" },
  aplicacaoInicio: { coluna: "aplicacao_inicio", tipo: "texto" },
  aplicacaoTermino: { coluna: "aplicacao_termino", tipo: "texto" },
  totalMediaAplicacaoPeriodo: { coluna: "total_media_aplicacao_periodo", tipo: "numero" },
  mediaUltimas12: { coluna: "media_ultimas_12", tipo: "numero" },
  valorRetribuicaoMensal: { coluna: "valor_retribuicao_mensal", tipo: "numero" },
  variacao: { coluna: "variacao", tipo: "numero" },
  funcao: { coluna: "funcao_id", tipo: "lookup" },
  origemDespesa: { coluna: "origem_despesa_id", tipo: "lookup" },
  situacao: { coluna: "situacao_pagamento_id", tipo: "lookup" },
  tipoSolicitacao: { coluna: "tipo_solicitacao_id", tipo: "lookup" },
  territorioExibicao: { coluna: "territorio_exibicao_id", tipo: "lookup" },
};

/** Mapa da coluna da planilha → nome do mapa de lookup já resolvido. */
const MAPA_DO_LOOKUP: Record<string, string> = {
  funcao: "funcao",
  origemDespesa: "origemDespesa",
  situacao: "situacao",
  tipoSolicitacao: "tipoSolicitacao",
  territorioExibicao: "territorio",
};

/** Colunas de atualização que esta versão ainda NÃO aplica, por entidade. */
const NAO_SUPORTADAS: Record<string, string> = {};
for (const [entidade, colunas] of Object.entries({
  produto: [
    "produto",
    "numeroCapitulos",
    "totalPagoElenco",
    "dataInicioGravacao",
    "dataFimGravacao",
    "dataInicioExibicao",
    "dataFimExibicao",
    "tipoObra",
  ],
  "contrato de serviços artísticos": [
    "numeroContrato",
    "numeroContratoSUse",
    "contratoSaInicioVigencia",
    "contratoSaTerminoVigencia",
    "contratoSaDataAssinatura",
    "contratoSaMoeda",
    "contratoSaIndice",
    "contratoSaPais",
    "contratoSaObservacoes",
    "contratoSaPercReexibicao",
    "contratoSaPercReexibicaoParcial",
  ],
  "contrato de venda": [
    "contratoVendaInstrumento",
    "contratoVendaNumeroSUse",
    "contratoVendaInicioVigencia",
    "contratoVendaTerminoVigencia",
    "contratoVendaDataAssinatura",
    "contratoVendaMoeda",
    "contratoVendaIndice",
    "contratoVendaPais",
    "contratoVendaObservacoes",
    "contratoVendaVendaBruta",
    "contratoVendaTaxaConversao",
    "contratoVendaDeducoes",
    "contratoVendaPercVenda",
    "contratoVendaPercVendaParcial",
  ],
  licenciamento: [
    "licenciamentoOrdem",
    "licenciamentoDataBase",
    "licenciamentoObservacoes",
    "licenciamentoOrcamento",
  ],
  reexibição: [
    "dataReexibicao",
    "reexibicaoDataBase",
    "reexibicaoOrdem",
    "reexibicaoObservacoes",
    "reexibicaoOrcamento",
    "capitulosReexibidos",
  ],
  pessoa: ["participante"],
  "cadastro de funções": ["considerarFuncao"],
})) {
  for (const c of colunas) NAO_SUPORTADAS[c] = entidade;
}

const COLS_PENDENCIA: BulkColumn[] = [
  { name: "import_id", type: "nvarchar", nullable: false },
  { name: "linha", type: "int", nullable: false },
  { name: "coluna", type: "int" },
  { name: "campo", type: "nvarchar" },
  { name: "mensagem", type: "nvarchar", nullable: false },
];

export interface ResultadoAtualizacao {
  linhas: number;
  camposAplicados: number;
  camposNaoSuportados: number;
  idsDesconhecidos: number;
}

export async function aplicarAtualizacoes(importId: string): Promise<ResultadoAtualizacao> {
  const mapaDe = async (tipo: string) =>
    new Map(
      (
        await query<{ chave: string; valor: string }>(
          `select chave, valor from conexos_import_mapa where import_id = @p0 and tipo = @p1`,
          [importId, tipo],
        )
      ).map((l) => [l.chave, l.valor] as const),
    );
  const lookups: Record<string, Map<string, string>> = {};
  for (const nome of new Set(Object.values(MAPA_DO_LOOKUP))) lookups[nome] = await mapaDe(nome);

  const pendencias: unknown[][] = [];
  const anteriores: Array<[string, string]> = [];
  let linhas = 0;
  let camposAplicados = 0;
  let camposNaoSuportados = 0;
  let idsDesconhecidos = 0;

  const LOTE = 5_000;
  for (let offset = 0; ; offset += LOTE) {
    const linhasLote = await query<{
      linha: number;
      conexo_id: string;
      celulas: string;
      existe: number;
    }>(
      `select l.linha, l.conexo_id, l.celulas,
              case when c.id is null then 0 else 1 end as existe
         from conexos_import_linhas l
         left join conexos c on c.id = l.conexo_id
        where l.import_id = @p0 and l.conexo_id is not null
        order by l.linha offset ${offset} rows fetch next ${LOTE} rows only`,
      [importId],
    );
    if (!linhasLote.length) break;

    for (const l of linhasLote) {
      if (!l.existe) {
        idsDesconhecidos++;
        pendencias.push([importId, l.linha, null, "id", `Conexo "${l.conexo_id}" não existe.`]);
        continue;
      }
      linhas++;
      const celulas = JSON.parse(l.celulas) as Record<string, string>;
      const { campos } = camposEscalaresDeCelulas(celulas);

      const sets: string[] = [];
      const params: unknown[] = [l.conexo_id];
      const alterados: string[] = [];

      for (const [coluna, valor] of Object.entries(celulas)) {
        if (coluna === "id") continue;
        const texto = (valor ?? "").trim();
        // Célula vazia NUNCA sobrescreve — mesma regra da tela.
        if (!texto) continue;

        const entidade = NAO_SUPORTADAS[coluna];
        if (entidade) {
          camposNaoSuportados++;
          pendencias.push([
            importId,
            l.linha,
            null,
            coluna,
            `Atualização de campo de ${entidade} ainda não suportada — valor ignorado.`,
          ]);
          continue;
        }

        const meta = CAMPOS_DO_CONEXO[coluna];
        if (!meta) continue; // coluna calculada/desconhecida: ignorada, como na tela

        let novo: unknown;
        if (meta.tipo === "lookup") {
          const id = lookups[MAPA_DO_LOOKUP[coluna]]?.get(texto.toLowerCase());
          if (!id) continue; // sem correspondência: não mexe no vínculo
          novo = id;
        } else if (meta.tipo === "numero") {
          const n = campos[coluna === "variacao" ? "variacao" : coluna] as number | undefined;
          if (n === undefined) continue;
          // `variacao` é exibida como % e gravada como fração (÷ 100).
          novo = coluna === "variacao" ? n / 100 : n;
        } else {
          novo = campos[coluna] ?? texto;
        }

        params.push(novo);
        sets.push(`${meta.coluna} = @p${params.length - 1}`);
        alterados.push(meta.coluna);
      }

      if (!sets.length) continue;

      // Guarda o valor ANTERIOR antes de sobrescrever — é o que permite auditar
      // (e futuramente desfazer) uma atualização.
      const antes = await query<Record<string, unknown>>(
        `select ${alterados.join(", ")} from conexos where id = @p0`,
        [l.conexo_id],
      );
      if (antes[0]) {
        anteriores.push([`${l.linha}`, JSON.stringify(antes[0]).slice(0, 150)]);
      }

      await execute(`update conexos set ${sets.join(", ")} where id = @p0`, params);
      camposAplicados += sets.length;
    }
  }

  if (pendencias.length) {
    for (let i = 0; i < pendencias.length; i += 20_000)
      await bulkInsertRows(
        "conexos_import_pendencias",
        COLS_PENDENCIA,
        pendencias.slice(i, i + 20_000),
      );
  }
  await gravarMapa(importId, "campoAnterior", anteriores);

  return { linhas, camposAplicados, camposNaoSuportados, idsDesconhecidos };
}
