/**
 * As colunas da planilha do SharePoint que a Conferência usa (1.1.15).
 *
 * Módulo PURO: a tela importa os rótulos daqui, e o servidor importa o
 * reconhecimento dos cabeçalhos. Os nomes aceitos vêm da planilha real do
 * cliente ("Base da dados SharePoint.xlsx", 09/10/2026): cabeçalho na linha 5,
 * totais (SUBTOTAL) na linha 4, dados a partir da 6, coluna A vazia.
 *
 * O SharePoint muda de layout de vez em quando (resposta do Rafael, 15/10).
 * Por isso o reconhecimento é pelo NOME normalizado — sem acento, caixa ou
 * pontuação — e, quando um nome não bate, a tela pergunta qual coluna é e a
 * escolha fica guardada em `conferencias_colunas` para as próximas vezes.
 */
import type { CalculadosInput } from "../calculados";
import type { CalcId } from "./tipos";

export type TipoValor =
  /** Número como está (valor em R$, quantidade, fração da Variação). */
  | "numero"
  /** Percentual que o SharePoint guarda como fração (0,10) e o sistema como 10. */
  | "pct"
  | "texto"
  /** Data, comparada como AAAA-MM-DD. */
  | "data";

/** Os insumos do RF007 que a planilha do SharePoint traz. */
export type InsumoSp = Exclude<keyof CalculadosInput, "considerar">;

export type Campo =
  | "id"
  | "situacaoGerencial"
  /** "Forma de Participação": o sistema tira daí o "Considerar função". */
  | "funcao"
  | InsumoSp
  | CalcId;

export interface ColunaSp {
  campo: Campo;
  /** O nome que a tela mostra ao usuário. */
  rotulo: string;
  /** Cabeçalhos aceitos no SharePoint, em ordem de preferência. */
  aceitos: readonly string[];
  tipo: TipoValor;
  papel: "chave" | "calculada" | "insumo" | "apoio";
}

const C = (
  campo: Campo,
  rotulo: string,
  tipo: TipoValor,
  papel: ColunaSp["papel"],
  ...aceitos: string[]
): ColunaSp => ({ campo, rotulo, tipo, papel, aceitos: aceitos.length ? aceitos : [rotulo] });

export const COLUNAS_SP: readonly ColunaSp[] = [
  C("id", "ID", "texto", "chave", "ID_", "ID"),

  // ── As 19 calculadas (RF007) ──────────────────────────────────────────────
  C("origemUnificada", "Origem Unificada", "texto", "calculada"),
  C("tipoParticipacao", "Tipo de Participação", "texto", "calculada"),
  C("valorBrutoReais", "Valor Bruto - R$", "numero", "calculada"),
  C("valorLiquidoRepasse", "Valor Líquido - Repasse", "numero", "calculada"),
  C("percCalculado", "Perc. Calculado", "numero", "calculada"),
  C("valorPagarVendaElenco", "Valor a Pagar - Venda (Elenco)", "numero", "calculada"),
  C("valorPagarVendaDirCriacao", "Valor a Pagar - Venda (Dir / Criação)", "numero", "calculada"),
  C("valorPagarReexibicao", "Valor a Pagar - Reexibição", "numero", "calculada"),
  C("valorPagarReexibicaoMedia", "Valor a Pagar - Reexibição (Média)", "numero", "calculada"),
  C("valorPagarReexibicaoParcial", "Valor a Pagar - Reexibição (Parcial)", "numero", "calculada"),
  C("totalPagarReexibicao", "Total a Pagar - Reexibição", "numero", "calculada"),
  C("totalPagarVenda", "Total a Pagar - Venda", "numero", "calculada"),
  C("valorVariacaoReexibicao", "Valor da Variação - Reexibição", "numero", "calculada"),
  C("valorVariacaoVenda", "Valor da Variação - Venda", "numero", "calculada"),
  C("valorAtualizadoReexibicao", "Valor Atualizado - Reexibição", "numero", "calculada"),
  C("valorAtualizadoVenda", "Valor Atualizado - Venda", "numero", "calculada"),
  C("dcOriginal", "D.C. Original", "numero", "calculada"),
  C("dcEmAberto", "D.C. em Aberto", "numero", "calculada"),
  C("dcPagos", "D.C. Pagos", "numero", "calculada"),

  // ── Insumos: o que a conferência troca para achar o motivo ───────────────
  C("origemDespesaNome", "Origem da Despesa", "texto", "insumo"),
  C("situacaoNome", "Situação", "texto", "insumo"),
  C("obra", "Obra", "texto", "insumo", "Produto", "Obra"),
  C("cliente", "Cliente", "texto", "insumo"),
  C("instrumentoLicenciamento", "Instrumento de Licenciamento", "texto", "insumo"),
  C("dataReexibicao", "Data de Reexibição", "data", "insumo"),
  C("vendaBruta", "Venda Bruta", "numero", "insumo"),
  C("taxaConversao", "Taxa de Conversão", "numero", "insumo"),
  C("deducoes", "Deduções", "numero", "insumo"),
  C("percSobreVenda", "% sobre Venda", "pct", "insumo"),
  C("percSobreReexibicao", "% sobre Reexibição", "pct", "insumo"),
  C("percSobreReexibicaoParcial", "% sobre Reexibição (Parcial)", "pct", "insumo"),
  C(
    "totalMediaAplicacaoPeriodo",
    "Total/Média",
    "numero",
    "insumo",
    "Total/Média - Aplicação/Período contratual",
    "Total/Média",
  ),
  C("totalPagoElenco", "Total Pago - Elenco", "numero", "insumo"),
  C(
    "mediaUltimas12",
    "Média das últimas 12 retribuições",
    "numero",
    "insumo",
    "Média Ultimas 12 Retribuições - Aplicação",
    "Média Últimas 12 Retribuições",
  ),
  C("valorRetribuicaoMensal", "Valor Retribuição Mensal", "numero", "insumo"),
  C(
    "numeroCapitulos",
    "Nº de capítulos",
    "numero",
    "insumo",
    "Número de Capitulos",
    "Nº de Capítulos",
  ),
  C("capitulosReexibidos", "Capítulos reexibidos", "numero", "insumo", "Capitulos Reexibidos"),
  C("variacao", "Variação", "numero", "insumo"),
  C("funcao", "Forma de Participação", "texto", "insumo"),

  // ── Apoio: não entra na conta, mas explica motivos do SharePoint ─────────
  C("situacaoGerencial", "Situação rel. gerencial", "texto", "apoio", "Situação rel Gerencial"),
];

export const COLUNA_DO_CAMPO = new Map(COLUNAS_SP.map((c) => [c.campo, c]));

/** Nome de cabeçalho sem acento, caixa, pontuação e espaços repetidos. */
export function normalizarCabecalho(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9%]+/g, " ")
    .trim();
}

export interface Reconhecimento {
  /** campo → índice da coluna na planilha (0 = A). */
  indices: Partial<Record<Campo, number>>;
  /** Campos que a planilha não trouxe com nenhum dos nomes aceitos. */
  faltando: Campo[];
}

/**
 * Reconhece as colunas de um cabeçalho.
 *
 * `escolhidas` são as escolhas guardadas (campo → cabeçalho exato que o usuário
 * apontou numa conferência anterior); valem antes dos nomes aceitos. Cada
 * coluna da planilha serve a um campo só: "ID" aparece duas vezes no
 * SharePoint (B e CK), e a primeira que casa fica.
 */
export function reconhecerColunas(
  cabecalho: readonly (string | null | undefined)[],
  escolhidas: Partial<Record<Campo, string>> = {},
): Reconhecimento {
  const norm = cabecalho.map((h) => (h ? normalizarCabecalho(h) : ""));
  const usadas = new Set<number>();
  const indices: Partial<Record<Campo, number>> = {};
  const faltando: Campo[] = [];
  for (const col of COLUNAS_SP) {
    const nomes = [escolhidas[col.campo], ...col.aceitos].filter((x): x is string => !!x);
    let achou = -1;
    for (const nome of nomes) {
      const alvo = normalizarCabecalho(nome);
      achou = norm.findIndex((h, i) => h === alvo && !usadas.has(i));
      if (achou >= 0) break;
    }
    if (achou >= 0) {
      indices[col.campo] = achou;
      usadas.add(achou);
    } else faltando.push(col.campo);
  }
  return { indices, faltando };
}

/** Quantos campos um cabeçalho reconhece — é assim que se acha a linha dele. */
export function pontuarCabecalho(linha: readonly (string | null | undefined)[]): number {
  const { indices } = reconhecerColunas(linha);
  return Object.keys(indices).length;
}

/** Sem estes não há conferência: a chave e a Origem (que define o recorte). */
export const CAMPOS_OBRIGATORIOS: readonly Campo[] = ["id", "origemDespesaNome"];
