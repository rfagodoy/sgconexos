import type { Conexo, OrigemConexo } from "./types";
import type { Produto, ReexibicaoItem, LicenciamentoItem } from "@/lib/produtos/types";
import type { Contrato } from "@/lib/contratos/types";
import type { Pessoa } from "@/lib/pessoas/types";
import type { LookupItem } from "@/lib/lookups/types";
import { calcularConexo, classificarFuncao, type ConexoCalculados } from "./calc";


export interface DeriveDeps {
  produtos: Produto[];
  contratos: Contrato[];
  pessoas: Pessoa[];
  funcoes: LookupItem[];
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
  descritivoOrcamento: string;
  produto: string;
  capitulosReexibidos: number | null;
  dataInicioGravacao: string | null;
  dataFimGravacao: string | null;
  dataInicioExibicao: string | null;
  dataFimExibicao: string | null;
  numeroCapitulos: number | null;
  origemDespesa: string;
  numeroContratoSUse: string;
  numeroContrato: string;
  dataAssinatura: string | null;
  participante: string;
  formaParticipacao: string;
  totalPagoAplicacao: number | null;
  totalPagoAplicacaoElenco: number | null;
  baseCalculo: number | null;
  mediaCriacaoDirecao: number | null;
  percSobreReexibicaoLabel: string;
  ordem: string;
  paisOrigem: string;
  cliente: string;
  dataReexibicao: string | null;
  valorBrutoContrato: number | null;
  moeda: string;
  deducoes: number | null;
  valorLiquidoRepasse: number | null;
  taxaConversao: number | null;
  percCalculado: number | null;
  percSobreVenda: number | null;
  percSobreReexibicao: number | null;
  mediaUltimas12: number | null;
  percSobreReexibicaoParcial: number | null;
  valorRetribuicaoMensal: number | null;
  indiceReajuste: string;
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
  /** ID do conexo original quando este registro é um complemento. */
  complementoDeId?: string;
  /** Texto explicando por que o complemento foi gerado. */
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

  const reexibicao: ReexibicaoItem | undefined =
    c.reexibicaoId && produto
      ? produto.reexibicoes.find((r) => r.id === c.reexibicaoId)
      : undefined;

  const licenciamento: LicenciamentoItem | undefined =
    c.licenciamentoId && produto
      ? produto.licenciamentos.find((l) => l.id === c.licenciamentoId)
      : undefined;

  // Resolução do orçamento: prioriza o do conexo, depois reexibição/licenciamento.
  const orcamentoId =
    c.orcamentoId ?? reexibicao?.orcamentoId ?? licenciamento?.orcamentoId;

  // Cliente: primeira parte com papel CONTRATANTE no contrato.
  const clienteParte = contrato?.partes.find((p) => p.papel === "CONTRATANTE");
  const cliente = clienteParte
    ? deps.pessoas.find((p) => p.id === clienteParte.pessoaId)?.nome ?? ""
    : "";

  // País de origem: contrato.paisOrigemId ou licenciamento.paisId.
  const paisId = contrato?.paisOrigemId;

  const fv = contrato?.financeiroVenda;
  const fs = contrato?.financeiroServicos;

  const valorLiquido =
    fv ? fv.valorLiquidoRepasse : null;

  // (% calculado é resolvido pelo motor de cálculo abaixo)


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



  return {
    id: c.id,
    origem: c.origem,
    origemLabel,
    origemUnificada,
    descritivoOrcamento: nameOf(deps.orcamentos, orcamentoId),
    produto: produto?.titulo ?? "",
    capitulosReexibidos: reexibicao?.capitulosReexibidos ?? null,
    dataInicioGravacao: c.dataInicioGravacao ?? produto?.dataInicioGravacao ?? null,
    dataFimGravacao: produto?.dataFimGravacao ?? null,
    dataInicioExibicao: produto?.dataInicioExibicao ?? null,
    dataFimExibicao: produto?.dataFimExibicao ?? null,
    numeroCapitulos: produto?.numeroCapitulos ?? null,
    origemDespesa:
      nameOf(deps.origemDespesa, c.origemDespesaId) ||
      (c.origem === "VENDA" ? "Venda" : c.origem === "REEXIBICAO" ? "Reexibição" : ""),
    numeroContratoSUse: contrato?.numeroContratoSUse ?? "",
    numeroContrato: contrato?.numeroContrato ?? "",
    dataAssinatura: contrato?.dataAssinatura ?? null,
    participante: pessoa?.nome ?? "",
    formaParticipacao:
      c.formaParticipacao ||
      [funcao?.nome, c.papel].filter(Boolean).join(" / "),
    totalPagoAplicacao: c.totalPagoAplicacao ?? null,
    totalPagoAplicacaoElenco:
      c.totalPagoAplicacaoElenco ?? produto?.totalPagoElenco ?? null,
    baseCalculo: c.baseCalculo ?? null,
    mediaCriacaoDirecao: c.mediaCriacaoDirecao ?? null,
    percSobreReexibicaoLabel:
      fs?.percentualSobreReexibicao != null
        ? `${fs.percentualSobreReexibicao.toLocaleString("pt-BR", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })}%`
        : "",
    ordem: c.ordem || reexibicao?.ordem || licenciamento?.ordem || "",
    paisOrigem: nameOf(deps.paises, paisId),
    cliente,
    dataReexibicao: reexibicao?.data ?? null,
    valorBrutoContrato: fv?.valorBrutoContrato ?? null,
    moeda: nameOf(deps.moedas, contrato?.moedaId),
    deducoes: fv?.deducoes ?? null,
    valorLiquidoRepasse: valorLiquido,
    taxaConversao: fv?.taxaConversao ?? null,
    percCalculado: c.percCalculado ?? calc.percCalculado.value,
    percSobreVenda: c.percSobreVenda ?? fv?.percentualSobreVenda ?? null,
    percSobreReexibicao:
      c.percSobreReexibicao ?? fs?.percentualSobreReexibicao ?? null,

    mediaUltimas12: c.mediaUltimas12 ?? null,
    percSobreReexibicaoParcial:
      c.percSobreReexibicaoParcial ?? fs?.percentualSobreReexibicaoParcial ?? null,
    valorRetribuicaoMensal: c.valorRetribuicaoMensal ?? null,
    indiceReajuste: nameOf(
      deps.indices,
      c.indiceReajusteId ?? contrato?.indiceReajusteId,
    ),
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
    valorAtualizadoReexibicaoMesCorrente: c.valorAtualizadoReexibicaoMesCorrente ?? null,
    valorAtualizadoVenda: c.valorAtualizadoVenda ?? null,
    valorVariacaoReexibicao: c.valorVariacaoReexibicao ?? null,
    valorVariacaoVenda: c.valorVariacaoVenda ?? null,
    variacao: c.variacao ?? null,
    dcBruto: c.dcBruto ?? null,
    dcAbertoAte: c.dcAbertoAte ?? null,
    dcPagos: c.dcPagos ?? null,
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

