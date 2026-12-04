import { describe, expect, it } from "vitest";
import { comecou, estadoReal, MSG_REINICIO, registrarParada } from "./em-execucao";

const EM_ANDAMENTO = ["LENDO", "COMPARANDO"] as const;
type S = "LENDO" | "COMPARANDO" | "COLUNAS" | "PRONTA" | "ERRO";

describe("estadoReal: o 'em andamento' que não roda mais", () => {
  it("em andamento com dono vivo (desta ou de outra máquina): fica como está", () => {
    expect(
      estadoReal<S>({ id: "a", status: "COMPARANDO", mensagem: null, vivo: true }, EM_ANDAMENTO),
    ).toEqual({ status: "COMPARANDO", mensagem: null, parada: false });
  });

  it("sem dono vivo (prazo vencido, ou o processo antigo desta máquina): ERRO com o motivo do reinício", () => {
    expect(
      estadoReal<S>({ id: "b", status: "LENDO", mensagem: null, vivo: false }, EM_ANDAMENTO),
    ).toEqual({ status: "ERRO", mensagem: MSG_REINICIO, parada: true });
  });

  it("a linha sem id (só status, mensagem e vivo) também serve", () => {
    expect(estadoReal<S>({ status: "LENDO", mensagem: null, vivo: false }, EM_ANDAMENTO)).toEqual({
      status: "ERRO",
      mensagem: MSG_REINICIO,
      parada: true,
    });
  });

  it("parou e nem o ERRO foi gravado (log cheio, 26/10): mostra o motivo guardado", () => {
    comecou("c");
    const logCheio = Object.assign(new Error("The transaction log ... is full"), { number: 9002 });
    registrarParada("c", logCheio, "A conferência parou com um erro: ");
    const situacao = estadoReal<S>(
      { id: "c", status: "LENDO", mensagem: null, vivo: false },
      EM_ANDAMENTO,
    );
    expect(situacao.status).toBe("ERRO");
    expect(situacao.mensagem).toMatch(
      /^A conferência parou com um erro: O banco de dados está sem espaço/,
    );
  });

  it("estados que não são 'em andamento' não mudam, vivos ou não", () => {
    for (const estado of ["COLUNAS", "PRONTA", "ERRO"] as const)
      for (const vivo of [true, false])
        expect(
          estadoReal<S>({ id: "d", status: estado, mensagem: "x", vivo }, EM_ANDAMENTO),
        ).toEqual({ status: estado, mensagem: "x", parada: false });
  });

  it("começar de novo apaga a parada antiga", () => {
    registrarParada("e", new Error("velho"), "");
    comecou("e");
    expect(
      estadoReal<S>({ id: "e", status: "LENDO", mensagem: null, vivo: false }, EM_ANDAMENTO)
        .mensagem,
    ).toBe(MSG_REINICIO);
  });
});
