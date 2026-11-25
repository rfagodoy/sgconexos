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
  /**
   * Versão da linha (`conexos.atualizado_em`), como texto ISO.
   *
   * Volta ao servidor a cada gravação de célula, que só grava se a linha ainda
   * estiver nela — ver a migração 014. `null` quando a linha não veio da grade
   * (a derivação em memória não tem essa marca), e aí a gravação não arbitra.
   */
  versao?: string | null;
  origem: OrigemConexo;
  origemLabel: string;
  origemUnificada: string;
  /** Valor da coluna "Origem" — vem do cadastro "Origem da despesa". */
  origemDespesa: string;

  // ── PRODUTO ───────────────────────────────────────────────────────────────
  produto: string;
  tipoObra: string;
  numeroCapitulos: number | null;
  /** Do CONEXO desde a 1.3.0 (era do produto, com exceção por conexo). */
  totalPagoElenco: number | null;
  /**
   * Percentuais do CONTRATO (texto decimal), para a dica da célula quando o
   * conexo tem exceção própria. Só a grade (`decodificarLinha`) preenche.
   */
  percDoContrato?: {
    venda: string | null;
    reexibicao: string | null;
    reexibicaoParcial: string | null;
  };
  dataInicioGravacao: string | null;
  dataFimGravacao: string | null;
  dataInicioExibicao: string | null;
  dataFimExibicao: string | null;

  // ── CONTRATO SA ───────────────────────────────────────────────────────────
  numeroContrato: string;
  numeroContratoSUse: string;
  // Partes do contrato — UNIFICADAS entre Venda e SA (Venda tem precedência).
  contratante: string;
  /** Contratada e o cadastro dela — ver `partePessoaCols` em columns-sql.ts. */
  contratada: string;
  contratadaTipoCadastro: string;
  contratadaCnpj: string;
  contratadaCpf: string;
  contratadaNumeroIdentificacao: string;
  contratadaCodigoSap: string;
  contratadaEmail: string;
  contratadaDataNascimento: string;
  contratadaFalecido: string;
  contratadaTelefoneCelular: string;
  contratadaTelefoneFixo: string;
  interveniente: string;
  contratoSaTipo: string;
  contratoSaInicioVigencia: string | null;
  contratoSaTerminoVigencia: string | null;
  contratoSaIndice: string;
  contratoSaPais: string;
  contratoSaPercReexibicao: number | null;
  contratoSaPercReexibicaoParcial: number | null;
  contratoSaObservacoes: string;

  // ── PESSOA / ELENCO (PARTICIPANTE) ────────────────────────────────────────
  participante: string;
  /**
   * Quem era o participante antes da primeira troca (1.3.0); vazio no conexo
   * nunca trocado. Só a grade (servidor) preenche — o histórico das trocas não
   * vem para a derivação em memória.
   */
  participanteOriginal: string;
  /** Quem era o Contratado antes da primeira troca (1.4.13); vazio se nunca trocado. */
  contratadaOriginal: string;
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

  // ── CONTRATO VENDA ────────────────────────────────────────────────────────
  contratoVendaInstrumento: string;
  contratoVendaNumeroSUse: string;
  contratoVendaTipo: string;
  contratoVendaInicioVigencia: string | null;
  contratoVendaTerminoVigencia: string | null;
  contratoVendaPais: string;
  /** Do CONEXO desde a 1.4.6; o id ficou o de quando era do contrato. */
  contratoVendaVendaBruta: number | null;
  /** Do CONEXO desde a 1.3.0; o id ficou o de quando era do contrato. */
  contratoVendaTaxaConversao: number | null;
  /** Do CONEXO desde a 1.3.0; o id ficou o de quando era do contrato. */
  contratoVendaDeducoes: number | null;
  contratoVendaPercVenda: number | null;
  contratoVendaPercVendaParcial: number | null;
  contratoVendaObservacoes: string;

  /** Moeda do contrato (Venda tem precedência; senão Serviços Artísticos). */
  moeda: string;

  /** Data de assinatura do contrato — mesma precedência da Moeda. */
  dataAssinatura: string | null;

  // ── LICENCIAMENTO / REEXIBIÇÃO (unificados pela origem) ───────────────────
  // Venda lê do licenciamento; reexibição lê da reexibição. Espelha `LADO` em
  // columns-sql.ts, que faz a mesma escolha em T-SQL.
  orcamento: string;
  ordem: string;
  dataBase: string | null;
  observacoes: string;

  // ── REEXIBIÇÃO (sem par do lado da venda) ─────────────────────────────────
  dataReexibicao: string | null;
  /** Do CONEXO desde a 1.3.0 (era da reexibição). */
  capitulosReexibidos: number | null;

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
  aplicacaoInicio: string | null;
  aplicacaoTermino: string | null;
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
  (id && list.find((item) => item.id === id)?.nome) || "";

/**
 * Resolve o valor da coluna "Origem" a partir do cadastro "Origem da despesa".
 * 1. Usa o vínculo explícito (origemDespesaId) quando existir;
 * 2. senão, deriva da origem técnica do conexo, buscando o item de cadastro
 *    correspondente (Venda / Reexibição);
 * 3. por fim, cai no rótulo padrão para nunca exibir vazio.
 */
function resolveOrigemDespesa(conexo: Conexo, list: LookupItem[], fallbackLabel: string): string {
  const byId = nameOf(list, conexo.origemDespesaId);
  if (byId) return byId;

  const termo = conexo.origem === "VENDA" ? "venda" : "reexib";
  const norm = (texto: string) => texto.toLowerCase();
  const exato = list.find((item) => norm(item.nome) === fallbackLabel.toLowerCase());
  if (exato) return exato.nome;
  const parcial = list.find((item) => norm(item.nome).includes(termo));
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
    produtos: new Map(deps.produtos.map((produto) => [produto.id, produto])),
    contratos: new Map(deps.contratos.map((contrato) => [contrato.id, contrato])),
    pessoas: new Map(deps.pessoas.map((pessoa) => [pessoa.id, pessoa])),
    funcoes: new Map(deps.funcoes.map((funcao) => [funcao.id, funcao])),
    tiposObra: new Map(deps.tiposObra.map((tipoObra) => [tipoObra.id, tipoObra])),
  };
}

export function buildRows(conexos: Conexo[], deps: DeriveDeps): ConexoRow[] {
  const idx = makeIndex(deps);
  return conexos.map((conexo) => buildRow(conexo, deps, idx));
}

export function buildRow(
  conexo: Conexo,
  deps: DeriveDeps,
  idx: DeriveIndex = makeIndex(deps),
): ConexoRow {
  const produto = idx.produtos.get(conexo.produtoId);
  const contrato = conexo.contratoId ? idx.contratos.get(conexo.contratoId) : undefined;
  const pessoa = conexo.pessoaId ? idx.pessoas.get(conexo.pessoaId) : undefined;
  const funcao = conexo.funcaoId ? idx.funcoes.get(conexo.funcaoId) : undefined;
  const tipoObra = produto?.tipoObraId ? idx.tiposObra.get(produto.tipoObraId) : undefined;

  const reexibicao: ReexibicaoItem | undefined =
    conexo.reexibicaoId && produto
      ? produto.reexibicoes.find((item) => item.id === conexo.reexibicaoId)
      : undefined;

  const licenciamento: LicenciamentoItem | undefined =
    conexo.licenciamentoId && produto
      ? produto.licenciamentos.find((item) => item.id === conexo.licenciamentoId)
      : undefined;

  const contratoVenda: Contrato | undefined = licenciamento?.contratoId
    ? idx.contratos.get(licenciamento.contratoId)
    : undefined;

  const clienteParte = (contratoVenda ?? contrato)?.partes.find(
    (parte) => parte.papel === "CONTRATANTE",
  );
  const cliente = clienteParte ? (idx.pessoas.get(clienteParte.pessoaId)?.nome ?? "") : "";

  // Nome da pessoa de uma parte do contrato por papel (Contratante/Contratada/
  // Interveniente). Espelha as subqueries SQL de columns-sql.ts (PARTE).
  const partePessoa = (ctr: Contrato | undefined, papel: ParteContratoPapel) => {
    const parte = ctr?.partes.find((parteDoContrato) => parteDoContrato.papel === papel);
    return parte ? idx.pessoas.get(parte.pessoaId) : undefined;
  };
  const parteNome = (ctr: Contrato | undefined, papel: ParteContratoPapel) =>
    partePessoa(ctr, papel)?.nome ?? "";
  /**
   * A PESSOA da parte unificada — o lado é escolhido uma vez (pelo nome) e vale
   * para todos os campos. Espelha `PARTE_CAMPO` em columns-sql.ts; ler cada
   * campo com sua própria precedência misturaria duas pessoas.
   */
  const parteUnificadaPessoa = (papel: ParteContratoPapel) =>
    parteNome(contratoVenda, papel)
      ? partePessoa(contratoVenda, papel)
      : partePessoa(contrato, papel);
  const tipoLabel = (ctr: Contrato | undefined) =>
    ctr ? (TIPO_CONTRATO_LABEL[ctr.tipoContrato] ?? "") : "";
  // Parte unificada: contrato de Venda tem precedência; senão, o de SA.
  const parteUnificada = (papel: ParteContratoPapel) =>
    parteNome(contratoVenda, papel) || parteNome(contrato, papel);
  // Favorecido do rateio (1.4.13): nesta linha, vale mais que a contratada do
  // contrato. Espelha `PARTE_CAMPO` em columns-sql.ts.
  const favorecido = conexo.favorecidoPessoaId
    ? idx.pessoas.get(conexo.favorecidoPessoaId)
    : undefined;

  const produtoTitulo = produto?.titulo ?? "—";

  const ehVenda = conexo.origem === "VENDA";
  const origemLabel = ehVenda ? "Venda" : "Reexibição";

  const situacaoNome = nameOf(deps.situacoes, conexo.situacaoPagamentoId);
  const origemDespesaNome = resolveOrigemDespesa(conexo, deps.origemDespesa, origemLabel);

  // RF007 — colunas calculadas (motor único; espelhado em columns-sql.ts).
  const calc = computeCalculados({
    origemDespesaNome,
    situacaoNome,
    considerar: funcao?.extra?.considerar,
    funcao: funcao?.nome ?? "",
    obra: produtoTitulo,
    cliente,
    instrumentoLicenciamento: contratoVenda?.instrumentoLicenciamento ?? "",
    dataReexibicao: reexibicao?.data ?? null,
    vendaBruta: conexo.vendaBruta ?? null,
    taxaConversao: conexo.taxaConversao ?? null,
    deducoes: conexo.deducoes ?? null,
    percSobreVenda: contratoVenda?.financeiroVenda?.percentualSobreVenda ?? null,
    percSobreReexibicao: contrato?.financeiroServicos?.percentualSobreReexibicao ?? null,
    percSobreReexibicaoParcial:
      contrato?.financeiroServicos?.percentualSobreReexibicaoParcial ?? null,
    totalMediaAplicacaoPeriodo: conexo.totalMediaAplicacaoPeriodo ?? null,
    totalPagoElenco: conexo.totalPagoAplicacaoElenco ?? null,
    mediaUltimas12: conexo.mediaUltimas12 ?? null,
    valorRetribuicaoMensal: conexo.valorRetribuicaoMensal ?? null,
    numeroCapitulos: produto?.numeroCapitulos ?? null,
    capitulosReexibidos: conexo.capitulosReexibidos ?? null,
    variacao: conexo.variacao ?? null,
  });

  return {
    id: conexo.id,
    origem: conexo.origem,
    origemLabel,
    origemUnificada: calc.origemUnificada,
    origemDespesa: origemDespesaNome,

    produto: produto?.titulo ?? "",
    tipoObra: tipoObra?.nome ?? "",
    numeroCapitulos: produto?.numeroCapitulos ?? null,
    totalPagoElenco: conexo.totalPagoAplicacaoElenco ?? null,
    dataInicioGravacao: conexo.dataInicioGravacao ?? produto?.dataInicioGravacao ?? null,
    dataFimGravacao: produto?.dataFimGravacao ?? null,
    dataInicioExibicao: produto?.dataInicioExibicao ?? null,
    dataFimExibicao: produto?.dataFimExibicao ?? null,

    numeroContrato: contrato?.numeroContrato ?? "",
    numeroContratoSUse: contrato?.numeroContratoSUse ?? "",
    contratante: parteUnificada("CONTRATANTE"),
    contratada: favorecido?.nome ?? parteUnificada("CONTRATADA"),
    ...(() => {
      const pessoaContratada = favorecido ?? parteUnificadaPessoa("CONTRATADA");
      return {
        contratadaTipoCadastro: pessoaContratada
          ? TIPO_CADASTRO_BADGE[pessoaContratada.tipoCadastro]
          : "",
        contratadaCnpj: pessoaContratada?.cnpj ?? "",
        contratadaCpf: pessoaContratada?.cpf ?? "",
        contratadaNumeroIdentificacao: pessoaContratada?.numeroIdentificacao ?? "",
        contratadaCodigoSap: pessoaContratada?.codigoSap ?? "",
        contratadaEmail: pessoaContratada?.email ?? "",
        contratadaDataNascimento: pessoaContratada?.dataNascimento ?? "",
        contratadaFalecido: pessoaContratada?.participanteFalecido ?? "",
        contratadaTelefoneCelular: (pessoaContratada?.telefonesCelular ?? []).join(", "),
        contratadaTelefoneFixo: (pessoaContratada?.telefonesFixo ?? []).join(", "),
      };
    })(),
    interveniente: parteUnificada("INTERVENIENTE"),
    contratoSaTipo: tipoLabel(contrato),
    contratoSaInicioVigencia: contrato?.inicioVigencia || null,
    contratoSaTerminoVigencia: contrato?.terminoVigencia || null,
    contratoSaIndice: nameOf(deps.indices, contrato?.indiceReajusteId),
    contratoSaPais: nameOf(deps.paises, contrato?.paisOrigemId),
    contratoSaPercReexibicao: contrato?.financeiroServicos?.percentualSobreReexibicao ?? null,
    contratoSaPercReexibicaoParcial:
      contrato?.financeiroServicos?.percentualSobreReexibicaoParcial ?? null,
    contratoSaObservacoes: contrato?.observacoes ?? "",

    participante: pessoa?.nome ?? "",
    participanteOriginal: "",
    contratadaOriginal: "",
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
    papel: conexo.papel ?? "",

    contratoVendaInstrumento: contratoVenda?.instrumentoLicenciamento ?? "",
    contratoVendaNumeroSUse: contratoVenda?.numeroContratoSUseLicenciamento ?? "",
    contratoVendaTipo: tipoLabel(contratoVenda),
    contratoVendaInicioVigencia: contratoVenda?.inicioVigencia || null,
    contratoVendaTerminoVigencia: contratoVenda?.terminoVigencia || null,
    contratoVendaPais: nameOf(deps.paises, contratoVenda?.paisOrigemId),
    contratoVendaVendaBruta: conexo.vendaBruta ?? null,
    contratoVendaTaxaConversao: conexo.taxaConversao ?? null,
    contratoVendaDeducoes: conexo.deducoes ?? null,
    contratoVendaPercVenda: contratoVenda?.financeiroVenda?.percentualSobreVenda ?? null,
    contratoVendaPercVendaParcial:
      contratoVenda?.financeiroVenda?.percentualSobreVendaParcial ?? null,
    contratoVendaObservacoes: contratoVenda?.observacoes ?? "",

    // Moeda e Data de assinatura são do CONTRATO. Moeda: precedência do de
    // Venda, caindo no de SA — mesma regra de contratante/contratada. Data de
    // assinatura: o contrário, SA primeiro (1.1.6). Espelham os COALESCE de
    // columns-sql.ts.
    moeda: nameOf(deps.moedas, contratoVenda?.moedaId ?? contrato?.moedaId),
    dataAssinatura: contrato?.dataAssinatura || contratoVenda?.dataAssinatura || null,

    // Unificados: o lado é escolhido pela origem, nunca pelo que está
    // preenchido — um conexo de venda com reexibição pendurada por engano
    // continua lendo o licenciamento, que é o seu lado.
    // Do conexo desde a 1.4.13 (migração 045).
    orcamento: nameOf(deps.orcamentos, conexo.orcamentoId),
    ordem: conexo.ordem ?? "",
    dataBase: conexo.dataBase ?? null,
    observacoes: conexo.observacoes ?? "",

    dataReexibicao: reexibicao?.data ?? null,
    capitulosReexibidos: conexo.capitulosReexibidos ?? null,

    situacao: situacaoNome,
    tipoSolicitacao: nameOf(deps.tiposSolicitacao, conexo.tipoSolicitacaoId),
    territorioExibicao: nameOf(deps.paises, conexo.territorioExibicaoId),
    dataBaseAtualizacao: conexo.dataBaseAtualizacao ?? null,

    totalMediaAplicacaoPeriodo: conexo.totalMediaAplicacaoPeriodo ?? null,
    aplicacaoInicio: conexo.aplicacaoInicio ?? null,
    aplicacaoTermino: conexo.aplicacaoTermino ?? null,
    // Fração no banco; exibida como % (× 100) na grade/preview.
    variacao: conexo.variacao != null ? conexo.variacao * 100 : null,
    mediaUltimas12: conexo.mediaUltimas12 ?? null,
    valorRetribuicaoMensal: conexo.valorRetribuicaoMensal ?? null,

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
    bloqueado: conexo.bloqueado === true,

    _raw: conexo,
  };
}
