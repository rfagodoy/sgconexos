import { describe, expect, it } from "vitest";
import {
  PERMISSAO_ADMIN,
  RECUSA_AMPLIAR_PROPRIO_PERFIL,
  conferirAtribuicaoDePerfil,
  conferirConcessaoDePerfil,
  conferirGestaoDeUsuario,
  listaDePermissoes,
  loginTemCaracteresPermitidos,
  permissoesQueFaltam,
  portaSmtpPermitida,
  recusaAlterarPerfilAcima,
  recusaAtribuirPerfil,
  recusaConcederSemTer,
  recusaGerirUsuarioAcima,
} from "./regras-administracao";
import { TODAS_PERMISSOES } from "@/lib/auth/permissions";

// Teste de invasão de 27/11/2026 (1.4.31): quem só tinha `acessar` virava
// administrador completo pelo cadastro de perfis.
const HISTORICO = "administracao.historico";
const CONFIG = "administracao.configuracoes";
const VER = "conexos.visualizar";

const limitado = new Set([PERMISSAO_ADMIN, VER]);
const completo = new Set<string>(TODAS_PERMISSOES);

describe("permissoesQueFaltam", () => {
  it("lista só as que o autor não tem, sem repetir", () => {
    expect(permissoesQueFaltam(limitado, [VER, HISTORICO, HISTORICO, CONFIG])).toEqual([
      HISTORICO,
      CONFIG,
    ]);
    expect(permissoesQueFaltam(limitado, [])).toEqual([]);
  });
});

describe("listaDePermissoes", () => {
  it("lê o JSON gravado; ilegível ou nulo vira vazio", () => {
    expect(listaDePermissoes(JSON.stringify([VER]))).toEqual([VER]);
    expect(listaDePermissoes([VER])).toEqual([VER]);
    expect(listaDePermissoes(null)).toEqual([]);
    expect(listaDePermissoes("não é json")).toEqual([]);
    expect(listaDePermissoes('{"a":1}')).toEqual([]);
  });

  it("com as conhecidas, descarta chave aposentada (revisão da 1.4.31)", () => {
    const json = JSON.stringify([VER, "chave.aposentada"]);
    expect(listaDePermissoes(json, TODAS_PERMISSOES)).toEqual([VER]);
    // Sem a chave velha, o administrador completo volta a gerir o usuário.
    expect(
      conferirGestaoDeUsuario({
        autor: completo,
        permissoesDoAlvo: listaDePermissoes(json, TODAS_PERMISSOES),
      }),
    ).toBeNull();
  });
});

describe("conferirConcessaoDePerfil", () => {
  const base = { autor: limitado, perfilAutor: "lim" };

  it("recusa criar perfil com permissão que o autor não tem", () => {
    expect(
      conferirConcessaoDePerfil({
        ...base,
        perfilId: null,
        atuais: [],
        novas: [PERMISSAO_ADMIN, HISTORICO, CONFIG],
      }),
    ).toBe(recusaConcederSemTer([HISTORICO, CONFIG]));
  });

  it("deixa criar perfil com o que o autor tem", () => {
    expect(
      conferirConcessaoDePerfil({ ...base, perfilId: null, atuais: [], novas: [VER] }),
    ).toBeNull();
  });

  it("recusa ampliar o próprio perfil", () => {
    expect(
      conferirConcessaoDePerfil({
        ...base,
        perfilId: "lim",
        atuais: [PERMISSAO_ADMIN, VER],
        novas: [PERMISSAO_ADMIN, VER, ...TODAS_PERMISSOES],
      }),
    ).toBe(RECUSA_AMPLIAR_PROPRIO_PERFIL);
  });

  it("deixa tirar permissão do próprio perfil e salvá-lo sem mudança", () => {
    expect(
      conferirConcessaoDePerfil({
        ...base,
        perfilId: "lim",
        atuais: [PERMISSAO_ADMIN, VER],
        novas: [PERMISSAO_ADMIN],
      }),
    ).toBeNull();
    expect(
      conferirConcessaoDePerfil({
        ...base,
        perfilId: "lim",
        atuais: [PERMISSAO_ADMIN, VER],
        novas: [VER, PERMISSAO_ADMIN],
      }),
    ).toBeNull();
  });

  it("perfil alheio: mantém e tira o que o autor não tem, mas não acrescenta", () => {
    const atuais = [VER, CONFIG];
    expect(conferirConcessaoDePerfil({ ...base, perfilId: "x", atuais, novas: atuais })).toBeNull();
    expect(conferirConcessaoDePerfil({ ...base, perfilId: "x", atuais, novas: [VER] })).toBeNull();
    expect(
      conferirConcessaoDePerfil({ ...base, perfilId: "x", atuais, novas: [...atuais, HISTORICO] }),
    ).toBe(recusaConcederSemTer([HISTORICO]));
    expect(
      conferirConcessaoDePerfil({
        ...base,
        perfilId: "x",
        atuais,
        novas: [...atuais, PERMISSAO_ADMIN],
      }),
    ).toBeNull();
  });

  it("perfil EM USO com permissão que o autor não tem fica fora do alcance (revisão da 1.4.31)", () => {
    const atuais = [PERMISSAO_ADMIN, VER, HISTORICO, CONFIG];
    // Tirar `historico` do perfil do administrador completo: recusado.
    expect(
      conferirConcessaoDePerfil({
        ...base,
        perfilId: "x",
        atuais,
        novas: [PERMISSAO_ADMIN, VER, CONFIG],
        emUso: true,
      }),
    ).toBe(recusaAlterarPerfilAcima([HISTORICO, CONFIG]));
    // Sem usuários, continua editável como antes.
    expect(
      conferirConcessaoDePerfil({
        ...base,
        perfilId: "x",
        atuais,
        novas: [PERMISSAO_ADMIN, VER],
        emUso: false,
      }),
    ).toBeNull();
    // Em uso, mas dentro do que o autor tem: livre.
    expect(
      conferirConcessaoDePerfil({
        ...base,
        perfilId: "x",
        atuais: [VER],
        novas: [],
        emUso: true,
      }),
    ).toBeNull();
    // O próprio perfil segue a regra própria (nada entra, tirar é livre).
    expect(
      conferirConcessaoDePerfil({
        ...base,
        perfilId: "lim",
        atuais: [PERMISSAO_ADMIN, VER],
        novas: [PERMISSAO_ADMIN],
        emUso: true,
      }),
    ).toBeNull();
  });

  it("o administrador completo concede tudo, em perfil novo ou alheio", () => {
    const tudo = [...TODAS_PERMISSOES];
    expect(
      conferirConcessaoDePerfil({
        autor: completo,
        perfilAutor: "system-admin",
        perfilId: null,
        atuais: [],
        novas: tudo,
      }),
    ).toBeNull();
    expect(
      conferirConcessaoDePerfil({
        autor: completo,
        perfilAutor: "system-admin",
        perfilId: "x",
        atuais: [VER],
        novas: tudo,
      }),
    ).toBeNull();
  });

  it("a frase lista até cinco chaves", () => {
    const muitas = TODAS_PERMISSOES.filter((perm) => !limitado.has(perm));
    const frase = conferirConcessaoDePerfil({
      ...base,
      perfilId: null,
      atuais: [],
      novas: muitas,
    });
    expect(frase).toContain(`e mais ${muitas.length - 5}`);
  });
});

describe("conferirAtribuicaoDePerfil", () => {
  it("recusa dar perfil maior que o autor, inclusive a si mesmo", () => {
    expect(conferirAtribuicaoDePerfil({ autor: limitado, permissoesDoPerfil: [VER, CONFIG] })).toBe(
      recusaAtribuirPerfil([CONFIG]),
    );
  });

  it("deixa dar perfil igual ou menor", () => {
    expect(conferirAtribuicaoDePerfil({ autor: limitado, permissoesDoPerfil: [VER] })).toBeNull();
    expect(conferirAtribuicaoDePerfil({ autor: limitado, permissoesDoPerfil: [] })).toBeNull();
    expect(
      conferirAtribuicaoDePerfil({ autor: completo, permissoesDoPerfil: [...TODAS_PERMISSOES] }),
    ).toBeNull();
  });
});

describe("conferirGestaoDeUsuario", () => {
  it("recusa alterar quem tem permissão além do autor", () => {
    expect(
      conferirGestaoDeUsuario({ autor: limitado, permissoesDoAlvo: [...TODAS_PERMISSOES] }),
    ).toBe(recusaGerirUsuarioAcima(TODAS_PERMISSOES.filter((perm) => !limitado.has(perm))));
  });

  it("deixa alterar quem cabe nas permissões do autor, e o próprio", () => {
    expect(conferirGestaoDeUsuario({ autor: limitado, permissoesDoAlvo: [VER] })).toBeNull();
    expect(
      conferirGestaoDeUsuario({ autor: limitado, permissoesDoAlvo: [...limitado] }),
    ).toBeNull();
  });
});

describe("loginTemCaracteresPermitidos", () => {
  it("aceita os formatos que existem e os do SSO", () => {
    for (const login of ["admin", "joao.silva", "e2e-admin", "j_s", "ana@empresa.com.br", "A1b2"])
      expect(loginTemCaracteresPermitidos(login), login).toBe(true);
    // `sub` do Entra ID é base64url.
    expect(loginTemCaracteresPermitidos("AAAAAAAAAAAAAAAAAAAAAIkzqFVrSaSaFHy782bbtaQ")).toBe(true);
  });

  it("recusa espaço, HTML e acento", () => {
    for (const login of ["joao silva", "<b>x</b>", 'a"b', "joão", "x'--", "a\b", "a\tb", ""])
      expect(loginTemCaracteresPermitidos(login), login).toBe(false);
  });
});

describe("portaSmtpPermitida", () => {
  it("só portas de servidor de e-mail", () => {
    for (const porta of [25, 465, 587, 2525]) expect(portaSmtpPermitida(porta)).toBe(true);
    for (const porta of [22, 80, 443, 1433, 3306, 6379, 0, 65535])
      expect(portaSmtpPermitida(porta)).toBe(false);
  });
});
