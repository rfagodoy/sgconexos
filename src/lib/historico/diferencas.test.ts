import { describe, expect, it } from "vitest";
import { acaoDe, descreverRegistro, diferencas, VALOR_SIGILOSO } from "./diferencas";

describe("diferencas", () => {
  it("alteração lista só o campo que mudou", () => {
    const antes = { id: "m1", codigo: "EUR", nome: "Euro", status: "ATIVO" };
    expect(diferencas(antes, { ...antes, nome: "Euro123" })).toEqual([
      { campo: "nome", antes: "Euro", depois: "Euro123" },
    ]);
  });

  it("nada mudou: lista vazia, mesmo com data técnica diferente", () => {
    const antes = { id: "m1", nome: "Euro", atualizado_em: new Date("2026-01-01") };
    expect(diferencas(antes, { ...antes, atualizado_em: new Date("2026-11-26") })).toEqual([]);
  });

  it("inclusão e exclusão listam os campos preenchidos, sem o id", () => {
    const foto = { id: "m1", codigo: "HST", nome: "Teste", extra: null };
    expect(diferencas(null, foto)).toEqual([
      { campo: "codigo", antes: null, depois: "HST" },
      { campo: "nome", antes: null, depois: "Teste" },
    ]);
    expect(diferencas(foto, null).map((campo) => campo.campo)).toEqual(["codigo", "nome"]);
  });

  it("senha e segredo nunca aparecem, só a marca de que mudaram", () => {
    const linhas = diferencas(
      { password_hash: "$2a$12$abc", smtp_senha_cifrada: "x", nome: "A" },
      { password_hash: "$2a$12$def", smtp_senha_cifrada: "x", nome: "A" },
    );
    expect(linhas).toEqual([
      { campo: "password_hash", antes: VALOR_SIGILOSO, depois: VALOR_SIGILOSO },
    ]);
    expect(JSON.stringify(linhas)).not.toContain("$2a$");
  });

  it("a marca de trocar a senha não é segredo", () => {
    expect(diferencas({ must_change_password: true }, { must_change_password: false })).toEqual([
      { campo: "must_change_password", antes: true, depois: false },
    ]);
  });

  it("DECIMAL como texto e número iguais não é alteração; textos numéricos diferentes são", () => {
    expect(diferencas({ valor: "10.50" }, { valor: 10.5 })).toEqual([]);
    expect(diferencas({ codigo: "001" }, { codigo: "1" })).toHaveLength(1);
  });

  it("sim/não do banco (bit) igual a 1/0", () => {
    expect(diferencas({ active: true }, { active: 1 })).toEqual([]);
  });

  it("listas sem mudança não aparecem, sem depender da ordem das chaves", () => {
    const antes = { partes: [{ pessoa_id: "p1", papel: "CONTRATADO" }] };
    expect(diferencas(antes, { partes: [{ papel: "CONTRATADO", pessoa_id: "p1" }] })).toEqual([]);
  });

  it("lista alterada guarda só o que saiu e o que entrou", () => {
    const elenco = Array.from({ length: 1000 }, (_, i) => ({ pessoa: `P${i}`, papel: "Elenco" }));
    const novo = [...elenco.slice(1), { pessoa: "Nova", papel: "Elenco" }];
    novo[10] = { ...novo[10], papel: "Protagonista" };
    const [campo] = diferencas({ elenco }, { elenco: novo });
    expect(campo.lista).toBe(true);
    expect(JSON.parse(String(campo.antes))).toEqual([
      { papel: "Elenco", pessoa: "P0" },
      { papel: "Elenco", pessoa: "P11" },
    ]);
    expect(JSON.parse(String(campo.depois))).toEqual([
      { papel: "Protagonista", pessoa: "P11" },
      { papel: "Elenco", pessoa: "Nova" },
    ]);
  });

  it("lista: item repetido removido uma vez conta como saída", () => {
    const item = { pessoa: "A" };
    const [campo] = diferencas({ elenco: [item, item] }, { elenco: [item] });
    expect(campo).toEqual({
      campo: "elenco",
      antes: '[{"pessoa":"A"}]',
      depois: null,
      lista: true,
    });
  });

  it("texto vazio vale como vazio", () => {
    expect(diferencas({ email: "" }, { email: null })).toEqual([]);
  });
});

describe("acaoDe e descreverRegistro", () => {
  it("decide a ação pelas fotografias", () => {
    expect(acaoDe(null, { id: "a" })).toBe("inclusao");
    expect(acaoDe({ id: "a" }, null)).toBe("exclusao");
    expect(acaoDe({ id: "a" }, { id: "a" })).toBe("alteracao");
    expect(acaoDe(null, null)).toBeNull();
  });

  it("descreve por código e nome", () => {
    expect(descreverRegistro({ codigo: "EUR", nome: "Euro" })).toBe("EUR — Euro");
    expect(descreverRegistro({ login: "maria" })).toBe("maria");
    expect(descreverRegistro({ id: "x" })).toBeNull();
  });
});
