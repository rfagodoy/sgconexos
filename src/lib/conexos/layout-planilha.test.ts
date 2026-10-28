import { describe, expect, it } from "vitest";
import { formatoEsperado } from "./layout-planilha";

describe("formatoEsperado", () => {
  // "Participante falecido" é TEXTO LIVRE ("Falecida em 09/12/2016"), não
  // Sim/Não: o assistente de layout acusava a coluna de conteúdo errado.
  it("não confere o formato de Participante falecido", () => {
    expect(formatoEsperado("participanteFalecido")).toBeNull();
    expect(formatoEsperado("contratadaFalecido")).toBeNull();
  });

  it("continua conferindo os formatos fixos", () => {
    expect(formatoEsperado("participanteCpf")).toBe("cpf");
    expect(formatoEsperado("cf:x", { x: "boolean" })).toBe("simnao");
  });
});
