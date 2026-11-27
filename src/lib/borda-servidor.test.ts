import { describe, expect, it } from "vitest";
import { ehCorpoIlegivel, ehServerFnSemId, resumirErroDoFramework } from "./borda-servidor";

describe("ehServerFnSemId", () => {
  it.each(["/_serverFn/", "/_serverFn//", "/_serverFn///"])("%s é sem id", (caminho) => {
    expect(ehServerFnSemId(caminho)).toBe(true);
  });
  it.each(["/_serverFn", "/_serverFn/abc", "/_serverFn/abc/", "/conexos", "/"])(
    "%s não é",
    (caminho) => {
      expect(ehServerFnSemId(caminho)).toBe(false);
    },
  );
});

describe("ehCorpoIlegivel", () => {
  const corpo = '{"t":25,"i":0,"s":{"message":{"t":1,"s":"Seroval Error (step: 3)"}}}';
  it("500 com a frase do seroval", () => expect(ehCorpoIlegivel(500, corpo)).toBe(true));
  it("outro status ou outro erro não", () => {
    expect(ehCorpoIlegivel(400, corpo)).toBe(false);
    expect(ehCorpoIlegivel(500, '{"message":"Falha no banco"}')).toBe(false);
  });
});

describe("resumirErroDoFramework", () => {
  it("vira uma linha JSON curta, sem pilha", () => {
    const erro = new Error("x".repeat(500));
    erro.name = "SerovalDeserializationError";
    const linha = resumirErroDoFramework(["Server Fn Error!", erro]);
    expect(linha).not.toBeNull();
    const lido = JSON.parse(linha!);
    expect(lido).toMatchObject({ evento: "serverfn.erro", tipo: "SerovalDeserializationError" });
    expect(lido.mensagem).toHaveLength(200);
    expect(linha).not.toContain("at ");
  });
  it("outras chamadas do console passam", () => {
    expect(resumirErroDoFramework(["outra coisa", new Error("x")])).toBeNull();
  });
});
