import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { posicaoDoTrechoComHash } from "./trecho-por-hash";

const sha = (texto: string) => createHash("sha256").update(texto).digest("hex");

describe("procura de um texto conhecido só pelo SHA-256 (1.4.34)", () => {
  const PALAVRA = "palavra-de-teste";
  const HASH = sha(PALAVRA);

  it("acha o trecho no meio do texto e devolve a posição", () => {
    const texto = `const a="x";const b="${PALAVRA}";`;
    expect(posicaoDoTrechoComHash(texto, PALAVRA.length, HASH)).toBe(texto.indexOf(PALAVRA));
  });

  it("acha no começo e no fim do texto", () => {
    expect(posicaoDoTrechoComHash(PALAVRA + "...", PALAVRA.length, HASH)).toBe(0);
    expect(posicaoDoTrechoComHash("..." + PALAVRA, PALAVRA.length, HASH)).toBe(3);
  });

  it("ignora maiúsculas e minúsculas, no texto e no hash informado", () => {
    expect(posicaoDoTrechoComHash("x" + PALAVRA.toUpperCase(), PALAVRA.length, HASH)).toBe(1);
    expect(posicaoDoTrechoComHash(PALAVRA, PALAVRA.length, HASH.toUpperCase())).toBe(0);
  });

  it("devolve -1 quando o trecho não está, ou está incompleto", () => {
    expect(posicaoDoTrechoComHash("nada aqui", PALAVRA.length, HASH)).toBe(-1);
    expect(posicaoDoTrechoComHash(PALAVRA.slice(0, -1), PALAVRA.length, HASH)).toBe(-1);
    expect(posicaoDoTrechoComHash("", PALAVRA.length, HASH)).toBe(-1);
  });

  it("tamanho inválido não acha nada", () => {
    expect(posicaoDoTrechoComHash(PALAVRA, 0, HASH)).toBe(-1);
    expect(posicaoDoTrechoComHash(PALAVRA, 1.5, HASH)).toBe(-1);
  });
});
