import { describe, expect, it } from "vitest";
import { mesmoValorImportado as igual } from "./import-mesmo-valor";

describe("mesmoValorImportado", () => {
  it("DECIMAL: a taxa compara nas 16 casas — a de 14 casas da recarga não é a de 10 gravada", () => {
    expect(igual("taxa_conversao", "4.1796122438000000", "4.17961224375275", true)).toBe(false);
    expect(igual("taxa_conversao", "4.1796122437527500", "4.17961224375275", true)).toBe(true);
  });

  it("DECIMAL: o texto do banco com zeros no fim é o mesmo número", () => {
    expect(igual("venda_bruta", "30000.0000000000", "30000", true)).toBe(true);
    expect(igual("venda_bruta", "1329273.0900000000", "1329273.09", true)).toBe(true);
    expect(igual("venda_bruta", "1329273.0900000000", "1329273.1", true)).toBe(false);
  });

  it("DECIMAL: número reaproveitado do estado atual segue a guarda de atribuirDecimal", () => {
    expect(igual("deducoes", "0.1000000000", 0.1, true)).toBe(true);
    expect(igual("deducoes", "0.1000000000", 0.2, true)).toBe(false);
    expect(igual("deducoes", null, 0, true)).toBe(false);
  });

  it("vazio: nulo e branco são a mesma célula; vazio contra valor muda", () => {
    expect(igual("papel", null, "", false)).toBe(true);
    expect(igual("percentual_sobre_venda_parcial", null, null, true)).toBe(true);
    expect(igual("papel", null, "Ator", false)).toBe(false);
    expect(igual("papel", "Ator", null, false)).toBe(false);
  });

  it("texto e id de cadastro", () => {
    expect(igual("papel", "Ator", "Ator", false)).toBe(true);
    expect(igual("papel", "Ator", "Atriz", false)).toBe(false);
    expect(igual("moeda_id", "abc123", "abc123", false)).toBe(true);
  });

  it("data: Date do banco contra o texto da planilha", () => {
    const data = new Date("2009-11-26T00:00:00.000Z");
    expect(igual("data_inicio_gravacao", data, "2009-11-26", false)).toBe(true);
    expect(igual("data_inicio_gravacao", data, "2009-11-27", false)).toBe(false);
  });

  it("número inteiro e booleano", () => {
    expect(igual("ano", 2009, "2009", false)).toBe(true);
    expect(igual("ativo", true, 1, false)).toBe(true);
    expect(igual("ativo", true, false, false)).toBe(false);
  });

  it("colunas de usuário: o patch só muda se alguma chave muda", () => {
    const atual = JSON.stringify({ obs: "x", nota: "1" });
    expect(igual("custom_fields", atual, { obs: "x" }, false)).toBe(true);
    expect(igual("custom_fields", atual, { obs: "y" }, false)).toBe(false);
    expect(igual("custom_fields", null, { obs: "y" }, false)).toBe(false);
  });

  it("extra da função: o JSON inteiro", () => {
    const atual = JSON.stringify({ considerar: "SIM" });
    expect(igual("extra", atual, JSON.stringify({ considerar: "SIM" }), false)).toBe(true);
    expect(igual("extra", atual, JSON.stringify({ considerar: "NAO" }), false)).toBe(false);
  });
});
