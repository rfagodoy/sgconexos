/**
 * O motor da Conferência com o SharePoint (1.1.15): por que um conexo está
 * diferente? Módulo PURO — testado por `check:conferencia` sem banco.
 *
 * É o método das análises de 09/10 e 12/10/2026, feitas à mão: recalcular o
 * conexo com `computeCalculados()` trocando os insumos do sistema pelos do
 * SharePoint, até a conta fechar.
 *
 *   1. UM insumo de cada vez. O primeiro que, sozinho, faz as colunas
 *      comparadas baterem é o motivo ("a Variação está em branco").
 *   2. Nenhum sozinho: TODOS os insumos diferentes juntos. Fechou, o motivo é a
 *      combinação ("a Variação e a Situação").
 *   3. Ainda não: as REGRAS CONHECIDAS do SharePoint (`regras.ts`) — o que ele
 *      calcula de um jeito que o sistema não tem ("Pagamento não compensado").
 *   4. Nada explica: "não explicado", com os dois lados para análise. O motor
 *      não inventa causa.
 *
 * Cada conexo cai em UM motivo só, e o efeito em R$ de um motivo é a soma das
 * diferenças dos conexos dele — por isso os efeitos somam exatamente a
 * diferença total de cada coluna.
 */
import { computeCalculados, type Calculados, type CalculadosInput } from "../calculados";
import { COLUNA_DO_CAMPO, type InsumoSp } from "./colunas";
import { REGRAS_CONHECIDAS } from "./regras";
import {
  CALCULADAS_RAZAO,
  CALCULADAS_TEXTO,
  CORRIGIVEIS_PELA_PLANILHA,
  insumosCompartilhados,
  temPlanilhaDeCorrecao,
  type CalcId,
  type OndeCorrigir,
} from "./tipos";

export { CORRIGIVEIS_PELA_PLANILHA };
import {
  comoNumero,
  excel15,
  igualNumero,
  igualReais,
  igualTexto,
  normalizarTexto,
} from "./valores";

/** Os insumos que a conferência pode trocar, na ordem em que são tentados. */
export const INSUMOS_TROCAVEIS: readonly (keyof CalculadosInput)[] = [
  "variacao",
  "situacaoNome",
  "totalMediaAplicacaoPeriodo",
  "numeroCapitulos",
  "capitulosReexibidos",
  "percSobreReexibicao",
  "percSobreReexibicaoParcial",
  "percSobreVenda",
  "totalPagoElenco",
  "mediaUltimas12",
  "valorRetribuicaoMensal",
  "vendaBruta",
  "taxaConversao",
  "deducoes",
  "considerar",
  "origemDespesaNome",
  "obra",
  "cliente",
  "instrumentoLicenciamento",
  "dataReexibicao",
];

const INSUMOS_TEXTO: ReadonlySet<keyof CalculadosInput> = new Set([
  "situacaoNome",
  "considerar",
  "origemDespesaNome",
  "obra",
  "cliente",
  "instrumentoLicenciamento",
  "dataReexibicao",
]);

export interface ConexoParaConferir {
  id: string;
  obra: string;
  /** Insumos e calculadas GRAVADAS do sistema. */
  sistema: { insumos: CalculadosInput; calc: Partial<Record<CalcId, unknown>> };
  /** O que o SharePoint trouxe: só os campos que a planilha tem. */
  sharepoint: {
    insumos: Partial<CalculadosInput>;
    calc: Partial<Record<CalcId, unknown>>;
    situacaoGerencial?: string | null;
    /** A "Forma de Participação" escrita no SharePoint (1.3.0). */
    funcao?: string | null;
  };
  /** As colunas que a planilha trouxe — só elas são comparadas. */
  colunas: readonly CalcId[];
  /**
   * De onde veio cada insumo (só na conferência de uma carga): "planilha" se o
   * cadastro não mudou depois da importação, "sistema" se mudou.
   */
  origemDoInsumo?: (insumo: keyof CalculadosInput) => "planilha" | "sistema" | undefined;
}

export type PadraoInsumo =
  | "em_branco"
  | "vazio_no_sharepoint"
  | "cem_vezes_maior"
  | "cem_vezes_menor"
  | "arredondado"
  /** Igual nas 10 casas do sistema; o SharePoint tem mais. Menos de um centavo. */
  | "mais_casas"
  | "diferente";

/** Abaixo disto, sem dado diferente, a diferença é arredondamento da última casa. */
export const LIMITE_ARREDONDAMENTO = 0.000001;

export interface MotivoDoConexo {
  chave: string;
  tipo:
    | "insumo"
    | "combinacao"
    | "regra"
    | "funcao"
    | "venda_sem_instrumento"
    | "venda_bruta_sem_contrato"
    | "arredondamento"
    | "nao_explicado";
  insumos: (keyof CalculadosInput)[];
  padrao?: PadraoInsumo;
  regra?: string;
  /** Tipo "funcao": a função e as duas classificações (1.3.0). */
  funcao?: string;
  considerarSistema?: string;
  considerarSharepoint?: string;
  onde: OndeCorrigir;
}

/**
 * O "Considerar função" que decide a conta (RF007), com o nome da tela de
 * Funções. Repetido de `lookups/stores.ts` porque este módulo é puro.
 */
const CONSIDERAR_ROTULO: Record<string, string> = {
  ELENCO_ARTISTICO: "Elenco artístico",
  DIRECAO_CRIACAO: "Direção/criação",
  DIRECAO_CRIACAO_BASE_ELENCO: "Direção/criação – Base elenco",
};

export interface ResultadoConexo {
  /** As colunas que diferem (vazio = o conexo bate). */
  difere: CalcId[];
  motivo: MotivoDoConexo | null;
}

/**
 * Uma coluna calculada bate? Texto como texto; o Perc. Calculado (razão) nas
 * 10 casas; o resto é R$, com tolerância de meio centavo (1.3.0) — a diferença
 * de precisão que fica abaixo disso não vira inconsistência, e o conexo conta
 * como igual. Vale também para `fecha()`: o motivo é procurado com a mesma régua
 * que decidiu que o conexo difere.
 */
function igualColuna(c: CalcId, a: unknown, b: unknown): boolean {
  if (c === "origemUnificada") return igualTexto(contratoSemNumero(a), contratoSemNumero(b));
  if (CALCULADAS_TEXTO.has(c)) return igualTexto(a, b);
  return CALCULADAS_RAZAO.has(c) ? igualNumero(a, b) : igualReais(a, b);
}

/**
 * A Origem Unificada de uma venda sem Instrumento de Licenciamento: o
 * SharePoint escreve "…, Ctr. " (o instrumento em branco) e o sistema
 * "…, Ctr. s/n" (`calculados.ts`). É a mesma coisa (1.4.0): sem isto os 62
 * conexos de Sansão e Dalila da conferência de 25/10 continuariam diferentes
 * mesmo depois de corrigidos, e caíam em "sem motivo".
 */
function contratoSemNumero(v: unknown): unknown {
  return typeof v === "string" ? v.replace(/,\s*Ctr\.\s*$/i, ", Ctr. s/n") : v;
}

/**
 * Insumos são comparados CHEIOS (15 dígitos, sem as 10 casas do sistema): a
 * Variação do SharePoint tem mais casas que o sistema guarda (0,0231966666666668
 * × 0,0231966667, nos dados reais de 09/10), e é essa diferença que produz os
 * R$ 0,0000001 nas calculadas. Comparar o insumo nas 10 casas a escondia, e o
 * conexo caía em "não explicado".
 */
function igualInsumo(k: keyof CalculadosInput, a: unknown, b: unknown): boolean {
  return INSUMOS_TEXTO.has(k)
    ? igualTexto(a, b)
    : excel15(comoNumero(a)) === excel15(comoNumero(b));
}

/** O insumo só difere além da 10ª casa — a precisão com que o sistema guarda. */
function soNasCasas(k: keyof CalculadosInput, a: unknown, b: unknown): boolean {
  return !INSUMOS_TEXTO.has(k) && !igualInsumo(k, a, b) && igualNumero(a, b);
}

/** As colunas de `colunas` em que o cálculo difere do SharePoint. */
function colunasQueDiferem(
  calc: Partial<Record<CalcId, unknown>>,
  sp: Partial<Record<CalcId, unknown>>,
  colunas: readonly CalcId[],
  ignorar: ReadonlySet<CalcId> = new Set(),
): CalcId[] {
  return colunas.filter((c) => !ignorar.has(c) && !igualColuna(c, calc[c], sp[c]));
}

export function classificarInsumo(
  k: keyof CalculadosInput,
  sistema: unknown,
  sharepoint: unknown,
): PadraoInsumo {
  if (INSUMOS_TEXTO.has(k)) {
    if (!normalizarTexto(sistema) && normalizarTexto(sharepoint)) return "em_branco";
    if (normalizarTexto(sistema) && !normalizarTexto(sharepoint)) return "vazio_no_sharepoint";
    return "diferente";
  }
  const s = comoNumero(sistema);
  const p = comoNumero(sharepoint);
  if (soNasCasas(k, s, p)) return "mais_casas";
  if (s === 0 && p !== 0) return "em_branco";
  if (s !== 0 && p === 0) return "vazio_no_sharepoint";
  if (igualNumero(s, p * 100)) return "cem_vezes_maior";
  if (igualNumero(s * 100, p)) return "cem_vezes_menor";
  if (Number.isInteger(s) && !Number.isInteger(p) && Math.round(p) === s) return "arredondado";
  return "diferente";
}

function ondeDosInsumos(
  insumos: (keyof CalculadosInput)[],
  origem: ConexoParaConferir["origemDoInsumo"],
): OndeCorrigir {
  if (!origem) return "dados";
  const o = new Set(insumos.map((k) => origem(k)));
  if (o.size === 1 && o.has("planilha")) return "planilha";
  if (o.size === 1 && o.has("sistema")) return "sistema";
  return "dados";
}

/**
 * Os grupos de 2 ou mais insumos, do menor para o maior. Com mais de 6
 * insumos diferentes (raro) vão só os grupos de até 3 e o grupo inteiro: são
 * poucas centenas de recálculos, só nos conexos que já não fecharam antes.
 */
function* gruposDe<T>(itens: readonly T[]): Generator<T[]> {
  const n = itens.length;
  if (n < 2) return;
  const ate = n <= 6 ? n : 3;
  for (let tam = 2; tam <= ate; tam++) {
    const idx = Array.from({ length: tam }, (_, i) => i);
    for (;;) {
      yield idx.map((i) => itens[i]);
      let i = tam - 1;
      while (i >= 0 && idx[i] === n - tam + i) i--;
      if (i < 0) break;
      idx[i]++;
      for (let j = i + 1; j < tam; j++) idx[j] = idx[j - 1] + 1;
    }
  }
  if (ate < n) yield [...itens];
}

/** A chave do motivo "Venda sem Instrumento de Licenciamento" (1.4.0). */
export const CHAVE_VENDA_SEM_INSTRUMENTO = "venda_sem_instrumento";

/** A chave do motivo "Venda Bruta numa reexibição, sem contrato de venda" (1.4.0). */
export const CHAVE_VENDA_BRUTA_SEM_CONTRATO = "venda_bruta_sem_contrato";

/**
 * O conexo é de venda, o SharePoint tem o cliente e a Venda Bruta, e o sistema
 * não tem contrato de venda (nem instrumento, nem Venda Bruta).
 */
function vendaSemContrato(base: CalculadosInput, sp: Partial<CalculadosInput>): boolean {
  if (normalizarTexto(base.origemDespesaNome) !== "VENDA") return false;
  if (normalizarTexto(base.instrumentoLicenciamento) || comoNumero(base.vendaBruta) !== 0)
    return false;
  return comoNumero(sp.vendaBruta) !== 0 && !!normalizarTexto(sp.cliente);
}

/** Analisa um conexo: o que difere e por quê. */
export function analisarConexo(e: ConexoParaConferir): ResultadoConexo {
  const difere = colunasQueDiferem(e.sistema.calc, e.sharepoint.calc, e.colunas);
  if (!difere.length) return { difere, motivo: null };

  // A base das trocas é o RECÁLCULO dos insumos do sistema, não as colunas
  // gravadas: a troca tem de mudar uma coisa só. As duas são iguais quando o
  // `check:rf007` está em dia.
  const base = e.sistema.insumos;
  const fecha = (trial: CalculadosInput, ignorar?: ReadonlySet<CalcId>) =>
    colunasQueDiferem(
      computeCalculados(trial) as unknown as Record<CalcId, unknown>,
      e.sharepoint.calc,
      e.colunas,
      ignorar,
    ).length === 0;

  const diferentes = INSUMOS_TROCAVEIS.filter(
    (k) => k in e.sharepoint.insumos && !igualInsumo(k, base[k], e.sharepoint.insumos[k]),
  );
  const trocar = (ks: readonly (keyof CalculadosInput)[]): CalculadosInput => {
    const t = { ...base } as Record<string, unknown>;
    for (const k of ks) t[k] = e.sharepoint.insumos[k] ?? null;
    return t as unknown as CalculadosInput;
  };

  // Os que só diferem além da 10ª casa entram em TODAS as tentativas: sozinhos
  // não mudam nada que se veja, mas deixam resíduo de R$ 0,0000001 que impede a
  // conta de fechar — e esconderia o motivo real (nos dados de 09/10, o
  // "Pagamento não compensado" e o "Repasse previsto").
  const ruido = diferentes.filter((k) => soNasCasas(k, base[k], e.sharepoint.insumos[k]));
  const reais = diferentes.filter((k) => !ruido.includes(k));

  // 0. Só a precisão explica? Vem antes de culpar um insumo: um Total Pago -
  //    Elenco vazio no SharePoint, que nem entra na conta de uma reexibição,
  //    "fecharia" junto com o ruído e levaria a culpa no lugar dele.
  if (ruido.length && fecha(trocar(ruido))) {
    return {
      difere,
      motivo: {
        chave: `insumo:${ruido[0]}:mais_casas`,
        tipo: "insumo",
        insumos: ruido,
        padrao: "mais_casas",
        onde: "precisao",
      },
    };
  }

  // 0b. Venda SEM CONTRATO DE VENDA (1.4.0). O SharePoint tem a venda — o
  //     cliente e a Venda Bruta — e o sistema não tem contrato nenhum: a linha
  //     da carga veio sem Instrumento de Licenciamento, e sem ele a importação
  //     não cria o contrato. Antes da troca de insumos de propósito: trocar a
  //     Venda Bruta e o cliente às vezes fecha a conta, mas a correção é o
  //     instrumento, não esses valores (na conferência de 25/10, 62 conexos de
  //     Sansão e Dalila caíam em "sem motivo"). A Reexibição que traz Venda
  //     Bruta sem cliente não entra aqui: não há contrato a criar.
  if (vendaSemContrato(base, e.sharepoint.insumos)) {
    return {
      difere,
      motivo: {
        chave: CHAVE_VENDA_SEM_INSTRUMENTO,
        tipo: "venda_sem_instrumento",
        // O exemplo do cartão mostra a Venda Bruta: em branco no sistema.
        insumos: ["vendaBruta"],
        onde: "dados",
      },
    };
  }

  // 0c. REEXIBIÇÃO com Venda Bruta e sem contrato de venda (1.4.0). O
  //     SharePoint calcula o Valor Bruto com ela; o sistema guarda a Venda
  //     Bruta no contrato de venda, que a linha não tem. Só o Valor Bruto e o
  //     Líquido mudam — o valor a pagar da reexibição é o mesmo. Antes caía em
  //     "A Venda Bruta está em branco no sistema", com a orientação de
  //     preenchê-la, o que não dá sem contrato (Reis, 194094 e 194095).
  if (
    normalizarTexto(base.origemDespesaNome) !== "VENDA" &&
    !normalizarTexto(base.instrumentoLicenciamento) &&
    comoNumero(base.vendaBruta) === 0 &&
    comoNumero(e.sharepoint.insumos.vendaBruta) !== 0 &&
    fecha(trocar(["vendaBruta", ...ruido]))
  ) {
    return {
      difere,
      motivo: {
        chave: CHAVE_VENDA_BRUTA_SEM_CONTRATO,
        tipo: "venda_bruta_sem_contrato",
        insumos: ["vendaBruta"],
        onde: "dados",
      },
    };
  }

  // 1. Um insumo de cada vez.
  for (const k of reais) {
    if (fecha(trocar([k, ...ruido]))) {
      const padrao = classificarInsumo(k, base[k], e.sharepoint.insumos[k]);
      return {
        difere,
        motivo: {
          chave: `insumo:${k}:${padrao}`,
          tipo: "insumo",
          insumos: [k],
          padrao,
          onde: ondeDosInsumos([k], e.origemDoInsumo),
        },
      };
    }
  }

  // 2. O MENOR grupo de insumos que, junto, fecha a conta. Trocar todos de uma
  //    vez falhava quando um deles não muda conta nenhuma mas quebra uma coluna
  //    que já batia (no José do Egito de 09/10: capítulos E capítulos
  //    reexibidos explicam; a obra, escrita de outro jeito, atrapalhava).
  for (const grupo of gruposDe(reais)) {
    if (!fecha(trocar([...grupo, ...ruido]))) continue;
    const ks = [...grupo].sort();
    return {
      difere,
      motivo: {
        chave: `combinacao:${ks.join("+")}`,
        tipo: "combinacao",
        insumos: ks,
        onde: ondeDosInsumos(ks, e.origemDoInsumo),
      },
    };
  }

  // 3. Regras que só o SharePoint tem. A regra é tentada primeiro só com o ruído
  //    de precisão trocado e, se não fechar, com todos os insumos diferentes: o
  //    que sobrar tem de ser explicado só por ela. Trocar tudo logo de saída
  //    falhava quando um insumo sem efeito na conta (a obra escrita de outro
  //    jeito) quebrava uma coluna que já batia (dados reais de 09/10).
  const tentativas =
    ruido.length < diferentes.length ? [trocar(ruido), trocar(diferentes)] : [trocar(ruido)];
  for (const r of REGRAS_CONHECIDAS) {
    if (!r.aplica(e.sharepoint)) continue;
    const ignorar = new Set<CalcId>(r.ignora ?? []);
    if (!tentativas.some((t) => fecha(r.ajustar ? r.ajustar(t) : t, ignorar))) continue;
    if (r.confere && !r.confere(e.sharepoint.calc)) continue;
    return {
      difere,
      motivo: {
        chave: `regra:${r.id}`,
        tipo: "regra",
        insumos: diferentes,
        regra: r.id,
        onde: "decisao",
      },
    };
  }

  // 3b. A CLASSIFICAÇÃO da função (1.3.0). O "Considerar" do SharePoint sai do
  //     cadastro de Funções do próprio sistema, pelo nome: quando a função é a
  //     mesma dos dois lados, ele é igual por construção, e o "Considerar"
  //     errado no cadastro — ou uma linha que o SharePoint calcula como outra
  //     classificação — caía em "sem motivo". Na conferência de 25/10: 36
  //     conexos de "Direção - Base Elenco" com o Considerar de direção simples,
  //     e 12 de "Diretor" que o SharePoint calcula como base elenco.
  for (const alvo of Object.keys(CONSIDERAR_ROTULO)) {
    if (alvo === base.considerar) continue;
    const comAlvo = (t: CalculadosInput) =>
      ({ ...t, considerar: alvo }) as unknown as CalculadosInput;
    if (!tentativas.some((t) => fecha(comAlvo(t)))) continue;
    const funcao = (e.sharepoint.funcao ?? "").trim() || "(sem função)";
    return {
      difere,
      motivo: {
        chave: `funcao:${alvo}:${funcao}`,
        tipo: "funcao",
        insumos: [],
        funcao,
        considerarSistema: base.considerar ?? undefined,
        considerarSharepoint: alvo,
        onde: "dados",
      },
    };
  }

  // 4. Só o arredondamento da última casa: os dados são os mesmos e a diferença
  //    não chega a 0,000001 (o cálculo do Excel e o do sistema empatam na 10ª
  //    casa e cada um arredonda para um lado). Fica listado, com nome — não some.
  //    Desde a 1.3.0 só o Perc. Calculado chega aqui: nas colunas em R$ essa
  //    diferença fica abaixo do meio centavo e o conexo já conta como igual.
  const textoDifere = difere.some((c) => CALCULADAS_TEXTO.has(c));
  const maior = Math.max(
    0,
    ...difere
      .filter((c) => !CALCULADAS_TEXTO.has(c))
      .map((c) => Math.abs(comoNumero(e.sistema.calc[c]) - comoNumero(e.sharepoint.calc[c]))),
  );
  if (!textoDifere && maior < LIMITE_ARREDONDAMENTO)
    return {
      difere,
      motivo: { chave: "arredondamento", tipo: "arredondamento", insumos: [], onde: "precisao" },
    };

  // 5. Nada explica.
  return {
    difere,
    motivo: {
      chave: "nao_explicado",
      tipo: "nao_explicado",
      // Os que diferem de verdade primeiro: o exemplo do cartão mostra o
      // primeiro, e um que só difere além da 10ª casa (a Variação, quase
      // sempre) aparecia com os dois lados iguais na tela (1.4.0).
      insumos: [...reais, ...ruido],
      onde: "analisar",
    },
  };
}

/** Efeito do conexo por coluna numérica que difere: sistema − SharePoint. */
export function efeitoDoConexo(
  e: ConexoParaConferir,
  difere: readonly CalcId[],
): Partial<Record<CalcId, number>> {
  const out: Partial<Record<CalcId, number>> = {};
  for (const c of difere) {
    if (CALCULADAS_TEXTO.has(c)) continue;
    out[c] = comoNumero(e.sistema.calc[c]) - comoNumero(e.sharepoint.calc[c]);
  }
  return out;
}

// ── Textos ─────────────────────────────────────────────────────────────────
//
// O que a tela diz de cada motivo. Escrito para quem usa o sistema no dia a
// dia (decisão de 15/10): sem "insumo", sem "Δ", sempre com o que fazer.

const ROTULO_INSUMO: Partial<Record<keyof CalculadosInput, string>> = {
  considerar: "Forma de Participação",
};

export function rotuloDoInsumo(k: keyof CalculadosInput): string {
  return ROTULO_INSUMO[k] ?? COLUNA_DO_CAMPO.get(k as InsumoSp)?.rotulo ?? k;
}

/** Valor de um insumo como a tela o mostra. `variacao` é fração; vira %. */
export function formatarInsumo(k: keyof CalculadosInput, v: unknown): string {
  if (v === null || v === undefined || v === "") return "em branco";
  if (INSUMOS_TEXTO.has(k)) return String(v);
  const n = comoNumero(v);
  const fmt = (x: number, max = 4) =>
    x.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: max });
  if (k === "variacao") return `${fmt(n * 100)}%`;
  if (k.startsWith("percSobre")) return `${fmt(n)}%`;
  if (k === "numeroCapitulos" || k === "capitulosReexibidos") return fmt(n, 6);
  return fmt(n, 2);
}

const LISTA = (n: number) =>
  `Baixe a lista ${n === 1 ? "do conexo" : `dos ${n.toLocaleString("pt-BR")} conexos`}.`;

const ONDE_PASSOS: Record<
  "planilha" | "sistema" | "dados",
  (campo: string, n: number) => string[]
> = {
  planilha: (campo, n) => [
    LISTA(n),
    `Corrija ${campo} como está no SharePoint.`,
    "Importe a lista como atualização e confira de novo.",
  ],
  sistema: (campo, n) => [
    LISTA(n),
    `Corrija ${campo} desses conexos na grade de Conexos.`,
    "Confira de novo.",
  ],
  dados: (campo, n) => [
    LISTA(n),
    `Corrija ${campo} como está no SharePoint, na planilha de importação ou direto na grade.`,
    "Confira de novo.",
  ],
};

/**
 * Os passos do motivo que tem planilha de correção (1.2.2): ela já vem com o
 * valor do SharePoint, então a pessoa confere em vez de digitar.
 */
const PASSOS_CORRECAO = (
  n: number,
  vazioNoSharepoint: boolean,
  compartilhado = false,
): string[] => [
  `Baixe ${n === 1 ? "o conexo já corrigido" : `os ${n.toLocaleString("pt-BR")} conexos já corrigidos`}: as células em verde já vêm com o valor do SharePoint.`,
  vazioNoSharepoint
    ? "As células em amarelo estão em branco no SharePoint: confira cada uma. Se o valor do sistema estiver certo, a correção é no SharePoint."
    : "Confira as células em verde (o comentário de cada uma mostra o valor antigo).",
  ...(compartilhado
    ? [
        // Texto da 1.2.3, quando os Capítulos reexibidos eram da reexibição.
        // Dormente desde a 1.3.0 (ver `COMPARTILHADOS_PELA_PLANILHA`).
        "Este insumo é de um cadastro compartilhado: o valor importado vale para todos os conexos dele. Vem em amarelo quando o cadastro tem outros conexos ou valores diferentes no SharePoint; decida antes de importar.",
      ]
    : []),
  "Importe a planilha como atualização e confira de novo.",
];

export interface TextoMotivo {
  titulo: string;
  explicacao: string;
  comoCorrigir: string[];
}

/** Título, explicação e passos de um motivo, para `linhas` conexos. */
export function descreverMotivo(m: MotivoDoConexo, linhas: number): TextoMotivo {
  const qtd = `${linhas.toLocaleString("pt-BR")} ${linhas === 1 ? "conexo" : "conexos"}`;
  if (m.tipo === "regra") {
    const r = REGRAS_CONHECIDAS.find((x) => x.id === m.regra);
    return {
      titulo: r?.titulo ?? "Regra do SharePoint",
      explicacao: `${qtd}. ${r?.explicacao ?? ""}`.trim(),
      comoCorrigir: r?.comoCorrigir ?? [],
    };
  }
  if (m.tipo === "funcao") {
    const f = `“${m.funcao ?? ""}”`;
    const sis = CONSIDERAR_ROTULO[m.considerarSistema ?? ""] ?? "em branco";
    const sp = CONSIDERAR_ROTULO[m.considerarSharepoint ?? ""] ?? m.considerarSharepoint ?? "";
    return {
      titulo: `${f}: o SharePoint calcula como ${sp}`,
      explicacao:
        `${qtd}. No sistema, a função ${f} está com o Considerar “${sis}”. ` +
        `Calculando como “${sp}”, a conta bate com o SharePoint.`,
      comoCorrigir: [
        LISTA(linhas),
        `Se todos os conexos de ${f} devem ser calculados como “${sp}”, mude o Considerar ` +
          "da função em Cadastros › Funções: o sistema recalcula os conexos dela.",
        "Se só estes conexos são exceção, troque a função deles na grade de Conexos por uma " +
          `com o Considerar “${sp}”, ou corrija o cálculo no SharePoint.`,
      ],
    };
  }
  if (m.tipo === "venda_sem_instrumento") {
    return {
      titulo: "Venda sem Instrumento de Licenciamento",
      explicacao:
        `${qtd}. O SharePoint tem a venda (o cliente e a Venda Bruta), mas a linha da carga veio ` +
        "sem Instrumento de Licenciamento: sem ele a importação não cria o contrato de venda, e o " +
        "Valor Bruto fica zero.",
      comoCorrigir: [
        LISTA(linhas),
        "Preencha o Instrumento de Licenciamento desses conexos (o número do contrato, ou “s/n”) " +
          "na planilha da carga e importe de novo. A Carga corrigida faz isso.",
        "Preencha também no SharePoint, para a próxima extração não trazer o mesmo erro.",
      ],
    };
  }
  if (m.tipo === "venda_bruta_sem_contrato") {
    return {
      titulo: "Venda Bruta numa reexibição, sem contrato de venda",
      explicacao:
        `${qtd}. São linhas de Reexibição em que o SharePoint tem Venda Bruta, mas não há contrato ` +
        "de venda (a linha não tem Instrumento de Licenciamento). O sistema guarda a Venda Bruta no " +
        "contrato de venda, então ela não entra. Só o Valor Bruto e o Valor Líquido mudam: o valor a " +
        "pagar da reexibição é o mesmo nos dois lados.",
      comoCorrigir: [
        LISTA(linhas),
        "Confira a Venda Bruta dessas linhas no SharePoint: numa reexibição ela normalmente fica em " +
          "branco. Se está lá por engano, apague.",
        "Se ela é mesmo de uma venda, preencha o Instrumento de Licenciamento na planilha da carga e " +
          "no SharePoint, e importe de novo.",
      ],
    };
  }
  if (m.tipo === "arredondamento") {
    return {
      titulo: "Arredondamento na última casa decimal",
      explicacao:
        `${qtd}. Os dados são os mesmos nos dois lados e a diferença é menor que 0,000001: ` +
        "o Excel e o sistema arredondam a 10ª casa decimal cada um para um lado.",
      comoCorrigir: ["Não há dado errado: é só o arredondamento da última casa decimal."],
    };
  }
  if (m.tipo === "nao_explicado") {
    return {
      titulo: "Diferença sem motivo identificado",
      explicacao:
        `${qtd}. Os dados usados no cálculo são iguais nos dois lados, ou a troca deles não ` +
        "fecha a conta: o SharePoint calcula estes conexos de outro jeito.",
      comoCorrigir: [
        LISTA(linhas),
        "Compare, para estes conexos, a fórmula da planilha do SharePoint com a do sistema.",
      ],
    };
  }
  const onde = m.onde === "planilha" || m.onde === "sistema" ? m.onde : "dados";
  if (m.tipo === "combinacao") {
    const nomes = m.insumos.map(rotuloDoInsumo);
    const lista =
      nomes.length === 2
        ? `${nomes[0]} e ${nomes[1]}`
        : `${nomes.slice(0, -1).join(", ")} e ${nomes.at(-1)}`;
    return {
      titulo: `${lista} estão diferentes do SharePoint`,
      explicacao: `${qtd}. Nenhum dos dois sozinho explica a diferença; juntos, explicam.`,
      comoCorrigir: temCorrecaoPelaPlanilha(m)
        ? PASSOS_CORRECAO(linhas, false, insumosCompartilhados(m).length > 0)
        : ONDE_PASSOS[onde](lista, linhas),
    };
  }
  const k = m.insumos[0];
  const campo = rotuloDoInsumo(k);
  const a = `a ${campo}`;
  const naPlanilha = m.onde === "planilha";
  const titulos: Record<PadraoInsumo, string> = {
    em_branco: naPlanilha
      ? `${cap(a)} ficou em branco na planilha importada`
      : `${cap(a)} está em branco no sistema`,
    vazio_no_sharepoint: `${cap(a)} está em branco no SharePoint`,
    cem_vezes_maior: `${cap(a)} está 100 vezes maior que no SharePoint`,
    cem_vezes_menor: `${cap(a)} está 100 vezes menor que no SharePoint`,
    arredondado: `${cap(a)} está arredondada no sistema`,
    mais_casas: `${cap(a)} do SharePoint tem mais casas decimais que o sistema guarda`,
    diferente: `${cap(a)} está diferente do SharePoint`,
  };
  const explicacoes: Record<PadraoInsumo, string> = {
    em_branco: `Em ${qtd} o SharePoint tem ${a} preenchida e o sistema não. Corrigindo isto, a diferença desaparece.`,
    vazio_no_sharepoint: `Em ${qtd} o sistema tem ${a} preenchida e o SharePoint não.`,
    cem_vezes_maior: `Em ${qtd} o valor parece ter entrado como percentual no lugar da fração (2,32% virou 232%).`,
    cem_vezes_menor: `Em ${qtd} o valor parece ter entrado como fração no lugar do percentual.`,
    arredondado: `Em ${qtd} o SharePoint tem um número com casas decimais e o sistema o número inteiro.`,
    mais_casas: `Em ${qtd}. O sistema guarda ${a} com 10 casas decimais e o SharePoint com todas. A diferença é menor que um centavo por conexo.`,
    diferente: `Em ${qtd}. Corrigindo ${a}, a diferença desaparece.`,
  };
  const passos = temCorrecaoPelaPlanilha(m)
    ? PASSOS_CORRECAO(
        linhas,
        m.padrao === "vazio_no_sharepoint",
        insumosCompartilhados(m).length > 0,
      )
    : m.padrao === "mais_casas"
      ? [
          "Não há dado errado: é a precisão com que cada um guarda o número.",
          `Para bater até a última casa, use no SharePoint ${a} com 10 casas decimais.`,
        ]
      : m.padrao === "vazio_no_sharepoint"
        ? [
            LISTA(linhas),
            `Confira ${a} desses conexos no SharePoint: se estiver certa no sistema, a correção é lá.`,
          ]
        : ONDE_PASSOS[onde](a, linhas);
  return {
    titulo: titulos[m.padrao ?? "diferente"],
    explicacao: explicacoes[m.padrao ?? "diferente"],
    comoCorrigir: passos,
  };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * O motivo tem planilha de correção: a mesma regra de `temPlanilhaDeCorrecao`
 * (que decide pela chave, para valer também nas conferências já gravadas),
 * sobre o motivo ainda em memória.
 */
export function temCorrecaoPelaPlanilha(m: MotivoDoConexo): boolean {
  return temPlanilhaDeCorrecao({ chave: m.chave, insumos: m.insumos });
}

/**
 * A "planilha já corrigida" da 1.1.15 (só ID e colunas corrigidas). Fica para o
 * campo `corrigivel` gravado no motivo; a tela usa `temPlanilhaDeCorrecao`.
 */
export function ehCorrigivel(m: MotivoDoConexo): boolean {
  return (
    (m.tipo === "insumo" || m.tipo === "combinacao") &&
    m.padrao !== "vazio_no_sharepoint" &&
    m.padrao !== "mais_casas" &&
    m.insumos.every((k) => k in CORRIGIVEIS_PELA_PLANILHA)
  );
}

export type { Calculados };

/** Os conexos que só existem de um lado. */
export function descreverSoUmLado(
  chave: "so_sharepoint:excluido" | "so_sharepoint" | "so_sistema",
  linhas: number,
): TextoMotivo & { onde: OndeCorrigir } {
  const qtd = `${linhas.toLocaleString("pt-BR")} ${linhas === 1 ? "conexo" : "conexos"}`;
  if (chave === "so_sharepoint:excluido")
    return {
      titulo: `${linhas === 1 ? "1 conexo foi excluído" : `${qtd} foram excluídos`} no sistema`,
      explicacao:
        `${qtd} do SharePoint não ${linhas === 1 ? "está" : "estão"} no sistema porque ` +
        `${linhas === 1 ? "foi excluído" : "foram excluídos"}. O número de um conexo excluído não volta a ser usado.`,
      comoCorrigir: [
        LISTA(linhas),
        "Se a exclusão foi intencional, retire as linhas do SharePoint. Se não, importe-as de novo com o ID em branco.",
      ],
      onde: "dados",
    };
  if (chave === "so_sharepoint")
    return {
      titulo: `${qtd} ${linhas === 1 ? "está" : "estão"} no SharePoint e não no sistema`,
      explicacao: `O SharePoint tem ${qtd} com ID que o sistema não conhece.`,
      comoCorrigir: [
        LISTA(linhas),
        "Importe estas linhas, ou confira se o ID está certo no SharePoint.",
      ],
      onde: "dados",
    };
  return {
    titulo: `${qtd} ${linhas === 1 ? "está" : "estão"} no sistema e não no SharePoint`,
    explicacao: `O sistema tem ${qtd} das mesmas origens que não aparecem na planilha do SharePoint.`,
    comoCorrigir: [
      LISTA(linhas),
      "Confira se estas linhas faltam no SharePoint ou se sobram no sistema.",
    ],
    onde: "dados",
  };
}
