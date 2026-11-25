import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { estaCifrado, haChaveDeSegredos, proteger, revelar } from "./segredos";

const CHAVE_A = "a".repeat(64);
const CHAVE_B = "b".repeat(64);

describe("segredos cifrados no banco (1.4.23)", () => {
  const original = process.env.SG_CHAVE_SEGREDOS;
  beforeEach(() => {
    process.env.SG_CHAVE_SEGREDOS = CHAVE_A;
  });
  afterEach(() => {
    if (original === undefined) delete process.env.SG_CHAVE_SEGREDOS;
    else process.env.SG_CHAVE_SEGREDOS = original;
  });

  it("cifra e abre, inclusive com acentos", () => {
    const cifrado = proteger("Sênha~do-SMTP!çã 123");
    expect(estaCifrado(cifrado)).toBe(true);
    expect(cifrado).not.toContain("SMTP");
    expect(revelar(cifrado)).toBe("Sênha~do-SMTP!çã 123");
  });

  it("o mesmo valor cifrado duas vezes sai diferente (IV novo a cada vez)", () => {
    expect(proteger("segredo")).not.toBe(proteger("segredo"));
  });

  it("não cifra duas vezes nem o vazio", () => {
    const cifrado = proteger("segredo");
    expect(proteger(cifrado)).toBe(cifrado);
    expect(proteger("")).toBe("");
    expect(revelar("")).toBe("");
    expect(revelar(null)).toBe("");
  });

  it("valor antigo, em texto puro, continua sendo lido", () => {
    expect(revelar("segredo-antigo")).toBe("segredo-antigo");
  });

  it("sem chave nada é cifrado, e o que já está cifrado vira vazio com aviso", () => {
    const cifrado = proteger("segredo");
    delete process.env.SG_CHAVE_SEGREDOS;
    expect(haChaveDeSegredos()).toBe(false);
    expect(proteger("segredo")).toBe("segredo");
    const aviso = vi.fn();
    expect(revelar(cifrado, aviso)).toBe("");
    expect(aviso).toHaveBeenCalledOnce();
  });

  it("chave inválida conta como sem chave", () => {
    process.env.SG_CHAVE_SEGREDOS = "curta";
    expect(haChaveDeSegredos()).toBe(false);
    expect(proteger("segredo")).toBe("segredo");
  });

  it("com outra chave o valor não abre: vazio e aviso, sem lançar", () => {
    const cifrado = proteger("segredo");
    process.env.SG_CHAVE_SEGREDOS = CHAVE_B;
    const aviso = vi.fn();
    expect(revelar(cifrado, aviso)).toBe("");
    expect(aviso).toHaveBeenCalledOnce();
  });

  it("valor cifrado adulterado não abre", () => {
    const cifrado = proteger("segredo");
    const adulterado = cifrado.slice(0, -4) + (cifrado.endsWith("AAAA") ? "BBBB" : "AAAA");
    expect(revelar(adulterado)).toBe("");
  });
});
