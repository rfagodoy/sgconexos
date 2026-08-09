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
import { computeCalculados } from "./calculados";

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
  "Valores monetários são arredondados para 2 casas, com o empate indo para longe do zero.",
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
  },
  valorLiquidoRepasse: {
    titulo: "Valor Líquido - Repasse",
    formula: "Valor Bruto - R$ − Deduções",
  },
  percCalculado: {
    titulo: "Perc. Calculado",
    formula: "Total/Média – Aplicação/Período contratual ÷ Total Pago - Elenco",
    nota: "Se o Total Pago - Elenco for 0, o resultado é 0. Não é arredondado: é uma razão, não um valor monetário.",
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
    nota: "Se o Número de Capítulos for 0, o resultado é 0.",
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
    nota: "A Variação é guardada como fração (0,20711189 = 20,71%) e entra direto na multiplicação, sem dividir por 100.",
  },
  valorVariacaoVenda: {
    titulo: "Valor da Variação - Venda",
    formula: "Variação × Total a Pagar - Venda",
    nota: "A Variação é guardada como fração (0,20711189 = 20,71%) e entra direto na multiplicação, sem dividir por 100.",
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

  // ── Contrato de venda: derivadas, mesma marca de calculadora ──────────────
  contratoVendaValorBruto: {
    titulo: "Valor bruto (Venda)",
    formula: "Venda Bruta × Taxa de Conversão",
    nota: "Contrato em BRL não converte: a taxa vale 1.",
  },
  contratoVendaValorLiquido: {
    titulo: "Valor líquido (Venda)",
    formula: "Valor bruto do contrato − Deduções",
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
  const f = FORMULAS[colId];
  if (!f) return "";

  const linhas = [
    ...quebrar(f.titulo, NOTA_COLUNAS),
    "Calculado pelo sistema — não editável.",
    "",
    ...quebrar(`= ${f.formula}`, NOTA_COLUNAS),
  ];

  // Condições e observação entram na íntegra: são justamente a parte que antes
  // ficava só na aba "Dicionário" e que o usuário não via ao passar o mouse.
  if (f.condicoes?.length) {
    linhas.push("");
    for (const c of f.condicoes) linhas.push(...quebrar(`• ${c}`, NOTA_COLUNAS));
  }
  if (f.nota) linhas.push("", ...quebrar(f.nota, NOTA_COLUNAS));

  return linhas.join("\n");
}

/**
 * Renderiza a descrição COMPLETA como texto puro. Usada na aba "Dicionário",
 * onde não há limite de tamanho.
 */
export function textoDidatico(colId: string): string {
  const f = FORMULAS[colId];
  if (!f) return "";
  const linhas = [`${f.titulo} — campo calculado pelo sistema (somente leitura).`, ""];
  linhas.push(`Cálculo: ${f.formula}`);
  if (f.condicoes?.length) {
    linhas.push("", "Condições:");
    for (const c of f.condicoes) linhas.push(`• ${c}`);
  }
  if (f.nota) linhas.push("", `Observação: ${f.nota}`);
  return linhas.join("\n");
}

// ─────────────────────────────────────────────────────────────────────────────
// Memória de cálculo — a fórmula com os números REAIS da linha
// ─────────────────────────────────────────────────────────────────────────────

/** Valor monetário: 2 casas fixas, como a grade exibe. */
function num(v: number | null | undefined, casas = 2): string {
  if (typeof v !== "number" || !Number.isFinite(v)) return "0,00";
  return v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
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
function fator(v: number | null | undefined): string {
  if (typeof v !== "number" || !Number.isFinite(v)) return "0";
  return v.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 8 });
}

/** Percentual digitado como inteiro: exibe "15%" e explicita a divisão por 100. */
function pctTxt(v: number | null | undefined): string {
  return `${fator(v)}%`;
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
  const c = computeCalculados(i);
  const eq = (a: string | null | undefined, b: string) =>
    (a ?? "").trim().toUpperCase() === b.trim().toUpperCase();
  const isElenco = i.considerar === "ELENCO_ARTISTICO";
  const isBaseElenco = i.considerar === "DIRECAO_CRIACAO_BASE_ELENCO";
  const isVenda = eq(i.origemDespesaNome, "Venda");
  const isParcial = eq(i.origemDespesaNome, "Reexibição Parcial - Cláusula");
  const isPago = eq(i.situacaoNome, "Pago");

  switch (colId) {
    case "tipoParticipacao":
      return {
        passos: [`"Considerar função" = ${i.considerar ?? "(vazio)"}`],
        resultado: c.tipoParticipacao,
      };

    case "origemUnificada":
      return {
        passos: [
          `Origem da Despesa = ${i.origemDespesaNome || "(vazio)"}`,
          isVenda
            ? `Obra = ${i.obra || "—"} · Cliente = ${i.cliente || "—"} · Ctr. = ${i.instrumentoLicenciamento || "s/n"}`
            : `Obra = ${i.obra || "—"} · Data da reexibição = ${i.dataReexibicao ?? "(vazia)"}`,
        ],
        resultado: c.origemUnificada,
      };

    case "valorBrutoReais":
      return {
        passos: [`${num(i.vendaBruta)} × ${fator(i.taxaConversao)} = ${num(c.valorBrutoReais)}`],
        resultado: num(c.valorBrutoReais),
      };

    case "valorLiquidoRepasse":
      return {
        passos: [`${num(c.valorBrutoReais)} − ${num(i.deducoes)} = ${num(c.valorLiquidoRepasse)}`],
        resultado: num(c.valorLiquidoRepasse),
      };

    case "percCalculado":
      if ((i.totalPagoElenco ?? 0) === 0) {
        return {
          passos: [`Total Pago - Elenco = ${num(i.totalPagoElenco)}`],
          resultado: num(c.percCalculado, 9),
          motivo: "Total Pago - Elenco é 0, então o resultado é 0 por regra (sem divisão).",
        };
      }
      return {
        passos: [
          `${num(i.totalMediaAplicacaoPeriodo)} ÷ ${num(i.totalPagoElenco)} = ${num(c.percCalculado, 9)}`,
        ],
        resultado: num(c.percCalculado, 9),
      };

    case "valorPagarVendaElenco":
      if (!isElenco) {
        return {
          passos: [],
          resultado: num(c.valorPagarVendaElenco),
          motivo: 'A função não é "Elenco artístico", então esta coluna é 0 por regra.',
        };
      }
      return {
        passos: [
          `${pctTxt(i.percSobreVenda)} ÷ 100 × ${num(c.percCalculado, 9)} × ${num(c.valorLiquidoRepasse)} = ${num(c.valorPagarVendaElenco)}`,
        ],
        resultado: num(c.valorPagarVendaElenco),
      };

    case "valorPagarVendaDirCriacao":
      if (isElenco) {
        return {
          passos: [],
          resultado: num(c.valorPagarVendaDirCriacao),
          motivo: 'A função é "Elenco artístico", então esta coluna é 0 por regra.',
        };
      }
      if (isBaseElenco) {
        return {
          passos: [
            `${pctTxt(i.percSobreVenda)} ÷ 100 × ${num(c.percCalculado, 9)} × ${num(c.valorLiquidoRepasse)} = ${num(c.valorPagarVendaDirCriacao)}`,
          ],
          resultado: num(c.valorPagarVendaDirCriacao),
          motivo: '"Base elenco" entra com o Perc. Calculado, como o elenco.',
        };
      }
      return {
        passos: [
          `${pctTxt(i.percSobreVenda)} ÷ 100 × ${num(c.valorLiquidoRepasse)} = ${num(c.valorPagarVendaDirCriacao)}`,
        ],
        resultado: num(c.valorPagarVendaDirCriacao),
      };

    case "valorPagarReexibicao":
      if (isVenda) {
        return {
          passos: [],
          resultado: num(c.valorPagarReexibicao),
          motivo: 'A Origem da Despesa é "Venda", então esta coluna é 0 por regra.',
        };
      }
      return {
        passos: [
          `${pctTxt(i.percSobreReexibicao)} ÷ 100 × ${num(i.totalMediaAplicacaoPeriodo)} = ${num(c.valorPagarReexibicao)}`,
        ],
        resultado: num(c.valorPagarReexibicao),
      };

    case "valorPagarReexibicaoMedia":
      if (isVenda) {
        return {
          passos: [],
          resultado: num(c.valorPagarReexibicaoMedia),
          motivo: 'A Origem da Despesa é "Venda", então esta coluna é 0 por regra.',
        };
      }
      return {
        passos: [
          `${pctTxt(i.percSobreReexibicao)} ÷ 100 × ${num(i.mediaUltimas12)} = ${num(c.valorPagarReexibicaoMedia)}`,
        ],
        resultado: num(c.valorPagarReexibicaoMedia),
      };

    case "valorPagarReexibicaoParcial":
      if (isParcial) {
        return {
          passos: [
            `${pctTxt(i.percSobreReexibicaoParcial)} ÷ 100 × ${num(i.valorRetribuicaoMensal)} = ${num(c.valorPagarReexibicaoParcial)}`,
          ],
          resultado: num(c.valorPagarReexibicaoParcial),
          motivo: 'Origem "Reexibição Parcial - Cláusula" usa o Valor Retribuição Mensal.',
        };
      }
      if ((i.numeroCapitulos ?? 0) === 0) {
        return {
          passos: [`Número de Capítulos = ${fator(i.numeroCapitulos)}`],
          resultado: num(c.valorPagarReexibicaoParcial),
          motivo: "Número de Capítulos é 0, então o resultado é 0 por regra (sem divisão).",
        };
      }
      return {
        passos: [
          `(${num(i.totalMediaAplicacaoPeriodo)} ÷ ${fator(i.numeroCapitulos)}) × ${fator(i.capitulosReexibidos)} × ${pctTxt(i.percSobreReexibicaoParcial)} ÷ 100 = ${num(c.valorPagarReexibicaoParcial)}`,
        ],
        resultado: num(c.valorPagarReexibicaoParcial),
      };

    case "totalPagarReexibicao":
      return {
        passos: [
          `${num(c.valorPagarReexibicaoMedia)} + ${num(c.valorPagarReexibicaoParcial)} + ${num(c.valorPagarReexibicao)} = ${num(c.totalPagarReexibicao)}`,
        ],
        resultado: num(c.totalPagarReexibicao),
      };

    case "totalPagarVenda":
      return {
        passos: [
          `${num(c.valorPagarVendaDirCriacao)} + ${num(c.valorPagarVendaElenco)} = ${num(c.totalPagarVenda)}`,
        ],
        resultado: num(c.totalPagarVenda),
      };

    case "valorVariacaoReexibicao":
      return {
        passos: [
          `${fator(i.variacao)} × ${num(c.totalPagarReexibicao)} = ${num(c.valorVariacaoReexibicao)}`,
        ],
        resultado: num(c.valorVariacaoReexibicao),
      };

    case "valorVariacaoVenda":
      return {
        passos: [`${fator(i.variacao)} × ${num(c.totalPagarVenda)} = ${num(c.valorVariacaoVenda)}`],
        resultado: num(c.valorVariacaoVenda),
      };

    case "valorAtualizadoReexibicao":
      return {
        passos: [
          `${num(c.totalPagarReexibicao)} + ${num(c.valorVariacaoReexibicao)} = ${num(c.valorAtualizadoReexibicao)}`,
        ],
        resultado: num(c.valorAtualizadoReexibicao),
      };

    case "valorAtualizadoVenda":
      return {
        passos: [
          `${num(c.totalPagarVenda)} + ${num(c.valorVariacaoVenda)} = ${num(c.valorAtualizadoVenda)}`,
        ],
        resultado: num(c.valorAtualizadoVenda),
      };

    case "dcOriginal":
      return {
        passos: [
          `${num(c.totalPagarReexibicao)} + ${num(c.totalPagarVenda)} = ${num(c.dcOriginal)}`,
        ],
        resultado: num(c.dcOriginal),
      };

    case "dcEmAberto":
      if (isPago) {
        return {
          passos: [],
          resultado: num(c.dcEmAberto),
          motivo: 'A Situação é "Pago", então o valor em aberto é 0 por regra.',
        };
      }
      return {
        passos: [
          `${num(c.totalPagarReexibicao)} + ${num(c.totalPagarVenda)} = ${num(c.dcEmAberto)}`,
        ],
        resultado: num(c.dcEmAberto),
      };

    case "dcPagos":
      if (!isPago) {
        return {
          passos: [],
          resultado: num(c.dcPagos),
          motivo: 'A Situação não é "Pago", então o valor pago é 0 por regra.',
        };
      }
      return {
        passos: [
          `${num(c.valorAtualizadoReexibicao)} + ${num(c.valorAtualizadoVenda)} = ${num(c.dcPagos)}`,
        ],
        resultado: num(c.dcPagos),
      };

    default:
      return { passos: [], resultado: "" };
  }
}
