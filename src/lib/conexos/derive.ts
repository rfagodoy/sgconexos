import type { Conexo, OrigemConexo } from "./types";
import type { Produto, ReexibicaoItem, LicenciamentoItem } from "@/lib/produtos/types";
import type { Contrato } from "@/lib/contratos/types";
import type { Pessoa } from "@/lib/pessoas/types";
import type { LookupItem } from "@/lib/lookups/types";

export interface DeriveDeps {
  produtos:         Produto[];
  contratos:        Contrato[];
  pessoas:          Pessoa[];
  funcoes:          LookupItem[];
  tiposObra:        LookupItem[];
  moedas:           LookupItem[];
  paises:           LookupItem[];
  orcamentos:       LookupItem[];
  indices:          LookupItem[];
  origemDespesa:    LookupItem[];
  tiposSolicitacao: LookupItem[];
  situacoes:        LookupItem[];
}

/** Linha achatada usada pela tabela de conexos. */
export interface ConexoRow {
  id:            string;
  origem:        OrigemConexo;
  origemLabel:   string;
  origemUnificada: string;
  /** Valor da coluna "Origem" — vem do cadastro "Origem da despesa". */
  origemDespesa: string;

  // ── PRODUTO ───────────────────────────────────────────────────────────────
  produto:            string;
  tipoObra:           string;
  numeroCapitulos:    number | null;
  totalPagoElenco:    number | null;
  dataInicioGravacao: string | null;
  dataFimGravacao:    string | null;
  dataInicioExibicao: string | null;
  dataFimExibicao:    string | null;

  // ── CONTRATO SA ───────────────────────────────────────────────────────────
  numeroContrato:     string;
  numeroContratoSUse: string;

  // ── PESSOA / ELENCO ───────────────────────────────────────────────────────
  participante: string;
  funcao:       string;
  papel:        string;

  // ── CONTRATO VENDA ────────────────────────────────────────────────────────
  contratoVendaInstrumento: string;
  contratoVendaNumeroSUse:  string;

  // ── LICENCIAMENTO ─────────────────────────────────────────────────────────
  licenciamentoOrcamento:   string;
  licenciamentoOrdem:       string;
  licenciamentoDataBase:    string | null;
  licenciamentoObservacoes: string;

  // ── REEXIBIÇÃO ────────────────────────────────────────────────────────────
  dataReexibicao:       string | null;
  capitulosReexibidos:  number | null;
  reexibicaoDataBase:   string | null;
  reexibicaoOrcamento:  string;
  reexibicaoOrdem:      string;
  reexibicaoObservacoes: string;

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
function resolveOrigemDespesa(
  c: Conexo,
  list: LookupItem[],
  fallbackLabel: string,
): string {
  const byId = nameOf(list, c.origemDespesaId);
  if (byId) return byId;

  const termo =
    c.origem === "VENDA" ? "venda"
    : c.origem === "REEXIBICAO" ? "reexib"
    : "importa";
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

export function buildRow(c: Conexo, deps: DeriveDeps, idx: DeriveIndex = makeIndex(deps)): ConexoRow {
  const produto      = idx.produtos.get(c.produtoId);
  const contrato     = c.contratoId ? idx.contratos.get(c.contratoId) : undefined;
  const pessoa       = c.pessoaId ? idx.pessoas.get(c.pessoaId) : undefined;
  const funcao       = c.funcaoId ? idx.funcoes.get(c.funcaoId) : undefined;
  const tipoObra     = produto?.tipoObraId ? idx.tiposObra.get(produto.tipoObraId) : undefined;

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
  const cliente = clienteParte
    ? idx.pessoas.get(clienteParte.pessoaId)?.nome ?? ""
    : "";

  const produtoTitulo = produto?.titulo ?? "—";
  const numContrato   = contrato?.numeroContrato?.trim() || "s/n";
  const fmtBR = (s?: string | null) => {
    if (!s) return "—";
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? s : d.toLocaleDateString("pt-BR");
  };

  const origemLabel =
    c.origem === "VENDA" ? "Venda"
    : c.origem === "REEXIBICAO" ? "Reexibição"
    : "Importação";

  let origemUnificada = "";
  if (c.origem === "REEXIBICAO") {
    origemUnificada = `Reexibição de ${produtoTitulo} em ${fmtBR(reexibicao?.data)}`;
  } else if (c.origem === "VENDA") {
    origemUnificada = `Venda de ${produtoTitulo} para ${cliente || "—"}, Ctr. ${numContrato}`;
  } else {
    origemUnificada = `Importação de ${produtoTitulo}`;
  }

  const situacaoNome = nameOf(deps.situacoes, c.situacaoPagamentoId);

  return {
    id:             c.id,
    origem:         c.origem,
    origemLabel,
    origemUnificada,
    origemDespesa:  resolveOrigemDespesa(c, deps.origemDespesa, origemLabel),

    produto:            produto?.titulo ?? "",
    tipoObra:           tipoObra?.nome ?? "",
    numeroCapitulos:    produto?.numeroCapitulos ?? null,
    totalPagoElenco:    produto?.totalPagoElenco ?? null,
    dataInicioGravacao: c.dataInicioGravacao ?? produto?.dataInicioGravacao ?? null,
    dataFimGravacao:    produto?.dataFimGravacao ?? null,
    dataInicioExibicao: produto?.dataInicioExibicao ?? null,
    dataFimExibicao:    produto?.dataFimExibicao ?? null,

    numeroContrato:     contrato?.numeroContrato ?? "",
    numeroContratoSUse: contrato?.numeroContratoSUse ?? "",

    participante: pessoa?.nome ?? "",
    funcao:       funcao?.nome ?? "",
    papel:        c.papel ?? "",

    contratoVendaInstrumento: contratoVenda?.instrumentoLicenciamento ?? "",
    contratoVendaNumeroSUse:  contratoVenda?.numeroContratoSUseLicenciamento ?? "",

    licenciamentoOrcamento:   nameOf(deps.orcamentos, licenciamento?.orcamentoId),
    licenciamentoOrdem:       licenciamento?.ordem ?? "",
    licenciamentoDataBase:    licenciamento?.dataBase ?? null,
    licenciamentoObservacoes: licenciamento?.observacoes ?? "",

    dataReexibicao:        reexibicao?.data ?? null,
    capitulosReexibidos:   reexibicao?.capitulosReexibidos ?? null,
    reexibicaoDataBase:    reexibicao?.dataBase ?? null,
    reexibicaoOrcamento:   nameOf(deps.orcamentos, reexibicao?.orcamentoId),
    reexibicaoOrdem:       reexibicao?.ordem ?? "",
    reexibicaoObservacoes: reexibicao?.observacoes ?? "",

    bloqueado:
      c.bloqueado === true ||
      situacaoNome.toLowerCase().includes("pago"),

    _raw: c,
  };
}
