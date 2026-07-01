import type { Conexo, OrigemConexo } from "./types";
import { computeCalculados } from "./calculados";
import type { Produto, ReexibicaoItem, LicenciamentoItem } from "@/lib/produtos/types";
import type { Contrato, ParteContratoPapel } from "@/lib/contratos/types";
import { TIPO_CONTRATO_LABEL } from "@/lib/contratos/types";
import type { Pessoa } from "@/lib/pessoas/types";
import { TIPO_CADASTRO_BADGE } from "@/lib/pessoas/types";
import type { LookupItem } from "@/lib/lookups/types";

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

/** Linha achatada usada pela tabela de conexos. */
export interface ConexoRow {
  id: string;
  origem: OrigemConexo;
  origemLabel: string;
  origemUnificada: string;
  /** Valor da coluna "Origem" — vem do cadastro "Origem da despesa". */
  origemDespesa: string;

  // ── PRODUTO ───────────────────────────────────────────────────────────────
  produto: string;
  tipoObra: string;
  numeroCapitulos: number | null;
  totalPagoElenco: number | null;
  dataInicioGravacao: string | null;
  dataFimGravacao: string | null;
  dataInicioExibicao: string | null;
  dataFimExibicao: string | null;

  // ── CONTRATO SA ───────────────────────────────────────────────────────────
  numeroContrato: string;
  numeroContratoSUse: string;
  // Partes do contrato — UNIFICADAS entre Venda e SA (Venda tem precedência).
  contratante: string;
  contratada: string;
  interveniente: string;
  contratoSaTipo: string;
  contratoSaInicioVigencia: string | null;
  contratoSaTerminoVigencia: string | null;
  contratoSaDataAssinatura: string | null;
  contratoSaMoeda: string;
  contratoSaIndice: string;
  contratoSaPais: string;
  contratoSaPercReexibicao: number | null;
  contratoSaPercReexibicaoParcial: number | null;
  contratoSaObservacoes: string;

  // ── PESSOA / ELENCO (PARTICIPANTE) ────────────────────────────────────────
  participante: string;
  participanteTipoCadastro: string;
  participanteCnpj: string;
  participanteCpf: string;
  participanteNumeroIdentificacao: string;
  participanteCodigoSap: string;
  participanteEmail: string;
  participanteDataNascimento: string;
  participanteFalecido: string;
  participanteTelefoneCelular: string;
  participanteTelefoneFixo: string;
  funcao: string;
  considerarFuncao: string;
  papel: string;

  // ── EMPRESA CONTRATADA ────────────────────────────────────────────────────
  empresaContratada: string;
  empresaContratadaTipoCadastro: string;
  empresaContratadaCnpj: string;
  empresaContratadaCpf: string;
  empresaContratadaNumeroIdentificacao: string;
  empresaContratadaCodigoSap: string;
  empresaContratadaEmail: string;
  empresaContratadaDataNascimento: string;
  empresaContratadaFalecido: string;
  empresaContratadaTelefoneCelular: string;
  empresaContratadaTelefoneFixo: string;

  // ── CONTRATO VENDA ────────────────────────────────────────────────────────
  contratoVendaInstrumento: string;
  contratoVendaNumeroSUse: string;
  contratoVendaTipo: string;
  contratoVendaInicioVigencia: string | null;
  contratoVendaTerminoVigencia: string | null;
  contratoVendaDataAssinatura: string | null;
  contratoVendaMoeda: string;
  contratoVendaIndice: string;
  contratoVendaPais: string;
  contratoVendaVendaBruta: number | null;
  contratoVendaTaxaConversao: number | null;
  contratoVendaDeducoes: number | null;
  contratoVendaValorBruto: number | null;
  contratoVendaValorLiquido: number | null;
  contratoVendaPercVenda: number | null;
  contratoVendaPercVendaParcial: number | null;
  contratoVendaObservacoes: string;

  // ── LICENCIAMENTO ─────────────────────────────────────────────────────────
  licenciamentoOrcamento: string;
  licenciamentoOrdem: string;
  licenciamentoDataBase: string | null;
  licenciamentoObservacoes: string;

  // ── REEXIBIÇÃO ────────────────────────────────────────────────────────────
  dataReexibicao: string | null;
  capitulosReexibidos: number | null;
  reexibicaoDataBase: string | null;
  reexibicaoOrcamento: string;
  reexibicaoOrdem: string;
  reexibicaoObservacoes: string;

  // ── CONEXO / MANUTENÇÃO ────────────────────────────────────────────────────
  situacao: string;
  tipoSolicitacao: string;
  /** Território de exibição (nome do país). */
  territorioExibicao: string;
  /** Data base - Atualização (informada no conexo). */
  dataBaseAtualizacao: string | null;

  // ── CONEXO / FINANCEIRO (informado na manutenção) ─────────────────────────
  /** RF007: base "Total/Média – Aplicação/Período contratual". */
  totalMediaAplicacaoPeriodo: number | null;
  aplicacaoInicio: number | null;
  aplicacaoTermino: number | null;
  /** Variação (%) informada — multiplicador de "Valor da Variação". */
  variacao: number | null;
  mediaUltimas12: number | null;
  valorRetribuicaoMensal: number | null;

  // ── CALCULADOS (RF007) — derivados, read-only; ver calculados.ts ──────────
  tipoParticipacao: string;
  valorBrutoReais: number;
  valorLiquidoRepasse: number;
  percCalculado: number;
  valorPagarVendaElenco: number;
  valorPagarVendaDirCriacao: number;
  valorPagarReexibicao: number;
  valorPagarReexibicaoMedia: number;
  valorPagarReexibicaoParcial: number;
  totalPagarReexibicao: number;
  totalPagarVenda: number;
  valorVariacaoReexibicao: number;
  valorVariacaoVenda: number;
  valorAtualizadoReexibicao: number;
  valorAtualizadoVenda: number;
  dcOriginal: number;
  dcEmAberto: number;
  dcPagos: number;

  bloqueado: boolean;

  /** Referência ao conexo original (para edição e campos customizados). */
  _raw: Conexo;
}

const nameOf = (list: LookupItem[], id?: string) =>
  (id && list.find((l) => l.id === id)?.nome) || "";

/**
 * Resolve o valor da coluna "Origem" a partir do cadastro "Origem da despesa".
 * 1. Usa o vínculo explícito (origemDespesaId) quando existir;
 * 2. senão, deriva da origem técnica do conexo, buscando o item de cadastro
 *    correspondente (Venda / Reexibição / Importação);
 * 3. por fim, cai no rótulo padrão para nunca exibir vazio.
 */
function resolveOrigemDespesa(c: Conexo, list: LookupItem[], fallbackLabel: string): string {
  const byId = nameOf(list, c.origemDespesaId);
  if (byId) return byId;

  const termo = c.origem === "VENDA" ? "venda" : c.origem === "REEXIBICAO" ? "reexib" : "importa";
  const norm = (s: string) => s.toLowerCase();
  const exato = list.find((l) => norm(l.nome) === fallbackLabel.toLowerCase());
  if (exato) return exato.nome;
  const parcial = list.find((l) => norm(l.nome).includes(termo));
  if (parcial) return parcial.nome;

  return fallbackLabel;
}

/**
 * Índice por id das entidades grandes. Construído UMA vez por lote para evitar
 * busca linear (`.find`) por conexo — o que tornava buildRows O(n²) e travava a
 * tela com dezenas de milhares de registros.
 */
interface DeriveIndex {
  produtos: Map<string, Produto>;
  contratos: Map<string, Contrato>;
  pessoas: Map<string, Pessoa>;
  funcoes: Map<string, LookupItem>;
  tiposObra: Map<string, LookupItem>;
}

function makeIndex(deps: DeriveDeps): DeriveIndex {
  return {
    produtos: new Map(deps.produtos.map((p) => [p.id, p])),
    contratos: new Map(deps.contratos.map((c) => [c.id, c])),
    pessoas: new Map(deps.pessoas.map((p) => [p.id, p])),
    funcoes: new Map(deps.funcoes.map((f) => [f.id, f])),
    tiposObra: new Map(deps.tiposObra.map((t) => [t.id, t])),
  };
}

export function buildRows(conexos: Conexo[], deps: DeriveDeps): ConexoRow[] {
  const idx = makeIndex(deps);
  return conexos.map((c) => buildRow(c, deps, idx));
}

export function buildRow(
  c: Conexo,
  deps: DeriveDeps,
  idx: DeriveIndex = makeIndex(deps),
): ConexoRow {
  const produto = idx.produtos.get(c.produtoId);
  const contrato = c.contratoId ? idx.contratos.get(c.contratoId) : undefined;
  const pessoa = c.pessoaId ? idx.pessoas.get(c.pessoaId) : undefined;
  const empContratada = c.empresaContratadaId ? idx.pessoas.get(c.empresaContratadaId) : undefined;
  const funcao = c.funcaoId ? idx.funcoes.get(c.funcaoId) : undefined;
  const tipoObra = produto?.tipoObraId ? idx.tiposObra.get(produto.tipoObraId) : undefined;

  const reexibicao: ReexibicaoItem | undefined =
    c.reexibicaoId && produto
      ? produto.reexibicoes.find((r) => r.id === c.reexibicaoId)
      : undefined;

  const licenciamento: LicenciamentoItem | undefined =
    c.licenciamentoId && produto
      ? produto.licenciamentos.find((l) => l.id === c.licenciamentoId)
      : undefined;

  const contratoVenda: Contrato | undefined = licenciamento?.contratoId
    ? idx.contratos.get(licenciamento.contratoId)
    : undefined;

  const clienteParte = (contratoVenda ?? contrato)?.partes.find((p) => p.papel === "CONTRATANTE");
  const cliente = clienteParte ? (idx.pessoas.get(clienteParte.pessoaId)?.nome ?? "") : "";

  // Nome da pessoa de uma parte do contrato por papel (Contratante/Contratada/
  // Interveniente). Espelha as subqueries SQL de columns-sql.ts (PARTE).
  const parteNome = (ctr: Contrato | undefined, papel: ParteContratoPapel) => {
    const parte = ctr?.partes.find((p) => p.papel === papel);
    return parte ? (idx.pessoas.get(parte.pessoaId)?.nome ?? "") : "";
  };
  const tipoLabel = (ctr: Contrato | undefined) =>
    ctr ? (TIPO_CONTRATO_LABEL[ctr.tipoContrato] ?? "") : "";
  // Parte unificada: contrato de Venda tem precedência; senão, o de SA.
  const parteUnificada = (papel: ParteContratoPapel) =>
    parteNome(contratoVenda, papel) || parteNome(contrato, papel);

  const produtoTitulo = produto?.titulo ?? "—";

  const origemLabel =
    c.origem === "VENDA" ? "Venda" : c.origem === "REEXIBICAO" ? "Reexibição" : "Importação";

  const situacaoNome = nameOf(deps.situacoes, c.situacaoPagamentoId);
  const origemDespesaNome = resolveOrigemDespesa(c, deps.origemDespesa, origemLabel);

  // RF007 — colunas calculadas (motor único; espelhado em columns-sql.ts).
  const calc = computeCalculados({
    origemDespesaNome,
    situacaoNome,
    considerar: funcao?.extra?.considerar,
    obra: produtoTitulo,
    cliente,
    instrumentoLicenciamento: contratoVenda?.instrumentoLicenciamento ?? "",
    dataReexibicao: reexibicao?.data ?? null,
    vendaBruta: contratoVenda?.financeiroVenda?.vendaBruta ?? null,
    taxaConversao: contratoVenda?.financeiroVenda?.taxaConversao ?? null,
    deducoes: contratoVenda?.financeiroVenda?.deducoes ?? null,
    percSobreVenda: contratoVenda?.financeiroVenda?.percentualSobreVenda ?? null,
    percSobreReexibicao: contrato?.financeiroServicos?.percentualSobreReexibicao ?? null,
    percSobreReexibicaoParcial:
      contrato?.financeiroServicos?.percentualSobreReexibicaoParcial ?? null,
    totalMediaAplicacaoPeriodo: c.totalMediaAplicacaoPeriodo ?? null,
    totalPagoElenco: c.totalPagoAplicacaoElenco ?? produto?.totalPagoElenco ?? null,
    mediaUltimas12: c.mediaUltimas12 ?? null,
    valorRetribuicaoMensal: c.valorRetribuicaoMensal ?? null,
    numeroCapitulos: produto?.numeroCapitulos ?? null,
    capitulosReexibidos: reexibicao?.capitulosReexibidos ?? null,
    variacao: c.variacao ?? null,
  });

  return {
    id: c.id,
    origem: c.origem,
    origemLabel,
    origemUnificada: calc.origemUnificada,
    origemDespesa: origemDespesaNome,

    produto: produto?.titulo ?? "",
    tipoObra: tipoObra?.nome ?? "",
    numeroCapitulos: produto?.numeroCapitulos ?? null,
    totalPagoElenco: produto?.totalPagoElenco ?? null,
    dataInicioGravacao: c.dataInicioGravacao ?? produto?.dataInicioGravacao ?? null,
    dataFimGravacao: produto?.dataFimGravacao ?? null,
    dataInicioExibicao: produto?.dataInicioExibicao ?? null,
    dataFimExibicao: produto?.dataFimExibicao ?? null,

    numeroContrato: contrato?.numeroContrato ?? "",
    numeroContratoSUse: contrato?.numeroContratoSUse ?? "",
    contratante: parteUnificada("CONTRATANTE"),
    contratada: parteUnificada("CONTRATADA"),
    interveniente: parteUnificada("INTERVENIENTE"),
    contratoSaTipo: tipoLabel(contrato),
    contratoSaInicioVigencia: contrato?.inicioVigencia || null,
    contratoSaTerminoVigencia: contrato?.terminoVigencia || null,
    contratoSaDataAssinatura: contrato?.dataAssinatura || null,
    contratoSaMoeda: nameOf(deps.moedas, contrato?.moedaId),
    contratoSaIndice: nameOf(deps.indices, contrato?.indiceReajusteId),
    contratoSaPais: nameOf(deps.paises, contrato?.paisOrigemId),
    contratoSaPercReexibicao: contrato?.financeiroServicos?.percentualSobreReexibicao ?? null,
    contratoSaPercReexibicaoParcial:
      contrato?.financeiroServicos?.percentualSobreReexibicaoParcial ?? null,
    contratoSaObservacoes: contrato?.observacoes ?? "",

    participante: pessoa?.nome ?? "",
    participanteTipoCadastro: pessoa ? TIPO_CADASTRO_BADGE[pessoa.tipoCadastro] : "",
    participanteCnpj: pessoa?.cnpj ?? "",
    participanteCpf: pessoa?.cpf ?? "",
    participanteNumeroIdentificacao: pessoa?.numeroIdentificacao ?? "",
    participanteCodigoSap: pessoa?.codigoSap ?? "",
    participanteEmail: pessoa?.email ?? "",
    participanteDataNascimento: pessoa?.dataNascimento ?? "",
    participanteFalecido: pessoa?.participanteFalecido ?? "",
    participanteTelefoneCelular: (pessoa?.telefonesCelular ?? []).join(", "),
    participanteTelefoneFixo: (pessoa?.telefonesFixo ?? []).join(", "),
    funcao: funcao?.nome ?? "",
    considerarFuncao:
      funcao?.extra?.considerar === "ELENCO_ARTISTICO"
        ? "Elenco artístico"
        : funcao?.extra?.considerar === "DIRECAO_CRIACAO"
          ? "Direção/criação"
          : funcao?.extra?.considerar === "DIRECAO_CRIACAO_BASE_ELENCO"
            ? "Direção/criação – Base elenco"
            : "",
    papel: c.papel ?? "",

    empresaContratada: empContratada?.nome ?? "",
    empresaContratadaTipoCadastro: empContratada
      ? TIPO_CADASTRO_BADGE[empContratada.tipoCadastro]
      : "",
    empresaContratadaCnpj: empContratada?.cnpj ?? "",
    empresaContratadaCpf: empContratada?.cpf ?? "",
    empresaContratadaNumeroIdentificacao: empContratada?.numeroIdentificacao ?? "",
    empresaContratadaCodigoSap: empContratada?.codigoSap ?? "",
    empresaContratadaEmail: empContratada?.email ?? "",
    empresaContratadaDataNascimento: empContratada?.dataNascimento ?? "",
    empresaContratadaFalecido: empContratada?.participanteFalecido ?? "",
    empresaContratadaTelefoneCelular: (empContratada?.telefonesCelular ?? []).join(", "),
    empresaContratadaTelefoneFixo: (empContratada?.telefonesFixo ?? []).join(", "),

    contratoVendaInstrumento: contratoVenda?.instrumentoLicenciamento ?? "",
    contratoVendaNumeroSUse: contratoVenda?.numeroContratoSUseLicenciamento ?? "",
    contratoVendaTipo: tipoLabel(contratoVenda),
    contratoVendaInicioVigencia: contratoVenda?.inicioVigencia || null,
    contratoVendaTerminoVigencia: contratoVenda?.terminoVigencia || null,
    contratoVendaDataAssinatura: contratoVenda?.dataAssinatura || null,
    contratoVendaMoeda: nameOf(deps.moedas, contratoVenda?.moedaId),
    contratoVendaIndice: nameOf(deps.indices, contratoVenda?.indiceReajusteId),
    contratoVendaPais: nameOf(deps.paises, contratoVenda?.paisOrigemId),
    contratoVendaVendaBruta: contratoVenda?.financeiroVenda?.vendaBruta ?? null,
    contratoVendaTaxaConversao: contratoVenda?.financeiroVenda?.taxaConversao ?? null,
    contratoVendaDeducoes: contratoVenda?.financeiroVenda?.deducoes ?? null,
    contratoVendaValorBruto: contratoVenda?.financeiroVenda?.valorBrutoContrato ?? null,
    contratoVendaValorLiquido: contratoVenda?.financeiroVenda?.valorLiquidoRepasse ?? null,
    contratoVendaPercVenda: contratoVenda?.financeiroVenda?.percentualSobreVenda ?? null,
    contratoVendaPercVendaParcial:
      contratoVenda?.financeiroVenda?.percentualSobreVendaParcial ?? null,
    contratoVendaObservacoes: contratoVenda?.observacoes ?? "",

    licenciamentoOrcamento: nameOf(deps.orcamentos, licenciamento?.orcamentoId),
    licenciamentoOrdem: licenciamento?.ordem ?? "",
    licenciamentoDataBase: licenciamento?.dataBase ?? null,
    licenciamentoObservacoes: licenciamento?.observacoes ?? "",

    dataReexibicao: reexibicao?.data ?? null,
    capitulosReexibidos: reexibicao?.capitulosReexibidos ?? null,
    reexibicaoDataBase: reexibicao?.dataBase ?? null,
    reexibicaoOrcamento: nameOf(deps.orcamentos, reexibicao?.orcamentoId),
    reexibicaoOrdem: reexibicao?.ordem ?? "",
    reexibicaoObservacoes: reexibicao?.observacoes ?? "",

    situacao: situacaoNome,
    tipoSolicitacao: nameOf(deps.tiposSolicitacao, c.tipoSolicitacaoId),
    territorioExibicao: nameOf(deps.paises, c.territorioExibicaoId),
    dataBaseAtualizacao: c.dataBaseAtualizacao ?? null,

    totalMediaAplicacaoPeriodo: c.totalMediaAplicacaoPeriodo ?? null,
    aplicacaoInicio: c.aplicacaoInicio ?? null,
    aplicacaoTermino: c.aplicacaoTermino ?? null,
    // Fração no banco; exibida como % (× 100) na grade/preview.
    variacao: c.variacao != null ? c.variacao * 100 : null,
    mediaUltimas12: c.mediaUltimas12 ?? null,
    valorRetribuicaoMensal: c.valorRetribuicaoMensal ?? null,

    // RF007 — calculados (espelhados em columns-sql.ts)
    tipoParticipacao: calc.tipoParticipacao,
    valorBrutoReais: calc.valorBrutoReais,
    valorLiquidoRepasse: calc.valorLiquidoRepasse,
    percCalculado: calc.percCalculado,
    valorPagarVendaElenco: calc.valorPagarVendaElenco,
    valorPagarVendaDirCriacao: calc.valorPagarVendaDirCriacao,
    valorPagarReexibicao: calc.valorPagarReexibicao,
    valorPagarReexibicaoMedia: calc.valorPagarReexibicaoMedia,
    valorPagarReexibicaoParcial: calc.valorPagarReexibicaoParcial,
    totalPagarReexibicao: calc.totalPagarReexibicao,
    totalPagarVenda: calc.totalPagarVenda,
    valorVariacaoReexibicao: calc.valorVariacaoReexibicao,
    valorVariacaoVenda: calc.valorVariacaoVenda,
    valorAtualizadoReexibicao: calc.valorAtualizadoReexibicao,
    valorAtualizadoVenda: calc.valorAtualizadoVenda,
    dcOriginal: calc.dcOriginal,
    dcEmAberto: calc.dcEmAberto,
    dcPagos: calc.dcPagos,

    // Bloqueio é apenas o flag explícito; a situação "pago" não trava mais.
    bloqueado: c.bloqueado === true,

    _raw: c,
  };
}
