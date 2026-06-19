import type { Conexo, OrigemConexo } from "./types";
import type { Produto, ReexibicaoItem, LicenciamentoItem } from "@/lib/produtos/types";
import type { Contrato } from "@/lib/contratos/types";
import type { Pessoa } from "@/lib/pessoas/types";
import { TIPO_CADASTRO_LABEL } from "@/lib/pessoas/types";
import type { LookupItem } from "@/lib/lookups/types";
import { calcularConexo, classificarFuncao, type ConexoCalculados } from "./calc";


export interface DeriveDeps {
  produtos: Produto[];
  contratos: Contrato[];
  pessoas: Pessoa[];
  funcoes: LookupItem[];
  tiposObra: LookupItem[];
  moedas: LookupItem[];
  paises: LookupItem[];
  orcamentos: LookupItem[];
  indices: LookupItem[];
  origemDespesa: LookupItem[];
  tiposSolicitacao: LookupItem[];
  situacoes: LookupItem[];
}

/** Linha achatada usada pela tabela administrativa. */
export interface ConexoRow {
  id: string;
  origem: OrigemConexo;
  origemLabel: string;
  origemUnificada: string;

  // ── PRODUTO ───────────────────────────────────────────────────────────────
  produto: string;
  tipoObra: string;
  numeroCapitulos: number | null;
  totalPagoElenco: number | null;
  dataInicioGravacao: string | null;
  dataFimGravacao: string | null;
  dataInicioExibicao: string | null;
  dataFimExibicao: string | null;

  // ── ELENCO ───────────────────────────────────────────────────────────────
  funcao: string;
  papel: string;
  formaParticipacao: string;

  // ── CONTRATO (Serviços Artísticos) ────────────────────────────────────────
  numeroContrato: string;
  numeroContratoSUse: string;
  dataAssinatura: string | null;
  contratoInicioVigencia: string | null;
  contratoTerminoVigencia: string | null;
  contratoObservacoes: string;
  percSobreReexibicao: number | null;
  percSobreReexibicaoParcial: number | null;
  percSobreReexibicaoLabel: string;
  indiceReajuste: string;
  valorRetribuicaoMensal: number | null;

  // ── PESSOA (participante) ─────────────────────────────────────────────────
  participante: string;
  pessoaDocumento: string;
  pessoaEmail: string;
  pessoaDataNascimento: string | null;
  pessoaTipoCadastro: string;
  pessoaCodigoSap: string;
  pessoaTelefone: string;

  // ── LICENCIAMENTO (Venda) ─────────────────────────────────────────────────
  descritivoOrcamento: string;
  ordem: string;
  licenciamentoOrcamento: string;
  licenciamentoOrdem: string;
  licenciamentoDataBase: string | null;
  licenciamentoObservacoes: string;

  // ── CONTRATO VENDA ────────────────────────────────────────────────────────
  contratoVendaNumero: string;
  contratoVendaNumeroSUse: string;
  contratoVendaInstrumento: string;
  contratoVendaInicioVigencia: string | null;
  contratoVendaTerminoVigencia: string | null;
  contratoVendaDataAssinatura: string | null;
  contratoVendaObservacoes: string;
  contratoVendaVendaBruta: number | null;
  contratoVendaTaxaConversao: number | null;
  contratoVendaDeducoes: number | null;
  contratoVendaValorBruto: number | null;
  contratoVendaValorLiquido: number | null;
  contratoVendaPercSobreVenda: number | null;
  cliente: string;
  paisOrigem: string;
  moeda: string;
  // aliases legados mantidos para compatibilidade com colunas existentes
  valorBrutoContrato: number | null;
  deducoes: number | null;
  valorLiquidoRepasse: number | null;
  taxaConversao: number | null;
  percSobreVenda: number | null;

  // ── REEXIBIÇÃO ────────────────────────────────────────────────────────────
  dataReexibicao: string | null;
  capitulosReexibidos: number | null;
  reexibicaoDataBase: string | null;
  reexibicaoOrcamento: string;
  reexibicaoOrdem: string;
  reexibicaoObservacoes: string;
  reexibicaoCanal: string;
  reexibicaoHorario: string;

  // ── FINANCEIRO / CÁLCULOS ────────────────────────────────────────────────
  totalPagoAplicacao: number | null;
  totalPagoAplicacaoElenco: number | null;
  baseCalculo: number | null;
  mediaCriacaoDirecao: number | null;
  mediaUltimas12: number | null;
  percCalculado: number | null;
  totalPagarReexibicao: number | null;
  totalPagarVenda: number | null;
  valorPagarReexibicaoDirCriacao: number | null;
  valorPagarReexibicaoElenco: number | null;
  valorPagarVendaDirCriacao: number | null;
  valorPagarVendaElenco: number | null;
  valorPago: number | null;
  valorAtualizadoReexibicao: number | null;
  valorAtualizadoReexibicaoMesCorrente: number | null;
  valorAtualizadoVenda: number | null;
  valorVariacaoReexibicao: number | null;
  valorVariacaoVenda: number | null;
  variacao: number | null;
  dcBruto: number | null;
  dcAbertoAte: string | null;
  dcPagos: number | null;

  // ── OPERACIONAL ───────────────────────────────────────────────────────────
  origemDespesa: string;
  dataBaseAtualizacao: string | null;
  dataSolicitacao: string | null;
  numeroAP: string;
  tipoSolicitacao: string;
  situacao: string;
  empresaContratada: string;
  cnpjCpf: string;
  observacoes: string;

  /** True quando o registro está bloqueado para recálculo (situação Pago ou flag). */
  bloqueado: boolean;
  complementoDeId?: string;
  motivoComplemento?: string;
  /** Referência ao conexo original (para edição). */
  _raw: Conexo;
  /** Resultados dos cálculos automáticos (com memória de cálculo). */
  _calc: ConexoCalculados;
}



const nameOf = (list: LookupItem[], id?: string) =>
  (id && list.find((l) => l.id === id)?.nome) || "";

export function buildRows(conexos: Conexo[], deps: DeriveDeps): ConexoRow[] {
  return conexos.map((c) => buildRow(c, deps));
}

export function buildRow(c: Conexo, deps: DeriveDeps): ConexoRow {
  const produto = deps.produtos.find((p) => p.id === c.produtoId);
  const contrato = deps.contratos.find((x) => x.id === c.contratoId);
  const pessoa = deps.pessoas.find((p) => p.id === c.pessoaId);
  const funcao = deps.funcoes.find((f) => f.id === c.funcaoId);
  const tipoObra = deps.tiposObra.find((t) => t.id === produto?.tipoObraId);

  const reexibicao: ReexibicaoItem | undefined =
    c.reexibicaoId && produto
      ? produto.reexibicoes.find((r) => r.id === c.reexibicaoId)
      : undefined;

  const licenciamento: LicenciamentoItem | undefined =
    c.licenciamentoId && produto
      ? produto.licenciamentos.find((l) => l.id === c.licenciamentoId)
      : undefined;

  // Contrato de Venda — vinculado via licenciamento
  const contratoVenda: Contrato | undefined = licenciamento?.contratoId
    ? deps.contratos.find((x) => x.id === licenciamento.contratoId)
    : undefined;

  // Financeiro de Venda: prioriza o contrato de venda, fallback ao contrato SA
  const fvVenda = contratoVenda?.financeiroVenda;
  const fv = fvVenda ?? contrato?.financeiroVenda;
  const fs = contrato?.financeiroServicos;

  // Orçamento: prioriza o do conexo, depois reexibição/licenciamento
  const orcamentoId =
    c.orcamentoId ?? reexibicao?.orcamentoId ?? licenciamento?.orcamentoId;

  // Cliente: contratante do contrato de venda ou do contrato SA
  const clienteParte =
    (contratoVenda ?? contrato)?.partes.find((p) => p.papel === "CONTRATANTE");
  const cliente = clienteParte
    ? deps.pessoas.find((p) => p.id === clienteParte.pessoaId)?.nome ?? ""
    : "";

  const paisId = (contratoVenda ?? contrato)?.paisOrigemId;

  const valorLiquido = fv?.valorLiquidoRepasse ?? null;

  const origemLabel =
    c.origem === "VENDA" ? "Venda" : c.origem === "REEXIBICAO" ? "Reexibição" : "Importação";

  const produtoTitulo = produto?.titulo ?? "—";
  const fmtBR = (s?: string | null) => {
    if (!s) return "—";
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? s : d.toLocaleDateString("pt-BR");
  };
  const numContrato = contrato?.numeroContrato?.trim() || "s/n";

  let origemUnificada = "";
  if (c.origem === "REEXIBICAO") {
    origemUnificada = `Reexibição de ${produtoTitulo} em ${fmtBR(reexibicao?.data)}`;
  } else if (c.origem === "VENDA") {
    origemUnificada = `Venda de ${produtoTitulo} para ${cliente || "—"}, Ctr. ${numContrato}`;
  } else {
    origemUnificada = `Importação de ${produtoTitulo}`;
  }

  // ===== Cálculos automáticos =====
  const categoria = classificarFuncao(funcao?.nome);
  const calc = calcularConexo({
    categoria,
    baseCalculoTipo: c.baseCalculoTipo,
    totalPagoAplicacao: c.totalPagoAplicacao ?? null,
    totalPagoAplicacaoElenco:
      c.totalPagoAplicacaoElenco ?? produto?.totalPagoElenco ?? null,
    percSobreVenda: c.percSobreVenda ?? fv?.percentualSobreVenda ?? null,
    percSobreReexibicao:
      c.percSobreReexibicao ?? fs?.percentualSobreReexibicao ?? null,
    percSobreReexibicaoParcial:
      c.percSobreReexibicaoParcial ?? fs?.percentualSobreReexibicaoParcial ?? null,
    valorLiquidoRepasse: valorLiquido,
    mediaUltimas12: c.mediaUltimas12 ?? null,
    valorRetribuicaoMensal: c.valorRetribuicaoMensal ?? null,
    mediaCriacaoDirecao: c.mediaCriacaoDirecao ?? null,
    numeroCapitulos: produto?.numeroCapitulos ?? null,
    capitulosReexibidos: reexibicao?.capitulosReexibidos ?? null,
    percCalculadoManual: c.percCalculado ?? null,
  });

  // Telefone: preferência celular, depois fixo
  const pessoaTelefone =
    pessoa?.telefonesCelular?.[0] ?? pessoa?.telefonesFixo?.[0] ?? "";

  return {
    id: c.id,
    origem: c.origem,
    origemLabel,
    origemUnificada,

    // Produto
    produto: produto?.titulo ?? "",
    tipoObra: tipoObra?.nome ?? "",
    numeroCapitulos: produto?.numeroCapitulos ?? null,
    totalPagoElenco: produto?.totalPagoElenco ?? null,
    dataInicioGravacao: c.dataInicioGravacao ?? produto?.dataInicioGravacao ?? null,
    dataFimGravacao: produto?.dataFimGravacao ?? null,
    dataInicioExibicao: produto?.dataInicioExibicao ?? null,
    dataFimExibicao: produto?.dataFimExibicao ?? null,

    // Elenco
    funcao: funcao?.nome ?? "",
    papel: c.papel ?? "",
    formaParticipacao:
      c.formaParticipacao ||
      [funcao?.nome, c.papel].filter(Boolean).join(" / "),

    // Contrato SA
    numeroContrato: contrato?.numeroContrato ?? "",
    numeroContratoSUse: contrato?.numeroContratoSUse ?? "",
    dataAssinatura: contrato?.dataAssinatura ?? null,
    contratoInicioVigencia: contrato?.inicioVigencia ?? null,
    contratoTerminoVigencia: contrato?.terminoVigencia ?? null,
    contratoObservacoes: contrato?.observacoes ?? "",
    percSobreReexibicao:
      c.percSobreReexibicao ?? fs?.percentualSobreReexibicao ?? null,
    percSobreReexibicaoParcial:
      c.percSobreReexibicaoParcial ?? fs?.percentualSobreReexibicaoParcial ?? null,
    percSobreReexibicaoLabel:
      fs?.percentualSobreReexibicao != null
        ? `${fs.percentualSobreReexibicao.toLocaleString("pt-BR", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })}%`
        : "",
    indiceReajuste: nameOf(
      deps.indices,
      c.indiceReajusteId ?? contrato?.indiceReajusteId,
    ),
    valorRetribuicaoMensal: c.valorRetribuicaoMensal ?? null,

    // Pessoa
    participante: pessoa?.nome ?? "",
    pessoaDocumento:
      pessoa?.cpf ?? pessoa?.cnpj ?? pessoa?.numeroIdentificacao ?? "",
    pessoaEmail: pessoa?.email ?? "",
    pessoaDataNascimento: pessoa?.dataNascimento ?? null,
    pessoaTipoCadastro: pessoa ? TIPO_CADASTRO_LABEL[pessoa.tipoCadastro] : "",
    pessoaCodigoSap: pessoa?.codigoSap ?? "",
    pessoaTelefone,

    // Licenciamento
    descritivoOrcamento: nameOf(deps.orcamentos, orcamentoId),
    ordem: c.ordem || reexibicao?.ordem || licenciamento?.ordem || "",
    licenciamentoOrcamento: nameOf(deps.orcamentos, licenciamento?.orcamentoId),
    licenciamentoOrdem: licenciamento?.ordem ?? "",
    licenciamentoDataBase: licenciamento?.dataBase ?? null,
    licenciamentoObservacoes: licenciamento?.observacoes ?? "",

    // Contrato Venda
    contratoVendaNumero: contratoVenda?.numeroContrato ?? "",
    contratoVendaNumeroSUse:
      contratoVenda?.numeroContratoSUseLicenciamento ?? "",
    contratoVendaInstrumento: contratoVenda?.instrumentoLicenciamento ?? "",
    contratoVendaInicioVigencia: contratoVenda?.inicioVigencia ?? null,
    contratoVendaTerminoVigencia: contratoVenda?.terminoVigencia ?? null,
    contratoVendaDataAssinatura: contratoVenda?.dataAssinatura ?? null,
    contratoVendaObservacoes: contratoVenda?.observacoes ?? "",
    contratoVendaVendaBruta: fvVenda?.vendaBruta ?? null,
    contratoVendaTaxaConversao: fvVenda?.taxaConversao ?? null,
    contratoVendaDeducoes: fvVenda?.deducoes ?? null,
    contratoVendaValorBruto: fvVenda?.valorBrutoContrato ?? null,
    contratoVendaValorLiquido: fvVenda?.valorLiquidoRepasse ?? null,
    contratoVendaPercSobreVenda: fvVenda?.percentualSobreVenda ?? null,
    cliente,
    paisOrigem: nameOf(deps.paises, paisId),
    moeda: nameOf(deps.moedas, (contratoVenda ?? contrato)?.moedaId),
    // aliases legados
    valorBrutoContrato: fv?.valorBrutoContrato ?? null,
    deducoes: fv?.deducoes ?? null,
    valorLiquidoRepasse: valorLiquido,
    taxaConversao: fv?.taxaConversao ?? null,
    percSobreVenda: c.percSobreVenda ?? fv?.percentualSobreVenda ?? null,

    // Reexibição
    dataReexibicao: reexibicao?.data ?? null,
    capitulosReexibidos: reexibicao?.capitulosReexibidos ?? null,
    reexibicaoDataBase: reexibicao?.dataBase ?? null,
    reexibicaoOrcamento: nameOf(deps.orcamentos, reexibicao?.orcamentoId),
    reexibicaoOrdem: reexibicao?.ordem ?? "",
    reexibicaoObservacoes: reexibicao?.observacoes ?? "",
    reexibicaoCanal: reexibicao?.canal ?? "",
    reexibicaoHorario: reexibicao?.horario ?? "",

    // Financeiro
    totalPagoAplicacao: c.totalPagoAplicacao ?? null,
    totalPagoAplicacaoElenco:
      c.totalPagoAplicacaoElenco ?? produto?.totalPagoElenco ?? null,
    baseCalculo: c.baseCalculo ?? null,
    mediaCriacaoDirecao: c.mediaCriacaoDirecao ?? null,
    mediaUltimas12: c.mediaUltimas12 ?? null,
    percCalculado: c.percCalculado ?? calc.percCalculado.value,
    totalPagarReexibicao: c.totalPagarReexibicao ?? calc.totalReexibicao.value,
    totalPagarVenda: c.totalPagarVenda ?? calc.totalVenda.value,
    valorPagarReexibicaoDirCriacao:
      c.valorPagarReexibicaoDirCriacao ?? calc.reexibicaoDirCriacao.value,
    valorPagarReexibicaoElenco:
      c.valorPagarReexibicaoElenco ?? calc.reexibicaoElenco.value,
    valorPagarVendaDirCriacao:
      c.valorPagarVendaDirCriacao ?? calc.vendaDirCriacao.value,
    valorPagarVendaElenco: c.valorPagarVendaElenco ?? calc.vendaElenco.value,
    valorPago: c.valorPago ?? null,
    valorAtualizadoReexibicao: c.valorAtualizadoReexibicao ?? null,
    valorAtualizadoReexibicaoMesCorrente:
      c.valorAtualizadoReexibicaoMesCorrente ?? null,
    valorAtualizadoVenda: c.valorAtualizadoVenda ?? null,
    valorVariacaoReexibicao: c.valorVariacaoReexibicao ?? null,
    valorVariacaoVenda: c.valorVariacaoVenda ?? null,
    variacao: c.variacao ?? null,
    dcBruto: c.dcBruto ?? null,
    dcAbertoAte: c.dcAbertoAte ?? null,
    dcPagos: c.dcPagos ?? null,

    // Operacional
    origemDespesa:
      nameOf(deps.origemDespesa, c.origemDespesaId) ||
      (c.origem === "VENDA"
        ? "Venda"
        : c.origem === "REEXIBICAO"
          ? "Reexibição"
          : ""),
    dataBaseAtualizacao: c.dataBaseAtualizacao ?? null,
    dataSolicitacao: c.dataSolicitacao ?? null,
    numeroAP: c.numeroAP ?? "",
    tipoSolicitacao: nameOf(deps.tiposSolicitacao, c.tipoSolicitacaoId),
    situacao: nameOf(deps.situacoes, c.situacaoPagamentoId),
    empresaContratada:
      (c.empresaContratadaId &&
        deps.pessoas.find((p) => p.id === c.empresaContratadaId)?.nome) ||
      "",
    cnpjCpf: c.cnpjCpf ?? "",
    observacoes: c.observacoes ?? "",
    bloqueado:
      c.bloqueado === true ||
      (nameOf(deps.situacoes, c.situacaoPagamentoId) || "")
        .toLowerCase()
        .includes("pago"),
    complementoDeId: c.complementoDeId,
    motivoComplemento: c.motivoComplemento,
    _raw: c,
    _calc: calc,
  };
}
