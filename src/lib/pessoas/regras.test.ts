/**
 * Pessoa validada pelos campos alterados (1.4.31): a regra do formulário vale
 * para o que muda; o legado da carga que não muda continua salvando.
 */
import { describe, expect, it } from "vitest";
import { validarPessoaAlterada, type DadosPessoa } from "./regras";

const CPF_VALIDO = "529.982.247-25";
const CNPJ_VALIDO = "11.222.333/0001-81";

const PF: DadosPessoa = {
  tipoCadastro: "PF_BRASILEIRA",
  nome: "Fulana de Tal",
  numeroIdentificacao: null,
  cnpj: null,
  cpf: CPF_VALIDO,
  dataNascimento: "1980-05-01",
  participanteFalecido: null,
  codigoSap: "123456",
  email: "fulana@exemplo.com",
  telefonesCelular: [],
  telefonesFixo: [],
  status: "ATIVO",
};

const campos = (resultado: ReturnType<typeof validarPessoaAlterada>) =>
  resultado.falhas.map((falha) => falha.campo);

describe("inclusão", () => {
  it("confere tudo pelas regras do formulário", () => {
    const resultado = validarPessoaAlterada(null, { ...PF, cpf: "111.111.111-11", nome: " " });
    expect(campos(resultado)).toEqual(expect.arrayContaining(["cpf", "nome"]));
  });

  it("aceita SAP e e-mail vazios (janela do herdeiro/contratado)", () => {
    const resultado = validarPessoaAlterada(null, { ...PF, codigoSap: "", email: "" });
    expect(resultado.falhas).toEqual([]);
  });

  it("exige o documento do tipo mesmo ausente", () => {
    const resultado = validarPessoaAlterada(null, { ...PF, cpf: null });
    expect(campos(resultado)).toEqual(["cpf"]);
  });

  it("recusa campo de outro tipo", () => {
    const resultado = validarPessoaAlterada(null, { ...PF, cnpj: CNPJ_VALIDO });
    expect(campos(resultado)).toEqual(["cnpj"]);
  });

  it("CNPJ sai sem máscara e o nome aparado", () => {
    const resultado = validarPessoaAlterada(null, {
      ...PF,
      tipoCadastro: "PJ_BRASILEIRA",
      cpf: null,
      dataNascimento: null,
      cnpj: CNPJ_VALIDO,
      nome: "  Empresa  ",
    });
    expect(resultado.falhas).toEqual([]);
    expect(resultado.valores.cnpj).toBe("11222333000181");
    expect(resultado.valores.nome).toBe("Empresa");
  });

  it("limita os telefones", () => {
    const muitos = Array.from({ length: 11 }, () => "(11) 91234-5678");
    expect(campos(validarPessoaAlterada(null, { ...PF, telefonesCelular: muitos }))).toEqual([
      "telefonesCelular",
    ]);
    const longo = ["(11) 91234-5678" + "x".repeat(10)];
    expect(campos(validarPessoaAlterada(null, { ...PF, telefonesCelular: longo }))).toEqual([
      "telefonesCelular",
    ]);
  });
});

describe("edição de cadastro da carga (legado)", () => {
  const LEGADO: DadosPessoa = {
    ...PF,
    codigoSap: "F01001441",
    cpf: "123.456.789-00",
    email: "",
    nome: "N".repeat(146),
  };

  it("SAP com letras que não mudou: aceito", () => {
    const resultado = validarPessoaAlterada(LEGADO, {
      ...LEGADO,
      telefonesCelular: ["(11) 91234-5678"],
    });
    expect(resultado.falhas).toEqual([]);
    expect(resultado.alterados).toEqual(["telefonesCelular"]);
  });

  it("SAP trocado por outro com letras: recusado", () => {
    const resultado = validarPessoaAlterada(LEGADO, { ...LEGADO, codigoSap: "F02" });
    expect(campos(resultado)).toEqual(["codigoSap"]);
  });

  it("SAP trocado por um só de dígitos: aceito", () => {
    expect(validarPessoaAlterada(LEGADO, { ...LEGADO, codigoSap: "1441" }).falhas).toEqual([]);
  });

  it("e-mail vazio que continua vazio: aceito; preenchido sem @: recusado", () => {
    expect(validarPessoaAlterada(LEGADO, { ...LEGADO }).falhas).toEqual([]);
    expect(campos(validarPessoaAlterada(LEGADO, { ...LEGADO, email: "semarroba" }))).toEqual([
      "email",
    ]);
  });

  it("SAP preenchido apagado na edição: recusado (só fica vazio o que já era)", () => {
    const comSap = { ...PF };
    expect(campos(validarPessoaAlterada(comSap, { ...comSap, codigoSap: "" }))).toEqual([
      "codigoSap",
    ]);
  });

  it("CPF inválido que não mudou: aceito; trocado por outro inválido: recusado", () => {
    expect(validarPessoaAlterada(LEGADO, { ...LEGADO, nome: "Novo nome" }).falhas).toEqual([]);
    expect(campos(validarPessoaAlterada(LEGADO, { ...LEGADO, cpf: "222.222.222-22" }))).toEqual([
      "cpf",
    ]);
  });

  it("mesmo CPF sem máscara não é mudança", () => {
    const resultado = validarPessoaAlterada(LEGADO, { ...LEGADO, cpf: "12345678900" });
    expect(resultado.falhas).toEqual([]);
    expect(resultado.valores.cpf).toBe("123.456.789-00");
  });

  it("CNPJ com máscara que não mudou continua como está", () => {
    const pj: DadosPessoa = {
      ...PF,
      tipoCadastro: "PJ_BRASILEIRA",
      cpf: null,
      dataNascimento: null,
      cnpj: "11.222.333/0001-81",
    };
    const resultado = validarPessoaAlterada(pj, { ...pj, cnpj: "11222333000181" });
    expect(resultado.falhas).toEqual([]);
    expect(resultado.valores.cnpj).toBe("11.222.333/0001-81");
  });

  it("PJ da carga com CPF guardado: editar outro campo mantém o CPF", () => {
    const pj: DadosPessoa = {
      ...PF,
      tipoCadastro: "PJ_BRASILEIRA",
      cnpj: "11222333000181",
      dataNascimento: null,
    };
    const resultado = validarPessoaAlterada(pj, { ...pj, nome: "Outra razão" });
    expect(resultado.falhas).toEqual([]);
    expect(resultado.valores.cpf).toBe(CPF_VALIDO);
  });
});

describe("troca de tipo", () => {
  it("PF → PJ limpa os campos de PF e exige CNPJ", () => {
    const semCnpj = validarPessoaAlterada(PF, { ...PF, tipoCadastro: "PJ_BRASILEIRA" });
    expect(campos(semCnpj)).toEqual(["cnpj"]);
    const comCnpj = validarPessoaAlterada(PF, {
      ...PF,
      tipoCadastro: "PJ_BRASILEIRA",
      cnpj: CNPJ_VALIDO,
    });
    expect(comCnpj.falhas).toEqual([]);
    expect(comCnpj.valores.cpf).toBeNull();
    expect(comCnpj.valores.dataNascimento).toBeNull();
  });

  it("PJ com CPF inválido guardado que vira PF: o CPF passa a ser conferido", () => {
    const pj: DadosPessoa = {
      ...PF,
      tipoCadastro: "PJ_BRASILEIRA",
      cpf: "111.111.111-11",
      cnpj: "11222333000181",
      dataNascimento: null,
    };
    const resultado = validarPessoaAlterada(pj, { ...pj, tipoCadastro: "PF_BRASILEIRA" });
    expect(campos(resultado)).toContain("cpf");
  });

  it("valor novo em campo de outro tipo na edição: recusado", () => {
    expect(campos(validarPessoaAlterada(PF, { ...PF, numeroIdentificacao: "X123" }))).toEqual([
      "numeroIdentificacao",
    ]);
  });
});
