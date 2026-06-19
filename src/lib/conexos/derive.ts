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

export function buildRows(conexos: Conexo[], deps: DeriveDeps): ConexoRow[] {
  return conexos.map((c) => buildRow(c, deps));
}

export function buildRow(c: Conexo, deps: DeriveDeps): ConexoRow {
  const produto      = deps.produtos.find((p) => p.id === c.produtoId);
  const contrato     = deps.contratos.find((x) => x.id === c.contratoId);
  const pessoa       = deps.pessoas.find((p) => p.id === c.pessoaId);
  const funcao       = deps.funcoes.find((f) => f.id === c.funcaoId);
  const tipoObra     = deps.tiposObra.find((t) => t.id === produto?.tipoObraId);

  const reexibicao: ReexibicaoItem | undefined =
    c.reexibicaoId && produto
      ? produto.reexibicoes.find((r) => r.id === c.reexibicaoId)
      : undefined;

  const licenciamento: LicenciamentoItem | undefined =
    c.licenciamentoId && produto
      ? produto.licenciamentos.find((l) => l.id === c.licenciamentoId)
      : undefined;

  const contratoVenda: Contrato | undefined = licenciamento?.contratoId
    ? deps.contratos.find((x) => x.id === licenciamento.contratoId)
    : undefined;

  const clienteParte = (contratoVenda ?? contrato)?.partes.find((p) => p.papel === "CONTRATANTE");
  const cliente = clienteParte
    ? deps.pessoas.find((p) => p.id === clienteParte.pessoaId)?.nome ?? ""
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
