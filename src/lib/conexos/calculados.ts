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
 * - Operando ausente/inválido conta como 0; colunas monetárias arredondam a 2.
 * - Classificação de função vem do flag "Considerar função" (não de nomes).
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
  obra: string;
  cliente: string;
  instrumentoLicenciamento: string;
  dataReexibicao: string | null;
  // Numéricos (contrato de venda / SA, produto, reexibição, manutenção)
  vendaBruta: number | null;
  taxaConversao: number | null;
  deducoes: number | null;
  percSobreVenda: number | null;
  percSobreReexibicao: number | null;
  percSobreReexibicaoParcial: number | null;
  totalMediaAplicacaoPeriodo: number | null;
  /** "Total Pago - Elenco" = override do conexo, senão valor do produto. */
  totalPagoElenco: number | null;
  mediaUltimas12: number | null;
  valorRetribuicaoMensal: number | null;
  numeroCapitulos: number | null;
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
const n = (v: number | null | undefined): number =>
  typeof v === "number" && Number.isFinite(v) ? v : 0;
/** Percentual digitado como inteiro (15 = 15%) → razão. */
const pct = (v: number | null | undefined): number => n(v) / 100;
/**
 * Casas em que o ruído binário é normalizado ANTES de arredondar ao centavo.
 *
 * Um double não guarda 0,015 × 893.495 como 13.402,425 e sim como
 * 13.402,42499999999927; e 0,15 × 58.104.403,30 vira 8.715.660,4949999991804.
 * Arredondar isso direto derruba um centavo em todo empate de meio centavo. O
 * ruído aparece a partir da ~9ª casa (quanto maior o valor, mais cedo), então
 * limpar em 6 casas resolve com folga e ainda fica 4 ordens de grandeza mais
 * fino que o centavo que se quer decidir.
 *
 * ⚠️ Este número existe IGUAL em columns-sql.ts (`CASAS_NORMALIZACAO`). Mudar
 * num lado sem mudar no outro reabre a divergência que `npm run check:rf007`
 * pega.
 */
export const CASAS_NORMALIZACAO = 6;

/**
 * Arredonda valor monetário a 2 casas, MEIO PARA LONGE DO ZERO — convenção de
 * moeda: 1,005 → 1,01 e −1,005 → −1,01. (O `Math.round` puro erra o segundo
 * caso: ele arredonda para +∞, devolvendo −1,00.)
 *
 * Espelhado por `R2` em columns-sql.ts, que faz o mesmo via DECIMAL.
 * Qualquer mudança aqui exige rodar `npm run check:rf007`.
 */
const r2 = (v: number): number => {
  if (!Number.isFinite(v)) return 0;
  const a = Math.abs(v);
  // Acima disto `String()` sai em notação exponencial e o deslocamento de
  // expoente abaixo não vale; valor monetário assim não existe no domínio.
  if (a >= 1e15) return v;
  // Deslocar o expoente na STRING move a vírgula de forma exata — `a * 100`
  // reintroduziria o erro binário que acabamos de limpar.
  const limpo = Number(a.toFixed(CASAS_NORMALIZACAO));
  const arredondado = Number(`${Math.round(Number(`${limpo}e+2`))}e-2`);
  return v < 0 ? -arredondado || 0 : arredondado;
};
/** Comparação de texto normalizada (caixa/espacos), preservando acentos. */
const eq = (a: string | null | undefined, b: string): boolean =>
  (a ?? "").trim().toUpperCase() === b.trim().toUpperCase();

/** Formata uma data ISO (YYYY-MM-DD) como DD/MM/AAAA (UTC; sem deslocamento). */
function ddmmaaaa(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getUTCFullYear()}`;
}

export function computeCalculados(i: CalculadosInput): Calculados {
  const isElenco = i.considerar === "ELENCO_ARTISTICO";
  const isBaseElenco = i.considerar === "DIRECAO_CRIACAO_BASE_ELENCO";
  const isVenda = eq(i.origemDespesaNome, "Venda");
  const isParcialClausula = eq(i.origemDespesaNome, "Reexibição Parcial - Cláusula");
  const isPago = eq(i.situacaoNome, "Pago");

  // 1. Tipo de Participação (Elenco quando "Considerar função" = Elenco).
  const tipoParticipacao = isElenco ? "Elenco" : "Direção";

  // 2-4. Bases monetárias do repasse.
  const valorBrutoReais = r2(n(i.vendaBruta) * n(i.taxaConversao));
  const valorLiquidoRepasse = r2(valorBrutoReais - n(i.deducoes));
  const percCalculado =
    n(i.totalPagoElenco) === 0 ? 0 : n(i.totalMediaAplicacaoPeriodo) / n(i.totalPagoElenco);

  // 5-6. Venda.
  const valorPagarVendaElenco = isElenco
    ? r2(pct(i.percSobreVenda) * percCalculado * valorLiquidoRepasse)
    : 0;
  const valorPagarVendaDirCriacao = isBaseElenco
    ? r2(pct(i.percSobreVenda) * percCalculado * valorLiquidoRepasse)
    : isElenco
      ? 0
      : r2(pct(i.percSobreVenda) * valorLiquidoRepasse);

  // 7-9. Reexibição (zera quando origem = Venda).
  const valorPagarReexibicao = isVenda
    ? 0
    : r2(pct(i.percSobreReexibicao) * n(i.totalMediaAplicacaoPeriodo));
  const valorPagarReexibicaoMedia = isVenda
    ? 0
    : r2(pct(i.percSobreReexibicao) * n(i.mediaUltimas12));
  const valorPagarReexibicaoParcial = isParcialClausula
    ? r2(pct(i.percSobreReexibicaoParcial) * n(i.valorRetribuicaoMensal))
    : n(i.numeroCapitulos) === 0
      ? 0
      : r2(
          (n(i.totalMediaAplicacaoPeriodo) / n(i.numeroCapitulos)) *
            n(i.capitulosReexibidos) *
            pct(i.percSobreReexibicaoParcial),
        );

  // 10-11. Totais.
  const totalPagarReexibicao = r2(
    valorPagarReexibicaoMedia + valorPagarReexibicaoParcial + valorPagarReexibicao,
  );
  const totalPagarVenda = r2(valorPagarVendaDirCriacao + valorPagarVendaElenco);

  // 12-13. Variação. `variacao` é armazenada como FATOR/FRAÇÃO (ex.: 0,20711189
  // = 20,71%), aplicado direto ao total — mesma convenção do cliente
  // (=[@Variação]*[@[Total...]]). Espelhado em columns-sql.ts (VAR_REEX/VAR_VENDA).
  const valorVariacaoReexibicao = r2(n(i.variacao) * totalPagarReexibicao);
  const valorVariacaoVenda = r2(n(i.variacao) * totalPagarVenda);

  // 14-16. Atualizados / D.C. original.
  const valorAtualizadoReexibicao = r2(totalPagarReexibicao + valorVariacaoReexibicao);
  const valorAtualizadoVenda = r2(totalPagarVenda + valorVariacaoVenda);
  const dcOriginal = r2(totalPagarReexibicao + totalPagarVenda);

  // 17-18. D.C. em aberto / pagos (condicional por Situação).
  const dcEmAberto = isPago ? 0 : r2(totalPagarReexibicao + totalPagarVenda);
  const dcPagos = isPago ? r2(valorAtualizadoReexibicao + valorAtualizadoVenda) : 0;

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
