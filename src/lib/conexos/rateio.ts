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
import { decimalDeNumero, decimalDeTexto, formatarDecimalBR, type Decimal } from "@/lib/decimal";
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
/**
 * Casas do percentual: as mesmas 10 dos demais campos do sistema (1.4.19; até
 * a 1.4.18 eram 4, e a tela só deixava digitar 2). 100% = 10^12 unidades.
 */
export const CASAS_PCT = 10;
const UNID_PCT = 10n ** BigInt(CASAS_PCT);
const CEM_POR_CENTO = 100n * UNID_PCT;

export interface HerdeiroRateio {
  pessoaId: string;
  percentual: number;
}

/**
 * Percentual → unidades inteiras de 10^-10 (33,3333% = 333.333.000.000).
 * `null` se não for número ou tiver mais de `CASAS_PCT` casas. Lê o texto do
 * número (`String(33.3333333333)` = "33.3333333333"), não `percentual × 10^10`, que em
 * ponto flutuante erra na última casa.
 */
function unidadesPct(percentual: number): bigint | null {
  const decimal = decimalDeNumero(percentual);
  if (decimal === null) return null;
  const neg = decimal.startsWith("-");
  const [i, fracao = ""] = decimal.replace("-", "").split(".");
  if (fracao.length > CASAS_PCT) return null;
  const unidades = BigInt(i + fracao.padEnd(CASAS_PCT, "0"));
  return neg ? -unidades : unidades;
}

/** Soma dos percentuais, exata, já formatada ("99,9999999999"). */
export function somaPercentuais(herdeiros: ReadonlyArray<{ percentual: number }>): {
  texto: string;
  cem: boolean;
} {
  let soma = 0n;
  for (const herdeiro of herdeiros) soma += unidadesPct(herdeiro.percentual) ?? 0n;
  return { texto: formatarPct(soma), cem: soma === CEM_POR_CENTO };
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
  if (herdeiros.some((herdeiro) => !herdeiro.pessoaId)) {
    erros.push("Escolha o herdeiro de cada linha (ou cadastre-o).");
  }
  const ids = herdeiros.map((herdeiro) => herdeiro.pessoaId).filter(Boolean);
  if (new Set(ids).size !== ids.length)
    erros.push("O mesmo herdeiro aparece em mais de uma linha.");
  if (opcoes.pessoaOriginalId && ids.includes(opcoes.pessoaOriginalId)) {
    erros.push("O herdeiro não pode ser o próprio participante do conexo.");
  }
  let soma = 0n;
  let invalido = false;
  for (const herdeiro of herdeiros) {
    const unidades = unidadesPct(herdeiro.percentual);
    if (unidades === null || unidades <= 0n) invalido = true;
    else soma += unidades;
  }
  if (invalido) {
    erros.push(
      `Cada percentual precisa ser maior que zero, com no máximo ${CASAS_PCT} casas decimais.`,
    );
  } else if (herdeiros.length && soma !== CEM_POR_CENTO) {
    erros.push(`A soma dos percentuais precisa ser 100% (está em ${formatarPct(soma)}%).`);
  }
  return erros;
}

function formatarPct(unidades: bigint): string {
  const neg = unidades < 0n;
  const digitos = (neg ? -unidades : unidades).toString().padStart(CASAS_PCT + 1, "0");
  const texto = `${neg ? "-" : ""}${digitos.slice(0, -CASAS_PCT)}.${digitos.slice(-CASAS_PCT)}`;
  return formatarDecimalBR(decimalDeTexto(texto) ?? "0", 0, CASAS_PCT);
}

// ── Decimal ⇄ inteiro em unidades de 10^-10 ──────────────────────────────────

function paraUnidades(decimal: Decimal): bigint {
  const neg = decimal.startsWith("-");
  const [i, fracao = ""] = decimal.replace("-", "").split(".");
  const unidades = BigInt(i + fracao.padEnd(CASAS, "0").slice(0, CASAS));
  return neg ? -unidades : unidades;
}

function deUnidades(unidades: bigint): Decimal {
  const neg = unidades < 0n;
  const digitos = (neg ? -unidades : unidades).toString().padStart(CASAS + 1, "0");
  const texto = `${neg ? "-" : ""}${digitos.slice(0, -CASAS)}.${digitos.slice(-CASAS)}`;
  return decimalDeTexto(texto) ?? "0";
}

/** valor × multiplicador ÷ divisor, arredondado meio para longe do zero. */
function mulDiv(valor: bigint, multiplicador: bigint, divisor: bigint): bigint {
  const produto = valor * multiplicador;
  const neg = produto < 0n;
  const abs = neg ? -produto : produto;
  const quociente = (abs * 2n + divisor) / (2n * divisor);
  return neg ? -quociente : quociente;
}

/** Valor exato do campo no original: o texto do banco, ou o número. */
function valorExato(original: Conexo, campo: string): Decimal | null {
  const texto = original._exatos?.[campo];
  if (texto) return decimalDeTexto(texto);
  const valor = (original as unknown as Record<string, unknown>)[campo];
  return typeof valor === "number" ? decimalDeNumero(valor) : null;
}

/**
 * Monta as linhas dos herdeiros. `ids` já reservados, um por herdeiro, na
 * ordem. Quem chama valida antes (`validarRateio`).
 */
export function montarRateio(
  original: Conexo,
  herdeiros: ReadonlyArray<HerdeiroRateio & { nome: string }>,
  ids: readonly string[],
  info: {
    agora: string;
    nomeOriginal: string;
    /** Situação "Em aberto" (1.4.19): a de toda linha de herdeiro. */
    situacaoEmAbertoId: string;
  },
): Conexo[] {
  const pcts = herdeiros.map((herdeiro) => unidadesPct(herdeiro.percentual) ?? 0n);

  // Para cada campo, a parte de cada herdeiro; o último fica com a sobra.
  const partes = new Map<string, Decimal[]>();
  for (const campo of CAMPOS_RATEADOS) {
    const exato = valorExato(original, campo);
    if (exato === null) continue;
    const total = paraUnidades(exato);
    let distribuido = 0n;
    const lista = pcts.map((pct, i) => {
      const parte = i === pcts.length - 1 ? total - distribuido : mulDiv(total, pct, CEM_POR_CENTO);
      distribuido += parte;
      return deUnidades(parte);
    });
    partes.set(campo, lista);
  }

  const cf = original.customFields ? { ...original.customFields } : original.customFields;
  if (cf) for (const campo of CAMPOS_USUARIO_DO_PAGAMENTO) delete cf[campo];

  return herdeiros.map((herdeiro, i) => {
    const linha: Record<string, unknown> = {
      ...original,
      id: ids[i],
      favorecidoPessoaId: herdeiro.pessoaId,
      criadoEm: info.agora,
      bloqueado: false,
      complementoDeId: original.id,
      motivoComplemento:
        `Rateio para herdeiro: ${herdeiro.nome} (${formatarPct(pcts[i])}%) — ` +
        `conexo ${original.id}, participante ${info.nomeOriginal}`,
      // Do pagamento da linha original, como no Colar. A linha do herdeiro
      // nasce "Em aberto" (1.4.19): é um valor a pagar novo.
      situacaoPagamentoId: info.situacaoEmAbertoId,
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
