/**
 * O layout padrão da grade de Conexos (1.4.19): a visão "Todos os itens"
 * montada pelo cliente na homologação (QAS) em novembro de 2026.
 *
 * Vale em dois lugares, e um teste confere que são o mesmo:
 *  - na tela, quando não há visão nenhuma (nem a do usuário, nem uma padrão do
 *    sistema) — até a 1.4.18 era só a coluna ID;
 *  - na migração 048, que cria a visão "Todos os itens" já marcada como padrão
 *    numa instalação que ainda não tenha uma.
 *
 * Assim a produção nasce com as colunas na ordem combinada, sem ninguém ter de
 * arrastar 77 colunas de novo.
 *
 * As `cf:` são colunas de usuário (criadas pelo layout da planilha de carga).
 * Numa base em que ainda não existam, a ordem só as ignora.
 */

/** Colunas à mostra, nesta ordem. O ID é sempre a primeira. */
export const ORDEM_PADRAO_CONEXOS: readonly string[] = [
  "id",
  "orcamento",
  "produto",
  "numeroCapitulos",
  "dataInicioGravacao",
  "dataFimGravacao",
  "dataInicioExibicao",
  "dataFimExibicao",
  "origemDespesa",
  "ordem",
  "origemUnificada",
  "contratoVendaNumeroSUse",
  "territorioExibicao",
  "dataBaseAtualizacao",
  "numeroContratoSUse",
  "numeroContrato",
  "dataAssinatura",
  "participante",
  "participanteCpf",
  "participanteDataNascimento",
  "participanteEmail",
  "participanteFalecido",
  "funcao",
  "aplicacaoInicio",
  "aplicacaoTermino",
  "totalMediaAplicacaoPeriodo",
  "totalPagarReexibicao",
  "totalPagarVenda",
  "variacao",
  "valorAtualizadoReexibicao",
  "valorAtualizadoVenda",
  "dcOriginal",
  "dcPagos",
  "dcEmAberto",
  "situacao",
  "tipoSolicitacao",
  "contratada",
  "contratadaCpf",
  "contratadaCnpj",
  "contratadaCodigoSap",
  "contratadaNumeroIdentificacao",
  "observacoes",
  "contratoVendaInstrumento",
  "totalPagoElenco",
  "contratadaEmail",
  "contratante",
  "dataReexibicao",
  "contratoVendaVendaBruta",
  "moeda",
  "contratoVendaDeducoes",
  "valorLiquidoRepasse",
  "contratoVendaTaxaConversao",
  "valorBrutoReais",
  "percCalculado",
  "contratoVendaPercVenda",
  "contratoSaPercReexibicao",
  "valorPagarVendaElenco",
  "mediaUltimas12",
  "valorPagarReexibicao",
  "valorPagarReexibicaoMedia",
  "contratoSaPercReexibicaoParcial",
  "valorRetribuicaoMensal",
  "valorPagarReexibicaoParcial",
  "contratoSaIndice",
  "valorVariacaoReexibicao",
  "valorPagarVendaDirCriacao",
  "valorVariacaoVenda",
  "considerarFuncao",
  "capitulosReexibidos",
  "cf:id_data_de_solicitacao",
  "cf:doc_de_pagamento_compensacao",
  "cf:n_considerar_linha_para_novas_entradas",
  "cf:base_de_calculo_correta_para_reprise",
  "cf:correta_de_d_c_que_deve_ser_considerada_para_futuros_eventos",
  "cf:id_numero_ap",
  "contratadaOriginal",
  "participanteOriginal",
];

/** Colunas que a visão esconde (continuam no "Gerenciar colunas"). */
export const OCULTAS_PADRAO_CONEXOS: readonly string[] = [
  "tipoObra",
  "contratoSaTipo",
  "interveniente",
  "contratoSaInicioVigencia",
  "contratoSaTerminoVigencia",
  "contratoSaPais",
  "contratoSaObservacoes",
  "contratadaTipoCadastro",
  "contratadaDataNascimento",
  "contratadaFalecido",
  "contratadaTelefoneCelular",
  "contratadaTelefoneFixo",
  "participanteTipoCadastro",
  "participanteCnpj",
  "participanteNumeroIdentificacao",
  "participanteCodigoSap",
  "participanteTelefoneCelular",
  "participanteTelefoneFixo",
  "dataBase",
  "tipoParticipacao",
  "papel",
  "contratoVendaTipo",
  "contratoVendaInicioVigencia",
  "contratoVendaTerminoVigencia",
  "contratoVendaPais",
  "contratoVendaPercVendaParcial",
  "contratoVendaObservacoes",
];

/** Fixas à esquerda ao rolar. */
export const FIXAS_PADRAO_CONEXOS: readonly string[] = ["id", "produto", "participante"];

export const NOME_VISAO_PADRAO_CONEXOS = "Todos os itens";

/**
 * O layout no formato da visão (`config` de `visoes_sistema`): ordem a partir
 * de 1, sem o ID (que é sempre o primeiro), como o arrastar grava.
 */
export function layoutPadraoConexos(): {
  visibleCols: Record<string, boolean>;
  colOrder: Record<string, number>;
  colPinned: Record<string, boolean>;
} {
  const visibleCols: Record<string, boolean> = {};
  for (const id of ORDEM_PADRAO_CONEXOS) visibleCols[id] = true;
  for (const id of OCULTAS_PADRAO_CONEXOS) visibleCols[id] = false;
  const colOrder: Record<string, number> = {};
  ORDEM_PADRAO_CONEXOS.filter((id) => id !== "id").forEach((id, i) => {
    colOrder[id] = i + 1;
  });
  const colPinned: Record<string, boolean> = {};
  for (const id of FIXAS_PADRAO_CONEXOS) colPinned[id] = true;
  return { visibleCols, colOrder, colPinned };
}

/** O `config` JSON da visão, exatamente como a migração 048 o grava. */
export function configVisaoPadraoConexos(): string {
  return JSON.stringify({
    filters: {},
    ...layoutPadraoConexos(),
    larguras: {},
    totalizadores: {},
  });
}

/**
 * As colunas de usuário da homologação (QAS) que a visão padrão usa, como
 * estão lá em novembro de 2026 (1.4.19). A migração 049 cria as que faltarem,
 * para a ordem padrão não ter buracos numa instalação nova.
 */
export const COLUNAS_USUARIO_PADRAO: ReadonlyArray<{
  nomeTecnico: string;
  rotulo: string;
  tipo: "data" | "texto" | "numero";
  tamanhoMax: number | null;
}> = [
  {
    nomeTecnico: "id_data_de_solicitacao",
    rotulo: "Data de Solicitação",
    tipo: "data",
    tamanhoMax: null,
  },
  {
    nomeTecnico: "doc_de_pagamento_compensacao",
    rotulo: "Doc de pagamento/Compensação",
    tipo: "texto",
    tamanhoMax: 20,
  },
  {
    nomeTecnico: "n_considerar_linha_para_novas_entradas",
    rotulo: "Ñ Considerar linha para novas entradas",
    tipo: "texto",
    tamanhoMax: 255,
  },
  {
    nomeTecnico: "base_de_calculo_correta_para_reprise",
    rotulo: "Base de cálculo correta para reprise",
    tipo: "texto",
    tamanhoMax: 255,
  },
  {
    nomeTecnico: "correta_de_d_c_que_deve_ser_considerada_para_futuros_eventos",
    rotulo: "% correta de D.C. que deve ser considerada para futuros eventos",
    tipo: "texto",
    tamanhoMax: 255,
  },
  { nomeTecnico: "id_numero_ap", rotulo: "ID_:Número AP", tipo: "numero", tamanhoMax: 255 },
];
