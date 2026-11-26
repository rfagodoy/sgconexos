/**
 * RF007 — explicação didática das colunas calculadas.
 *
 * FONTE ÚNICA do texto que descreve cada fórmula. Três consumidores leem daqui,
 * e é isso que garante que a descrição na tela e a descrição no Excel sejam
 * literalmente a mesma frase:
 *
 *   1. tela  — hover no ícone de calculadora (fórmula genérica da coluna)
 *   2. tela  — clique no ícone (memória de cálculo COM os números da linha)
 *   3. Excel — comentário na célula do cabeçalho + aba "Dicionário"
 *
 * ⚠️ Este módulo DESCREVE o cálculo, não o executa. Quem calcula é
 * `calculados.ts` (espelhado em T-SQL por `columns-sql.ts`, com a paridade
 * checada por `npm run check:rf007`). Mudar uma fórmula lá e esquecer daqui não
 * quebra nenhum teste — só faz a tela mentir. Alterou o cálculo, alterou o texto.
 *
 * A memória de cálculo (`memoriaDe`) é a exceção deliberada: ela não redigita as
 * fórmulas, ela CHAMA `computeCalculados` e formata os operandos. Assim o número
 * que a tela explica é, por construção, o mesmo que a grade exibe.
 */
import type { CalculadosInput } from "./calculados";
import { DIRETOR_BASE_ELENCO, computeCalculados } from "./calculados";

export interface FormulaDidatica {
  /** Rótulo da coluna, como aparece na grade e no cabeçalho da planilha. */
  titulo: string;
  /** A fórmula em uma linha, em termos de negócio (não de código). */
  formula: string;
  /**
   * Ramos condicionais, quando o cálculo tem mais de um caminho. Cada item é um
   * par "condição → resultado" já redigido.
   */
  condicoes?: string[];
  /** Ressalva relevante (divisão por zero, arredondamento, origem do dado). */
  nota?: string;
}

/**
 * Convenções que valem para TODAS as colunas. Repetidas no topo da aba
 * "Dicionário" da planilha e disponíveis no painel da tela.
 */
export const CONVENCOES: string[] = [
  "Percentuais são digitados como número inteiro (15 = 15%); o sistema divide por 100 ao aplicar.",
  "Qualquer operando vazio ou inválido é tratado como 0.",
  "Nenhuma etapa é arredondada: cada valor é guardado cheio, com todas as casas, e a grade só exibe 2 casas. Os totais somam os valores cheios.",
  'A classificação usa o campo "Considerar função" (Elenco artístico / Direção-criação / Direção-criação – Base elenco), não o nome da função.',
  'Comparações de texto usam os nomes cadastrados (Origem da despesa: "Venda", "Reexibição Parcial - Cláusula"; Situação: "Pago"), sem diferenciar maiúsculas de minúsculas.',
];

/**
 * As 21 colunas que exibem o ícone de calculadora: as 19 do RF007 mais as duas
 * do contrato de venda, que também são derivadas e nunca digitadas.
 */
export const FORMULAS: Record<string, FormulaDidatica> = {
  // ── RF007, na ordem de dependência ────────────────────────────────────────
  origemUnificada: {
    titulo: "Origem Unificada",
    formula: "Descrição da origem do conexo, montada a partir da Origem da Despesa.",
    condicoes: [
      'Origem da Despesa = "Venda": <Origem> de <Obra> para <Cliente>, Ctr. <Instrumento de licenciamento>.',
      "Caso contrário: <Origem> de <Obra> em <Data da Reexibição, em DD/MM/AAAA>.",
    ],
    nota: 'Cliente vazio vira "—" e instrumento vazio vira "s/n".',
  },
  tipoParticipacao: {
    titulo: "Tipo de Participação",
    formula: 'Classificação da participação a partir de "Considerar função".',
    condicoes: ['"Considerar função" = Elenco artístico: "Elenco".', 'Caso contrário: "Direção".'],
  },
  valorBrutoReais: {
    titulo: "Valor Bruto - R$",
    formula: "Venda Bruta × Taxa de Conversão",
    nota: "A Venda Bruta é do contrato de venda; a Taxa de Conversão é deste conexo.",
  },
  valorLiquidoRepasse: {
    titulo: "Valor Líquido - Repasse",
    formula: "Valor Bruto - R$ − Deduções",
    nota: "As Deduções são deste conexo.",
  },
  percCalculado: {
    titulo: "Perc. Calculado",
    formula: "Total/Média – Aplicação/Período contratual ÷ Total Pago - Elenco",
    nota: "Se o Total Pago - Elenco for 0, o resultado é 0. É uma razão, não um valor monetário. O Total Pago - Elenco é deste conexo.",
  },
  valorPagarVendaElenco: {
    titulo: "Valor a Pagar - Venda (Elenco)",
    formula: "(% sobre Venda) × Perc. Calculado × Valor Líquido - Repasse",
    condicoes: [
      '"Considerar função" = Elenco artístico: aplica a fórmula.',
      "Qualquer função de direção: 0.",
    ],
  },
  valorPagarVendaDirCriacao: {
    titulo: "Valor a Pagar - Venda (Dir / Criação)",
    formula: "(% sobre Venda) × Valor Líquido - Repasse",
    condicoes: [
      '"Considerar função" = Direção-criação – Base elenco: (% sobre Venda) × Perc. Calculado × Valor Líquido - Repasse.',
      'Diretor ou Diretora de "Os Dez Mandamentos - Filme": a mesma conta do Base elenco, com o Perc. Calculado.',
      '"Considerar função" = Elenco artístico: 0.',
      "Direção-criação comum: (% sobre Venda) × Valor Líquido - Repasse.",
    ],
  },
  valorPagarReexibicao: {
    titulo: "Valor a Pagar - Reexibição",
    formula: "(% sobre Reexibição) × Total/Média – Aplicação/Período contratual",
    condicoes: ['Origem da Despesa = "Venda": 0.'],
  },
  valorPagarReexibicaoMedia: {
    titulo: "Valor a Pagar - Reexibição (Média)",
    formula: "(% sobre Reexibição) × Média Últimas 12 Retribuições - Aplicação",
    condicoes: ['Origem da Despesa = "Venda": 0.'],
  },
  valorPagarReexibicaoParcial: {
    titulo: "Valor a Pagar - Reexibição (Parcial)",
    formula:
      "(Total/Média – Aplicação/Período contratual ÷ Número de Capítulos) × Capítulos Reexibidos × (% sobre Reexibição Parcial)",
    condicoes: [
      'Origem da Despesa = "Reexibição Parcial - Cláusula": (% sobre Reexibição Parcial) × Valor Retribuição Mensal.',
      "Caso contrário: aplica a fórmula por capítulos.",
    ],
    nota: "Se o Número de Capítulos for 0, o resultado é 0. O Número de Capítulos é da obra; os Capítulos Reexibidos são deste conexo.",
  },
  totalPagarReexibicao: {
    titulo: "Total a Pagar - Reexibição",
    formula:
      "Valor a Pagar - Reexibição (Média) + Valor a Pagar - Reexibição (Parcial) + Valor a Pagar - Reexibição",
  },
  totalPagarVenda: {
    titulo: "Total a Pagar - Venda",
    formula: "Valor a Pagar - Venda (Dir / Criação) + Valor a Pagar - Venda (Elenco)",
  },
  valorVariacaoReexibicao: {
    titulo: "Valor da Variação - Reexibição",
    formula: "Variação × Total a Pagar - Reexibição",
    nota: "A Variação é digitada em percentual, como os outros percentuais (20,71 = 20,71%); o sistema divide por 100 ao aplicar.",
  },
  valorVariacaoVenda: {
    titulo: "Valor da Variação - Venda",
    formula: "Variação × Total a Pagar - Venda",
    nota: "A Variação é digitada em percentual, como os outros percentuais (20,71 = 20,71%); o sistema divide por 100 ao aplicar.",
  },
  valorAtualizadoReexibicao: {
    titulo: "Valor Atualizado - Reexibição",
    formula: "Total a Pagar - Reexibição + Valor da Variação - Reexibição",
  },
  valorAtualizadoVenda: {
    titulo: "Valor Atualizado - Venda",
    formula: "Total a Pagar - Venda + Valor da Variação - Venda",
  },
  dcOriginal: {
    titulo: "D.C. Original",
    formula: "Total a Pagar - Reexibição + Total a Pagar - Venda",
  },
  dcEmAberto: {
    titulo: "D.C. em Aberto",
    formula: "Total a Pagar - Reexibição + Total a Pagar - Venda",
    condicoes: ['Situação = "Pago": 0.', "Qualquer outra situação: aplica a fórmula."],
  },
  dcPagos: {
    titulo: "D.C. Pagos",
    formula: "Valor Atualizado - Reexibição + Valor Atualizado - Venda",
    condicoes: ['Situação = "Pago": aplica a fórmula.', "Qualquer outra situação: 0."],
  },
};

export function formulaDe(colId: string): FormulaDidatica | undefined {
  return FORMULAS[colId];
}

/**
 * Nota do cabeçalho da planilha — o texto INTEIRO, quebrado à mão.
 *
 * O ExcelJS grava a caixa de comentário com tamanho fixo no próprio código
 * (`width:97.8pt;height:59.1pt` em `vml-shape-xform.js`), sem parâmetro nem API
 * para mudar, e o Excel corta o que não couber — em vez de rolar ou expandir.
 * Por isso a nota já nasceu truncada, com a última linha mandando o leitor para
 * a aba "Dicionário".
 *
 * O truncamento acabou: `export-xlsx.ts` reescreve a geometria da caixa no VML
 * depois que o ExcelJS grava o arquivo, dimensionando-a a partir DESTE texto.
 * O contrato entre os dois é a quebra de linha: aqui as linhas saem prontas,
 * com no máximo `NOTA_COLUNAS` caracteres, e lá a caixa é dimensionada contando
 * essas linhas. Mexer na largura sem mexer no cálculo da caixa volta a cortar.
 */
export const NOTA_COLUNAS = 64;

/** Quebra em linhas de no máximo `largura`, respeitando as palavras. */
function quebrar(texto: string, largura: number): string[] {
  const linhas: string[] = [];
  let atual = "";
  for (const palavra of texto.split(/\s+/).filter(Boolean)) {
    if (!atual.length) {
      atual = palavra;
    } else if (atual.length + 1 + palavra.length <= largura) {
      atual += ` ${palavra}`;
    } else {
      linhas.push(atual);
      atual = palavra;
    }
  }
  if (atual) linhas.push(atual);
  return linhas;
}

export function notaPlanilha(colId: string): string {
  const formula = FORMULAS[colId];
  if (!formula) return "";

  const linhas = [
    ...quebrar(formula.titulo, NOTA_COLUNAS),
    "Calculado pelo sistema — não editável.",
    "",
    ...quebrar(`= ${formula.formula}`, NOTA_COLUNAS),
  ];

  // Condições e observação entram na íntegra: são justamente a parte que antes
  // ficava só na aba "Dicionário" e que o usuário não via ao passar o mouse.
  if (formula.condicoes?.length) {
    linhas.push("");
    for (const condicao of formula.condicoes)
      linhas.push(...quebrar(`• ${condicao}`, NOTA_COLUNAS));
  }
  if (formula.nota) linhas.push("", ...quebrar(formula.nota, NOTA_COLUNAS));

  return linhas.join("\n");
}

// ─────────────────────────────────────────────────────────────────────────────
// Memória de cálculo — a fórmula com os números REAIS da linha
// ─────────────────────────────────────────────────────────────────────────────

/** Valor monetário: 2 casas fixas, como a grade exibe. */
function num(valor: number | null | undefined, casas = 2): string {
  if (typeof valor !== "number" || !Number.isFinite(valor)) return "0,00";
  return valor.toLocaleString("pt-BR", {
    minimumFractionDigits: casas,
    maximumFractionDigits: casas,
  });
}

/**
 * FATOR de uma multiplicação/divisão (taxa de conversão, nº de capítulos,
 * percentual). Mostra a precisão real, sem casas decimais sobrando.
 *
 * Por que não usar `num`: uma taxa de 5,4321 exibida como "5,43" produz uma
 * conta que NÃO fecha na tela — "893.495,00 × 5,43 = 4.853.554,19" faz o
 * usuário desconfiar do sistema quando o errado é o arredondamento do texto.
 * A memória de cálculo só serve se a conta puder ser conferida na mão.
 */
function fator(valor: number | null | undefined): string {
  if (typeof valor !== "number" || !Number.isFinite(valor)) return "0";
  return valor.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 8 });
}

/** Percentual digitado como inteiro: exibe "15%" e explicita a divisão por 100. */
function pctTxt(valor: number | null | undefined): string {
  return `${fator(valor)}%`;
}

export interface MemoriaCalculo {
  /** Passos legíveis, em ordem. Vazio quando a coluna não tem memória numérica. */
  passos: string[];
  /** O resultado já formatado, igual ao que a grade exibe. */
  resultado: string;
  /** Motivo de o valor ser zero por regra (e não por conta). */
  motivo?: string;
}

/**
 * Monta a memória de cálculo de UMA coluna para UMA linha.
 *
 * Chama `computeCalculados` para obter os valores — não recalcula nada por
 * fora. Se a fórmula mudar em `calculados.ts`, os NÚMEROS aqui acompanham
 * sozinhos; só o texto que descreve os passos precisa de manutenção.
 */
export function memoriaDe(colId: string, i: CalculadosInput): MemoriaCalculo {
  const calculados = computeCalculados(i);
  const eq = (texto: string | null | undefined, esperado: string) =>
    (texto ?? "").trim().toUpperCase() === esperado.trim().toUpperCase();
  const isElenco = i.considerar === "ELENCO_ARTISTICO";
  const isBaseElenco = i.considerar === "DIRECAO_CRIACAO_BASE_ELENCO";
  const isDiretorDaObra =
    eq(i.obra, DIRETOR_BASE_ELENCO.obra) &&
    DIRETOR_BASE_ELENCO.funcoes.some((funcao) => eq(i.funcao, funcao));
  const isVenda = eq(i.origemDespesaNome, "Venda");
  const isParcial = eq(i.origemDespesaNome, "Reexibição Parcial - Cláusula");
  const isPago = eq(i.situacaoNome, "Pago");

  switch (colId) {
    case "tipoParticipacao":
      return {
        passos: [`"Considerar função" = ${i.considerar ?? "(vazio)"}`],
        resultado: calculados.tipoParticipacao,
      };

    case "origemUnificada":
      return {
        passos: [
          `Origem da Despesa = ${i.origemDespesaNome || "(vazio)"}`,
          isVenda
            ? `Obra = ${i.obra || "—"} · Cliente = ${i.cliente || "—"} · Ctr. = ${i.instrumentoLicenciamento || "s/n"}`
            : `Obra = ${i.obra || "—"} · Data da reexibição = ${i.dataReexibicao ?? "(vazia)"}`,
        ],
        resultado: calculados.origemUnificada,
      };

    case "valorBrutoReais":
      return {
        passos: [
          `${num(i.vendaBruta)} × ${fator(i.taxaConversao)} = ${num(calculados.valorBrutoReais)}`,
        ],
        resultado: num(calculados.valorBrutoReais),
      };

    case "valorLiquidoRepasse":
      return {
        passos: [
          `${num(calculados.valorBrutoReais)} − ${num(i.deducoes)} = ${num(calculados.valorLiquidoRepasse)}`,
        ],
        resultado: num(calculados.valorLiquidoRepasse),
      };

    case "percCalculado":
      if ((i.totalPagoElenco ?? 0) === 0) {
        return {
          passos: [`Total Pago - Elenco = ${num(i.totalPagoElenco)}`],
          resultado: num(calculados.percCalculado, 9),
          motivo: "Total Pago - Elenco é 0, então o resultado é 0 por regra (sem divisão).",
        };
      }
      return {
        passos: [
          `${num(i.totalMediaAplicacaoPeriodo)} ÷ ${num(i.totalPagoElenco)} = ${num(calculados.percCalculado, 9)}`,
        ],
        resultado: num(calculados.percCalculado, 9),
      };

    case "valorPagarVendaElenco":
      if (!isElenco) {
        return {
          passos: [],
          resultado: num(calculados.valorPagarVendaElenco),
          motivo: 'A função não é "Elenco artístico", então esta coluna é 0 por regra.',
        };
      }
      return {
        passos: [
          `${pctTxt(i.percSobreVenda)} ÷ 100 × ${num(calculados.percCalculado, 9)} × ${num(calculados.valorLiquidoRepasse)} = ${num(calculados.valorPagarVendaElenco)}`,
        ],
        resultado: num(calculados.valorPagarVendaElenco),
      };

    case "valorPagarVendaDirCriacao":
      if (isElenco) {
        return {
          passos: [],
          resultado: num(calculados.valorPagarVendaDirCriacao),
          motivo: 'A função é "Elenco artístico", então esta coluna é 0 por regra.',
        };
      }
      if (isBaseElenco || isDiretorDaObra) {
        return {
          passos: [
            `${pctTxt(i.percSobreVenda)} ÷ 100 × ${num(calculados.percCalculado, 9)} × ${num(calculados.valorLiquidoRepasse)} = ${num(calculados.valorPagarVendaDirCriacao)}`,
          ],
          resultado: num(calculados.valorPagarVendaDirCriacao),
          motivo: isBaseElenco
            ? '"Base elenco" entra com o Perc. Calculado, como o elenco.'
            : `${i.funcao.trim()} de "${DIRETOR_BASE_ELENCO.obra}" entra com o Perc. Calculado, como o elenco (regra da planilha do cliente).`,
        };
      }
      return {
        passos: [
          `${pctTxt(i.percSobreVenda)} ÷ 100 × ${num(calculados.valorLiquidoRepasse)} = ${num(calculados.valorPagarVendaDirCriacao)}`,
        ],
        resultado: num(calculados.valorPagarVendaDirCriacao),
      };

    case "valorPagarReexibicao":
      if (isVenda) {
        return {
          passos: [],
          resultado: num(calculados.valorPagarReexibicao),
          motivo: 'A Origem da Despesa é "Venda", então esta coluna é 0 por regra.',
        };
      }
      return {
        passos: [
          `${pctTxt(i.percSobreReexibicao)} ÷ 100 × ${num(i.totalMediaAplicacaoPeriodo)} = ${num(calculados.valorPagarReexibicao)}`,
        ],
        resultado: num(calculados.valorPagarReexibicao),
      };

    case "valorPagarReexibicaoMedia":
      if (isVenda) {
        return {
          passos: [],
          resultado: num(calculados.valorPagarReexibicaoMedia),
          motivo: 'A Origem da Despesa é "Venda", então esta coluna é 0 por regra.',
        };
      }
      return {
        passos: [
          `${pctTxt(i.percSobreReexibicao)} ÷ 100 × ${num(i.mediaUltimas12)} = ${num(calculados.valorPagarReexibicaoMedia)}`,
        ],
        resultado: num(calculados.valorPagarReexibicaoMedia),
      };

    case "valorPagarReexibicaoParcial":
      if (isParcial) {
        return {
          passos: [
            `${pctTxt(i.percSobreReexibicaoParcial)} ÷ 100 × ${num(i.valorRetribuicaoMensal)} = ${num(calculados.valorPagarReexibicaoParcial)}`,
          ],
          resultado: num(calculados.valorPagarReexibicaoParcial),
          motivo: 'Origem "Reexibição Parcial - Cláusula" usa o Valor Retribuição Mensal.',
        };
      }
      if ((i.numeroCapitulos ?? 0) === 0) {
        return {
          passos: [`Número de Capítulos = ${fator(i.numeroCapitulos)}`],
          resultado: num(calculados.valorPagarReexibicaoParcial),
          motivo: "Número de Capítulos é 0, então o resultado é 0 por regra (sem divisão).",
        };
      }
      return {
        passos: [
          `(${num(i.totalMediaAplicacaoPeriodo)} ÷ ${fator(i.numeroCapitulos)}) × ${fator(i.capitulosReexibidos)} × ${pctTxt(i.percSobreReexibicaoParcial)} ÷ 100 = ${num(calculados.valorPagarReexibicaoParcial)}`,
        ],
        resultado: num(calculados.valorPagarReexibicaoParcial),
      };

    case "totalPagarReexibicao":
      return {
        passos: [
          `${num(calculados.valorPagarReexibicaoMedia)} + ${num(calculados.valorPagarReexibicaoParcial)} + ${num(calculados.valorPagarReexibicao)} = ${num(calculados.totalPagarReexibicao)}`,
        ],
        resultado: num(calculados.totalPagarReexibicao),
      };

    case "totalPagarVenda":
      return {
        passos: [
          `${num(calculados.valorPagarVendaDirCriacao)} + ${num(calculados.valorPagarVendaElenco)} = ${num(calculados.totalPagarVenda)}`,
        ],
        resultado: num(calculados.totalPagarVenda),
      };

    case "valorVariacaoReexibicao":
      return {
        passos: [
          `${fator(i.variacao)} × ${num(calculados.totalPagarReexibicao)} = ${num(calculados.valorVariacaoReexibicao)}`,
        ],
        resultado: num(calculados.valorVariacaoReexibicao),
      };

    case "valorVariacaoVenda":
      return {
        passos: [
          `${fator(i.variacao)} × ${num(calculados.totalPagarVenda)} = ${num(calculados.valorVariacaoVenda)}`,
        ],
        resultado: num(calculados.valorVariacaoVenda),
      };

    case "valorAtualizadoReexibicao":
      return {
        passos: [
          `${num(calculados.totalPagarReexibicao)} + ${num(calculados.valorVariacaoReexibicao)} = ${num(calculados.valorAtualizadoReexibicao)}`,
        ],
        resultado: num(calculados.valorAtualizadoReexibicao),
      };

    case "valorAtualizadoVenda":
      return {
        passos: [
          `${num(calculados.totalPagarVenda)} + ${num(calculados.valorVariacaoVenda)} = ${num(calculados.valorAtualizadoVenda)}`,
        ],
        resultado: num(calculados.valorAtualizadoVenda),
      };

    case "dcOriginal":
      return {
        passos: [
          `${num(calculados.totalPagarReexibicao)} + ${num(calculados.totalPagarVenda)} = ${num(calculados.dcOriginal)}`,
        ],
        resultado: num(calculados.dcOriginal),
      };

    case "dcEmAberto":
      if (isPago) {
        return {
          passos: [],
          resultado: num(calculados.dcEmAberto),
          motivo: 'A Situação é "Pago", então o valor em aberto é 0 por regra.',
        };
      }
      return {
        passos: [
          `${num(calculados.totalPagarReexibicao)} + ${num(calculados.totalPagarVenda)} = ${num(calculados.dcEmAberto)}`,
        ],
        resultado: num(calculados.dcEmAberto),
      };

    case "dcPagos":
      if (!isPago) {
        return {
          passos: [],
          resultado: num(calculados.dcPagos),
          motivo: 'A Situação não é "Pago", então o valor pago é 0 por regra.',
        };
      }
      return {
        passos: [
          `${num(calculados.valorAtualizadoReexibicao)} + ${num(calculados.valorAtualizadoVenda)} = ${num(calculados.dcPagos)}`,
        ],
        resultado: num(calculados.dcPagos),
      };

    default:
      return { passos: [], resultado: "" };
  }
}
