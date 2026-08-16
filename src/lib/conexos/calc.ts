/**
 * Cálculos automáticos dos registros de conexos.
 *
 * Cada função retorna { value, memoria } — `memoria` é a memória de cálculo
 * (string passo-a-passo), útil para auditoria e exibição na interface.
 *
 * Todas as funções tratam:
 * - dados ausentes (retorna null + memória explicando o motivo)
 * - divisão por zero (retorna null + memória)
 *
 * ⚠️ NADA AQUI ESTÁ EM USO (verificado em 2026-08-06). De todo o arquivo, só o
 * TIPO `BaseCalculoTipo` é importado, por actions.ts e types.ts; nenhuma das
 * funções `calc*` é chamada em lugar nenhum. O cálculo que a tela usa hoje é o
 * do RF007, em `calculados.ts`, espelhado em T-SQL por `columns-sql.ts`.
 *
 * Mantido por ora porque carrega a memória de cálculo passo-a-passo, que não
 * existe no caminho novo. Se não for aproveitada, o certo é apagar o arquivo e
 * mover `BaseCalculoTipo`/`BASE_CALCULO_LABEL` para `types.ts`.
 */
import { arredondar2 } from "@/lib/arredondar";

export type BaseCalculoTipo =
  | "PERC_TOTAL_RETRIBUICOES"
  | "PERC_MEDIA_12"
  | "PERC_RETRIBUICAO_MENSAL";

export const BASE_CALCULO_LABEL: Record<BaseCalculoTipo, string> = {
  PERC_TOTAL_RETRIBUICOES: "% sobre o total das retribuições recebidas pela aplicação",
  PERC_MEDIA_12: "% sobre a média das últimas 12 retribuições mensais recebidas pela aplicação",
  PERC_RETRIBUICAO_MENSAL: "% sobre uma retribuição mensal",
};

export type CategoriaFuncao = "ELENCO" | "DIRECAO_CRIACAO" | "OUTRA";

export function classificarFuncao(nomeFuncao?: string): CategoriaFuncao {
  if (!nomeFuncao) return "OUTRA";
  const s = nomeFuncao.toLowerCase();
  if (s.includes("elenco")) return "ELENCO";
  if (s.includes("dire") || s.includes("cria")) return "DIRECAO_CRIACAO";
  return "OUTRA";
}

export interface CalcResult {
  value: number | null;
  memoria: string;
}

const ok = (n: number) => Number.isFinite(n);
/** Arredondamento do sistema — ver `@/lib/arredondar`. */
const round2 = arredondar2;

const fmt = (n: number | undefined | null) =>
  n == null || !Number.isFinite(n)
    ? "—"
    : n.toLocaleString("pt-BR", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });

// ============ 1. % calculado ============
export interface PercCalculadoInput {
  totalPagoAplicacao?: number | null;
  totalPagoAplicacaoElenco?: number | null;
}

export function calcPercCalculado(i: PercCalculadoInput): CalcResult {
  const a = i.totalPagoAplicacao;
  const b = i.totalPagoAplicacaoElenco;
  if (!ok(a as number) || !ok(b as number)) {
    return {
      value: null,
      memoria: "Sem dados: Total pago aplicação e/ou Total pago elenco ausentes.",
    };
  }
  if ((b as number) === 0) {
    return {
      value: null,
      memoria: "Divisão por zero: Total pago elenco = 0.",
    };
  }
  const v = (a as number) / (b as number);
  return {
    value: round2(v * 100) / 100, // mantém como razão (ex: 0,15)
    memoria: `${fmt(a)} / ${fmt(b)} = ${fmt(v)}`,
  };
}

// ============ 2-4. Venda ============
export interface VendaInput {
  categoria: CategoriaFuncao;
  percCalculado?: number | null; // razão (0..1) ou já em pp? Usamos razão
  percSobreVenda?: number | null; // em %
  valorLiquidoRepasse?: number | null;
}

export function calcVendaElenco(i: VendaInput): CalcResult {
  if (i.categoria === "DIRECAO_CRIACAO") {
    return { value: 0, memoria: "Função = Direção/Criação → 0,00" };
  }
  if (i.categoria !== "ELENCO") {
    return { value: null, memoria: "Função fora do escopo." };
  }
  const pc = i.percCalculado;
  const ps = i.percSobreVenda;
  const vl = i.valorLiquidoRepasse;
  if (!ok(pc as number) || !ok(ps as number) || !ok(vl as number)) {
    return {
      value: null,
      memoria: "Sem dados: % calculado, % sobre venda ou valor líquido ausentes.",
    };
  }
  const v = (pc as number) * ((ps as number) / 100) * (vl as number);
  return {
    value: round2(v),
    memoria: `${fmt(pc)} × ${fmt(ps)}% × ${fmt(vl)} = ${fmt(v)}`,
  };
}

export function calcVendaDirCriacao(i: VendaInput): CalcResult {
  if (i.categoria === "ELENCO") {
    return { value: 0, memoria: "Função = Elenco artístico → 0,00" };
  }
  if (i.categoria !== "DIRECAO_CRIACAO") {
    return { value: null, memoria: "Função fora do escopo." };
  }
  const ps = i.percSobreVenda;
  const vl = i.valorLiquidoRepasse;
  if (!ok(ps as number) || !ok(vl as number)) {
    return { value: null, memoria: "Sem dados: % sobre venda ou valor líquido ausentes." };
  }
  const v = ((vl as number) * (ps as number)) / 100;
  return {
    value: round2(v),
    memoria: `${fmt(vl)} × ${fmt(ps)}% / 100 = ${fmt(v)}`,
  };
}

export function calcTotalVenda(elenco: number | null, dir: number | null): CalcResult {
  const a = elenco ?? 0;
  const b = dir ?? 0;
  if (elenco == null && dir == null) {
    return { value: null, memoria: "Sem componentes calculados." };
  }
  return {
    value: round2(a + b),
    memoria: `${fmt(elenco)} + ${fmt(dir)} = ${fmt(a + b)}`,
  };
}

// ============ 5-7. Reexibição ============
export interface ReexibicaoInput {
  categoria: CategoriaFuncao;
  baseCalculoTipo?: BaseCalculoTipo;
  percSobreReexibicao?: number | null; // em %
  percSobreReexibicaoParcial?: number | null;
  totalPagoAplicacaoElenco?: number | null;
  mediaUltimas12?: number | null;
  valorRetribuicaoMensal?: number | null;
  mediaCriacaoDirecao?: number | null;
  numeroCapitulos?: number | null;
  capitulosReexibidos?: number | null;
}

export function calcReexibicaoElenco(i: ReexibicaoInput): CalcResult {
  if (i.categoria === "DIRECAO_CRIACAO") {
    return { value: 0, memoria: "Função = Direção/Criação → 0,00" };
  }
  if (i.categoria !== "ELENCO") {
    return { value: null, memoria: "Função fora do escopo." };
  }
  const pr = i.percSobreReexibicao;
  const nc = i.numeroCapitulos;
  const cr = i.capitulosReexibidos;

  if (i.baseCalculoTipo === "PERC_RETRIBUICAO_MENSAL") {
    const pp = i.percSobreReexibicaoParcial ?? pr;
    const vrm = i.valorRetribuicaoMensal;
    if (!ok(pp as number) || !ok(vrm as number)) {
      return { value: null, memoria: "Sem dados: % parcial ou Retribuição mensal ausentes." };
    }
    const v = ((pp as number) / 100) * (vrm as number);
    return {
      value: round2(v),
      memoria: `(% Decurso ${fmt(pp)}%) × ${fmt(vrm)} = ${fmt(v)}`,
    };
  }

  // Para as outras duas variantes precisamos de nº de capítulos / reexibidos
  if (!ok(pr as number) || !ok(nc as number) || !ok(cr as number)) {
    return {
      value: null,
      memoria: "Sem dados: % sobre reexibição, nº de capítulos ou capítulos reexibidos ausentes.",
    };
  }
  if ((nc as number) === 0) {
    return { value: null, memoria: "Divisão por zero: Número de capítulos = 0." };
  }

  if (i.baseCalculoTipo === "PERC_MEDIA_12") {
    const m12 = i.mediaUltimas12;
    if (!ok(m12 as number)) return { value: null, memoria: "Sem dados: Média últimas 12 ausente." };
    const v = ((pr as number) / 100) * ((m12 as number) / (nc as number)) * (cr as number);
    return {
      value: round2(v),
      memoria: `${fmt(pr)}% × (${fmt(m12)} / ${fmt(nc)}) × ${fmt(cr)} = ${fmt(v)}`,
    };
  }

  // Default: PERC_TOTAL_RETRIBUICOES (também usado quando baseCalculoTipo não informado)
  const tot = i.totalPagoAplicacaoElenco;
  if (!ok(tot as number)) {
    return { value: null, memoria: "Sem dados: Total pago aplicação (Elenco) ausente." };
  }
  const v = ((pr as number) / 100) * ((tot as number) / (nc as number)) * (cr as number);
  return {
    value: round2(v),
    memoria: `${fmt(pr)}% × (${fmt(tot)} / ${fmt(nc)}) × ${fmt(cr)} = ${fmt(v)}`,
  };
}

export function calcReexibicaoDirCriacao(i: ReexibicaoInput): CalcResult {
  if (i.categoria === "ELENCO") {
    return { value: 0, memoria: "Função = Elenco artístico → 0,00" };
  }
  if (i.categoria !== "DIRECAO_CRIACAO") {
    return { value: null, memoria: "Função fora do escopo." };
  }
  const pr = i.percSobreReexibicao;
  const md = i.mediaCriacaoDirecao;
  const nc = i.numeroCapitulos;
  const cr = i.capitulosReexibidos;
  if (!ok(pr as number) || !ok(md as number) || !ok(nc as number) || !ok(cr as number)) {
    return {
      value: null,
      memoria:
        "Sem dados: % sobre reexibição, Média Criação/Direção, nº de capítulos ou capítulos reexibidos ausentes.",
    };
  }
  if ((nc as number) === 0) {
    return { value: null, memoria: "Divisão por zero: Número de capítulos = 0." };
  }
  const v = ((pr as number) / 100) * ((md as number) / (nc as number)) * (cr as number);
  return {
    value: round2(v),
    memoria: `${fmt(pr)}% × (${fmt(md)} / ${fmt(nc)}) × ${fmt(cr)} = ${fmt(v)}`,
  };
}

export function calcTotalReexibicao(elenco: number | null, dir: number | null): CalcResult {
  const a = elenco ?? 0;
  const b = dir ?? 0;
  if (elenco == null && dir == null) {
    return { value: null, memoria: "Sem componentes calculados." };
  }
  return {
    value: round2(a + b),
    memoria: `${fmt(elenco)} + ${fmt(dir)} = ${fmt(a + b)}`,
  };
}

// ============ Agregador ============
export interface ConexoCalcContext {
  categoria: CategoriaFuncao;
  baseCalculoTipo?: BaseCalculoTipo;
  totalPagoAplicacao?: number | null;
  totalPagoAplicacaoElenco?: number | null;
  percSobreVenda?: number | null;
  percSobreReexibicao?: number | null;
  percSobreReexibicaoParcial?: number | null;
  valorLiquidoRepasse?: number | null;
  mediaUltimas12?: number | null;
  valorRetribuicaoMensal?: number | null;
  mediaCriacaoDirecao?: number | null;
  numeroCapitulos?: number | null;
  capitulosReexibidos?: number | null;
  /** Quando informado, sobrescreve o valor derivado. */
  percCalculadoManual?: number | null;
}

export interface ConexoCalculados {
  percCalculado: CalcResult;
  vendaElenco: CalcResult;
  vendaDirCriacao: CalcResult;
  totalVenda: CalcResult;
  reexibicaoElenco: CalcResult;
  reexibicaoDirCriacao: CalcResult;
  totalReexibicao: CalcResult;
}

export function calcularConexo(ctx: ConexoCalcContext): ConexoCalculados {
  const pcAuto = calcPercCalculado(ctx);
  const pc: CalcResult =
    ctx.percCalculadoManual != null && Number.isFinite(ctx.percCalculadoManual)
      ? {
          value: ctx.percCalculadoManual,
          memoria: `Informado manualmente: ${fmt(ctx.percCalculadoManual)}`,
        }
      : pcAuto;

  const vE = calcVendaElenco({
    categoria: ctx.categoria,
    percCalculado: pc.value,
    percSobreVenda: ctx.percSobreVenda,
    valorLiquidoRepasse: ctx.valorLiquidoRepasse,
  });
  const vD = calcVendaDirCriacao({
    categoria: ctx.categoria,
    percCalculado: pc.value,
    percSobreVenda: ctx.percSobreVenda,
    valorLiquidoRepasse: ctx.valorLiquidoRepasse,
  });
  const tV = calcTotalVenda(vE.value, vD.value);

  const rE = calcReexibicaoElenco(ctx);
  const rD = calcReexibicaoDirCriacao(ctx);
  const tR = calcTotalReexibicao(rE.value, rD.value);

  return {
    percCalculado: pc,
    vendaElenco: vE,
    vendaDirCriacao: vD,
    totalVenda: tV,
    reexibicaoElenco: rE,
    reexibicaoDirCriacao: rD,
    totalReexibicao: tR,
  };
}
