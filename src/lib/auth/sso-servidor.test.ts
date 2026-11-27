/**
 * O login pela conta da empresa contra um provedor de mentira (1.4.33).
 *
 * A biblioteca (openid-client) é a de verdade; só o `fetch` é trocado por um
 * provedor em memória, com descoberta, chaves públicas e endereço de token.
 * É o que dá para provar sem um Entra ID ou ADFS real: que a assinatura do
 * id_token É conferida (S5), que as recusas esperadas saem como 4xx (S3) e
 * que o destino é revalidado na volta (S4).
 */
import { createSign, generateKeyPairSync, type KeyObject } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const TENANT = "11111111-2222-3333-4444-555555555555";
const EMISSOR = `https://login.microsoftonline.com/${TENANT}/v2.0`;
const CLIENTE = "aplicativo-conexos";
const URL_BASE = "https://conexos.empresa.com.br";

// ─── O que o servidor do sistema teria em volta ─────────────────────────────

const cookies = new Map<string, string>();
vi.mock("@tanstack/react-start/server", () => ({
  getCookie: (nome: string) => cookies.get(nome),
  setCookie: (nome: string, valor: string) => void cookies.set(nome, valor),
  deleteCookie: (nome: string) => void cookies.delete(nome),
  getRequestProtocol: () => "https",
}));

const gravado = {
  habilitado: true,
  tipo: "entra",
  tenantId: TENANT,
  adfsHost: "",
  clientId: CLIENTE,
  clientSecret: "segredo",
  urlBase: URL_BASE,
  claimGrupos: "groups",
  mapeamentos: [],
  rotuloBotao: "Entrar",
};
vi.mock("@/db/client", () => ({
  queryOne: vi.fn(async () => ({ value: JSON.stringify(gravado) })),
}));
vi.mock("@/lib/segredos", () => ({
  revelar: (valor: string) => valor,
  avisarSegredoIlegivel: () => {},
}));
vi.mock("@/lib/aviso", () => ({ avisar: vi.fn(), informar: vi.fn() }));

import { concluir, iniciar } from "./sso-servidor";

// ─── O provedor de mentira ──────────────────────────────────────────────────

const base64url = (dado: Buffer | string) => Buffer.from(dado).toString("base64url");

function par() {
  return generateKeyPairSync("rsa", { modulusLength: 2048 });
}
const doProvedor = par();
const deOutro = par();

function idToken(chave: KeyObject, claims: Record<string, unknown>): string {
  const agora = Math.floor(Date.now() / 1000);
  const cabecalho = base64url(JSON.stringify({ alg: "RS256", typ: "JWT", kid: "chave-1" }));
  const corpo = base64url(
    JSON.stringify({
      iss: EMISSOR,
      aud: CLIENTE,
      sub: "sub-da-maria",
      iat: agora,
      exp: agora + 600,
      tid: TENANT,
      preferred_username: "Maria.Silva@empresa.com.br",
      name: "Maria Silva",
      email: "maria.silva@empresa.com.br",
      groups: ["grupo-a", "grupo-b"],
      ...claims,
    }),
  );
  const assinatura = createSign("RSA-SHA256").update(`${cabecalho}.${corpo}`).sign(chave);
  return `${cabecalho}.${corpo}.${base64url(assinatura)}`;
}

const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), {
    status,
    headers: { "content-type": "application/json" },
  });

/** O que o provedor vai responder no endereço de token, e o que foi pedido a ele. */
let respostaDoToken: () => Response;
let pedidos: string[] = [];

function provedor(entrada: RequestInfo | URL): Promise<Response> {
  const endereco = String(entrada instanceof Request ? entrada.url : entrada);
  pedidos.push(endereco);
  if (endereco === `${EMISSOR}/.well-known/openid-configuration`)
    return Promise.resolve(
      json({
        issuer: EMISSOR,
        authorization_endpoint: `${EMISSOR}/authorize`,
        token_endpoint: `${EMISSOR}/token`,
        jwks_uri: `${EMISSOR}/keys`,
        response_types_supported: ["code"],
        subject_types_supported: ["pairwise"],
        id_token_signing_alg_values_supported: ["RS256"],
      }),
    );
  if (endereco === `${EMISSOR}/keys`)
    return Promise.resolve(
      json({
        keys: [
          {
            ...doProvedor.publicKey.export({ format: "jwk" }),
            kid: "chave-1",
            alg: "RS256",
            use: "sig",
          },
        ],
      }),
    );
  if (endereco === `${EMISSOR}/token`) return Promise.resolve(respostaDoToken());
  return Promise.reject(new TypeError(`fetch failed: ${endereco}`));
}

/** Passo 1 de verdade; devolve o que o provedor receberia na URL de autorização. */
async function irAoProvedor(destino = "/conexos") {
  const url = new URL(await iniciar(destino));
  return {
    state: url.searchParams.get("state") ?? "",
    nonce: url.searchParams.get("nonce") ?? "",
    url,
  };
}

const retorno = (state: string) =>
  `${URL_BASE}/auth/sso/callback?code=codigo-de-uso-unico&state=${state}`;

const comToken = (token: string) => () =>
  json({ access_token: "acesso", token_type: "Bearer", expires_in: 600, id_token: token });

beforeEach(() => {
  cookies.clear();
  pedidos = [];
  gravado.habilitado = true;
  vi.stubGlobal("fetch", vi.fn(provedor));
});

// ─── S5: a assinatura do id_token ───────────────────────────────────────────

describe("assinatura do id_token (1.4.33, S5)", () => {
  it("token assinado com a chave publicada pelo provedor: entra, com a identidade dele", async () => {
    const { state, nonce, url } = await irAoProvedor();
    expect(url.searchParams.get("redirect_uri")).toBe(`${URL_BASE}/auth/sso/callback`);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    respostaDoToken = comToken(idToken(doProvedor.privateKey, { nonce }));

    const { identidade, destino } = await concluir(retorno(state));

    expect(identidade).toEqual({
      login: "Maria.Silva@empresa.com.br",
      nome: "Maria Silva",
      email: "maria.silva@empresa.com.br",
      grupos: ["grupo-a", "grupo-b"],
    });
    expect(destino).toBe("/conexos");
    // A prova de que a conferência está ligada: as chaves públicas foram
    // buscadas. Sem `enableNonRepudiationChecks` a biblioteca nem as pede.
    expect(pedidos).toContain(`${EMISSOR}/keys`);
  });

  it("token com a assinatura de OUTRA chave é recusado, mesmo vindo do endereço de token", async () => {
    const { state, nonce } = await irAoProvedor();
    // Tudo certo no token — emissor, audiência, nonce, validade — menos quem assinou.
    respostaDoToken = comToken(idToken(deOutro.privateKey, { nonce }));

    await expect(concluir(retorno(state))).rejects.toThrow();
    expect(pedidos).toContain(`${EMISSOR}/keys`);
  });

  it("token adulterado depois de assinado é recusado", async () => {
    const { state, nonce } = await irAoProvedor();
    const [cabecalho, , assinatura] = idToken(doProvedor.privateKey, { nonce }).split(".");
    const agora = Math.floor(Date.now() / 1000);
    const corpoTrocado = base64url(
      JSON.stringify({
        iss: EMISSOR,
        aud: CLIENTE,
        sub: "sub-do-admin",
        iat: agora,
        exp: agora + 600,
        tid: TENANT,
        nonce,
        preferred_username: "admin@empresa.com.br",
      }),
    );
    respostaDoToken = comToken(`${cabecalho}.${corpoTrocado}.${assinatura}`);

    await expect(concluir(retorno(state))).rejects.toThrow();
  });

  it("o nonce continua conferido: token de outra tentativa não serve", async () => {
    const { state } = await irAoProvedor();
    respostaDoToken = comToken(
      idToken(doProvedor.privateKey, { nonce: "nonce-de-outra-tentativa" }),
    );
    await expect(concluir(retorno(state))).rejects.toThrow();
  });
});

// ─── S3: recusas esperadas saem como 4xx, não como defeito ──────────────────

describe("recusas esperadas (1.4.33, S3)", () => {
  it("login pela empresa desligado: 403 na ida e na volta, sem falar com o provedor", async () => {
    gravado.habilitado = false;
    await expect(iniciar("/")).rejects.toMatchObject({ statusCode: 403 });
    await expect(concluir(retorno("x"))).rejects.toMatchObject({ statusCode: 403 });
    expect(pedidos).toEqual([]);
  });

  it("sem o cookie da tentativa (expirou, outra janela, chamada direta): 400", async () => {
    await expect(concluir(retorno("x"))).rejects.toMatchObject({ statusCode: 400 });
    expect(pedidos).toEqual([]);
  });

  it("cookie que não é o que o sistema gravou: 400, e é consumido", async () => {
    for (const lixo of [
      "não é json",
      "null",
      "[]",
      '{"state":"s"}',
      '{"state":1,"nonce":2,"verifier":3}',
    ]) {
      cookies.set("sg_sso_fluxo", lixo);
      await expect(concluir(retorno("x"))).rejects.toMatchObject({ statusCode: 400 });
      expect(cookies.has("sg_sso_fluxo")).toBe(false);
    }
    expect(pedidos).toEqual([]);
  });

  it("endereço de retorno que não é um endereço: 400", async () => {
    await irAoProvedor();
    await expect(concluir("isto não é uma URL")).rejects.toMatchObject({ statusCode: 400 });
  });

  it("o provedor recusa no endereço de token: o erro traz o código dele (vira 403 em sso-actions)", async () => {
    const { state } = await irAoProvedor();
    respostaDoToken = () =>
      json(
        {
          error: "invalid_client",
          error_description: "AADSTS7000215: Invalid client secret provided. Trace ID: abc",
        },
        401,
      );
    const { recusaDoProvedor } = await import("./sso-falhas");
    const erro = await concluir(retorno(state)).catch((falha: unknown) => falha);
    expect(recusaDoProvedor(erro)).toContain("invalid_client");
    expect(recusaDoProvedor(erro)).toContain("AADSTS7000215");
    expect(recusaDoProvedor(erro)).not.toContain("Trace ID");
  });

  it("provedor fora do ar: NÃO é recusa esperada (vai para o registro, com teto)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.reject(
          new TypeError("fetch failed", {
            cause: Object.assign(new Error("getaddrinfo ENOTFOUND login.microsoftonline.com"), {
              code: "ENOTFOUND",
            }),
          }),
        ),
      ),
    );
    const { recusaDoProvedor } = await import("./sso-falhas");
    const erro = await iniciar("/").catch((falha: unknown) => falha);
    expect(erro).toBeInstanceOf(Error);
    expect(erro).not.toHaveProperty("statusCode");
    expect(recusaDoProvedor(erro)).toBeNull();
  });

  it("conta de outro diretório: 403 com a frase", async () => {
    const { state, nonce } = await irAoProvedor();
    respostaDoToken = comToken(
      idToken(doProvedor.privateKey, { nonce, tid: "99999999-9999-9999-9999-999999999999" }),
    );
    await expect(concluir(retorno(state))).rejects.toMatchObject({
      statusCode: 403,
      message: "A conta não pertence ao diretório configurado no sistema.",
    });
  });
});

// ─── S4: o destino é revalidado na volta ────────────────────────────────────

describe("destino depois do login (1.4.33, S4)", () => {
  it("na ida, destino de outro site vira a página inicial", async () => {
    await irAoProvedor("https://outro.com/roubo");
    expect(JSON.parse(cookies.get("sg_sso_fluxo") ?? "{}").destino).toBe("/");
  });

  it.each([
    "javascript:alert(document.cookie)",
    "https://outro.com/",
    "//outro.com",
    "/\\outro.com",
    42,
  ])(
    "na volta, cookie plantado com destino %j não leva a lugar nenhum fora do site",
    async (destinoPlantado) => {
      const { state, nonce } = await irAoProvedor("/conexos");
      const fluxo = JSON.parse(cookies.get("sg_sso_fluxo") ?? "{}");
      cookies.set("sg_sso_fluxo", JSON.stringify({ ...fluxo, destino: destinoPlantado }));
      respostaDoToken = comToken(idToken(doProvedor.privateKey, { nonce }));

      const { destino } = await concluir(retorno(state));
      expect(destino).toBe("/");
    },
  );

  it("o cookie da tentativa é de uso único", async () => {
    const { state, nonce } = await irAoProvedor();
    respostaDoToken = comToken(idToken(doProvedor.privateKey, { nonce }));
    await concluir(retorno(state));
    await expect(concluir(retorno(state))).rejects.toMatchObject({ statusCode: 400 });
  });
});
