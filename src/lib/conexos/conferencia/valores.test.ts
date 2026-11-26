/**
 * A régua da conferência (1.3.0): colunas em R$ batem com menos de meio
 * centavo de diferença; o Perc. Calculado, que é razão, segue nas 10 casas.
 */
import { describe, expect, it } from "vitest";
import type { CalculadosInput } from "../calculados";
import { analisarConexo } from "./motivos";
import type { CalcId } from "./tipos";
import { igualNumero, igualReais } from "./valores";

describe("igualReais", () => {
  it("menos de meio centavo: igual", () => {
    expect(igualReais(100, 100.0049999999)).toBe(true);
    expect(igualReais(100.0049999999, 100)).toBe(true);
    expect(igualReais(298.0269137097, 298.026913709687)).toBe(true);
    expect(igualReais(-10, -10.004)).toBe(true);
  });

  it("meio centavo exato ou mais: diferente — sem o erro do ponto flutuante", () => {
    // 1,005 − 1 em `number` dá 0,00499999999999989.
    expect(igualReais(1.005, 1)).toBe(false);
    expect(igualReais(100, 100.005)).toBe(false);
    expect(igualReais(100, 100.01)).toBe(false);
    expect(igualReais(-10, -10.005)).toBe(false);
  });

  it("vazio conta como zero, como no cálculo", () => {
    expect(igualReais(null, 0.004)).toBe(true);
    expect(igualReais(undefined, 0.005)).toBe(false);
    expect(igualReais("", "")).toBe(true);
  });

  it("valores grandes (na casa do bilhão)", () => {
    expect(igualReais(1234567890.1234, 1234567890.1283)).toBe(true);
    expect(igualReais(1234567890.1234, 1234567890.1334)).toBe(false);
  });
});

describe("igualNumero (Perc. Calculado) continua nas 10 casas", () => {
  it("diferença na 10ª casa conta", () => {
    expect(igualNumero(0.0300000001, 0.0300000002)).toBe(false);
    expect(igualNumero(0.03000000001, 0.03000000002)).toBe(true);
  });
});

// Um conexo de reexibição cujas calculadas o SharePoint traz com resíduo.
const insumos: CalculadosInput = {
  origemDespesaNome: "Reexibição",
  situacaoNome: "",
  considerar: "ELENCO_ARTISTICO",
  funcao: "",
  obra: "Obra",
  cliente: "",
  instrumentoLicenciamento: "",
  dataReexibicao: null,
  vendaBruta: null,
  taxaConversao: null,
  deducoes: null,
  percSobreVenda: null,
  percSobreReexibicao: 10,
  percSobreReexibicaoParcial: null,
  totalMediaAplicacaoPeriodo: 1000,
  totalPagoElenco: 3000,
  mediaUltimas12: null,
  valorRetribuicaoMensal: null,
  numeroCapitulos: null,
  capitulosReexibidos: null,
  variacao: null,
};

const conferir = (sharepoint: Partial<Record<CalcId, number>>) => {
  const colunas = Object.keys(sharepoint) as CalcId[];
  const sistema: Partial<Record<CalcId, number>> = {
    valorPagarReexibicao: 100,
    totalPagarReexibicao: 100,
    percCalculado: 1000 / 3000,
  };
  return analisarConexo({
    id: "1",
    obra: "Obra",
    sistema: { insumos, calc: sistema },
    sharepoint: { insumos: {}, calc: sharepoint },
    colunas,
  });
};

describe("analisarConexo com a régua do meio centavo", () => {
  it("resíduo abaixo de meio centavo em R$: o conexo bate, sem motivo", () => {
    const resultado = conferir({
      valorPagarReexibicao: 100.0000001,
      totalPagarReexibicao: 100.0049,
    });
    expect(resultado.difere).toEqual([]);
    expect(resultado.motivo).toBeNull();
  });

  it("meio centavo ou mais em R$: o conexo difere", () => {
    const resultado = conferir({ valorPagarReexibicao: 100, totalPagarReexibicao: 100.005 });
    expect(resultado.difere).toEqual(["totalPagarReexibicao"]);
    expect(resultado.motivo).not.toBeNull();
  });

  it("Perc. Calculado diferente na 10ª casa: o conexo difere", () => {
    const resultado = conferir({ valorPagarReexibicao: 100, percCalculado: 0.3333333334 });
    expect(resultado.difere).toEqual(["percCalculado"]);
  });

  it("Perc. Calculado igual nas 10 casas: o conexo bate", () => {
    const resultado = conferir({ valorPagarReexibicao: 100, percCalculado: 0.33333333333333 });
    expect(resultado.difere).toEqual([]);
  });
});
