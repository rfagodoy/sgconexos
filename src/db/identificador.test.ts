import { describe, expect, it } from "vitest";
import { identificadorSql } from "./identificador";

describe("identificadorSql (#34)", () => {
  it("aceita nome de tabela e de coluna", () => {
    expect(identificadorSql("conexos")).toBe("conexos");
    expect(identificadorSql("perc_sobre_venda")).toBe("perc_sobre_venda");
  });

  it("recusa tudo o que poderia carregar SQL", () => {
    for (const nome of ["conexos; drop table x", "a b", "x'--", "[conexos]", "", "1abc", "a.b"])
      expect(() => identificadorSql(nome)).toThrow();
  });

  it("com lista, só aceita os nomes dela", () => {
    expect(identificadorSql("paises", ["paises", "moedas"])).toBe("paises");
    expect(() => identificadorSql("pessoas", ["paises", "moedas"])).toThrow();
  });
});
