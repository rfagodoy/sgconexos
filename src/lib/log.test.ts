import { describe, expect, it } from "vitest";
import { erroEsperado } from "./log";

/** Como o `.validator()` de um server function lança: Error com a lista em JSON. */
const erroDeValidacao = () =>
  new Error(
    JSON.stringify(
      [
        {
          code: "invalid_type",
          expected: "string",
          received: "undefined",
          path: ["id"],
          message: "Required",
        },
      ],
      null,
      2,
    ),
  );

/** Como `ErroHttp` (src/lib/auth/sessao.ts), sem puxar a sessão para o teste. */
const comStatus = (statusCode: number, message = "recusado") =>
  Object.assign(new Error(message), { statusCode });

describe("erroEsperado: o que NÃO vai para Administração › Erros", () => {
  it("recusa com status 4xx (permissão, senha errada, conflito)", () => {
    expect(erroEsperado(comStatus(403, "Usuário ou senha inválidos."))).toBe(true);
    expect(erroEsperado(comStatus(409))).toBe(true);
    expect(erroEsperado(comStatus(429))).toBe(true);
  });

  it("entrada recusada pelo validador do server function", () => {
    expect(erroEsperado(erroDeValidacao())).toBe(true);
  });

  it("erro 5xx e Error comum continuam sendo registrados", () => {
    expect(erroEsperado(comStatus(500))).toBe(false);
    expect(erroEsperado(new Error("Failed to connect to localhost:14333 in 15000ms"))).toBe(false);
  });

  it("mensagem que só parece JSON não engana", () => {
    expect(erroEsperado(new Error("[sgconexos] falhou ao gravar"))).toBe(false);
    expect(erroEsperado(new Error("[1, 2, 3]"))).toBe(false);
    expect(erroEsperado(new Error("[]"))).toBe(false);
  });

  it("o que nem é objeto", () => {
    expect(erroEsperado("texto")).toBe(false);
    expect(erroEsperado(null)).toBe(false);
  });
});
