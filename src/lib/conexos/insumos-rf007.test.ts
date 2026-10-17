/**
 * A edição de um campo do contrato na grade só recalcula os conexos quando o
 * campo entra no cálculo (1.2.2). Se esta lista perder um insumo, a grade volta
 * a mostrar o Valor bruto em R$ com o valor antigo depois de editar a Taxa.
 */
import { describe, expect, it } from "vitest";
import { COLUNAS_DE_CONTRATO_NO_CALCULO } from "./insumos-rf007";

describe("COLUNAS_DE_CONTRATO_NO_CALCULO", () => {
  it("tem os insumos do contrato de venda e do de serviços artísticos", () => {
    for (const col of [
      "taxa_conversao",
      "venda_bruta",
      "deducoes",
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
});
