import { describe, expect, it } from "vitest";
import {
  SSO_PADRAO,
  camposDoProvedorAlterados,
  codigoDoProvedor,
  codigosMicrosoft,
  destinoInterno,
  frasePelaRecusaDoProvedor,
  recusaCamposDoProvedor,
  type SsoConfig,
} from "./sso-config";

describe("destinoInterno (1.4.33, S4): só caminho deste site", () => {
  it("caminho interno passa, com busca e âncora", () => {
    expect(destinoInterno("/")).toBe("/");
    expect(destinoInterno("/conexos")).toBe("/conexos");
    expect(destinoInterno("/conexos?aba=2#linha")).toBe("/conexos?aba=2#linha");
  });

  it("endereço de outro site vira a página inicial", () => {
    expect(destinoInterno("https://outro.com/")).toBe("/");
    expect(destinoInterno("//outro.com")).toBe("/");
    expect(destinoInterno("/\\outro.com")).toBe("/");
    expect(destinoInterno("\\\\outro.com")).toBe("/");
    expect(destinoInterno("outro.com")).toBe("/");
  });

  it("javascript: e data: não passam", () => {
    expect(destinoInterno("javascript:alert(1)")).toBe("/");
    expect(destinoInterno("JaVaScRiPt:alert(1)")).toBe("/");
    expect(destinoInterno("data:text/html,<script>alert(1)</script>")).toBe("/");
  });

  it("TAB e quebra de linha, que o navegador descarta, não abrem caminho para //", () => {
    expect(destinoInterno("/\t/outro.com")).toBe("/");
    expect(destinoInterno("/\n/outro.com")).toBe("/");
    expect(destinoInterno("/\r/outro.com")).toBe("/");
    expect(destinoInterno("/a\\b")).toBe("/");
  });

  it("o que não é texto, ou é grande demais, vira a página inicial", () => {
    expect(destinoInterno(undefined)).toBe("/");
    expect(destinoInterno(null)).toBe("/");
    expect(destinoInterno(42)).toBe("/");
    expect(destinoInterno({ toString: () => "/x" })).toBe("/");
    expect(destinoInterno("")).toBe("/");
    expect(destinoInterno(`/${"a".repeat(3000)}`)).toBe("/");
  });

  it("o resultado sempre começa com UMA barra", () => {
    for (const entrada of ["/a/../../b", "/./x", "/%2F%2Foutro.com", "/@outro.com", "/:80"]) {
      const saida = destinoInterno(entrada);
      expect(saida.startsWith("/")).toBe(true);
      expect(saida.startsWith("//")).toBe(false);
      expect(new URL(saida, "https://sistema.exemplo").origin).toBe("https://sistema.exemplo");
    }
  });
});

describe("camposDoProvedorAlterados (1.4.33, S2)", () => {
  const gravado: SsoConfig = {
    ...SSO_PADRAO,
    habilitado: true,
    tipo: "entra",
    tenantId: "11111111-1111-1111-1111-111111111111",
    clientId: "app-1",
    clientSecret: "segredo-gravado",
    urlBase: "https://conexos.empresa.com.br",
  };
  // O que a tela manda quando nada do provedor mudou: segredo em branco.
  const pedido = { ...gravado, clientSecret: "" };

  it("salvar sem mexer no provedor não acusa nada (texto do botão e mapeamentos são livres)", () => {
    expect(camposDoProvedorAlterados(gravado, pedido)).toEqual([]);
    expect(
      camposDoProvedorAlterados(gravado, {
        ...pedido,
        rotuloBotao: "Entrar com a conta Microsoft",
        mapeamentos: [{ grupo: "g", perfilId: "p" }],
      } as SsoConfig),
    ).toEqual([]);
  });

  it("espaço nas pontas não é mudança (o servidor também tira)", () => {
    expect(
      camposDoProvedorAlterados(gravado, {
        ...pedido,
        clientId: " app-1 ",
        urlBase: `${gravado.urlBase} `,
      }),
    ).toEqual([]);
  });

  it("acusa cada campo do provedor que muda", () => {
    expect(camposDoProvedorAlterados(gravado, { ...pedido, habilitado: false })).toEqual([
      "habilitado",
    ]);
    expect(camposDoProvedorAlterados(gravado, { ...pedido, tipo: "adfs" })).toEqual(["tipo"]);
    expect(
      camposDoProvedorAlterados(gravado, {
        ...pedido,
        tenantId: "22222222-2222-2222-2222-222222222222",
      }),
    ).toEqual(["tenantId"]);
    expect(camposDoProvedorAlterados(gravado, { ...pedido, adfsHost: "adfs.do.atacante" })).toEqual(
      ["adfsHost"],
    );
    expect(camposDoProvedorAlterados(gravado, { ...pedido, clientId: "app-2" })).toEqual([
      "clientId",
    ]);
    expect(camposDoProvedorAlterados(gravado, { ...pedido, urlBase: "https://outro" })).toEqual([
      "urlBase",
    ]);
    expect(camposDoProvedorAlterados(gravado, { ...pedido, claimGrupos: "roles" })).toEqual([
      "claimGrupos",
    ]);
  });

  it("qualquer segredo digitado conta como troca, mesmo igual ao gravado", () => {
    expect(camposDoProvedorAlterados(gravado, { ...pedido, clientSecret: "outro" })).toEqual([
      "clientSecret",
    ]);
    expect(
      camposDoProvedorAlterados(gravado, { ...pedido, clientSecret: "segredo-gravado" }),
    ).toEqual(["clientSecret"]);
    expect(camposDoProvedorAlterados(gravado, { ...pedido, clientSecret: "   " })).toEqual([]);
  });

  it("o cenário da revisão: apontar para um ADFS próprio acusa tudo o que mudou", () => {
    const alterados = camposDoProvedorAlterados(gravado, {
      ...pedido,
      tipo: "adfs",
      adfsHost: "adfs.do.atacante",
      clientId: "cliente-dele",
      clientSecret: "segredo-dele",
    });
    expect(alterados).toEqual(["tipo", "adfsHost", "clientId", "clientSecret"]);
    expect(recusaCamposDoProvedor(alterados)).toContain(
      "Tipo, Servidor ADFS, Client ID, Client Secret",
    );
    expect(recusaCamposDoProvedor(alterados)).toContain("todas as permissões");
  });
});

describe("código do provedor, sem o texto livre (1.4.33, S8)", () => {
  it("código com formato de código passa", () => {
    expect(codigoDoProvedor("access_denied")).toBe("access_denied");
    expect(codigoDoProvedor("invalid_client")).toBe("invalid_client");
    expect(codigoDoProvedor("AADSTS7000215")).toBe("AADSTS7000215");
  });

  it("frase, HTML ou texto longo não passam", () => {
    expect(codigoDoProvedor("sua conta foi bloqueada, ligue para 0800")).toBe("erro_desconhecido");
    expect(codigoDoProvedor("<img src=x onerror=alert(1)>")).toBe("erro_desconhecido");
    expect(codigoDoProvedor("a".repeat(81))).toBe("erro_desconhecido");
    expect(codigoDoProvedor("")).toBe("erro_desconhecido");
    expect(codigoDoProvedor(null)).toBe("erro_desconhecido");
  });

  it("do texto livre só saem os códigos AADSTS/MSIS", () => {
    expect(
      codigosMicrosoft(
        "AADSTS7000215: Invalid client secret provided. Trace ID: 0000 Correlation ID: 1111",
      ),
    ).toEqual(["AADSTS7000215"]);
    expect(codigosMicrosoft("MSIS9622: Client authentication failed.")).toEqual(["MSIS9622"]);
    expect(codigosMicrosoft("ligue para 0800 123 456")).toEqual([]);
    expect(codigosMicrosoft(undefined)).toEqual([]);
  });

  it("a frase traz o código e nada do texto de quem montou o link", () => {
    const frase = frasePelaRecusaDoProvedor(
      "access_denied",
      "Sua conta foi bloqueada. Ligue para 0800 123 456 e informe sua senha. AADSTS50105",
    );
    expect(frase).toContain("access_denied");
    expect(frase).toContain("AADSTS50105");
    expect(frase).not.toContain("0800");
    expect(frase).not.toContain("senha");
  });
});

describe("revisão da 1.4.33", () => {
  it("o destino que a normalização transformaria em outro site vira /", () => {
    for (const entrada of ["/.//evil.com", "/%2e//evil.com", "/a/..//evil.com"])
      expect(destinoInterno(entrada)).toBe("/");
    expect(destinoInterno("/conexos?aba=auditoria#topo")).toBe("/conexos?aba=auditoria#topo");
  });

  it("o código do provedor não aceita ponto, hífen nem dois-pontos", () => {
    expect(codigoDoProvedor("access_denied")).toBe("access_denied");
    expect(codigoDoProvedor("conta-bloqueada.acesse.site-x.com")).toBe("erro_desconhecido");
    expect(codigoDoProvedor("urn:x")).toBe("erro_desconhecido");
  });
});
