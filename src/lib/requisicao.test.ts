import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server", () => ({ getRequest: () => new Request("http://x/") }));

import { ehDesistencia, respostaDeDesistencia } from "./requisicao";

describe("requisição abandonada pelo navegador (1.4.26)", () => {
  it("reconhece o AbortError, como o Node o lança", () => {
    const controle = new AbortController();
    controle.abort();
    expect(ehDesistencia(controle.signal.reason)).toBe(true);
    expect(ehDesistencia(new DOMException("This operation was aborted", "AbortError"))).toBe(true);
  });

  it("reconhece o AbortError embrulhado em `cause`", () => {
    const original = new DOMException("This operation was aborted", "AbortError");
    expect(ehDesistencia(new Error("falhou ao renderizar", { cause: original }))).toBe(true);
  });

  it("reconhece pela requisição já abortada, qualquer que seja o erro", () => {
    const controle = new AbortController();
    const req = new Request("http://x/", { signal: controle.signal });
    expect(ehDesistencia(new Error("socket hang up"), req)).toBe(false);
    controle.abort();
    expect(ehDesistencia(new Error("socket hang up"), req)).toBe(true);
  });

  it("erro de verdade não é desistência", () => {
    expect(ehDesistencia(new Error("Invalid object name 'dbo.x'"))).toBe(false);
    expect(ehDesistencia(new TypeError("x is not a function"))).toBe(false);
    expect(ehDesistencia(null)).toBe(false);
    expect(ehDesistencia("texto")).toBe(false);
    // Um erro que aponta para si mesmo em `cause` não entra em laço.
    const circular = new Error("x") as Error & { cause?: unknown };
    circular.cause = circular;
    expect(ehDesistencia(circular)).toBe(false);
  });

  it("a resposta é 499, sem corpo", async () => {
    const resposta = respostaDeDesistencia();
    expect(resposta.status).toBe(499);
    expect(await resposta.text()).toBe("");
  });
});
