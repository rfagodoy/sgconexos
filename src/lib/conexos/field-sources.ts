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
  origemLabel: "Tipo de origem do conexo: Venda, Reexibição ou Importação.",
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
  dataAssinatura: "Cadastro do Contrato › Data de assinatura.",
  participante: "Cadastro de Pessoas (vinculada ao item de elenco).",
  formaParticipacao:
    "Elenco do Produto: Função (tabela auxiliar) + Papel (texto livre).",
  totalPagoAplicacao: "Informado na manutenção do conexo (financeiro).",
  totalPagoAplicacaoElenco:
    "Cadastro do Produto › Total pago elenco; pode ser sobrescrito na manutenção.",
  baseCalculo: "Informado na manutenção do conexo (financeiro).",
  mediaCriacaoDirecao: "Informado na manutenção do conexo (financeiro).",
  percSobreReexibicaoLabel:
    "Cadastro do Contrato › Financeiro de serviços › % sobre Reexibição.",
  ordem: "Produto › Reexibição/Licenciamento › Ordem.",
  paisOrigem:
    "Cadastro do Contrato › País de origem, ou Licenciamento › País.",
  cliente:
    "Cadastro do Contrato › Partes com papel CONTRATANTE (Cadastro de Pessoas).",
  dataReexibicao: "Produto › Reexibições › Data da reexibição.",
  valorBrutoContrato:
    "Cadastro do Contrato › Financeiro de venda › Valor bruto.",
  moeda: "Cadastro do Contrato › Moeda (tabela auxiliar).",
  deducoes: "Cadastro do Contrato › Financeiro de venda › Deduções.",
  valorLiquidoRepasse:
    "Cadastro do Contrato › Financeiro de venda › Valor líquido (Repasse).",
  taxaConversao:
    "Cadastro do Contrato › Financeiro de venda › Taxa de conversão.",
  percCalculado:
    "Informado na manutenção; se vazio, derivado de % sobre Venda/Reexibição.",
  percSobreVenda:
    "Cadastro do Contrato › Financeiro de venda › % sobre venda.",
  percSobreReexibicao:
    "Cadastro do Contrato › Financeiro de serviços › % sobre Reexibição.",
  mediaUltimas12: "Informado na manutenção do conexo (financeiro).",
  percSobreReexibicaoParcial:
    "Cadastro do Contrato › Financeiro de serviços › % sobre Reexibição (parcial).",
  valorRetribuicaoMensal: "Informado na manutenção do conexo (financeiro).",
  indiceReajuste:
    "Cadastro do Contrato › Índice de reajuste, ou definido na manutenção do conexo.",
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
  tipoSolicitacao:
    "Tabela auxiliar Tipos de solicitação; definido na manutenção do conexo.",
  situacao:
    "Tabela auxiliar Situações de pagamento; definido na manutenção do conexo.",
  empresaContratada:
    "Cadastro de Pessoas (jurídica), informada na manutenção do conexo.",
  cnpjCpf: "Informado na manutenção do conexo.",
  observacoes: "Informado na manutenção do conexo.",
};

export function sourceOf(fieldId: string): string {
  return CONEXO_FIELD_SOURCES[fieldId] ?? "";
}
