/**
 * Código SAP e E-mail opcionais (1.4.13): na inclusão de herdeiro, e na edição
 * de um cadastro em que o campo já está vazio. Preenchidos, valem as regras de
 * sempre; nas outras telas, continuam obrigatórios.
 */
import { describe, expect, it } from "vitest";
import { criarPessoaSchema, pessoaSchema } from "./schema";

const BASE = {
  tipoCadastro: "PF_ESTRANGEIRA",
  nome: "Herdeira",
  numeroIdentificacao: "AB123",
  codigoSap: "",
  email: "",
  telefonesCelular: [],
  telefonesFixo: [],
  status: "ATIVO",
};

const camposComErro = (resultado: ReturnType<typeof pessoaSchema.safeParse>) =>
  resultado.success ? [] : resultado.error.issues.map((i) => i.path[0]);

describe("pessoaSchema", () => {
  it("sem opção, Código SAP e E-mail são obrigatórios", () => {
    const resultado = pessoaSchema.safeParse(BASE);
    expect(camposComErro(resultado)).toEqual(expect.arrayContaining(["codigoSap", "email"]));
  });

  it("com as opções, os dois podem ficar vazios", () => {
    const resultado = criarPessoaSchema({ codigoSap: true, email: true }).safeParse(BASE);
    expect(resultado.success).toBe(true);
  });

  it("cada campo tem a própria opção", () => {
    const resultado = criarPessoaSchema({ codigoSap: true }).safeParse(BASE);
    expect(camposComErro(resultado)).toEqual(["email"]);
  });

  it("opcional preenchido ainda passa pela validação", () => {
    const resultado = criarPessoaSchema({ codigoSap: true, email: true }).safeParse({
      ...BASE,
      codigoSap: "12A",
      email: "sem-arroba",
    });
    expect(camposComErro(resultado)).toEqual(expect.arrayContaining(["codigoSap", "email"]));
  });
});
