/**
 * Colar como novas linhas (`duplicarConexos`): a cópia leva o conexo, menos os
 * campos do pagamento e da atualização da linha original.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Conexo } from "./types";

const gravados: Conexo[][] = [];

vi.mock("./actions", () => ({
  listConexosAudit: vi.fn(async () => []),
  upsertConexo: vi.fn(),
  upsertConexosBatch: vi.fn(async ({ data }: { data: Conexo[] }) => {
    gravados.push(data);
  }),
  deleteConexosByIds: vi.fn(),
  substituirConexos: vi.fn(),
  upsertConexoAudit: vi.fn(async () => undefined),
  reserveConexoIds: vi.fn(async ({ data }: { data: { count: number } }) =>
    Array.from({ length: data.count }, (_, i) => String(9000 + i)),
  ),
}));
vi.mock("@/lib/produtos/store", () => ({ getProduto: vi.fn(), updateProduto: vi.fn() }));
vi.mock("@/lib/lookups/stores", () => ({ origemDespesaStore: { list: () => [] } }));

const { duplicarConexos } = await import("./store");

const original = {
  id: "1055",
  produtoId: "p1",
  origem: "VENDA",
  pessoaId: "pe1",
  observacoes: "obs",
  totalPagarVenda: 500,
  situacaoPagamentoId: "sp-pago",
  valorPago: 10,
  numeroAP: "AP-1",
  dataSolicitacao: "2026-10-01",
  dataBaseAtualizacao: "2010-01-30",
  variacao: 0.21,
  vendaBruta: 1000,
  deducoes: 100,
  taxaConversao: 5.25,
  customFields: {
    id_numero_ap: "X1",
    id_data_de_solicitacao: "2026-10-02",
    outro_campo: "FICA",
  },
} as unknown as Conexo;

describe("duplicarConexos", () => {
  beforeEach(() => {
    gravados.length = 0;
  });

  it("deixa em branco os campos do pagamento e da atualização", async () => {
    const [novo] = await duplicarConexos([original]);
    for (const campo of [
      "situacaoPagamentoId",
      "valorPago",
      "numeroAP",
      "dataSolicitacao",
      "dataBaseAtualizacao",
      "variacao",
      "vendaBruta",
      "deducoes",
      "taxaConversao",
    ] as const) {
      expect(novo[campo], campo).toBeUndefined();
      expect(gravados[0][0][campo], campo).toBeUndefined();
    }
    expect(novo.customFields).toEqual({ outro_campo: "FICA" });
  });

  it("copia o resto e não altera a linha original", async () => {
    const [novo] = await duplicarConexos([original]);
    expect(novo.id).toBe("9000");
    expect(novo.produtoId).toBe("p1");
    expect(novo.pessoaId).toBe("pe1");
    expect(novo.observacoes).toBe("obs");
    expect(novo.totalPagarVenda).toBe(500);
    expect(original.customFields).toHaveProperty("id_numero_ap", "X1");
    expect(original.vendaBruta).toBe(1000);
  });
});
