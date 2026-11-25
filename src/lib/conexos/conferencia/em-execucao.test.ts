import { describe, expect, it } from "vitest";
import {
  comecou,
  estadoReal,
  estaRodando,
  MSG_REINICIO,
  registrarParada,
  terminou,
} from "./em-execucao";

const EM_ANDAMENTO = ["LENDO", "COMPARANDO"] as const;
type S = "LENDO" | "COMPARANDO" | "COLUNAS" | "PRONTA" | "ERRO";

describe("estadoReal: o 'em andamento' que não roda mais", () => {
  it("rodando neste processo: fica como está", () => {
    comecou("a");
    expect(estadoReal<S>("a", "COMPARANDO", null, EM_ANDAMENTO)).toEqual({
      status: "COMPARANDO",
      mensagem: null,
      parada: false,
    });
    terminou("a");
    expect(estaRodando("a")).toBe(false);
  });

  it("de um processo anterior (serviço reiniciou): ERRO com o motivo do reinício", () => {
    expect(estadoReal<S>("b", "LENDO", null, EM_ANDAMENTO)).toEqual({
      status: "ERRO",
      mensagem: MSG_REINICIO,
      parada: true,
    });
  });

  it("parou e nem o ERRO foi gravado (log cheio, 26/10): mostra o motivo guardado", () => {
    comecou("c");
    const logCheio = Object.assign(new Error("The transaction log ... is full"), { number: 9002 });
    registrarParada("c", logCheio, "A conferência parou com um erro: ");
    terminou("c");
    const situacao = estadoReal<S>("c", "LENDO", null, EM_ANDAMENTO);
    expect(situacao.status).toBe("ERRO");
    expect(situacao.mensagem).toMatch(
      /^A conferência parou com um erro: O banco de dados está sem espaço/,
    );
  });

  it("estados que não são 'em andamento' não mudam", () => {
    for (const estado of ["COLUNAS", "PRONTA", "ERRO"] as const)
      expect(estadoReal<S>("d", estado, "x", EM_ANDAMENTO)).toEqual({
        status: estado,
        mensagem: "x",
        parada: false,
      });
  });

  it("começar de novo apaga a parada antiga", () => {
    registrarParada("e", new Error("velho"), "");
    comecou("e");
    terminou("e");
    expect(estadoReal<S>("e", "LENDO", null, EM_ANDAMENTO).mensagem).toBe(MSG_REINICIO);
  });
});
