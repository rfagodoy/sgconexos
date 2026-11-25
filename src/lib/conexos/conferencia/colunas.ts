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

const coluna = (
  campo: Campo,
  rotulo: string,
  tipo: TipoValor,
  papel: ColunaSp["papel"],
  ...aceitos: string[]
): ColunaSp => ({ campo, rotulo, tipo, papel, aceitos: aceitos.length ? aceitos : [rotulo] });

export const COLUNAS_SP: readonly ColunaSp[] = [
  coluna("id", "ID", "texto", "chave", "ID_", "ID"),

  // ── As 19 calculadas (RF007) ──────────────────────────────────────────────
  coluna("origemUnificada", "Origem Unificada", "texto", "calculada"),
  coluna("tipoParticipacao", "Tipo de Participação", "texto", "calculada"),
  coluna("valorBrutoReais", "Valor Bruto - R$", "numero", "calculada"),
  coluna("valorLiquidoRepasse", "Valor Líquido - Repasse", "numero", "calculada"),
  coluna("percCalculado", "Perc. Calculado", "numero", "calculada"),
  coluna("valorPagarVendaElenco", "Valor a Pagar - Venda (Elenco)", "numero", "calculada"),
  coluna(
    "valorPagarVendaDirCriacao",
    "Valor a Pagar - Venda (Dir / Criação)",
    "numero",
    "calculada",
  ),
  coluna("valorPagarReexibicao", "Valor a Pagar - Reexibição", "numero", "calculada"),
  coluna("valorPagarReexibicaoMedia", "Valor a Pagar - Reexibição (Média)", "numero", "calculada"),
  coluna(
    "valorPagarReexibicaoParcial",
    "Valor a Pagar - Reexibição (Parcial)",
    "numero",
    "calculada",
  ),
  coluna("totalPagarReexibicao", "Total a Pagar - Reexibição", "numero", "calculada"),
  coluna("totalPagarVenda", "Total a Pagar - Venda", "numero", "calculada"),
  coluna("valorVariacaoReexibicao", "Valor da Variação - Reexibição", "numero", "calculada"),
  coluna("valorVariacaoVenda", "Valor da Variação - Venda", "numero", "calculada"),
  coluna("valorAtualizadoReexibicao", "Valor Atualizado - Reexibição", "numero", "calculada"),
  coluna("valorAtualizadoVenda", "Valor Atualizado - Venda", "numero", "calculada"),
  coluna("dcOriginal", "D.C. Original", "numero", "calculada"),
  coluna("dcEmAberto", "D.C. em Aberto", "numero", "calculada"),
  coluna("dcPagos", "D.C. Pagos", "numero", "calculada"),

  // ── Insumos: o que a conferência troca para achar o motivo ───────────────
  coluna("origemDespesaNome", "Origem da Despesa", "texto", "insumo"),
  coluna("situacaoNome", "Situação", "texto", "insumo"),
  coluna("obra", "Obra", "texto", "insumo", "Produto", "Obra"),
  coluna("cliente", "Cliente", "texto", "insumo"),
  coluna("instrumentoLicenciamento", "Instrumento de Licenciamento", "texto", "insumo"),
  coluna("dataReexibicao", "Data de Reexibição", "data", "insumo"),
  coluna("vendaBruta", "Venda Bruta", "numero", "insumo"),
  coluna("taxaConversao", "Taxa de Conversão", "numero", "insumo"),
  coluna("deducoes", "Deduções", "numero", "insumo"),
  coluna("percSobreVenda", "% sobre Venda", "pct", "insumo"),
  coluna("percSobreReexibicao", "% sobre Reexibição", "pct", "insumo"),
  coluna("percSobreReexibicaoParcial", "% sobre Reexibição (Parcial)", "pct", "insumo"),
  coluna(
    "totalMediaAplicacaoPeriodo",
    "Total/Média",
    "numero",
    "insumo",
    "Total/Média - Aplicação/Período contratual",
    "Total/Média",
  ),
  coluna("totalPagoElenco", "Total Pago - Elenco", "numero", "insumo"),
  coluna(
    "mediaUltimas12",
    "Média das últimas 12 retribuições",
    "numero",
    "insumo",
    "Média Ultimas 12 Retribuições - Aplicação",
    "Média Últimas 12 Retribuições",
  ),
  coluna("valorRetribuicaoMensal", "Valor Retribuição Mensal", "numero", "insumo"),
  coluna(
    "numeroCapitulos",
    "Nº de capítulos",
    "numero",
    "insumo",
    "Número de Capitulos",
    "Nº de Capítulos",
  ),
  coluna("capitulosReexibidos", "Capítulos reexibidos", "numero", "insumo", "Capitulos Reexibidos"),
  coluna("variacao", "Variação", "numero", "insumo"),
  coluna("funcao", "Forma de Participação", "texto", "insumo"),

  // ── Apoio: não entra na conta, mas explica motivos do SharePoint ─────────
  coluna(
    "situacaoGerencial",
    "Situação rel. gerencial",
    "texto",
    "apoio",
    "Situação rel Gerencial",
  ),
];

export const COLUNA_DO_CAMPO = new Map(COLUNAS_SP.map((coluna) => [coluna.campo, coluna]));

/** Nome de cabeçalho sem acento, caixa, pontuação e espaços repetidos. */
export function normalizarCabecalho(nome: string): string {
  return nome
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
  const norm = cabecalho.map((titulo) => (titulo ? normalizarCabecalho(titulo) : ""));
  const usadas = new Set<number>();
  const indices: Partial<Record<Campo, number>> = {};
  const faltando: Campo[] = [];
  for (const col of COLUNAS_SP) {
    const nomes = [escolhidas[col.campo], ...col.aceitos].filter((nome): nome is string => !!nome);
    let achou = -1;
    for (const nome of nomes) {
      const alvo = normalizarCabecalho(nome);
      achou = norm.findIndex((titulo, i) => titulo === alvo && !usadas.has(i));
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
