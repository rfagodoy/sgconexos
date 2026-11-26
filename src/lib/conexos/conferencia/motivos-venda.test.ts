/**
 * "Venda sem Instrumento de Licenciamento" (1.4.0), com os números reais do
 * conexo 105042 (Sansão e Dalila, YSU TV) da conferência de 25/10/2026.
 */
import { describe, expect, it } from "vitest";
import { computeCalculados, type CalculadosInput } from "../calculados";
import { analisarConexo, CHAVE_VENDA_SEM_INSTRUMENTO, descreverMotivo } from "./motivos";
import { temPlanilhaDeCorrecao, type CalcId } from "./tipos";

const COLUNAS: CalcId[] = [
  "valorBrutoReais",
  "valorLiquidoRepasse",
  "valorPagarVendaDirCriacao",
  "totalPagarVenda",
];

const insumos = (i: Partial<CalculadosInput>): CalculadosInput => ({
  origemDespesaNome: "Venda",
  situacaoNome: "Pago",
  considerar: "DIRECAO_CRIACAO",
  funcao: "",
  obra: "Sansão e Dalila",
  cliente: "",
  instrumentoLicenciamento: "",
  dataReexibicao: null,
  vendaBruta: null,
  taxaConversao: 3.81375030611125,
  deducoes: 1806.7870877033,
  percSobreVenda: 1.25,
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

const SP_CALC = {
  valorBrutoReais: 36130.5551000245,
  valorLiquidoRepasse: 34323.7680123212,
  valorPagarVendaDirCriacao: 429.047100154015,
  totalPagarVenda: 429.047100154015,
};

const conferir = (sis: CalculadosInput, sp: Partial<CalculadosInput>) =>
  analisarConexo({
    id: "105042",
    obra: sis.obra,
    sistema: { insumos: sis, calc: computeCalculados(sis) as unknown as Record<CalcId, unknown> },
    sharepoint: { insumos: { ...sis, ...sp }, calc: SP_CALC, funcao: "Roteirista" },
    colunas: COLUNAS,
  });

describe("venda sem Instrumento de Licenciamento", () => {
  it("o SharePoint tem cliente e Venda Bruta, o sistema não tem contrato (conexo 105042)", () => {
    const resultado = conferir(insumos({}), {
      vendaBruta: 9473.76,
      cliente: "13044 - YSU TV CANAL CUATRO, S.A DE C.V.",
    });
    expect(resultado.motivo).toMatchObject({
      chave: CHAVE_VENDA_SEM_INSTRUMENTO,
      tipo: "venda_sem_instrumento",
    });
    const descricao = descreverMotivo(resultado.motivo!, 62);
    expect(descricao.titulo).toBe("Venda sem Instrumento de Licenciamento");
    expect(descricao.explicacao).toContain("62 conexos");
  });

  // Até a 1.4.5 virava o motivo "Venda Bruta numa reexibição, sem contrato de
  // venda", sem correção possível. Desde a 1.4.6 a Venda Bruta é do conexo.
  it("Reexibição com Venda Bruta e sem contrato: insumo corrigível (conexo 194095, Reis)", () => {
    const sis = insumos({
      origemDespesaNome: "Reexibição",
      obra: "Reis - 3ª Temporada - A Rejeição",
      taxaConversao: 1,
      deducoes: null,
      percSobreVenda: null,
      dataReexibicao: "2025-03-07",
    });
    const resultado = analisarConexo({
      id: "194095",
      obra: sis.obra,
      sistema: { insumos: sis, calc: computeCalculados(sis) as unknown as Record<CalcId, unknown> },
      sharepoint: {
        insumos: { ...sis, vendaBruta: -329.578260869603 },
        calc: { valorBrutoReais: -329.578260869603, valorLiquidoRepasse: -329.578260869603 },
      },
      colunas: ["valorBrutoReais", "valorLiquidoRepasse"],
    });
    expect(resultado.motivo?.chave).toMatch(/^insumo:vendaBruta/);
    expect(resultado.motivo?.insumos).toEqual(["vendaBruta"]);
    expect(temPlanilhaDeCorrecao(resultado.motivo!)).toBe(true);
  });

  it("“Ctr. ” em branco no SharePoint é igual ao “Ctr. s/n” do sistema", () => {
    const sis = insumos({
      vendaBruta: 9473.76,
      cliente: "YSU",
      instrumentoLicenciamento: "s/n",
    });
    const calc = computeCalculados(sis) as unknown as Record<CalcId, unknown>;
    expect(calc.origemUnificada).toBe("Venda de Sansão e Dalila para YSU, Ctr. s/n");
    const resultado = analisarConexo({
      id: "104986",
      obra: sis.obra,
      sistema: { insumos: sis, calc },
      sharepoint: {
        insumos: { ...sis, instrumentoLicenciamento: "" },
        calc: { ...calc, origemUnificada: "Venda de Sansão e Dalila para YSU, Ctr. " },
      },
      colunas: ["origemUnificada", ...COLUNAS],
    });
    expect(resultado.difere).toEqual([]);
  });

  it("com contrato de venda no sistema, o motivo é outro", () => {
    const resultado = conferir(
      insumos({ vendaBruta: 9000, instrumentoLicenciamento: "s/n", cliente: "YSU" }),
      { vendaBruta: 9473.76, cliente: "YSU" },
    );
    expect(resultado.motivo?.chave).not.toBe(CHAVE_VENDA_SEM_INSTRUMENTO);
  });
});
