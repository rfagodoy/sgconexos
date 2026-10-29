/**
 * A edição de um campo do contrato na grade só recalcula os conexos quando o
 * campo entra no cálculo (1.2.2). Se esta lista perder um insumo, a grade volta
 * a mostrar o valor calculado antigo depois de editar o contrato.
 */
import { describe, expect, it } from "vitest";
import { COLUNAS_DE_CONTRATO_NO_CALCULO, INSUMOS } from "./insumos-rf007";

describe("COLUNAS_DE_CONTRATO_NO_CALCULO", () => {
  it("tem os insumos do contrato de venda e do de serviços artísticos", () => {
    for (const col of [
      "percentual_sobre_venda",
      "percentual_sobre_reexibicao",
      "percentual_sobre_reexibicao_parcial",
      "instrumento_licenciamento",
    ])
      expect(COLUNAS_DE_CONTRATO_NO_CALCULO.has(col), col).toBe(true);
  });

  it("não inclui o que não entra no cálculo", () => {
    for (const col of ["inicio_vigencia", "termino_vigencia", "status", "observacoes"])
      expect(COLUNAS_DE_CONTRATO_NO_CALCULO.has(col), col).toBe(false);
  });

  it("não inclui Venda bruta, Taxa de conversão nem Deduções, que são do conexo", () => {
    for (const col of ["venda_bruta", "taxa_conversao", "deducoes"])
      expect(COLUNAS_DE_CONTRATO_NO_CALCULO.has(col), col).toBe(false);
  });
});

describe("INSUMOS", () => {
  it("lê do próprio conexo os quatro insumos que eram de cadastro (1.3.0)", () => {
    expect(INSUMOS.taxaConversao).toBe("c.taxa_conversao");
    // E a venda bruta, desde a 1.4.6 (migração 040).
    expect(INSUMOS.vendaBruta).toBe("c.venda_bruta");
    expect(INSUMOS.deducoes).toBe("c.deducoes");
    expect(INSUMOS.totalPagoElenco).toBe("c.total_pago_aplicacao_elenco");
    expect(INSUMOS.capitulosReexibidos).toBe("c.capitulos_reexibidos");
  });
});
