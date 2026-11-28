import { describe, expect, it } from "vitest";
import {
  MAXIMO_REGISTROS_POR_JANELA,
  causaDaFalha,
  criarCotaDeRegistro,
  falhaDeCertificado,
  fraseDaFalhaInesperada,
  recusaDoProvedor,
  retornoInvalido,
} from "./sso-falhas";

/** Erro com o formato dos da biblioteca (oauth4webapi), sem importá-la. */
function erroDoProvedor(nome: string, error: string, descricao?: string) {
  return Object.assign(new Error("server responded with an error in the response body"), {
    name: nome,
    error,
    error_description: descricao,
  });
}

describe("recusaDoProvedor (1.4.33, S3 e S8)", () => {
  it("segredo errado: mostra o código do protocolo e o AADSTS, sem o texto", () => {
    const frase = recusaDoProvedor(
      erroDoProvedor(
        "ResponseBodyError",
        "invalid_client",
        "AADSTS7000215: Invalid client secret provided. Ensure the secret being sent is the " +
          "client secret value. Trace ID: abc Correlation ID: def Timestamp: 2026-11-27",
      ),
    );
    expect(frase).toContain("invalid_client");
    expect(frase).toContain("AADSTS7000215");
    expect(frase).not.toContain("Trace ID");
    expect(frase).not.toContain("Invalid client secret");
  });

  it("recusa na URL de retorno (AuthorizationResponseError) também é do provedor", () => {
    expect(
      recusaDoProvedor(erroDoProvedor("AuthorizationResponseError", "access_denied")),
    ).toContain("access_denied");
  });

  it("falha de rede, de descoberta e de validação do token NÃO é recusa do provedor", () => {
    expect(
      recusaDoProvedor(
        new TypeError("fetch failed", {
          cause: Object.assign(new Error("getaddrinfo ENOTFOUND adfs.interno.empresa"), {
            code: "ENOTFOUND",
          }),
        }),
      ),
    ).toBeNull();
    expect(
      recusaDoProvedor(
        Object.assign(new Error("invalid response encountered"), { name: "ClientError" }),
      ),
    ).toBeNull();
    expect(recusaDoProvedor(new Error("qualquer"))).toBeNull();
    expect(recusaDoProvedor(null)).toBeNull();
    expect(recusaDoProvedor("texto")).toBeNull();
    // Nome certo, mas sem o código: não é o formato da biblioteca.
    expect(
      recusaDoProvedor(Object.assign(new Error("x"), { name: "ResponseBodyError" })),
    ).toBeNull();
  });
});

describe("causaDaFalha", () => {
  it("junta a mensagem com a causa, que é onde o Node guarda o motivo", () => {
    const erro = new TypeError("fetch failed", {
      cause: Object.assign(new Error("unable to get local issuer certificate"), {
        code: "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
      }),
    });
    expect(causaDaFalha(erro)).toBe(
      "fetch failed ← UNABLE_TO_GET_ISSUER_CERT_LOCALLY: unable to get local issuer certificate",
    );
    expect(falhaDeCertificado(erro)).toBe(true);
  });

  it("certificado autoassinado na cadeia também é reconhecido; servidor não encontrado, não", () => {
    expect(
      falhaDeCertificado(
        new TypeError("fetch failed", {
          cause: Object.assign(new Error("self-signed certificate in certificate chain"), {
            code: "SELF_SIGNED_CERT_IN_CHAIN",
          }),
        }),
      ),
    ).toBe(true);
    expect(
      falhaDeCertificado(
        new TypeError("fetch failed", {
          cause: Object.assign(new Error("getaddrinfo ENOTFOUND x"), { code: "ENOTFOUND" }),
        }),
      ),
    ).toBe(false);
  });

  it("não entra em laço com causa circular, e aceita o que não é erro", () => {
    const circular = new Error("x") as Error & { cause?: unknown };
    circular.cause = circular;
    expect(causaDaFalha(circular)).toBe("x");
    expect(causaDaFalha("texto")).toBe("texto");
    expect(causaDaFalha(null)).toBe("");
  });
});

describe("teto do registro em Administração › Erros (1.4.33, S3)", () => {
  it("grava até o teto da janela e depois recusa", () => {
    const cota = criarCotaDeRegistro(60_000, 3);
    const t0 = 1_000_000;
    expect(cota.pedir(t0)).toEqual({ omitidasAntes: 0 });
    expect(cota.pedir(t0 + 1)).toEqual({ omitidasAntes: 0 });
    expect(cota.pedir(t0 + 2)).toEqual({ omitidasAntes: 0 });
    for (let i = 0; i < 1000; i++) expect(cota.pedir(t0 + 3 + i)).toBeNull();
  });

  it("na janela seguinte volta a gravar e conta o que ficou de fora", () => {
    const cota = criarCotaDeRegistro(60_000, 2);
    const t0 = 5_000_000;
    cota.pedir(t0);
    cota.pedir(t0);
    expect(cota.pedir(t0 + 10)).toBeNull();
    expect(cota.pedir(t0 + 20)).toBeNull();
    expect(cota.pedir(t0 + 60_001)).toEqual({ omitidasAntes: 2 });
    expect(cota.pedir(t0 + 60_002)).toEqual({ omitidasAntes: 0 });
    expect(cota.pedir(t0 + 60_003)).toBeNull();
  });

  it("mil chamadas anônimas seguidas gravam, no máximo, o teto", () => {
    const cota = criarCotaDeRegistro();
    const t0 = Date.now();
    let gravadas = 0;
    for (let i = 0; i < 1000; i++) if (cota.pedir(t0 + i)) gravadas++;
    expect(gravadas).toBe(MAXIMO_REGISTROS_POR_JANELA);
  });
});

describe("fraseDaFalhaInesperada (1.4.33, S8)", () => {
  it("com referência quando houve registro, sem quando não houve", () => {
    expect(fraseDaFalhaInesperada("ABC234")).toContain("referência ABC234");
    expect(fraseDaFalhaInesperada(null)).not.toContain("referência");
  });
});

describe("retornoInvalido (revisão da 1.4.33)", () => {
  const falha = (message: string, code = "OAUTH_INVALID_RESPONSE") =>
    Object.assign(new Error(message), { name: "OperationProcessingError", code });

  it("reconhece o que vem só da URL de retorno", () => {
    expect(retornoInvalido(falha('response parameter "state" missing'))).toBe(true);
    expect(retornoInvalido(falha('unexpected "state" response parameter value'))).toBe(true);
    expect(retornoInvalido(falha('no authorization code in "callbackParameters"'))).toBe(true);
  });

  it("não confunde com a falha de verdade", () => {
    expect(retornoInvalido(falha("JWT signature verification failed", "OAUTH_JWT"))).toBe(false);
    expect(retornoInvalido(new Error("fetch failed"))).toBe(false);
    expect(retornoInvalido(null)).toBe(false);
  });
});
