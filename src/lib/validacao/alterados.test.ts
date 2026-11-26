import { describe, expect, it } from "vitest";
import { z } from "zod";
import { camposAlterados, validarAlterados } from "./alterados";

interface Registro {
  nome: string;
  inicio: string;
  termino: string;
  sap: string;
}

const shape = {
  nome: z.string().trim().min(1, "obrigatório").max(10, "máximo 10"),
  sap: z.string().regex(/^\d*$/, "só dígitos"),
};
const cruzadas = [
  {
    campos: ["inicio", "termino"] as const,
    conferir: (reg: Registro) => (reg.termino < reg.inicio ? "término antes do início" : null),
    campo: "termino" as const,
  },
];

describe("validarAlterados", () => {
  it("inclusão confere todos os campos", () => {
    const { falhas } = validarAlterados<Registro>(shape, null, { nome: " ", sap: "12a" });
    expect(falhas.map((falha) => falha.campo).sort()).toEqual(["nome", "sap"]);
  });

  it("edição não confere campo antigo fora da regra que não mudou", () => {
    const antes = { nome: "Fulano", sap: "AB12", inicio: "", termino: "" };
    const { falhas } = validarAlterados<Registro>(
      shape,
      antes,
      { ...antes, nome: "Beltrano" },
      cruzadas,
    );
    expect(falhas).toEqual([]);
  });

  it("edição recusa o campo alterado fora da regra e devolve o valor transformado", () => {
    const antes = { nome: "Fulano", sap: "1" };
    const ok = validarAlterados<Registro>(shape, antes, { nome: "  Ciclano  " });
    expect(ok.falhas).toEqual([]);
    expect(ok.valores.nome).toBe("Ciclano");
    const ruim = validarAlterados<Registro>(shape, antes, { sap: "x" });
    expect(ruim.falhas).toEqual([{ campo: "sap", mensagem: "só dígitos" }]);
  });

  it("regra cruzada só roda quando um dos seus campos muda, com o registro mesclado", () => {
    const antes = { nome: "A", sap: "", inicio: "2026-01-10", termino: "2026-01-01" };
    expect(validarAlterados<Registro>(shape, antes, { nome: "B" }, cruzadas).falhas).toEqual([]);
    const { falhas } = validarAlterados<Registro>(shape, antes, { inicio: "2026-01-05" }, cruzadas);
    expect(falhas).toEqual([{ campo: "termino", mensagem: "término antes do início" }]);
  });

  it("vazio, null e undefined contam como o mesmo valor; números comparam por valor", () => {
    expect(
      camposAlterados({ a: "", b: 1 } as Record<string, unknown>, { a: null, b: "1" }),
    ).toEqual([]);
    expect(camposAlterados({ a: [1] } as Record<string, unknown>, { a: [1, 2] })).toEqual(["a"]);
  });
});
