/**
 * Etapa final da importação: cria os CONEXOS a partir do staging.
 *
 * É a única etapa com o volume inteiro da planilha (centenas de milhares de
 * linhas), então nada é acumulado: as linhas são lidas em blocos, convertidas e
 * despejadas por bulk copy. Todos os vínculos já estão resolvidos nas colunas
 * `r_*` das etapas anteriores — aqui só resta converter os escalares e gravar.
 */
import { bulkInsertRows, query, queryOne, execute, type BulkColumn } from "@/db/client";
import { camposEscalaresDeCelulas, origemBaseDeRotulo } from "./import-xlsx";
import { gravarMapa } from "./import-resolver";

/** camelCase (Conexo) → coluna física, só dos campos que a importação preenche. */
const CAMPO_PARA_COLUNA: Record<string, string> = {
  papel: "papel",
  ordem: "ordem",
  formaParticipacao: "forma_participacao",
  numeroAP: "numero_ap",
  cnpjCpf: "cnpj_cpf",
  observacoes: "observacoes",
  dataSolicitacao: "data_solicitacao",
  dataBaseAtualizacao: "data_base_atualizacao",
  dcAbertoAte: "dc_aberto_ate",
  aplicacaoInicio: "aplicacao_inicio",
  aplicacaoTermino: "aplicacao_termino",
  totalPagoAplicacao: "total_pago_aplicacao",
  totalPagoAplicacaoElenco: "total_pago_aplicacao_elenco",
  totalMediaAplicacaoPeriodo: "total_media_aplicacao_periodo",
  baseCalculo: "base_calculo",
  mediaCriacaoDirecao: "media_criacao_direcao",
  valorRetribuicaoMensal: "valor_retribuicao_mensal",
  mediaUltimas12: "media_ultimas_12",
  percSobreReexibicao: "perc_sobre_reexibicao",
  percSobreReexibicaoParcial: "perc_sobre_reexibicao_parcial",
  percSobreVenda: "perc_sobre_venda",
  valorAtualizadoReexibicao: "valor_atualizado_reexibicao",
  valorAtualizadoReexibicaoMesCorrente: "valor_atualizado_reexibicao_mes_corrente",
  valorAtualizadoVenda: "valor_atualizado_venda",
  valorVariacaoReexibicao: "valor_variacao_reexibicao",
  valorVariacaoVenda: "valor_variacao_venda",
  variacao: "variacao",
  dcBruto: "dc_bruto",
  dcPagos: "dc_pagos",
  valorPago: "valor_pago",
  totalPagarReexibicao: "total_pagar_reexibicao",
  totalPagarVenda: "total_pagar_venda",
};

/** Colunas gravadas, na ordem posicional do bulk copy. */
const COLS_CONEXO: BulkColumn[] = [
  { name: "id", type: "nvarchar", nullable: false },
  { name: "produto_id", type: "nvarchar", nullable: false },
  { name: "origem", type: "nvarchar", nullable: false },
  { name: "criado_em", type: "datetimeoffset", nullable: false },
  { name: "contrato_id", type: "nvarchar" },
  { name: "elenco_item_id", type: "nvarchar" },
  { name: "pessoa_id", type: "nvarchar" },
  { name: "funcao_id", type: "nvarchar" },
  { name: "licenciamento_id", type: "nvarchar" },
  { name: "reexibicao_id", type: "nvarchar" },
  { name: "empresa_contratada_id", type: "nvarchar" },
  { name: "origem_despesa_id", type: "nvarchar" },
  { name: "situacao_pagamento_id", type: "nvarchar" },
  { name: "tipo_solicitacao_id", type: "nvarchar" },
  { name: "indice_reajuste_id", type: "nvarchar" },
  { name: "territorio_exibicao_id", type: "nvarchar" },
  { name: "papel", type: "nvarchar" },
  { name: "ordem", type: "nvarchar" },
  { name: "forma_participacao", type: "nvarchar" },
  { name: "numero_ap", type: "nvarchar" },
  { name: "cnpj_cpf", type: "nvarchar" },
  { name: "observacoes", type: "nvarcharmax" },
  { name: "data_solicitacao", type: "nvarchar" },
  { name: "data_base_atualizacao", type: "nvarchar" },
  { name: "dc_aberto_ate", type: "nvarchar" },
  { name: "aplicacao_inicio", type: "nvarchar" },
  { name: "aplicacao_termino", type: "nvarchar" },
  { name: "total_pago_aplicacao", type: "float" },
  { name: "total_pago_aplicacao_elenco", type: "float" },
  { name: "total_media_aplicacao_periodo", type: "float" },
  { name: "base_calculo", type: "float" },
  { name: "media_criacao_direcao", type: "float" },
  { name: "valor_retribuicao_mensal", type: "float" },
  { name: "media_ultimas_12", type: "float" },
  { name: "perc_sobre_reexibicao", type: "float" },
  { name: "perc_sobre_reexibicao_parcial", type: "float" },
  { name: "perc_sobre_venda", type: "float" },
  { name: "valor_atualizado_reexibicao", type: "float" },
  { name: "valor_atualizado_reexibicao_mes_corrente", type: "float" },
  { name: "valor_atualizado_venda", type: "float" },
  { name: "valor_variacao_reexibicao", type: "float" },
  { name: "valor_variacao_venda", type: "float" },
  { name: "variacao", type: "float" },
  { name: "dc_bruto", type: "float" },
  { name: "dc_pagos", type: "float" },
  { name: "valor_pago", type: "float" },
  { name: "total_pagar_reexibicao", type: "float" },
  { name: "total_pagar_venda", type: "float" },
];

const ORDEM_COLUNAS = COLS_CONEXO.map((c) => c.name);

export interface ResultadoConexos {
  criados: number;
  ignorados: number;
  problemas: number;
}

/**
 * Reserva um intervalo contíguo de ids na SEQUENCE — mesma origem usada pela
 * tela, para os ids da importação não colidirem com os da inclusão manual.
 */
async function reservarIds(quantidade: number): Promise<number> {
  const row = await queryOne<{ primeiro: number | string }>(
    `declare @first sql_variant;
     exec sys.sp_sequence_get_range
       @sequence_name = N'dbo.conexos_id_seq',
       @range_size = @p0,
       @range_first_value = @first output;
     select convert(bigint, @first) as primeiro;`,
    [quantidade],
  );
  return Number(row?.primeiro ?? 0);
}

export async function aplicarConexos(importId: string): Promise<ResultadoConexos> {
  const agora = new Date();

  // Só entram linhas de INCLUSÃO (sem id na planilha) que chegaram com produto
  // resolvido — sem produto não há conexo possível.
  const alvo = `from conexos_import_linhas l
     where l.import_id = @p0 and l.conexo_id is null and l.r_produto_id is not null`;
  const total = Number(
    (await queryOne<{ n: number }>(`select count(*) as n ${alvo}`, [importId]))?.n ?? 0,
  );
  if (total === 0) return { criados: 0, ignorados: 0, problemas: 0 };

  const primeiroId = await reservarIds(total);
  let proximo = primeiroId;

  // Lookups por linha vêm dos mapas montados nas etapas anteriores.
  const mapaDe = async (tipo: string) =>
    new Map(
      (
        await query<{ chave: string; valor: string }>(
          `select chave, valor from conexos_import_mapa where import_id = @p0 and tipo = @p1`,
          [importId, tipo],
        )
      ).map((l) => [l.chave, l.valor] as const),
    );
  const situacoes = await mapaDe("situacao");
  const tiposSolicitacao = await mapaDe("tipoSolicitacao");
  const origensDespesa = await mapaDe("origemDespesa");
  const indices = await mapaDe("indice");
  const territorios = await mapaDe("territorio");

  const conexoPorLinha: Array<[string, string]> = [];
  const pendencias: unknown[][] = [];
  let criados = 0;
  let ignorados = 0;

  const LOTE = 20_000;
  for (let offset = 0; ; offset += LOTE) {
    const linhas = await query<{
      linha: number;
      celulas: string;
      origem_despesa: string | null;
      r_produto_id: string;
      r_pessoa_id: string | null;
      r_empresa_id: string | null;
      r_funcao_id: string | null;
      r_contrato_sa_id: string | null;
      r_elenco_item_id: string | null;
      r_licenciamento_id: string | null;
      r_reexibicao_id: string | null;
    }>(
      `select l.linha, l.celulas, l.origem_despesa, l.r_produto_id, l.r_pessoa_id,
              l.r_empresa_id, l.r_funcao_id, l.r_contrato_sa_id, l.r_elenco_item_id,
              l.r_licenciamento_id, l.r_reexibicao_id
         ${alvo}
        order by l.linha offset ${offset} rows fetch next ${LOTE} rows only`,
      [importId],
    );
    if (!linhas.length) break;

    const bloco: unknown[][] = [];
    for (const l of linhas) {
      const c = JSON.parse(l.celulas) as Record<string, string>;
      // Origem é OBRIGATÓRIA e decide de qual lado do produto o conexo lê
      // (licenciamento ou reexibição). Não há palpite padrão: gravar no lado
      // errado muda o cálculo de venda, então a linha é recusada com o motivo.
      const rotuloOrigem = (l.origem_despesa ?? "").trim();
      const origem = origemBaseDeRotulo(rotuloOrigem);
      if (!origem) {
        ignorados++;
        pendencias.push([
          importId,
          l.linha,
          null,
          "origemDespesa",
          rotuloOrigem
            ? `Origem "${rotuloOrigem}" não permite decidir entre Venda e Reexibição. ` +
              `Use um valor de "Origem da despesa" baseado em Venda ou em Reexibição ` +
              `(ex.: "Venda", "Reexibição", "Reexibição Parcial - Cláusula").`
            : `Origem não informada. A coluna "Origem" é obrigatória e deve ser ` +
              `baseada em Venda ou em Reexibição.`,
        ]);
        continue;
      }

      const { campos, problemas } = camposEscalaresDeCelulas(c);
      for (const p of problemas) {
        pendencias.push([importId, l.linha, null, p.campo, p.mensagem]);
      }

      const valores: Record<string, unknown> = {
        id: String(proximo++),
        produto_id: l.r_produto_id,
        origem,
        criado_em: agora,
        contrato_id: l.r_contrato_sa_id ?? null,
        elenco_item_id: l.r_elenco_item_id ?? null,
        pessoa_id: l.r_pessoa_id ?? null,
        funcao_id: l.r_funcao_id ?? null,
        licenciamento_id: l.r_licenciamento_id ?? null,
        reexibicao_id: l.r_reexibicao_id ?? null,
        empresa_contratada_id: l.r_empresa_id ?? null,
        origem_despesa_id: origensDespesa.get((c.origemDespesa ?? "").trim().toLowerCase()) ?? null,
        situacao_pagamento_id: situacoes.get((c.situacao ?? "").trim().toLowerCase()) ?? null,
        tipo_solicitacao_id:
          tiposSolicitacao.get((c.tipoSolicitacao ?? "").trim().toLowerCase()) ?? null,
        indice_reajuste_id: indices.get((c.indiceReajuste ?? "").trim().toLowerCase()) ?? null,
        // Território só casa país já cadastrado; sem correspondência fica nulo.
        territorio_exibicao_id:
          territorios.get((c.territorioExibicao ?? "").trim().toLowerCase()) ?? null,
      };
      for (const [campo, valor] of Object.entries(campos)) {
        const col = CAMPO_PARA_COLUNA[campo];
        if (col) valores[col] = valor;
      }

      bloco.push(ORDEM_COLUNAS.map((col) => valores[col] ?? null));
      conexoPorLinha.push([String(l.linha), String(valores.id)]);
      criados++;
    }

    if (bloco.length) await bulkInsertRows("conexos", COLS_CONEXO, bloco);
  }

  if (pendencias.length) {
    for (let i = 0; i < pendencias.length; i += 20_000) {
      await bulkInsertRows(
        "conexos_import_pendencias",
        [
          { name: "import_id", type: "nvarchar", nullable: false },
          { name: "linha", type: "int", nullable: false },
          { name: "coluna", type: "int" },
          { name: "campo", type: "nvarchar" },
          { name: "mensagem", type: "nvarchar", nullable: false },
        ],
        pendencias.slice(i, i + 20_000),
      );
    }
  }

  await gravarMapa(importId, "conexoNovo", conexoPorLinha);
  await execute(
    `update l set l.r_conexo_id = m.valor
       from conexos_import_linhas l
       join conexos_import_mapa m on m.import_id = l.import_id and m.tipo = 'conexoNovo'
        and m.chave = cast(l.linha as nvarchar(350))
      where l.import_id = @p0`,
    [importId],
  );

  return { criados, ignorados, problemas: pendencias.length };
}
