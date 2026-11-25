/**
 * RF007 — Colunas calculadas da tela de Conexos.
 *
 * Função PURA que recebe os insumos (já resolvidos das entidades) e devolve os
 * 19 campos calculados, em ordem topológica de dependência. Espelhada 1:1 pelas
 * expressões T-SQL em `columns-sql.ts` (a grade é server-side) — qualquer
 * mudança aqui deve ser refletida lá, e a paridade é checada por teste.
 *
 * Semântica travada (decisões do RF007):
 * - Percentuais são digitados como `15` para 15% → divididos por 100 ao aplicar.
 * - Operando ausente/inválido conta como 0.
 * - NENHUMA etapa é arredondada: cada coluna guarda o valor cheio, como a
 *   planilha do cliente (decisão de 06/10/2026). Quem mostra arredonda — a grade
 *   exibe 2 casas, a barra de valor mostra todas. Arredondar cada etapa
 *   acumulava centavos: 70 conexos de uma venda somavam R$ 0,03 a menos que a
 *   planilha de conferência do cliente.
 * - Classificação de função vem do flag "Considerar função" (não de nomes),
 *   com UMA exceção da planilha do cliente: Diretor/Diretora de "Os Dez
 *   Mandamentos - Filme" entra com o Perc. Calculado (ver `DIRETOR_BASE_ELENCO`).
 * - Comparações de Origem da Despesa / Situação usam os NOMES de cadastro,
 *   normalizados (caixa/limpeza de espaços).
 */
export type ConsiderarFuncao =
  | "ELENCO_ARTISTICO"
  | "DIRECAO_CRIACAO"
  | "DIRECAO_CRIACAO_BASE_ELENCO";

export interface CalculadosInput {
  // Texto / classificação
  origemDespesaNome: string;
  situacaoNome: string;
  considerar?: string;
  /** Nome da função no cadastro ("Forma de Participação" na planilha). */
  funcao: string;
  obra: string;
  cliente: string;
  instrumentoLicenciamento: string;
  dataReexibicao: string | null;
  // Numéricos (contrato de venda / SA, produto, manutenção do conexo)
  vendaBruta: number | null;
  /** Do conexo desde a 1.3.0 (era do contrato de venda). */
  taxaConversao: number | null;
  /** Do conexo desde a 1.3.0 (era do contrato de venda). */
  deducoes: number | null;
  percSobreVenda: number | null;
  percSobreReexibicao: number | null;
  percSobreReexibicaoParcial: number | null;
  totalMediaAplicacaoPeriodo: number | null;
  /** "Total Pago - Elenco": do conexo desde a 1.3.0 (era do produto). */
  totalPagoElenco: number | null;
  mediaUltimas12: number | null;
  valorRetribuicaoMensal: number | null;
  numeroCapitulos: number | null;
  /** Do conexo desde a 1.3.0 (era da reexibição). */
  capitulosReexibidos: number | null;
  variacao: number | null;
}

export interface Calculados {
  origemUnificada: string;
  tipoParticipacao: string;
  valorBrutoReais: number; // "Valor Bruto - R$"
  valorLiquidoRepasse: number; // "Valor Líquido - Repasse"
  percCalculado: number; // razão (não monetária)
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
  dcOriginal: number; // "D.C. ORIGINAL"
  dcEmAberto: number; // "D.C. EM ABERTO"
  dcPagos: number; // "D.C. PAGOS"
}

/** Operando numérico: ausente/inválido → 0. */
const num = (valor: number | null | undefined): number =>
  typeof valor === "number" && Number.isFinite(valor) ? valor : 0;
/** Percentual digitado como inteiro (15 = 15%) → razão. */
const pct = (valor: number | null | undefined): number => num(valor) / 100;
/** Comparação de texto normalizada (caixa/espacos), preservando acentos. */
const eq = (texto: string | null | undefined, esperado: string): boolean =>
  (texto ?? "").trim().toUpperCase() === esperado.trim().toUpperCase();

/**
 * Exceção da planilha do cliente (1.4.7): Diretor/Diretora desta obra recebem a
 * venda com o Perc. Calculado, como "Base elenco", embora a função seja de
 * direção comum. Vale só para estas funções e esta obra, pelo NOME — é assim
 * que a fórmula do SharePoint testa. Espelhado em columns-sql.ts (`is_dir_obra`).
 */
export const DIRETOR_BASE_ELENCO = {
  funcoes: ["Diretor", "Diretora"],
  obra: "Os Dez Mandamentos - Filme",
} as const;

/** Formata uma data ISO (YYYY-MM-DD) como DD/MM/AAAA (UTC; sem deslocamento). */
function ddmmaaaa(iso: string | null): string {
  if (!iso) return "";
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return "";
  const dd = String(data.getUTCDate()).padStart(2, "0");
  const mm = String(data.getUTCMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${data.getUTCFullYear()}`;
}

export function computeCalculados(i: CalculadosInput): Calculados {
  const isElenco = i.considerar === "ELENCO_ARTISTICO";
  const isDiretorDaObra =
    eq(i.obra, DIRETOR_BASE_ELENCO.obra) &&
    DIRETOR_BASE_ELENCO.funcoes.some((funcao) => eq(i.funcao, funcao));
  const isBaseElenco = i.considerar === "DIRECAO_CRIACAO_BASE_ELENCO" || isDiretorDaObra;
  const isVenda = eq(i.origemDespesaNome, "Venda");
  const isParcialClausula = eq(i.origemDespesaNome, "Reexibição Parcial - Cláusula");
  const isPago = eq(i.situacaoNome, "Pago");

  // 1. Tipo de Participação (Elenco quando "Considerar função" = Elenco).
  const tipoParticipacao = isElenco ? "Elenco" : "Direção";

  // 2-4. Bases monetárias do repasse.
  const valorBrutoReais = num(i.vendaBruta) * num(i.taxaConversao);
  const valorLiquidoRepasse = valorBrutoReais - num(i.deducoes);
  const percCalculado =
    num(i.totalPagoElenco) === 0 ? 0 : num(i.totalMediaAplicacaoPeriodo) / num(i.totalPagoElenco);

  // 5-6. Venda.
  const valorPagarVendaElenco = isElenco
    ? pct(i.percSobreVenda) * percCalculado * valorLiquidoRepasse
    : 0;
  const valorPagarVendaDirCriacao = isBaseElenco
    ? pct(i.percSobreVenda) * percCalculado * valorLiquidoRepasse
    : isElenco
      ? 0
      : pct(i.percSobreVenda) * valorLiquidoRepasse;

  // 7-9. Reexibição (zera quando origem = Venda).
  const valorPagarReexibicao = isVenda
    ? 0
    : pct(i.percSobreReexibicao) * num(i.totalMediaAplicacaoPeriodo);
  const valorPagarReexibicaoMedia = isVenda
    ? 0
    : pct(i.percSobreReexibicao) * num(i.mediaUltimas12);
  const valorPagarReexibicaoParcial = isParcialClausula
    ? pct(i.percSobreReexibicaoParcial) * num(i.valorRetribuicaoMensal)
    : num(i.numeroCapitulos) === 0
      ? 0
      : (num(i.totalMediaAplicacaoPeriodo) / num(i.numeroCapitulos)) *
        num(i.capitulosReexibidos) *
        pct(i.percSobreReexibicaoParcial);

  // 10-11. Totais.
  const totalPagarReexibicao =
    valorPagarReexibicaoMedia + valorPagarReexibicaoParcial + valorPagarReexibicao;
  const totalPagarVenda = valorPagarVendaDirCriacao + valorPagarVendaElenco;

  // 12-13. Variação. `variacao` é armazenada como FATOR/FRAÇÃO (ex.: 0,20711189
  // = 20,71%), aplicado direto ao total — mesma convenção do cliente
  // (=[@Variação]*[@[Total...]]). Espelhado em columns-sql.ts (VAR_REEX/VAR_VENDA).
  const valorVariacaoReexibicao = num(i.variacao) * totalPagarReexibicao;
  const valorVariacaoVenda = num(i.variacao) * totalPagarVenda;

  // 14-16. Atualizados / D.C. original.
  const valorAtualizadoReexibicao = totalPagarReexibicao + valorVariacaoReexibicao;
  const valorAtualizadoVenda = totalPagarVenda + valorVariacaoVenda;
  const dcOriginal = totalPagarReexibicao + totalPagarVenda;

  // 17-18. D.C. em aberto / pagos (condicional por Situação).
  const dcEmAberto = isPago ? 0 : totalPagarReexibicao + totalPagarVenda;
  const dcPagos = isPago ? valorAtualizadoReexibicao + valorAtualizadoVenda : 0;

  // 19. Origem Unificada.
  const obra = i.obra || "—";
  const origemUnificada = isVenda
    ? `${i.origemDespesaNome} de ${obra} para ${i.cliente || "—"}, Ctr. ${i.instrumentoLicenciamento || "s/n"}`
    : `${i.origemDespesaNome} de ${obra} em ${ddmmaaaa(i.dataReexibicao)}`;

  return {
    origemUnificada,
    tipoParticipacao,
    valorBrutoReais,
    valorLiquidoRepasse,
    percCalculado,
    valorPagarVendaElenco,
    valorPagarVendaDirCriacao,
    valorPagarReexibicao,
    valorPagarReexibicaoMedia,
    valorPagarReexibicaoParcial,
    totalPagarReexibicao,
    totalPagarVenda,
    valorVariacaoReexibicao,
    valorVariacaoVenda,
    valorAtualizadoReexibicao,
    valorAtualizadoVenda,
    dcOriginal,
    dcEmAberto,
    dcPagos,
  };
}
