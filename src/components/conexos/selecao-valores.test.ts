import { describe, expect, it } from "vitest";
import { selecaoComValoresNaoVistos } from "./selecao-valores";

const base = {
  carregadas: ["A", "B", "C"] as (string | null)[],
  marcas: new Map<string | null, boolean>(),
  inicial: null,
  padraoGeral: null,
};

describe("selecaoComValoresNaoVistos (lista de valores cortada)", () => {
  it("sem filtro e nada mexido: continua sem filtro", () => {
    expect(selecaoComValoresNaoVistos(base)).toBeUndefined();
  });

  it("desmarcar um valor vira 'tudo, exceto ele' — os não vistos continuam valendo", () => {
    expect(selecaoComValoresNaoVistos({ ...base, marcas: new Map([["B", false]]) })).toEqual({
      valores: ["B"],
      vazias: false,
      exceto: true,
    });
  });

  it("desmarcar (Vazias) vira 'exceto vazias'", () => {
    expect(
      selecaoComValoresNaoVistos({
        ...base,
        carregadas: [null, "A"],
        marcas: new Map([[null, false]]),
      }),
    ).toEqual({ valores: [], vazias: true, exceto: true });
  });

  it("desmarcar tudo e marcar dois: só os dois", () => {
    expect(
      selecaoComValoresNaoVistos({
        ...base,
        padraoGeral: false,
        marcas: new Map([
          ["A", true],
          ["C", true],
        ]),
      }),
    ).toEqual({ valores: ["A", "C"], vazias: false });
  });

  it("desmarcar tudo sem marcar nada: nada", () => {
    expect(selecaoComValoresNaoVistos({ ...base, padraoGeral: false })).toBe("nada");
  });

  it("filtro de marcados anterior: mantém valores que a lista não trouxe", () => {
    expect(
      selecaoComValoresNaoVistos({
        ...base,
        inicial: { valores: ["A", "Z"], vazias: false },
        marcas: new Map([["B", true]]),
      }),
    ).toEqual({ valores: ["A", "B", "Z"], vazias: false });
  });

  it("filtro 'exceto' anterior: remarcar o excluído tira o filtro", () => {
    expect(
      selecaoComValoresNaoVistos({
        ...base,
        inicial: { valores: ["B"], vazias: false, exceto: true },
        marcas: new Map([["B", true]]),
      }),
    ).toBeUndefined();
  });

  it("filtro 'exceto' anterior: excluído que a lista não trouxe continua excluído", () => {
    expect(
      selecaoComValoresNaoVistos({
        ...base,
        inicial: { valores: ["Z"], vazias: false, exceto: true },
        marcas: new Map([["A", false]]),
      }),
    ).toEqual({ valores: ["A", "Z"], vazias: false, exceto: true });
  });

  it("'Selecionar tudo' depois de um filtro anterior descarta o anterior", () => {
    expect(
      selecaoComValoresNaoVistos({
        ...base,
        inicial: { valores: ["A"], vazias: false },
        padraoGeral: true,
      }),
    ).toBeUndefined();
  });
});
