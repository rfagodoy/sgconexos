/**
 * RF007 — as 19 colunas calculadas, conferidas contra contas feitas à mão.
 *
 * Os valores esperados saem da regra (ver o cabeçalho de `calculados.ts` e o
 * dicionário em `docs/dicionario-colunas-calculadas.md`), não de uma execução
 * do código: um teste que só fotografa o resultado atual não pega erro nenhum.
 * A paridade com o T-SQL continua com o `check:rf007`, que precisa de banco.
 */
import { describe, expect, it } from "vitest";
import { computeCalculados, type CalculadosInput } from "./calculados";

const vazio: CalculadosInput = {
  origemDespesaNome: "Reexibição",
  situacaoNome: "Em aberto",
  considerar: undefined,
  funcao: "",
  obra: "A História de Ester",
  cliente: "Rede Norte TV",
  instrumentoLicenciamento: "LIC-2024-031",
  dataReexibicao: "2024-03-15",
  vendaBruta: null,
  taxaConversao: null,
  deducoes: null,
  percSobreVenda: null,
  percSobreReexibicao: null,
  percSobreReexibicaoParcial: null,
  totalMediaAplicacaoPeriodo: null,
  totalPagoElenco: null,
  mediaUltimas12: null,
  valorRetribuicaoMensal: null,
  numeroCapitulos: null,
  capitulosReexibidos: null,
  variacao: null,
};
const caso = (c: Partial<CalculadosInput>) => computeCalculados({ ...vazio, ...c });

/** Venda de US$ 1.000 a 5,00, com R$ 500 de deduções: bruto 5.000, líquido 4.500. */
const venda: Partial<CalculadosInput> = {
  origemDespesaNome: "Venda",
  vendaBruta: 1000,
  taxaConversao: 5,
  deducoes: 500,
  percSobreVenda: 10,
  // 50.000 / 200.000 = 25% do elenco
  totalMediaAplicacaoPeriodo: 50_000,
  totalPagoElenco: 200_000,
};

describe("venda", () => {
  it("bases do repasse: bruto em reais, líquido e percentual calculado", () => {
    const r = caso(venda);
    expect(r.valorBrutoReais).toBe(5000);
    expect(r.valorLiquidoRepasse).toBe(4500);
    expect(r.percCalculado).toBe(0.25);
  });

  it("elenco: % sobre venda × % calculado × líquido, e nada em Direção", () => {
    const r = caso({ ...venda, considerar: "ELENCO_ARTISTICO" });
    expect(r.tipoParticipacao).toBe("Elenco");
    expect(r.valorPagarVendaElenco).toBeCloseTo(0.1 * 0.25 * 4500, 10); // 112,50
    expect(r.valorPagarVendaDirCriacao).toBe(0);
    expect(r.totalPagarVenda).toBeCloseTo(112.5, 10);
  });

  it("direção/criação: % sobre venda × líquido, sem o % calculado", () => {
    const r = caso({ ...venda, considerar: "DIRECAO_CRIACAO" });
    expect(r.tipoParticipacao).toBe("Direção");
    expect(r.valorPagarVendaDirCriacao).toBeCloseTo(0.1 * 4500, 10); // 450
    expect(r.valorPagarVendaElenco).toBe(0);
  });

  it("direção/criação com base no elenco: usa o % calculado, mas cai em Direção", () => {
    const r = caso({ ...venda, considerar: "DIRECAO_CRIACAO_BASE_ELENCO" });
    expect(r.valorPagarVendaDirCriacao).toBeCloseTo(0.1 * 0.25 * 4500, 10);
    expect(r.valorPagarVendaElenco).toBe(0);
  });

  it('Diretor(a) de "Os Dez Mandamentos - Filme": usa o % calculado, como a planilha', () => {
    for (const funcao of ["Diretor", "Diretora", " diretora "]) {
      const r = caso({
        ...venda,
        considerar: "DIRECAO_CRIACAO",
        funcao,
        obra: "Os Dez Mandamentos - Filme",
      });
      expect(r.tipoParticipacao).toBe("Direção");
      expect(r.valorPagarVendaDirCriacao).toBeCloseTo(0.1 * 0.25 * 4500, 10); // 112,50
    }
  });

  it("a exceção dos Dez Mandamentos vale só para Diretor(a) e só no Filme", () => {
    const dir = { ...venda, considerar: "DIRECAO_CRIACAO" };
    const fora = [
      caso({ ...dir, funcao: "Co-Diretor", obra: "Os Dez Mandamentos - Filme" }),
      caso({ ...dir, funcao: "Roteirista", obra: "Os Dez Mandamentos - Filme" }),
      caso({ ...dir, funcao: "Diretor", obra: "Os Dez Mandamentos" }),
      caso({ ...dir, funcao: "Diretor", obra: "Jesus" }),
    ];
    for (const r of fora) expect(r.valorPagarVendaDirCriacao).toBeCloseTo(0.1 * 4500, 10);
  });

  it("origem Venda zera a reexibição, mesmo com % e médias preenchidos", () => {
    const r = caso({ ...venda, percSobreReexibicao: 15, mediaUltimas12: 2000 });
    expect(r.valorPagarReexibicao).toBe(0);
    expect(r.valorPagarReexibicaoMedia).toBe(0);
  });

  it("origem unificada diz de que obra, para quem e qual contrato", () => {
    expect(caso(venda).origemUnificada).toBe(
      "Venda de A História de Ester para Rede Norte TV, Ctr. LIC-2024-031",
    );
    expect(caso({ ...venda, cliente: "", instrumentoLicenciamento: "" }).origemUnificada).toBe(
      "Venda de A História de Ester para —, Ctr. s/n",
    );
  });
});

describe("reexibição", () => {
  const reex: Partial<CalculadosInput> = {
    percSobreReexibicao: 15,
    totalMediaAplicacaoPeriodo: 50_000,
    mediaUltimas12: 2000,
    percSobreReexibicaoParcial: 2,
    numeroCapitulos: 100,
    capitulosReexibidos: 10,
  };

  it("reexibição, média e parcial por capítulos somam no total", () => {
    const r = caso(reex);
    expect(r.valorPagarReexibicao).toBeCloseTo(0.15 * 50_000, 10); // 7.500
    expect(r.valorPagarReexibicaoMedia).toBeCloseTo(0.15 * 2000, 10); // 300
    // (50.000 / 100 capítulos) × 10 reexibidos × 2% = 100
    expect(r.valorPagarReexibicaoParcial).toBeCloseTo(100, 10);
    expect(r.totalPagarReexibicao).toBeCloseTo(7900, 10);
    expect(r.dcOriginal).toBeCloseTo(7900, 10);
  });

  it("capítulos fracionados (1.1.10) entram sem arredondar", () => {
    const r = caso({ ...reex, numeroCapitulos: 2.2863 });
    expect(r.valorPagarReexibicaoParcial).toBeCloseTo((50_000 / 2.2863) * 10 * 0.02, 8);
  });

  it("parcial por cláusula usa a retribuição mensal, não os capítulos", () => {
    const r = caso({
      ...reex,
      origemDespesaNome: "Reexibição Parcial - Cláusula",
      valorRetribuicaoMensal: 3000,
    });
    expect(r.valorPagarReexibicaoParcial).toBeCloseTo(0.02 * 3000, 10); // 60
  });

  it("origem unificada traz a data da reexibição em DD/MM/AAAA", () => {
    expect(caso(reex).origemUnificada).toBe("Reexibição de A História de Ester em 15/03/2024");
    expect(caso({ ...reex, dataReexibicao: null }).origemUnificada).toBe(
      "Reexibição de A História de Ester em ",
    );
  });
});

describe("variação e situação", () => {
  const elencoVenda: Partial<CalculadosInput> = { ...venda, considerar: "ELENCO_ARTISTICO" };

  it("a variação é fração (0,20 = 20%) aplicada sobre o total", () => {
    const r = caso({ ...elencoVenda, variacao: 0.2 });
    expect(r.valorVariacaoVenda).toBeCloseTo(0.2 * 112.5, 10); // 22,50
    expect(r.valorAtualizadoVenda).toBeCloseTo(135, 10);
  });

  it("em aberto: o D.C. original vai para 'em aberto', sem a variação", () => {
    const r = caso({ ...elencoVenda, variacao: 0.2 });
    expect(r.dcEmAberto).toBeCloseTo(112.5, 10);
    expect(r.dcPagos).toBe(0);
  });

  it("pago: vai para 'pagos' já ATUALIZADO pela variação", () => {
    const r = caso({ ...elencoVenda, variacao: 0.2, situacaoNome: "Pago" });
    expect(r.dcEmAberto).toBe(0);
    expect(r.dcPagos).toBeCloseTo(135, 10);
  });

  it("o nome do cadastro é comparado sem caixa nem espaços nas pontas", () => {
    const r = caso({ ...elencoVenda, origemDespesaNome: "  VENDA ", situacaoNome: " pago" });
    expect(r.valorPagarReexibicao).toBe(0);
    expect(r.dcPagos).toBeCloseTo(112.5, 10);
  });
});

describe("operandos ausentes", () => {
  it("tudo vazio dá zero em todas as colunas numéricas, sem NaN", () => {
    const r = caso({});
    for (const [coluna, valor] of Object.entries(r)) {
      if (typeof valor === "number") expect(valor, coluna).toBe(0);
    }
  });

  it("total pago ao elenco zero não divide por zero", () => {
    expect(caso({ ...venda, totalPagoElenco: 0 }).percCalculado).toBe(0);
  });

  it("nº de capítulos zero zera a parcial por capítulos", () => {
    const r = caso({
      numeroCapitulos: 0,
      totalMediaAplicacaoPeriodo: 50_000,
      capitulosReexibidos: 3,
    });
    expect(r.valorPagarReexibicaoParcial).toBe(0);
  });

  it("número inválido (NaN, Infinity) conta como zero", () => {
    const r = caso({ ...venda, vendaBruta: Number.NaN, deducoes: Number.POSITIVE_INFINITY });
    expect(r.valorBrutoReais).toBe(0);
    expect(r.valorLiquidoRepasse).toBe(0);
  });
});
