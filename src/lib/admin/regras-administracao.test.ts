import { describe, expect, it } from "vitest";
import {
  LIMITES_PREFERENCIA,
  LIMITES_VISAO,
  PERMISSAO_ADMIN,
  RECUSA_INATIVAR_A_SI,
  RECUSA_PROPRIO_PERFIL,
  RECUSA_PROPRIO_PERFIL_PERMISSAO,
  RECUSA_ULTIMO_ADMIN,
  administradoresAtivos,
  bytesDoTexto,
  conferirMudancaDePerfil,
  conferirMudancaDeUsuario,
  conferirPermissoes,
  permissoesDaoAdmin,
} from "./regras-administracao";

// Dois perfis: "adm" dá acesso à Administração, "op" não.
const perfilEhAdmin = (perfilId: string) => perfilId === "adm";

const ana = { id: "ana", ativo: true, perfilId: "adm" };
const bia = { id: "bia", ativo: true, perfilId: "adm" };
const caio = { id: "caio", ativo: true, perfilId: "op" };
const davi = { id: "davi", ativo: false, perfilId: "adm" };

describe("conferirPermissoes", () => {
  const conhecidas = [PERMISSAO_ADMIN, "conexos.visualizar"];

  it("tira repetição e mantém a ordem", () => {
    expect(
      conferirPermissoes(["conexos.visualizar", PERMISSAO_ADMIN, "conexos.visualizar"], conhecidas),
    ).toEqual({ permissoes: ["conexos.visualizar", PERMISSAO_ADMIN], desconhecidas: [] });
  });

  it("separa as chaves desconhecidas", () => {
    expect(conferirPermissoes(["tudo.liberado", PERMISSAO_ADMIN], conhecidas)).toEqual({
      permissoes: [PERMISSAO_ADMIN],
      desconhecidas: ["tudo.liberado"],
    });
  });
});

describe("permissoesDaoAdmin", () => {
  it("lê o JSON gravado e a lista", () => {
    expect(permissoesDaoAdmin(JSON.stringify([PERMISSAO_ADMIN]))).toBe(true);
    expect(permissoesDaoAdmin(["administracao.configuracoes"])).toBe(false);
    expect(permissoesDaoAdmin(null)).toBe(false);
    expect(permissoesDaoAdmin("não é json")).toBe(false);
  });
});

describe("administradoresAtivos", () => {
  it("conta só ativo com perfil de administração", () => {
    expect(administradoresAtivos([ana, caio, davi], perfilEhAdmin)).toEqual(["ana"]);
  });
});

describe("conferirMudancaDeUsuario", () => {
  const base = { usuarios: [ana, bia, caio, davi], perfilEhAdmin, autorId: "ana" };

  it("ninguém se inativa", () => {
    expect(conferirMudancaDeUsuario({ ...base, alvo: { ...ana, ativo: false } })).toBe(
      RECUSA_INATIVAR_A_SI,
    );
  });

  it("ninguém troca o próprio perfil por um sem Administração", () => {
    expect(conferirMudancaDeUsuario({ ...base, alvo: { ...ana, perfilId: "op" } })).toBe(
      RECUSA_PROPRIO_PERFIL,
    );
  });

  it("pode inativar outro administrador quando sobra um", () => {
    expect(conferirMudancaDeUsuario({ ...base, alvo: { ...bia, ativo: false } })).toBeNull();
  });

  it("recusa inativar o último administrador ativo", () => {
    expect(
      conferirMudancaDeUsuario({
        usuarios: [ana, caio, davi],
        perfilEhAdmin,
        autorId: "caio",
        alvo: { ...ana, ativo: false },
      }),
    ).toBe(RECUSA_ULTIMO_ADMIN);
  });

  it("recusa trocar o perfil do último administrador", () => {
    expect(
      conferirMudancaDeUsuario({
        usuarios: [ana, caio],
        perfilEhAdmin,
        autorId: "caio",
        alvo: { ...ana, perfilId: "op" },
      }),
    ).toBe(RECUSA_ULTIMO_ADMIN);
  });

  it("deixa editar o próprio nome sem mexer no acesso", () => {
    expect(
      conferirMudancaDeUsuario({ usuarios: [ana, caio], perfilEhAdmin, autorId: "ana", alvo: ana }),
    ).toBeNull();
  });

  it("inclusão (alvo novo) não reduz administradores", () => {
    expect(
      conferirMudancaDeUsuario({
        ...base,
        alvo: { id: "novo", ativo: false, perfilId: "op" },
      }),
    ).toBeNull();
  });

  it("base já sem administrador não trava quem conserta outra coisa", () => {
    expect(
      conferirMudancaDeUsuario({
        usuarios: [caio, davi],
        perfilEhAdmin,
        autorId: "x",
        alvo: { ...caio, ativo: false },
      }),
    ).toBeNull();
  });
});

describe("conferirMudancaDePerfil", () => {
  it("ninguém tira a Administração do próprio perfil", () => {
    expect(
      conferirMudancaDePerfil({
        usuarios: [ana, bia],
        perfilEhAdmin,
        perfilAutor: "adm",
        perfilId: "adm",
        novoEhAdmin: false,
      }),
    ).toBe(RECUSA_PROPRIO_PERFIL_PERMISSAO);
  });

  it("recusa tirar a Administração do perfil do último administrador", () => {
    expect(
      conferirMudancaDePerfil({
        usuarios: [ana, caio],
        perfilEhAdmin,
        perfilAutor: "outro",
        perfilId: "adm",
        novoEhAdmin: false,
      }),
    ).toBe(RECUSA_ULTIMO_ADMIN);
  });

  it("pode tirar quando sobra administrador em outro perfil", () => {
    const perfis = (perfilId: string) => perfilId === "adm" || perfilId === "adm2";
    expect(
      conferirMudancaDePerfil({
        usuarios: [ana, { id: "eva", ativo: true, perfilId: "adm2" }],
        perfilEhAdmin: perfis,
        perfilAutor: "adm2",
        perfilId: "adm",
        novoEhAdmin: false,
      }),
    ).toBeNull();
  });

  it("dar acesso ou mexer em perfil sem acesso não é recusado", () => {
    const comum = { usuarios: [ana], perfilEhAdmin, perfilAutor: "adm" };
    expect(conferirMudancaDePerfil({ ...comum, perfilId: "op", novoEhAdmin: true })).toBeNull();
    expect(conferirMudancaDePerfil({ ...comum, perfilId: "op", novoEhAdmin: false })).toBeNull();
    expect(conferirMudancaDePerfil({ ...comum, perfilId: "adm", novoEhAdmin: true })).toBeNull();
  });
});

describe("limites", () => {
  it("bytes em UTF-8, não caracteres", () => {
    expect(bytesDoTexto("ação")).toBe(6);
  });

  it("ficam bem acima do uso medido em 26/11/2026", () => {
    // Maior visão: 4,8 KB; maior preferência: 5,8 KB; 9 chaves por usuário.
    expect(LIMITES_VISAO.configBytes).toBeGreaterThan(4_800 * 50);
    expect(LIMITES_PREFERENCIA.valorBytes).toBeGreaterThan(5_813 * 20);
    expect(LIMITES_PREFERENCIA.chavesPorUsuario).toBeGreaterThan(9 * 10);
  });
});
