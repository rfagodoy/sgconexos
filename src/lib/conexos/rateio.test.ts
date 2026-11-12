/**
 * Rateio entre herdeiros (1.4.11): cada herdeiro recebe exatamente o seu
 * percentual do D.C. do original, em todos os caminhos do RF007, e as partes
 * somam o original casa por casa.
 */
import { describe, expect, it } from "vitest";
import { computeCalculados, type CalculadosInput } from "./calculados";
import { montarRateio, validarRateio, somaPercentuais, CAMPOS_RATEADOS } from "./rateio";
import type { Conexo } from "./types";

const ENTRADA_BASE: CalculadosInput = {
  origemDespesaNome: "Reexibição",
  situacaoNome: "",
  considerar: "ELENCO_ARTISTICO",
  funcao: "Ator",
  obra: "Obra",
  cliente: "",
  instrumentoLicenciamento: "",
  dataReexibicao: null,
  vendaBruta: 50000,
  taxaConversao: 5.1234,
  deducoes: 1234.56,
  percSobreVenda: 7,
  percSobreReexibicao: 10,
  percSobreReexibicaoParcial: 3,
  totalMediaAplicacaoPeriodo: 12345.67,
  totalPagoElenco: 98765.43,
  mediaUltimas12: 2222.22,
  valorRetribuicaoMensal: 3333.33,
  numeroCapitulos: 120,
  capitulosReexibidos: 17,
  variacao: 4.5,
};

const CENARIOS: Array<[string, Partial<CalculadosInput>]> = [
  ["Reexibição (elenco)", {}],
  ["Reexibição Parcial - Cláusula", { origemDespesaNome: "Reexibição Parcial - Cláusula" }],
  ["Venda (elenco)", { origemDespesaNome: "Venda" }],
  ["Venda (direção/criação)", { origemDespesaNome: "Venda", considerar: "DIRECAO_CRIACAO" }],
  [
    "Venda (direção com base no elenco)",
    { origemDespesaNome: "Venda", considerar: "DIRECAO_CRIACAO_BASE_ELENCO" },
  ],
];

/** Conexo mínimo com as entradas do cenário nos campos de verdade. */
function conexoDe(e: CalculadosInput): Conexo {
  return {
    id: "100",
    produtoId: "p1",
    origem: e.origemDespesaNome === "Venda" ? "VENDA" : "REEXIBICAO",
    pessoaId: "falecido",
    papel: "Personagem",
    situacaoPagamentoId: "sp-aberto",
    numeroAP: "AP-1",
    valorPago: 10,
    totalMediaAplicacaoPeriodo: e.totalMediaAplicacaoPeriodo ?? undefined,
    totalPagoAplicacaoElenco: e.totalPagoElenco ?? undefined,
    mediaUltimas12: e.mediaUltimas12 ?? undefined,
    valorRetribuicaoMensal: e.valorRetribuicaoMensal ?? undefined,
    vendaBruta: e.vendaBruta ?? undefined,
    deducoes: e.deducoes ?? undefined,
    customFields: { id_numero_ap: "123", id_data_de_solicitacao: "2026-01-01", outro: "x" },
  } as unknown as Conexo;
}

/** As entradas do RF007 lidas de volta de uma linha montada. */
function entradaDe(base: CalculadosInput, c: Conexo): CalculadosInput {
  const num = (v: unknown) => (v == null ? null : Number(v));
  return {
    ...base,
    totalMediaAplicacaoPeriodo: num(c.totalMediaAplicacaoPeriodo),
    totalPagoElenco: num(c.totalPagoAplicacaoElenco),
    mediaUltimas12: num(c.mediaUltimas12),
    valorRetribuicaoMensal: num(c.valorRetribuicaoMensal),
    vendaBruta: num(c.vendaBruta),
    deducoes: num(c.deducoes),
  };
}

const herdeiros = (pcts: number[]) =>
  pcts.map((percentual, i) => ({ pessoaId: `h${i}`, nome: `Herdeiro ${i}`, percentual }));

const ids = (n: number) => Array.from({ length: n }, (_, i) => String(200 + i));
const info = {
  agora: "2026-11-05T12:00:00.000Z",
  nomeOriginal: "Falecido",
  situacaoEmAbertoId: "sp-em-aberto",
};

describe("montarRateio — cada herdeiro recebe o seu percentual do D.C.", () => {
  for (const [nome, ajuste] of CENARIOS) {
    it(nome, () => {
      const entrada = { ...ENTRADA_BASE, ...ajuste };
      const original = computeCalculados(entrada);
      expect(original.dcOriginal).not.toBe(0);
      const pcts = [50, 30, 20];
      const linhas = montarRateio(conexoDe(entrada), herdeiros(pcts), ids(3), info);
      linhas.forEach((l, i) => {
        const calc = computeCalculados(entradaDe(entrada, l));
        const f = pcts[i] / 100;
        expect(calc.dcOriginal).toBeCloseTo(original.dcOriginal * f, 6);
        expect(calc.totalPagarReexibicao).toBeCloseTo(original.totalPagarReexibicao * f, 6);
        expect(calc.totalPagarVenda).toBeCloseTo(original.totalPagarVenda * f, 6);
        expect(calc.valorAtualizadoReexibicao + calc.valorAtualizadoVenda).toBeCloseTo(
          (original.valorAtualizadoReexibicao + original.valorAtualizadoVenda) * f,
          6,
        );
      });
    });
  }
});

describe("montarRateio — partes exatas", () => {
  it("três herdeiros de 1/3: as partes somam o original casa por casa", () => {
    const original = {
      ...conexoDe(ENTRADA_BASE),
      _exatos: { totalMediaAplicacaoPeriodo: "1000000.0000000001" },
    } as Conexo;
    const linhas = montarRateio(original, herdeiros([33.3333, 33.3333, 33.3334]), ids(3), info);
    const partes = linhas.map((l) => String(l.totalMediaAplicacaoPeriodo));
    // 1.000.000,0000000001 × 33,3333% = 333.333,0000000000333 → 333.333; o
    // último fica com a sobra, inclusive a 10ª casa.
    expect(partes).toEqual(["333333", "333333", "333334.0000000001"]);
  });

  it("todos os campos rateados somam o original", () => {
    const original = conexoDe(ENTRADA_BASE);
    const linhas = montarRateio(original, herdeiros([33.3333, 33.3333, 33.3334]), ids(3), info);
    for (const campo of CAMPOS_RATEADOS) {
      const v = (original as unknown as Record<string, unknown>)[campo];
      if (typeof v !== "number") continue;
      const soma = linhas.reduce(
        (a, l) => a + Number((l as unknown as Record<string, unknown>)[campo]),
        0,
      );
      expect(soma).toBeCloseTo(v, 9);
    }
  });

  it("participante mantido; herdeiro vira o favorecido da linha; pagamento não copiado", () => {
    const [l] = montarRateio(conexoDe(ENTRADA_BASE), herdeiros([100]), ids(1), info);
    expect(l.id).toBe("200");
    // 1.4.13: quem morreu continua como Participante; o herdeiro vai para
    // "Contratado e/ou favorecido", só nesta linha (sem mexer no contrato).
    expect(l.pessoaId).toBe("falecido");
    expect(l.favorecidoPessoaId).toBe("h0");
    expect(l.papel).toBe("Personagem");
    expect(l.complementoDeId).toBe("100");
    expect(l.motivoComplemento).toContain("Herdeiro 0 (100%)");
    expect(l.motivoComplemento).toContain("participante Falecido");
    // 1.4.19: a linha do herdeiro nasce "Em aberto", não com a do original.
    expect(l.situacaoPagamentoId).toBe("sp-em-aberto");
    expect(l.numeroAP).toBeUndefined();
    expect(l.valorPago).toBeUndefined();
    expect(l.customFields).toEqual({ outro: "x" });
    expect((l as { _exatos?: unknown })._exatos).toBeUndefined();
  });
});

describe("validarRateio", () => {
  const ok = { pessoaOriginalId: "falecido", originalPago: false };
  it("aceita 100% com herdeiros escolhidos", () => {
    expect(validarRateio(herdeiros([60, 40]), ok)).toEqual([]);
    expect(validarRateio(herdeiros([33.3333, 33.3333, 33.3334]), ok)).toEqual([]);
  });
  it("recusa soma diferente de 100%", () => {
    expect(validarRateio(herdeiros([50, 40]), ok).join(" ")).toMatch(/100%.*90%/);
  });
  it("recusa conexo pago", () => {
    expect(validarRateio(herdeiros([100]), { ...ok, originalPago: true }).join(" ")).toMatch(
      /Pago/,
    );
  });
  it("recusa linha sem herdeiro, herdeiro repetido e o próprio participante", () => {
    expect(validarRateio([{ percentual: 100 }], ok).join(" ")).toMatch(/Escolha o herdeiro/);
    expect(
      validarRateio(
        [
          { pessoaId: "a", percentual: 50 },
          { pessoaId: "a", percentual: 50 },
        ],
        ok,
      ).join(" "),
    ).toMatch(/mais de uma linha/);
    expect(validarRateio([{ pessoaId: "falecido", percentual: 100 }], ok).join(" ")).toMatch(
      /próprio participante/,
    );
  });
  it("recusa percentual zero, negativo ou com mais de 10 casas", () => {
    expect(validarRateio(herdeiros([0, 100]), ok).join(" ")).toMatch(/maior que zero/);
    expect(validarRateio(herdeiros([-10, 110]), ok).join(" ")).toMatch(/maior que zero/);
    expect(validarRateio(herdeiros([33.33333333333, 66.66666666667]), ok).join(" ")).toMatch(
      /10 casas/,
    );
  });
  it("aceita até 10 casas decimais (1.4.19), somando 100% exatos", () => {
    expect(validarRateio(herdeiros([33.3333333333, 33.3333333333, 33.3333333334]), ok)).toEqual([]);
    expect(validarRateio(herdeiros([12.3456789012, 87.6543210988]), ok)).toEqual([]);
    expect(somaPercentuais(herdeiros([33.3333333333, 33.3333333333]))).toEqual({
      texto: "66,6666666666",
      cem: false,
    });
  });
  it("divide pelo percentual de 10 casas, e a soma das partes é o original", () => {
    const original = conexoDe({ ...ENTRADA_BASE });
    const linhas = montarRateio(
      original,
      herdeiros([33.3333333333, 33.3333333333, 33.3333333334]),
      ids(3),
      info,
    );
    const soma = linhas.reduce((a, l) => a + Number(l.totalMediaAplicacaoPeriodo), 0);
    expect(soma).toBeCloseTo(Number(original.totalMediaAplicacaoPeriodo), 8);
    expect(linhas[0].motivoComplemento).toContain("(33,3333333333%)");
  });
});
