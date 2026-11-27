/**
 * Colar como novas linhas e estorno — montados no SERVIDOR desde a 1.4.31
 * (`montarCopia` / `montarEstorno`, chamados por `duplicarConexosServidor` e
 * `gerarEstornoServidor`). A cópia leva o conexo, menos os campos do pagamento
 * e da atualização da linha original; o estorno troca o sinal dos financeiros.
 */
import { describe, expect, it } from "vitest";
import type { Conexo } from "./types";
import { MOTIVO_ESTORNO_PADRAO, montarCopia, montarEstorno } from "./regras-gravacao";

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
  complementoDeId: "999",
  motivoComplemento: "antigo",
  customFields: {
    id_numero_ap: "X1",
    id_data_de_solicitacao: "2026-10-02",
    outro_campo: "FICA",
  },
} as unknown as Conexo;

const AGORA = "2026-11-26T12:00:00.000Z";

describe("montarCopia", () => {
  it("deixa em branco os campos do pagamento e da atualização", () => {
    const novo = montarCopia(original, "9000", AGORA);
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
      "complementoDeId",
      "motivoComplemento",
    ] as const) {
      expect(novo[campo], campo).toBeUndefined();
    }
    expect(novo.customFields).toEqual({ outro_campo: "FICA" });
  });

  it("copia o resto, com o id e a data dados, e não altera a linha original", () => {
    const novo = montarCopia(original, "9000", AGORA);
    expect(novo.id).toBe("9000");
    expect(novo.criadoEm).toBe(AGORA);
    expect(novo.bloqueado).toBe(false);
    expect(novo.produtoId).toBe("p1");
    expect(novo.pessoaId).toBe("pe1");
    expect(novo.observacoes).toBe("obs");
    expect(novo.totalPagarVenda).toBe(500);
    expect(original.customFields).toHaveProperty("id_numero_ap", "X1");
    expect(original.vendaBruta).toBe(1000);
  });

  it("leva o texto exato dos decimais lidos do banco", () => {
    const comExatos = {
      ...original,
      totalPagarVenda: 1234567.1234567892,
      _exatos: { totalPagarVenda: "1234567.1234567891" },
    } as unknown as Conexo;
    const novo = montarCopia(comExatos, "9001", AGORA) as unknown as Record<string, unknown>;
    expect(novo.totalPagarVenda).toBe("1234567.1234567891");
    expect(novo._exatos).toBeUndefined();
  });
});

describe("montarEstorno", () => {
  it("vira complemento do original, com o pagamento em branco e o motivo", () => {
    const estorno = montarEstorno(original, "9100", AGORA, "pagou duas vezes");
    expect(estorno.id).toBe("9100");
    expect(estorno.complementoDeId).toBe("1055");
    expect(estorno.motivoComplemento).toBe("pagou duas vezes");
    expect(estorno.observacoes).toBe("Estorno do conexo 1055. pagou duas vezes");
    for (const campo of ["situacaoPagamentoId", "valorPago", "numeroAP", "dataSolicitacao"]) {
      expect((estorno as unknown as Record<string, unknown>)[campo], campo).toBeUndefined();
    }
  });

  it("sem motivo usa o padrão", () => {
    const estorno = montarEstorno(original, "9100", AGORA);
    expect(estorno.motivoComplemento).toBe(MOTIVO_ESTORNO_PADRAO);
    expect(estorno.observacoes).toBe("Estorno do conexo 1055.");
  });

  it("troca o sinal dos financeiros, sobre o texto exato quando há", () => {
    const comExatos = {
      ...original,
      totalPagarVenda: 1234567.1234567892,
      dcBruto: 0,
      _exatos: { totalPagarVenda: "1234567.1234567891", vendaBruta: "1000" },
    } as unknown as Conexo;
    const estorno = montarEstorno(comExatos, "9101", AGORA) as unknown as Record<string, unknown>;
    expect(estorno.totalPagarVenda).toBe("-1234567.1234567891");
    // Copiado sem inverter: o texto exato como está.
    expect(estorno.vendaBruta).toBe("1000");
    expect(Object.is(estorno.dcBruto, -0) || estorno.dcBruto === 0).toBe(true);
    expect(original.totalPagarVenda).toBe(500);
  });
});
