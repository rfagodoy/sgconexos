import { describe, expect, it } from "vitest";
import {
  criarLeitor,
  ESPERA_LACUNA_MS,
  filtroDaLeitura,
  processarLidas,
  type LinhaLida,
} from "./ponte-leitor";

const EU = "no-a:1:abc";
const OUTRA = "no-b:2:xyz";
const linha = (id: number, origem = OUTRA): LinhaLida => ({ id: String(id), origem });
const ids = (linhas: LinhaLida[]) => linhas.map((uma) => Number(uma.id));

/**
 * Simula a consulta da ponte sobre uma "tabela" de linhas visíveis: aplica o
 * mesmo filtro (`id > ultimo or id in (lacunas)`), em ordem de id.
 */
function consultar(leitor: ReturnType<typeof criarLeitor>, visiveis: LinhaLida[]) {
  const pendentes = new Set(leitor.pendentes.keys());
  return visiveis
    .filter((uma) => Number(uma.id) > leitor.ultimo || pendentes.has(Number(uma.id)))
    .sort((uma, outra) => Number(uma.id) - Number(outra.id));
}

describe("ponte de avisos: lacunas do IDENTITY (1.4.36)", () => {
  it("o id confirmado fora de ordem é entregue uma vez, na leitura seguinte", () => {
    const leitor = criarLeitor(4);
    // Leitura 1: o 6 ainda não foi confirmado (RCSI não espera, só não o vê).
    const primeira = processarLidas(leitor, consultar(leitor, [linha(5), linha(7)]), EU, 0);
    expect(ids(primeira)).toEqual([5, 7]);
    expect(leitor.ultimo).toBe(7);
    expect([...leitor.pendentes.keys()]).toEqual([6]);
    expect(filtroDaLeitura(leitor)).toBe("(id > 7 or id in (6))");

    // Leitura 2: o 6 apareceu.
    const tabela = [linha(5), linha(6), linha(7)];
    const segunda = processarLidas(leitor, consultar(leitor, tabela), EU, 2000);
    expect(ids(segunda)).toEqual([6]);
    expect(leitor.pendentes.size).toBe(0);

    // Leitura 3: nada de novo, nada reentregue.
    expect(processarLidas(leitor, consultar(leitor, tabela), EU, 4000)).toEqual([]);
    expect(filtroDaLeitura(leitor)).toBe("(id > 7)");
  });

  it("a lacuna que nunca aparece (INSERT desfeito) é largada depois de 10 s", () => {
    const leitor = criarLeitor(4);
    processarLidas(leitor, [linha(5), linha(7)], EU, 0);
    processarLidas(leitor, [], EU, ESPERA_LACUNA_MS - 1);
    expect([...leitor.pendentes.keys()]).toEqual([6]);
    processarLidas(leitor, [], EU, ESPERA_LACUNA_MS);
    expect(leitor.pendentes.size).toBe(0);
    expect(filtroDaLeitura(leitor)).toBe("(id > 7)");
  });

  it("o pulo de 1000 do IDENTITY (restart do SQL Server) não vira lacuna", () => {
    const leitor = criarLeitor(10);
    const entregues = processarLidas(leitor, [linha(1011)], EU, 0);
    expect(ids(entregues)).toEqual([1011]);
    expect(leitor.ultimo).toBe(1011);
    expect(leitor.pendentes.size).toBe(0);
  });

  it("as linhas desta máquina avançam o ponto, e as lacunas, mas não são entregues", () => {
    const leitor = criarLeitor(0);
    const entregues = processarLidas(leitor, [linha(1, EU), linha(3)], EU, 0);
    expect(ids(entregues)).toEqual([3]);
    expect(leitor.ultimo).toBe(3);
    expect([...leitor.pendentes.keys()]).toEqual([2]);
    // A lacuna era desta máquina: some da lista, sem entrega.
    expect(processarLidas(leitor, [linha(2, EU)], EU, 1000)).toEqual([]);
    expect(leitor.pendentes.size).toBe(0);
  });
});
