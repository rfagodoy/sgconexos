/**
 * Rateio de um conexo entre herdeiros (1.4.11) — regras e conta, sem banco.
 *
 * Cada herdeiro ganha uma linha nova, cópia do conexo original com os DADOS DE
 * ENTRADA do cálculo divididos pelo percentual dele. O original fica como
 * está (decisão do cliente, 1.4.11); a tela lembra de excluí-lo (1.4.13).
 *
 * Desde a 1.4.13 o Participante da linha nova continua sendo o do original. O
 * herdeiro vai para `favorecidoPessoaId`, que a grade mostra nas colunas da
 * contratada ("Contratado e/ou favorecido", CPF, Fornecedor SAP). Não dá para
 * gravá-lo na parte do contrato: ela vale para todos os conexos do contrato.
 *
 * ─── POR QUE ESTES CAMPOS ────────────────────────────────────────────────────
 *
 * O D.C. de cada linha é calculado (RF007) a partir de Total/Média – Aplicação,
 * Média Últimas 12, Valor Retribuição Mensal, Venda Bruta e Deduções. Todas as
 * fórmulas são LINEARES nesses campos, com uma exceção: o Perc. Calculado do
 * elenco na Venda é Total/Média ÷ Total Pago - Elenco, e ele multiplica o
 * Valor Líquido (que já vem dividido pela Venda Bruta). Dividir só o
 * numerador daria percentual², e dividir só o denominador (o que a versão
 * anterior fazia) dava o INVERSO — o herdeiro de 50% recebia 200%. Dividindo
 * os dois, o Perc. Calculado fica igual ao do original e cada D.C. sai
 * exatamente percentual × o do original. `rateio.test.ts` confere isso
 * fórmula a fórmula.
 *
 * Os campos antigos gravados (Total a Pagar, Valor a Pagar…) não entram no
 * cálculo da grade, mas são valores desta linha: dividem junto, para não
 * ficar uma linha com metade da dívida e o valor antigo inteiro.
 *
 * ─── CONTA EXATA ─────────────────────────────────────────────────────────────
 *
 * Os campos são DECIMAL(28,10). A divisão é feita sobre o texto exato, em
 * inteiros (BigInt), e o ÚLTIMO herdeiro recebe o que sobrar — a soma das
 * linhas dos herdeiros é sempre igual ao original, casa por casa.
 */
import { decimalDeNumero, decimalDeTexto, type Decimal } from "@/lib/decimal";
import type { Conexo } from "./types";

/** Campos divididos pelo percentual de cada herdeiro. */
export const CAMPOS_RATEADOS = [
  // Entradas do cálculo (RF007)
  "totalMediaAplicacaoPeriodo",
  "totalPagoAplicacaoElenco",
  "mediaUltimas12",
  "valorRetribuicaoMensal",
  "vendaBruta",
  "deducoes",
  // Valores gravados desta linha
  "baseCalculo",
  "mediaCriacaoDirecao",
  "totalPagoAplicacao",
  "totalPagarReexibicao",
  "totalPagarVenda",
  "valorPagarReexibicaoDirCriacao",
  "valorPagarReexibicaoElenco",
  "valorPagarVendaDirCriacao",
  "valorPagarVendaElenco",
  "valorAtualizadoReexibicao",
  "valorAtualizadoReexibicaoMesCorrente",
  "valorAtualizadoVenda",
  "valorVariacaoReexibicao",
  "valorVariacaoVenda",
] as const;

/** Campos de usuário que são do pagamento da linha original (como no Colar). */
const CAMPOS_USUARIO_DO_PAGAMENTO = ["id_data_de_solicitacao", "id_numero_ap"];

const CASAS = 10;
/** Percentual com até 4 casas: 100% = 1.000.000 unidades. */
const UNID_PCT = 10_000n;
const CEM_POR_CENTO = 100n * UNID_PCT;

export interface HerdeiroRateio {
  pessoaId: string;
  percentual: number;
}

/** Percentual → unidades inteiras (33,3333% = 333.333). `null` se inválido. */
function unidadesPct(p: number): bigint | null {
  if (!Number.isFinite(p)) return null;
  const u = Math.round(p * Number(UNID_PCT));
  if (Math.abs(p * Number(UNID_PCT) - u) > 1e-6) return null; // mais de 4 casas
  return BigInt(u);
}

/**
 * Problemas que impedem o rateio. Vazio = pode ratear. Roda no diálogo (para
 * avisar enquanto se digita) e no servidor (que é quem decide).
 */
export function validarRateio(
  herdeiros: ReadonlyArray<{ pessoaId?: string | null; percentual: number }>,
  opcoes: { pessoaOriginalId?: string | null; originalPago: boolean },
): string[] {
  const erros: string[] = [];
  if (opcoes.originalPago) {
    erros.push(
      'Este conexo está com a Situação "Pago". O rateio criaria um valor a pagar novo ' +
        "sobre algo que já foi pago.",
    );
  }
  if (herdeiros.length < 1) erros.push("Informe ao menos um herdeiro.");
  if (herdeiros.some((h) => !h.pessoaId)) {
    erros.push("Escolha o herdeiro de cada linha (ou cadastre-o).");
  }
  const ids = herdeiros.map((h) => h.pessoaId).filter(Boolean);
  if (new Set(ids).size !== ids.length)
    erros.push("O mesmo herdeiro aparece em mais de uma linha.");
  if (opcoes.pessoaOriginalId && ids.includes(opcoes.pessoaOriginalId)) {
    erros.push("O herdeiro não pode ser o próprio participante do conexo.");
  }
  let soma = 0n;
  let invalido = false;
  for (const h of herdeiros) {
    const u = unidadesPct(h.percentual);
    if (u === null || u <= 0n) invalido = true;
    else soma += u;
  }
  if (invalido) {
    erros.push("Cada percentual precisa ser maior que zero, com no máximo 4 casas decimais.");
  } else if (herdeiros.length && soma !== CEM_POR_CENTO) {
    erros.push(`A soma dos percentuais precisa ser 100% (está em ${formatarPct(soma)}%).`);
  }
  return erros;
}

function formatarPct(u: bigint): string {
  const n = Number(u) / Number(UNID_PCT);
  return n.toLocaleString("pt-BR", { maximumFractionDigits: 4 });
}

// ── Decimal ⇄ inteiro em unidades de 10^-10 ──────────────────────────────────

function paraUnidades(d: Decimal): bigint {
  const neg = d.startsWith("-");
  const [i, c = ""] = d.replace("-", "").split(".");
  const u = BigInt(i + c.padEnd(CASAS, "0").slice(0, CASAS));
  return neg ? -u : u;
}

function deUnidades(u: bigint): Decimal {
  const neg = u < 0n;
  const s = (neg ? -u : u).toString().padStart(CASAS + 1, "0");
  const texto = `${neg ? "-" : ""}${s.slice(0, -CASAS)}.${s.slice(-CASAS)}`;
  return decimalDeTexto(texto) ?? "0";
}

/** a × b ÷ d, arredondado meio para longe do zero. */
function mulDiv(a: bigint, b: bigint, d: bigint): bigint {
  const p = a * b;
  const neg = p < 0n;
  const abs = neg ? -p : p;
  const q = (abs * 2n + d) / (2n * d);
  return neg ? -q : q;
}

/** Valor exato do campo no original: o texto do banco, ou o número. */
function valorExato(original: Conexo, campo: string): Decimal | null {
  const texto = original._exatos?.[campo];
  if (texto) return decimalDeTexto(texto);
  const v = (original as unknown as Record<string, unknown>)[campo];
  return typeof v === "number" ? decimalDeNumero(v) : null;
}

/**
 * Monta as linhas dos herdeiros. `ids` já reservados, um por herdeiro, na
 * ordem. Quem chama valida antes (`validarRateio`).
 */
export function montarRateio(
  original: Conexo,
  herdeiros: ReadonlyArray<HerdeiroRateio & { nome: string }>,
  ids: readonly string[],
  info: { agora: string; nomeOriginal: string },
): Conexo[] {
  const pcts = herdeiros.map((h) => unidadesPct(h.percentual) ?? 0n);

  // Para cada campo, a parte de cada herdeiro; o último fica com a sobra.
  const partes = new Map<string, Decimal[]>();
  for (const campo of CAMPOS_RATEADOS) {
    const exato = valorExato(original, campo);
    if (exato === null) continue;
    const total = paraUnidades(exato);
    let distribuido = 0n;
    const lista = pcts.map((p, i) => {
      const u = i === pcts.length - 1 ? total - distribuido : mulDiv(total, p, CEM_POR_CENTO);
      distribuido += u;
      return deUnidades(u);
    });
    partes.set(campo, lista);
  }

  const cf = original.customFields ? { ...original.customFields } : original.customFields;
  if (cf) for (const k of CAMPOS_USUARIO_DO_PAGAMENTO) delete cf[k];

  return herdeiros.map((h, i) => {
    const linha: Record<string, unknown> = {
      ...original,
      id: ids[i],
      favorecidoPessoaId: h.pessoaId,
      criadoEm: info.agora,
      bloqueado: false,
      complementoDeId: original.id,
      motivoComplemento:
        `Rateio para herdeiro: ${h.nome} (${formatarPct(pcts[i])}%) — ` +
        `conexo ${original.id}, participante ${info.nomeOriginal}`,
      // Do pagamento da linha original, como no Colar.
      situacaoPagamentoId: undefined,
      valorPago: undefined,
      numeroAP: undefined,
      dataSolicitacao: undefined,
      customFields: cf,
    };
    delete linha._exatos;
    for (const [campo, lista] of partes) linha[campo] = lista[i];
    return linha as unknown as Conexo;
  });
}
