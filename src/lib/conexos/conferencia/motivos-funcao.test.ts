/**
 * A classificação da função como motivo da conferência (1.3.0), com os números
 * reais da conferência de 25/10/2026.
 */
import { describe, expect, it } from "vitest";
import { computeCalculados, type CalculadosInput } from "../calculados";
import { analisarConexo, descreverMotivo } from "./motivos";
import type { CalcId } from "./tipos";

const COLUNAS: CalcId[] = [
  "valorBrutoReais",
  "valorLiquidoRepasse",
  "valorPagarVendaDirCriacao",
  "totalPagarVenda",
];

const venda = (i: Partial<CalculadosInput>): CalculadosInput => ({
  origemDespesaNome: "Venda",
  situacaoNome: "Pago",
  considerar: "DIRECAO_CRIACAO",
  funcao: "",
  obra: "Obra",
  cliente: "",
  instrumentoLicenciamento: "",
  dataReexibicao: null,
  vendaBruta: null,
  taxaConversao: null,
  deducoes: null,
  percSobreVenda: null,
  percSobreReexibicao: null,
  percSobreReexibicaoParcial: null,
  totalMediaAplicacaoPeriodo: null,
  totalPagoElenco: null,
  mediaUltimas12: null,
  valorRetribuicaoMensal: null,
  numeroCapitulos: null,
  capitulosReexibidos: null,
  variacao: null,
  ...i,
});

/** O sistema calcula com `sis`; o SharePoint traz `sp` (calculadas) e a função. */
const conferir = (sis: CalculadosInput, sp: Partial<Record<CalcId, number>>, funcao: string) =>
  analisarConexo({
    id: "1",
    obra: sis.obra,
    sistema: {
      insumos: sis,
      calc: computeCalculados(sis) as unknown as Record<CalcId, unknown>,
    },
    sharepoint: { insumos: { ...sis }, calc: sp, funcao },
    colunas: COLUNAS,
  });

describe("o Considerar da função explica a diferença", () => {
  it('"Direção - Base Elenco" com o Considerar de direção simples (conexo 105571)', () => {
    const sis = venda({
      obra: "Jesus",
      vendaBruta: 196000,
      taxaConversao: 3.78444897959184,
      percSobreVenda: 2,
      totalMediaAplicacaoPeriodo: 240000,
      totalPagoElenco: 19827578.98,
    });
    const resultado = conferir(
      sis,
      {
        valorBrutoReais: 741752.000000001,
        valorLiquidoRepasse: 741752.000000001,
        valorPagarVendaDirCriacao: 179.568549624307,
        totalPagarVenda: 179.568549624307,
      },
      "Direção - Base Elenco",
    );
    expect(resultado.difere).toEqual(["valorPagarVendaDirCriacao", "totalPagarVenda"]);
    expect(resultado.motivo).toMatchObject({
      tipo: "funcao",
      chave: "funcao:DIRECAO_CRIACAO_BASE_ELENCO:Direção - Base Elenco",
      considerarSistema: "DIRECAO_CRIACAO",
      considerarSharepoint: "DIRECAO_CRIACAO_BASE_ELENCO",
    });
    const descricao = descreverMotivo(resultado.motivo!, 36);
    expect(descricao.titulo).toBe(
      "“Direção - Base Elenco”: o SharePoint calcula como Direção/criação – Base elenco",
    );
    expect(descricao.comoCorrigir.join(" ")).toContain("Cadastros › Funções");
  });

  it('"Diretor" que o SharePoint calcula como base elenco (conexo 47295)', () => {
    const sis = venda({
      obra: "Os Dez Mandamentos - Filme",
      vendaBruta: 116397737.01,
      taxaConversao: 1,
      deducoes: 83181187.7,
      percSobreVenda: 0.5,
      totalMediaAplicacaoPeriodo: 3225483.03,
      totalPagoElenco: 18583322.31,
    });
    const resultado = conferir(
      sis,
      {
        valorBrutoReais: 116397737.01,
        valorLiquidoRepasse: 33216549.31,
        valorPagarVendaDirCriacao: 28826.7658299479,
        totalPagarVenda: 28826.7658299479,
      },
      "Diretor",
    );
    expect(resultado.motivo?.chave).toBe("funcao:DIRECAO_CRIACAO_BASE_ELENCO:Diretor");
  });

  it("conexo sem contrato de venda não é culpa da função (conexo 105042)", () => {
    // No sistema não há venda bruta; trocar a classificação não fecha a conta.
    const sis = venda({
      obra: "Sansão e Dalila",
      taxaConversao: 3.81375030611125,
      deducoes: 1806.7870877033,
      percSobreVenda: 1.25,
    });
    const resultado = conferir(
      sis,
      {
        valorBrutoReais: 36130.5551000245,
        valorLiquidoRepasse: 34323.7680123212,
        valorPagarVendaDirCriacao: 429.047100154015,
        totalPagarVenda: 429.047100154015,
      },
      "Roteirista",
    );
    expect(resultado.motivo?.tipo).not.toBe("funcao");
  });
});
