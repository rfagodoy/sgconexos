/**
 * Mapeamento centralizado: origem (fonte) de cada coluna/campo
 * exibido na tela de Conexos. Usado para tooltips de ajuda e para
 * a visualização detalhada do registro.
 *
 * Cada entrada descreve, em linguagem humana, de onde a informação
 * é preenchida automaticamente no momento da geração ou da consulta.
 */
export const CONEXO_FIELD_SOURCES: Record<string, string> = {
  id: "Gerado automaticamente no momento da geração dos conexos ou da importação histórica.",
  origemLabel: "Tipo de origem do conexo: Venda ou Reexibição.",
  origemUnificada:
    "Reexibição: 'Reexibição de <Produto> em <Data da reexibição>'. " +
    "Venda: 'Venda de <Produto> para <Contratante>, Ctr. <Nº do contrato>'.",
  descritivoOrcamento:
    "Cadastro de Orçamento, vinculado ao conexo, à reexibição ou ao licenciamento.",
  produto: "Cadastro do Produto (campo Título).",
  capitulosReexibidos: "Produto › Reexibições › Capítulos reexibidos.",
  dataFimGravacao: "Cadastro do Produto › Data final da gravação.",
  numeroCapitulos: "Cadastro do Produto › Número de capítulos.",
  origemDespesa:
    "Tabela auxiliar Origem da despesa, ou definido pela origem do conexo (Venda/Reexibição).",
  numeroContratoSUse: "Cadastro do Contrato › Nº do contrato (sUse).",
  numeroContrato: "Cadastro do Contrato › Número do contrato.",
  dataAssinatura:
    "Cadastro do Contrato › Data de assinatura. É atributo do contrato, não do " +
    "tipo: o de Venda tem precedência; sem contrato de venda, vem o de Serviços Artísticos.",

  // Partes do contrato — unificadas (contrato de Venda tem precedência; senão SA).
  contratante: "Partes do Contrato com papel Contratante (Venda ou SA) — Cadastro de Pessoas.",
  contratada: "Partes do Contrato com papel Contratada (Venda ou SA) — Cadastro de Pessoas.",
  interveniente: "Partes do Contrato com papel Interveniente (Venda ou SA) — Cadastro de Pessoas.",

  // Contrato de Serviços Artísticos (vinculado ao item de elenco do conexo).
  contratoSaTipo: "Cadastro do Contrato (Serviços Artísticos) › Tipo de contrato.",
  contratoSaInicioVigencia: "Cadastro do Contrato (SA) › Início da vigência.",
  contratoSaTerminoVigencia: "Cadastro do Contrato (SA) › Término da vigência.",
  contratoSaIndice: "Cadastro do Contrato (SA) › Índice de reajuste (tabela auxiliar).",
  contratoSaPais: "Cadastro do Contrato (SA) › País de origem (tabela auxiliar).",
  contratoSaPercReexibicao:
    "Cadastro do Contrato (SA) › Financeiro de serviços › % sobre Reexibição.",
  contratoSaPercReexibicaoParcial:
    "Cadastro do Contrato (SA) › Financeiro de serviços › % sobre Reexibição (parcial).",
  contratoSaObservacoes: "Cadastro do Contrato (SA) › Observações.",

  // Contrato de Venda (vinculado via Licenciamento do produto).
  contratoVendaTipo: "Cadastro do Contrato (Venda) › Tipo de contrato.",
  contratoVendaInicioVigencia: "Cadastro do Contrato (Venda) › Início da vigência.",
  contratoVendaTerminoVigencia: "Cadastro do Contrato (Venda) › Término da vigência.",
  contratoVendaPais: "Cadastro do Contrato (Venda) › País de origem (tabela auxiliar).",
  contratoVendaVendaBruta: "Cadastro do Contrato (Venda) › Financeiro de venda › Venda bruta.",
  contratoVendaTaxaConversao:
    "Cadastro do Contrato (Venda) › Financeiro de venda › Taxa de conversão.",
  contratoVendaDeducoes: "Cadastro do Contrato (Venda) › Financeiro de venda › Deduções.",
  contratoVendaValorBruto:
    "Calculado: Venda bruta × (BRL ? 1 : Taxa de conversão). Cadastro do Contrato (Venda).",
  contratoVendaValorLiquido:
    "Calculado: Valor bruto do contrato − Deduções. Cadastro do Contrato (Venda).",
  contratoVendaPercVenda: "Cadastro do Contrato (Venda) › Financeiro de venda › % sobre venda.",
  contratoVendaPercVendaParcial:
    "Cadastro do Contrato (Venda) › Financeiro de venda › % sobre venda (parcial).",
  contratoVendaObservacoes: "Cadastro do Contrato (Venda) › Observações.",
  participante: "Cadastro de Pessoas (vinculada ao item de elenco).",
  formaParticipacao: "Elenco do Produto: Função (tabela auxiliar) + Papel (texto livre).",
  totalPagoAplicacao: "Informado na manutenção do conexo (financeiro).",
  totalPagoAplicacaoElenco:
    "Cadastro do Produto › Total pago elenco; pode ser sobrescrito na manutenção.",
  totalMediaAplicacaoPeriodo: "Informado na manutenção do conexo (financeiro).",

  // RF007 — colunas calculadas novas (derivadas, read-only).
  tipoParticipacao: "Calculado: Elenco quando a função é 'Elenco artístico'; senão Direção.",
  valorBrutoReais: "Calculado: Venda bruta × Taxa de conversão.",
  valorPagarReexibicao: "Calculado (RF007): % sobre reexibição × Total/Média (zera em Venda).",
  valorPagarReexibicaoMedia: "Calculado (RF007): % sobre reexibição × Média 12 (zera em Venda).",
  valorPagarReexibicaoParcial:
    "Calculado (RF007) conforme cláusula parcial ou capítulos reexibidos.",
  dcOriginal: "Calculado: Total a Pagar - Reexibição + Total a Pagar - Venda.",
  dcEmAberto: "Calculado: D.C. quando a Situação não é 'Pago'; senão 0.",
  baseCalculo: "Informado na manutenção do conexo (financeiro).",
  mediaCriacaoDirecao: "Informado na manutenção do conexo (financeiro).",
  percSobreReexibicaoLabel: "Cadastro do Contrato › Financeiro de serviços › % sobre Reexibição.",
  // ── Colunas unificadas: o lado sai da ORIGEM do conexo ────────────────────
  orcamento:
    "Venda: Produto › Licenciamento › Orçamento. Reexibição: Produto › Reexibição › Orçamento.",
  ordem: "Venda: Produto › Licenciamento › Ordem. Reexibição: Produto › Reexibição › Ordem.",
  dataBase:
    "Venda: Produto › Licenciamento › Data base. Reexibição: Produto › Reexibição › Data base.",
  paisOrigem: "Cadastro do Contrato › País de origem, ou Licenciamento › País.",
  cliente: "Cadastro do Contrato › Partes com papel CONTRATANTE (Cadastro de Pessoas).",
  dataReexibicao: "Produto › Reexibições › Data da reexibição.",
  valorBrutoContrato: "Cadastro do Contrato › Financeiro de venda › Valor bruto.",
  moeda:
    "Cadastro do Contrato › Moeda. É atributo do contrato, não do tipo: o de Venda " +
    "tem precedência; sem contrato de venda, vem o de Serviços Artísticos.",
  deducoes: "Cadastro do Contrato › Financeiro de venda › Deduções.",
  valorLiquidoRepasse: "Cadastro do Contrato › Financeiro de venda › Valor líquido (Repasse).",
  taxaConversao: "Cadastro do Contrato › Financeiro de venda › Taxa de conversão.",
  percCalculado: "Informado na manutenção; se vazio, derivado de % sobre Venda/Reexibição.",
  percSobreVenda: "Cadastro do Contrato › Financeiro de venda › % sobre venda.",
  percSobreReexibicao: "Cadastro do Contrato › Financeiro de serviços › % sobre Reexibição.",
  mediaUltimas12: "Informado na manutenção do conexo (financeiro).",
  percSobreReexibicaoParcial:
    "Cadastro do Contrato › Financeiro de serviços › % sobre Reexibição (parcial).",
  valorRetribuicaoMensal: "Informado na manutenção do conexo (financeiro).",
  indiceReajuste: "Cadastro do Contrato › Índice de reajuste, ou definido na manutenção do conexo.",
  totalPagarReexibicao: "Informado/calculado na manutenção do conexo.",
  totalPagarVenda: "Informado/calculado na manutenção do conexo.",
  valorPagarReexibicaoDirCriacao: "Informado na manutenção do conexo.",
  valorPagarReexibicaoElenco: "Informado na manutenção do conexo.",
  valorPagarVendaDirCriacao: "Informado na manutenção do conexo.",
  valorPagarVendaElenco: "Informado na manutenção do conexo.",
  valorPago: "Informado na manutenção do conexo.",
  valorAtualizadoReexibicao: "Informado na manutenção do conexo.",
  valorAtualizadoReexibicaoMesCorrente: "Informado na manutenção do conexo.",
  valorAtualizadoVenda: "Informado na manutenção do conexo.",
  valorVariacaoReexibicao: "Informado na manutenção do conexo.",
  valorVariacaoVenda: "Informado na manutenção do conexo.",
  variacao: "Informado na manutenção do conexo.",
  dcBruto: "Informado na manutenção do conexo.",
  dcAbertoAte: "Informado na manutenção do conexo.",
  dcPagos: "Informado na manutenção do conexo.",
  dataBaseAtualizacao: "Informado na manutenção do conexo.",
  dataSolicitacao: "Informado na manutenção do conexo.",
  numeroAP: "Informado na manutenção do conexo.",
  tipoSolicitacao: "Tabela auxiliar Tipos de solicitação; definido na manutenção do conexo.",
  situacao: "Tabela auxiliar Situações de pagamento; definido na manutenção do conexo.",
  contratadaCnpj: "Cadastro de Pessoas da parte CONTRATADA do contrato.",
  contratadaCpf: "Cadastro de Pessoas da parte CONTRATADA do contrato.",
  contratadaCodigoSap: "Cadastro de Pessoas da parte CONTRATADA do contrato.",
  cnpjCpf: "Informado na manutenção do conexo.",
  observacoes:
    "Venda: Produto › Licenciamento › Observações. Reexibição: Produto › Reexibição › Observações.",
};

export function sourceOf(fieldId: string): string {
  return CONEXO_FIELD_SOURCES[fieldId] ?? "";
}
