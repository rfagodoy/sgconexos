/**
 * A planilha de correção da conferência (1.2.2): quais cartões a oferecem e o
 * que vai em cada célula. Um valor errado aqui é importado de volta para o
 * sistema, então cada regra tem o seu caso.
 */
import { describe, expect, it } from "vitest";
import { decidirCelula, valorDoSharepointParaPlanilha } from "./correcao";
import { temPlanilhaDeCorrecao } from "./tipos";

describe("temPlanilhaDeCorrecao", () => {
  it("insumo do próprio conexo: tem", () => {
    expect(
      temPlanilhaDeCorrecao({ chave: "insumo:variacao:diferente", insumos: ["variacao"] }),
    ).toBe(true);
    expect(
      temPlanilhaDeCorrecao({
        chave: "insumo:variacao:vazio_no_sharepoint",
        insumos: ["variacao"],
      }),
    ).toBe(true);
    expect(
      temPlanilhaDeCorrecao({
        chave: "combinacao:mediaUltimas12+variacao",
        insumos: ["mediaUltimas12", "variacao"],
      }),
    ).toBe(true);
  });

  it("precisão, regra, cadastro compartilhado e um lado só: não tem", () => {
    expect(
      temPlanilhaDeCorrecao({ chave: "insumo:variacao:mais_casas", insumos: ["variacao"] }),
    ).toBe(false);
    expect(temPlanilhaDeCorrecao({ chave: "regra:nao_compensado", insumos: ["variacao"] })).toBe(
      false,
    );
    expect(
      temPlanilhaDeCorrecao({
        chave: "insumo:numeroCapitulos:diferente",
        insumos: ["numeroCapitulos"],
      }),
    ).toBe(false);
    expect(
      temPlanilhaDeCorrecao({
        chave: "combinacao:taxaConversao+variacao",
        insumos: ["taxaConversao", "variacao"],
      }),
    ).toBe(false);
    expect(temPlanilhaDeCorrecao({ chave: "so_sistema" })).toBe(false);
    expect(temPlanilhaDeCorrecao({ chave: "nao_explicado", insumos: ["variacao"] })).toBe(false);
  });
});

describe("decidirCelula", () => {
  it("diferente: troca pelo SharePoint", () => {
    expect(decidirCelula("variacao", 0.02071, 0.2071)).toBe("trocar");
    expect(decidirCelula("situacaoNome", "Em aberto", "Pago")).toBe("trocar");
  });
  it("em branco no SharePoint: a pessoa decide", () => {
    expect(decidirCelula("mediaUltimas12", 9310.5, null)).toBe("decidir");
    expect(decidirCelula("situacaoNome", "Pago", "")).toBe("decidir");
  });
  it("só além da 10ª casa: mantém", () => {
    expect(decidirCelula("variacao", 0.0231966667, 0.0231966666666668)).toBe("manter");
  });
});

describe("valorDoSharepointParaPlanilha", () => {
  it("Variação vai em %, como a grade, nas 10 casas do sistema", () => {
    expect(valorDoSharepointParaPlanilha("variacao", 0.2071)).toBe(20.71);
    expect(valorDoSharepointParaPlanilha("variacao", 0.0231966666666668)).toBe(2.3196666667);
  });
  it("valor e texto", () => {
    expect(valorDoSharepointParaPlanilha("mediaUltimas12", 18420)).toBe(18420);
    expect(valorDoSharepointParaPlanilha("situacaoNome", "Pago")).toBe("Pago");
    expect(valorDoSharepointParaPlanilha("mediaUltimas12", null)).toBe(null);
  });
  it("mais de 15 dígitos vai em texto, para a importação ler inteiro", () => {
    expect(valorDoSharepointParaPlanilha("mediaUltimas12", "1234567.1234567891")).toBe(
      "1234567,1234567891",
    );
  });
});
