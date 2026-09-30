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
  /** Valor EFETIVO: exceção do conexo quando existe, senão o do produto. */
  totalPagoElenco: number | null;
  /** Valor do produto, sempre — o "herdado" exibido na dica da célula. */
  totalPagoElencoProduto: number | null;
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
  contratoVendaVendaBruta: number | null;
  contratoVendaTaxaConversao: number | null;
  contratoVendaDeducoes: number | null;
  contratoVendaValorBruto: number | null;
  contratoVendaValorLiquido: number | null;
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
  (id && list.find((l) => l.id === id)?.nome) || "";

/**
 * Resolve o valor da coluna "Origem" a partir do cadastro "Origem da despesa".
 * 1. Usa o vínculo explícito (origemDespesaId) quando existir;
 * 2. senão, deriva da origem técnica do conexo, buscando o item de cadastro
 *    correspondente (Venda / Reexibição);
 * 3. por fim, cai no rótulo padrão para nunca exibir vazio.
 */
function resolveOrigemDespesa(c: Conexo, list: LookupItem[], fallbackLabel: string): string {
  const byId = nameOf(list, c.origemDespesaId);
  if (byId) return byId;

  const termo = c.origem === "VENDA" ? "venda" : "reexib";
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
  const partePessoa = (ctr: Contrato | undefined, papel: ParteContratoPapel) => {
    const parte = ctr?.partes.find((p) => p.papel === papel);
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

  const produtoTitulo = produto?.titulo ?? "—";

  const ehVenda = c.origem === "VENDA";
  const origemLabel = ehVenda ? "Venda" : "Reexibição";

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
    // Mesma precedência do cálculo (ver `totalPagoElenco` passado a
    // computeCalculados acima) e do COALESCE em columns-sql.ts. Antes esta
    // linha lia só o produto, e a célula divergia da fórmula que a usava.
    totalPagoElenco: c.totalPagoAplicacaoElenco ?? produto?.totalPagoElenco ?? null,
    totalPagoElencoProduto: produto?.totalPagoElenco ?? null,
    dataInicioGravacao: c.dataInicioGravacao ?? produto?.dataInicioGravacao ?? null,
    dataFimGravacao: produto?.dataFimGravacao ?? null,
    dataInicioExibicao: produto?.dataInicioExibicao ?? null,
    dataFimExibicao: produto?.dataFimExibicao ?? null,

    numeroContrato: contrato?.numeroContrato ?? "",
    numeroContratoSUse: contrato?.numeroContratoSUse ?? "",
    contratante: parteUnificada("CONTRATANTE"),
    contratada: parteUnificada("CONTRATADA"),
    ...(() => {
      const p = parteUnificadaPessoa("CONTRATADA");
      return {
        contratadaTipoCadastro: p ? TIPO_CADASTRO_BADGE[p.tipoCadastro] : "",
        contratadaCnpj: p?.cnpj ?? "",
        contratadaCpf: p?.cpf ?? "",
        contratadaNumeroIdentificacao: p?.numeroIdentificacao ?? "",
        contratadaCodigoSap: p?.codigoSap ?? "",
        contratadaEmail: p?.email ?? "",
        contratadaDataNascimento: p?.dataNascimento ?? "",
        contratadaFalecido: p?.participanteFalecido ?? "",
        contratadaTelefoneCelular: (p?.telefonesCelular ?? []).join(", "),
        contratadaTelefoneFixo: (p?.telefonesFixo ?? []).join(", "),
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

    contratoVendaInstrumento: contratoVenda?.instrumentoLicenciamento ?? "",
    contratoVendaNumeroSUse: contratoVenda?.numeroContratoSUseLicenciamento ?? "",
    contratoVendaTipo: tipoLabel(contratoVenda),
    contratoVendaInicioVigencia: contratoVenda?.inicioVigencia || null,
    contratoVendaTerminoVigencia: contratoVenda?.terminoVigencia || null,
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

    // Moeda e Data de assinatura são do CONTRATO. Moeda: precedência do de
    // Venda, caindo no de SA — mesma regra de contratante/contratada. Data de
    // assinatura: o contrário, SA primeiro (1.1.6). Espelham os COALESCE de
    // columns-sql.ts.
    moeda: nameOf(deps.moedas, contratoVenda?.moedaId ?? contrato?.moedaId),
    dataAssinatura: contrato?.dataAssinatura || contratoVenda?.dataAssinatura || null,

    // Unificados: o lado é escolhido pela origem, nunca pelo que está
    // preenchido — um conexo de venda com reexibição pendurada por engano
    // continua lendo o licenciamento, que é o seu lado.
    orcamento: nameOf(
      deps.orcamentos,
      ehVenda ? licenciamento?.orcamentoId : reexibicao?.orcamentoId,
    ),
    ordem: (ehVenda ? licenciamento?.ordem : reexibicao?.ordem) ?? "",
    dataBase: (ehVenda ? licenciamento?.dataBase : reexibicao?.dataBase) ?? null,
    observacoes: (ehVenda ? licenciamento?.observacoes : reexibicao?.observacoes) ?? "",

    dataReexibicao: reexibicao?.data ?? null,
    capitulosReexibidos: reexibicao?.capitulosReexibidos ?? null,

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
