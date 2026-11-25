/**
 * Os números da planilha viajam como TEXTO decimal (`Decimal`) até o banco,
 * DECIMAL(28,10), para não perder casas no caminho (1.1.5). Estas regras
 * decidem o que entra, com quantas casas, e como aparece em português.
 */
import { describe, expect, it } from "vitest";
import { atribuirDecimal, paramDecimal } from "@/lib/decimal-sql";
import { decimalDaPlanilha, numeroDaPlanilhaParaTexto } from "@/lib/conexos/import";
import {
  arredondarDecimal,
  cabeNoBanco,
  casasDe,
  casasDoCampo,
  decimalDeTextoBR,
  dividirPor100,
  formatarDecimalBR,
  multiplicarPor100,
  negarDecimal,
} from "./decimal";

describe("leitura em português", () => {
  it("ponto de milhar e vírgula decimal", () => {
    expect(decimalDeTextoBR("1.234,56")).toBe("1234.56");
    expect(decimalDeTextoBR("-0,5")).toBe("-0.5");
  });
  it("aceita o ponto decimal de quem colou do sistema em inglês", () => {
    expect(decimalDeTextoBR("1234.56")).toBe("1234.56");
  });
  it("ignora o símbolo da moeda", () => {
    expect(decimalDeTextoBR("R$ 10,00")).toBe("10");
  });
  it("texto que não é número não vira zero", () => {
    expect(decimalDeTextoBR("abc")).toBeNull();
  });
});

describe("arredondamento", () => {
  it("meio para longe do zero, nos dois sinais — sem o erro do binário", () => {
    // Em ponto flutuante 1,005 é 1,00499999…, e Math.round daria 1,00.
    expect(arredondarDecimal("1.005", 2)).toBe("1.01");
    expect(arredondarDecimal("-1.005", 2)).toBe("-1.01");
  });
  it("corta nas 10 casas do banco", () => {
    expect(arredondarDecimal("0.123456789012", 10)).toBe("0.123456789");
  });
  it("conta as casas como foram escritas", () => {
    expect(casasDe("1.2300")).toBe(4);
  });
});

describe("percentual ↔ fração, sem passar por float", () => {
  it("divide e multiplica por 100 de forma exata", () => {
    expect(dividirPor100("2.32")).toBe("0.0232");
    expect(dividirPor100("-15")).toBe("-0.15");
    expect(multiplicarPor100("0.0232")).toBe("2.32");
  });
  it("ida e volta devolve o mesmo valor", () => {
    for (const valor of ["2.3197", "0.0001", "1908.5", "-12.75"])
      expect(multiplicarPor100(dividirPor100(valor))).toBe(valor);
  });
});

describe("limites e sinal", () => {
  it("DECIMAL(28,10) guarda até 18 dígitos inteiros", () => {
    expect(cabeNoBanco("123456789012345678")).toBe(true);
    expect(cabeNoBanco("1234567890123456789")).toBe(false);
  });
  it("negar troca o sinal", () => {
    expect(negarDecimal("5")).toBe("-5");
    expect(negarDecimal("-5")).toBe("5");
  });
});

describe("exibição em português", () => {
  it("agrupa milhar e completa as casas mínimas", () => {
    expect(formatarDecimalBR("1500", 2, 10)).toBe("1.500,00");
    expect(formatarDecimalBR("1234567.1234567891", 2, 10)).toBe("1.234.567,1234567891");
  });
  it("arredonda nas casas máximas", () => {
    expect(formatarDecimalBR("2.345", 2, 2)).toBe("2,35");
  });
  it("zero negativo não aparece com sinal", () => {
    expect(formatarDecimalBR("-0.001", 2, 2)).toBe("0,00");
  });
});

describe("Taxa de Conversão com 16 casas (1.4.9)", () => {
  it("casasDoCampo: 16 na taxa, em qualquer camada; 10 nas demais", () => {
    expect(casasDoCampo("taxa_conversao")).toBe(16);
    expect(casasDoCampo("taxaConversao")).toBe(16);
    expect(casasDoCampo("contratoVendaTaxaConversao")).toBe(16);
    expect(casasDoCampo("venda_bruta")).toBe(10);
    expect(casasDoCampo(undefined)).toBe(10);
  });
  it("a taxa do SharePoint (14 casas) chega inteira; as outras colunas seguem com 10", () => {
    expect(numeroDaPlanilhaParaTexto(4.17961224375275, casasDoCampo("taxaConversao"))).toBe(
      "4,17961224375275",
    );
    expect(decimalDaPlanilha("4,17961224375275", casasDoCampo("taxa_conversao"))).toBe(
      "4.17961224375275",
    );
    expect(decimalDaPlanilha("4,17961224375275")).toBe("4.1796122438");
    expect(paramDecimal("4.17961224375275", "taxa_conversao")).toBe("4.17961224375275");
    expect(paramDecimal("4.17961224375275", "venda_bruta")).toBe("4.1796122438");
  });
  it("atribuirDecimal converte a taxa para DECIMAL(34,16)", () => {
    expect(atribuirDecimal("taxa_conversao", "@p0", 4.1)).toContain("AS DECIMAL(34,16)");
    expect(atribuirDecimal("venda_bruta", "@p0", 4.1)).toContain("AS DECIMAL(28,10)");
  });
});
