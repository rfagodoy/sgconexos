import { describe, expect, it } from "vitest";
import {
  LIMITES_PREFERENCIA,
  LIMITES_TEXTO,
  LIMITES_VISAO,
  PERMISSAO_ADMIN,
  RECUSA_INATIVAR_A_SI,
  RECUSA_PROPRIO_PERFIL,
  RECUSA_PROPRIO_PERFIL_PERMISSAO,
  RECUSA_ULTIMO_ADMIN,
  aceitaEmailDoProvedor,
  administradoresAtivos,
  bytesDoTexto,
  conferirMudancaDePerfil,
  conferirMudancaDeUsuario,
  conferirPermissoes,
  perfilPeloSso,
  permissoesDaoAdmin,
  temTodasAsPermissoes,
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

// ─── Dois perfis e o login pela conta da empresa (1.4.33) ────────────────────

describe("perfilPeloSso (1.4.33, S1)", () => {
  const mapeamentos = [
    { grupo: "GRP-Admins", perfilId: "adm" },
    { grupo: "grp-operadores", perfilId: "op" },
  ];

  it("no grupo mapeado: o perfil do grupo, sem diferença de caixa nem de espaços", () => {
    expect(
      perfilPeloSso({ grupos: ["grp-admins"], mapeamentos, perfilDoCadastro: "leitor" }),
    ).toEqual({ perfilId: "adm", peloGrupo: true });
    expect(
      perfilPeloSso({ grupos: [" GRP-OPERADORES "], mapeamentos, perfilDoCadastro: "leitor" }),
    ).toEqual({ perfilId: "op", peloGrupo: true });
  });

  it("em dois grupos mapeados: vence o primeiro da LISTA de mapeamentos", () => {
    expect(
      perfilPeloSso({
        grupos: ["grp-operadores", "grp-admins"],
        mapeamentos,
        perfilDoCadastro: "leitor",
      }).perfilId,
    ).toBe("adm");
  });

  it("o cenário da revisão: Maria sai do grupo e volta para o perfil do cadastro", () => {
    // Primeiro login, no grupo dos administradores.
    const noGrupo = perfilPeloSso({
      grupos: ["GRP-Admins"],
      mapeamentos,
      perfilDoCadastro: "leitor",
    });
    expect(noGrupo.perfilId).toBe("adm");
    // A TI a tira do grupo. O perfil do cadastro continua "leitor": o login
    // nunca o trocou. Até a 1.4.32 ele teria virado "adm" no primeiro login.
    const foraDoGrupo = perfilPeloSso({ grupos: [], mapeamentos, perfilDoCadastro: "leitor" });
    expect(foraDoGrupo).toEqual({ perfilId: "leitor", peloGrupo: false });
  });

  it("sem mapeamento nenhum, ou em grupo que não está mapeado: o perfil do cadastro", () => {
    expect(
      perfilPeloSso({ grupos: ["grp-admins"], mapeamentos: [], perfilDoCadastro: "leitor" }),
    ).toEqual({ perfilId: "leitor", peloGrupo: false });
    expect(
      perfilPeloSso({ grupos: ["outro-grupo"], mapeamentos, perfilDoCadastro: "leitor" }),
    ).toEqual({ perfilId: "leitor", peloGrupo: false });
  });
});

describe("aceitaEmailDoProvedor (1.4.33, S6)", () => {
  it("e-mail livre é aceito", () => {
    expect(aceitaEmailDoProvedor("maria@empresa.com.br", false)).toBe(true);
  });

  it("e-mail que já é de outro usuário não é gravado", () => {
    expect(aceitaEmailDoProvedor("maria@empresa.com.br", true)).toBe(false);
  });

  it("vazio ou maior que a coluna não é gravado", () => {
    expect(aceitaEmailDoProvedor("", false)).toBe(false);
    expect(aceitaEmailDoProvedor("   ", false)).toBe(false);
    expect(aceitaEmailDoProvedor(`${"a".repeat(LIMITES_TEXTO.email)}@x.com`, false)).toBe(false);
  });
});

describe("temTodasAsPermissoes (1.4.33, S2)", () => {
  const todas = [PERMISSAO_ADMIN, "administracao.configuracoes", "conexos.visualizar"];

  it("só quem tem todas", () => {
    expect(temTodasAsPermissoes(new Set(todas), todas)).toBe(true);
    expect(temTodasAsPermissoes(new Set([...todas, "aposentada"]), todas)).toBe(true);
  });

  it("o cenário da revisão: só `configuracoes` não basta", () => {
    expect(temTodasAsPermissoes(new Set(["administracao.configuracoes"]), todas)).toBe(false);
    expect(
      temTodasAsPermissoes(new Set([PERMISSAO_ADMIN, "administracao.configuracoes"]), todas),
    ).toBe(false);
    expect(temTodasAsPermissoes(new Set(), todas)).toBe(false);
  });
});
