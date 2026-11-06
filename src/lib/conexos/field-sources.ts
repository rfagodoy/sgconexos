/**
 * De onde vem cada coluna da tela de Conexos.
 *
 * A grade tem quase cem colunas com nomes como "Cadastro sUse — Contrato
 * licenciamento" e "Total/Média – Aplicação/Período contratual". Saber se aquilo
 * veio do contrato, do produto, do elenco ou foi digitado na própria célula é a
 * diferença entre confiar no número e desconfiar dele. Este mapa é esse texto, e
 * a grade o mostra no ícone de informação do cabeçalho.
 *
 * ⚠️ Ficou ESCRITO E DESLIGADO por muito tempo — nenhuma tela o consumia — e
 * silenciosamente defasou: documentava 26 ids que a unificação de colunas tinha
 * eliminado (`cliente`, `moeda`, `deducoes`, `percSobreVenda`…) e não
 * documentava 30 colunas que existiam, entre elas todos os campos de cadastro do
 * Participante. Nada denunciava, porque nada lia.
 *
 * `scripts/verificar-origens-colunas.ts` compara este mapa com `CONEXO_COLUMNS`
 * e reprova nas duas direções. É o que impede a defasagem voltar.
 *
 * Regras internas (fórmulas, validação, exportação) referenciam o ID técnico,
 * nunca este texto.
 */
export const CONEXO_FIELD_SOURCES: Record<string, string> = {
  id: "Gerado automaticamente na geração dos conexos ou na importação histórica.",

  // ── Conexo ────────────────────────────────────────────────────────────────
  origemDespesa:
    "Tabela auxiliar Origem da despesa, ou definido pela origem do conexo (Venda/Reexibição).",
  origemUnificada:
    "Reexibição: 'Reexibição de <Produto> em <Data da reexibição>'. " +
    "Venda: 'Venda de <Produto> para <Contratante>, Ctr. <Nº do contrato>'.",
  situacao: "Tabela auxiliar Situações de pagamento; definido na própria célula.",
  tipoSolicitacao: "Tabela auxiliar Tipos de solicitação; definido na própria célula.",
  territorioExibicao: "Tabela auxiliar Países; definido na própria célula.",
  dataBaseAtualizacao: "Informado na própria célula.",
  aplicacaoInicio: "Informado na própria célula.",
  aplicacaoTermino: "Informado na própria célula.",
  totalMediaAplicacaoPeriodo: "Informado na própria célula. É insumo do cálculo do RF007.",
  mediaUltimas12: "Informado na própria célula. É insumo do cálculo do RF007.",
  valorRetribuicaoMensal: "Informado na própria célula. É insumo do cálculo do RF007.",
  variacao:
    "Informado na própria célula, em percentual (2,32 = 2,32%), também na planilha. É insumo do cálculo do RF007.",
  // Os quatro abaixo eram de cadastros (produto, contrato de venda, reexibição)
  // até a 1.2.4; desde a 1.3.0 cada conexo tem o seu.
  totalPagoElenco:
    "Informado na própria célula (ou pela planilha); cada conexo tem o seu. É insumo do cálculo do RF007.",
  // Do contrato de venda até a 1.4.5; desde a 1.4.6, de cada conexo.
  contratoVendaVendaBruta:
    "Informado na própria célula (ou pela planilha); cada conexo tem a sua, com ou sem contrato de venda. É insumo do cálculo do RF007.",
  contratoVendaTaxaConversao:
    "Informado na própria célula (ou pela planilha); cada conexo tem a sua. É insumo do cálculo do RF007.",
  contratoVendaDeducoes:
    "Informado na própria célula (ou pela planilha); cada conexo tem as suas. É insumo do cálculo do RF007.",
  capitulosReexibidos:
    "Informado na própria célula (ou pela planilha); cada conexo tem o seu. É insumo do cálculo do RF007.",

  // ── Produto ───────────────────────────────────────────────────────────────
  produto: "Cadastro do Produto › Título.",
  tipoObra: "Cadastro do Produto › Tipo de obra (tabela auxiliar).",
  numeroCapitulos: "Cadastro do Produto › Número de capítulos.",
  dataInicioGravacao: "Cadastro do Produto › Início da gravação.",
  dataFimGravacao: "Cadastro do Produto › Data final da gravação.",
  dataInicioExibicao: "Cadastro do Produto › Início da exibição.",
  dataFimExibicao: "Cadastro do Produto › Término da exibição.",

  // ── Elenco ────────────────────────────────────────────────────────────────
  participante:
    "Elenco do Produto › Pessoa (Cadastro de Pessoas). Pode ser trocado só neste conexo " +
    "(cessão de direitos, herança, correção), sem alterar o cadastro de ninguém.",
  contratadaOriginal:
    "Histórico de trocas: quem era o Contratado antes da primeira troca deste conexo.",
  participanteOriginal:
    "Quem era o participante antes da primeira troca deste conexo. Vazio se nunca foi trocado.",
  funcao: "Elenco do Produto › Função (tabela auxiliar).",
  papel: "Elenco do Produto › Papel (texto livre).",
  considerarFuncao:
    "Cadastro de Funções › Considerar. Decide se a linha entra como Elenco ou como " +
    "Direção/Criação no cálculo do RF007.",

  // ── Reexibição / Licenciamento (lado escolhido pela ORIGEM) ───────────────
  dataReexibicao: "Produto › Reexibições › Data da reexibição.",
  orcamento: "Informado na própria célula; o conexo nasce com o do licenciamento ou da reexibição.",
  ordem: "Informada na própria célula; o conexo nasce com a do licenciamento ou da reexibição.",
  dataBase: "Informada na própria célula; o conexo nasce com a do licenciamento ou da reexibição.",
  observacoes:
    "Informadas na própria célula; o conexo nasce com as do licenciamento ou da reexibição.",

  // ── Contrato (atributos que valem para os dois tipos) ─────────────────────
  numeroContrato: "Cadastro do Contrato › Número do contrato.",
  numeroContratoSUse: "Cadastro do Contrato › Nº do contrato (sUse).",
  dataAssinatura:
    "Cadastro do Contrato › Data de assinatura. É atributo do contrato, não do tipo: o de " +
    "Serviços Artísticos tem precedência; sem ele, vem o de Venda (licenciamento).",
  moeda: "Cadastro do Contrato › Moeda. Venda primeiro, depois Serviços Artísticos.",

  // ── Partes do contrato (Venda tem precedência sobre Serviços Artísticos) ──
  contratante: "Partes do Contrato com papel CONTRATANTE — Cadastro de Pessoas.",
  contratada:
    "Partes do Contrato com papel CONTRATADA — Cadastro de Pessoas. Na linha de rateio entre herdeiros, o herdeiro.",
  interveniente: "Partes do Contrato com papel INTERVENIENTE — Cadastro de Pessoas.",
  contratadaTipoCadastro: "Cadastro de Pessoas da parte CONTRATADA › Tipo de cadastro.",
  contratadaCnpj: "Cadastro de Pessoas da parte CONTRATADA › CNPJ.",
  contratadaCpf: "Cadastro de Pessoas da parte CONTRATADA › CPF.",
  contratadaNumeroIdentificacao:
    "Cadastro de Pessoas da parte CONTRATADA › Número de identificação.",
  contratadaCodigoSap: "Cadastro de Pessoas da parte CONTRATADA › Código SAP.",
  contratadaEmail: "Cadastro de Pessoas da parte CONTRATADA › E-mail.",
  contratadaDataNascimento: "Cadastro de Pessoas da parte CONTRATADA › Data de nascimento.",
  contratadaFalecido: "Cadastro de Pessoas da parte CONTRATADA › Participante falecido.",
  contratadaTelefoneCelular: "Cadastro de Pessoas da parte CONTRATADA › Telefone celular.",
  contratadaTelefoneFixo: "Cadastro de Pessoas da parte CONTRATADA › Telefone fixo.",

  // ── Cadastro do PARTICIPANTE (a pessoa do item de elenco) ─────────────────
  participanteTipoCadastro: "Cadastro de Pessoas do participante › Tipo de cadastro.",
  participanteCnpj: "Cadastro de Pessoas do participante › CNPJ.",
  participanteCpf: "Cadastro de Pessoas do participante › CPF.",
  participanteNumeroIdentificacao: "Cadastro de Pessoas do participante › Número de identificação.",
  participanteCodigoSap: "Cadastro de Pessoas do participante › Código SAP.",
  participanteEmail: "Cadastro de Pessoas do participante › E-mail.",
  participanteDataNascimento: "Cadastro de Pessoas do participante › Data de nascimento.",
  participanteFalecido: "Cadastro de Pessoas do participante › Participante falecido.",
  participanteTelefoneCelular: "Cadastro de Pessoas do participante › Telefone celular.",
  participanteTelefoneFixo: "Cadastro de Pessoas do participante › Telefone fixo.",

  // ── Contrato de Serviços Artísticos (vinculado ao item de elenco) ─────────
  contratoSaTipo: "Cadastro do Contrato (Serviços Artísticos) › Tipo de contrato.",
  contratoSaInicioVigencia: "Cadastro do Contrato (SA) › Início da vigência.",
  contratoSaTerminoVigencia: "Cadastro do Contrato (SA) › Término da vigência.",
  contratoSaIndice: "Cadastro do Contrato (SA) › Índice de reajuste (tabela auxiliar).",
  contratoSaPais: "Cadastro do Contrato (SA) › País de origem (tabela auxiliar).",
  contratoSaPercReexibicao:
    "Cadastro do Contrato (SA) › Financeiro de serviços › % sobre Reexibição. " +
    "É insumo do cálculo do RF007.",
  contratoSaPercReexibicaoParcial:
    "Cadastro do Contrato (SA) › Financeiro de serviços › % sobre Reexibição (parcial).",
  contratoSaObservacoes: "Cadastro do Contrato (SA) › Observações.",

  // ── Contrato de Venda (vinculado via Licenciamento do produto) ────────────
  contratoVendaTipo: "Cadastro do Contrato (Venda) › Tipo de contrato.",
  contratoVendaInstrumento: "Cadastro do Contrato (Venda) › Instrumento de licenciamento.",
  contratoVendaNumeroSUse: "Cadastro do Contrato (Venda) › Nº do contrato de licenciamento (sUse).",
  contratoVendaInicioVigencia: "Cadastro do Contrato (Venda) › Início da vigência.",
  contratoVendaTerminoVigencia: "Cadastro do Contrato (Venda) › Término da vigência.",
  contratoVendaPais: "Cadastro do Contrato (Venda) › País de origem (tabela auxiliar).",
  contratoVendaPercVenda:
    "Cadastro do Contrato (Venda) › Financeiro de venda › % sobre venda. É insumo do RF007.",
  contratoVendaPercVendaParcial:
    "Cadastro do Contrato (Venda) › Financeiro de venda › % sobre venda (parcial).",
  contratoVendaObservacoes: "Cadastro do Contrato (Venda) › Observações.",

  // ── Calculadas (RF007) ────────────────────────────────────────────────────
  // Estas já trazem fórmula e condições no ícone de calculadora; o texto aqui é
  // só a procedência, para quem passa o mouse no ícone de informação.
  tipoParticipacao: "Calculado: Elenco quando a função é de elenco artístico; senão Direção.",
  valorBrutoReais: "Calculado: Venda bruta do contrato × Taxa de conversão do conexo.",
  valorLiquidoRepasse: "Calculado: Valor Bruto - R$ − Deduções do conexo.",
  percCalculado: "Calculado a partir de % sobre Venda / % sobre Reexibição.",
  valorPagarReexibicao: "Calculado (RF007): % sobre reexibição × Total/Média (zera em Venda).",
  valorPagarReexibicaoMedia: "Calculado (RF007): % sobre reexibição × Média 12 (zera em Venda).",
  valorPagarReexibicaoParcial:
    "Calculado (RF007) conforme cláusula parcial ou capítulos reexibidos.",
  valorPagarVendaElenco: "Calculado (RF007) para a parcela de elenco da venda.",
  valorPagarVendaDirCriacao: "Calculado (RF007) para a parcela de direção/criação da venda.",
  totalPagarReexibicao: "Calculado (RF007): soma das parcelas de reexibição.",
  totalPagarVenda: "Calculado (RF007): soma das parcelas de venda.",
  valorVariacaoReexibicao: "Calculado (RF007): Variação × Total a Pagar - Reexibição.",
  valorVariacaoVenda: "Calculado (RF007): Variação × Total a Pagar - Venda.",
  valorAtualizadoReexibicao: "Calculado (RF007): Total a Pagar - Reexibição + a variação.",
  valorAtualizadoVenda: "Calculado (RF007): Total a Pagar - Venda + a variação.",
  dcOriginal: "Calculado: Total a Pagar - Reexibição + Total a Pagar - Venda.",
  dcEmAberto: "Calculado: o D.C. quando a Situação não é 'Pago'; senão 0.",
  dcPagos: "Calculado: o D.C. quando a Situação é 'Pago'; senão 0.",
};

/** Texto de origem da coluna, ou string vazia quando não houver. */
export function sourceOf(fieldId: string): string {
  return CONEXO_FIELD_SOURCES[fieldId] ?? "";
}
