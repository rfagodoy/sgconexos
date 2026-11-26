import { describe, expect, it, vi } from "vitest";

// O registro grava no banco; aqui só importa SE gravou.
const gravados: unknown[][] = [];
vi.mock("@/db/client", () => ({
  execute: vi.fn(async (_sql: string, params?: unknown[]) => {
    if (params) gravados.push(params);
    return 0;
  }),
}));

import { erroEsperado, respostaDeFalha } from "./log";

/** Como o `.validator()` de um server function lança: Error com a lista em JSON. */
const erroDeValidacao = () =>
  new Error(
    JSON.stringify(
      [
        {
          code: "invalid_type",
          expected: "string",
          received: "undefined",
          path: ["id"],
          message: "Required",
        },
      ],
      null,
      2,
    ),
  );

/** Como `ErroHttp` (src/lib/auth/sessao.ts), sem puxar a sessão para o teste. */
const comStatus = (statusCode: number, message = "recusado") =>
  Object.assign(new Error(message), { statusCode });

describe("erroEsperado: o que NÃO vai para Administração › Erros", () => {
  it("recusa com status 4xx (permissão, senha errada, conflito)", () => {
    expect(erroEsperado(comStatus(403, "Usuário ou senha inválidos."))).toBe(true);
    expect(erroEsperado(comStatus(409))).toBe(true);
    expect(erroEsperado(comStatus(429))).toBe(true);
  });

  it("entrada recusada pelo validador do server function", () => {
    expect(erroEsperado(erroDeValidacao())).toBe(true);
  });

  it("erro 5xx e Error comum continuam sendo registrados", () => {
    expect(erroEsperado(comStatus(500))).toBe(false);
    expect(erroEsperado(new Error("Failed to connect to localhost:14333 in 15000ms"))).toBe(false);
  });

  it("mensagem que só parece JSON não engana", () => {
    expect(erroEsperado(new Error("[sgconexos] falhou ao gravar"))).toBe(false);
    expect(erroEsperado(new Error("[1, 2, 3]"))).toBe(false);
    expect(erroEsperado(new Error("[]"))).toBe(false);
  });

  it("o que nem é objeto", () => {
    expect(erroEsperado("texto")).toBe(false);
    expect(erroEsperado(null)).toBe(false);
  });
});

describe("respostaDeFalha: as rotas próprias da 1.1.15", () => {
  it("recusa 4xx volta com o próprio status e não é registrada", async () => {
    gravados.length = 0;
    const resposta = await respostaDeFalha(
      "Teste",
      comStatus(404, "Motivo não encontrado."),
      "ana",
      "x",
    );
    expect(resposta.status).toBe(404);
    expect(await resposta.text()).toBe("Motivo não encontrado.");
    expect(gravados).toHaveLength(0);
  });

  it("o inesperado volta 500 e vai para o registro, com o usuário", async () => {
    gravados.length = 0;
    vi.spyOn(console, "error").mockImplementation(() => {});
    const resposta = await respostaDeFalha(
      "Teste",
      new Error("Invalid object name 'dbo.tabela_interna'"),
      "ana",
      "Erro padrão.",
    );
    expect(resposta.status).toBe(500);
    expect(gravados[0]?.[0]).toBe("Teste");
    expect(gravados[0]?.[3]).toBe("ana");

    // 1.4.23: a tela recebe a frase da rota e a referência — nunca o texto do
    // erro, que fica só no registro.
    const texto = await resposta.text();
    expect(texto).not.toContain("tabela_interna");
    expect(texto).toMatch(/^Erro padrão\. .*Administração › Erros \(referência [A-Z2-9]{6}\)\.$/);
    // A referência da tela é a que foi gravada no contexto do registro.
    const referencia = /referência ([A-Z2-9]{6})/.exec(texto)?.[1];
    expect(JSON.parse(String(gravados[0]?.[4]))).toEqual({ referencia });
    // E o registro guarda a mensagem original.
    expect(gravados[0]?.[1]).toBe("Invalid object name 'dbo.tabela_interna'");
  });

  it("recusa normal continua chegando com o próprio texto, sem referência", async () => {
    const erro = Object.assign(new Error("Sem permissão para esta operação."), { statusCode: 403 });
    const resposta = await respostaDeFalha("Teste", erro, "ana", "Erro padrão.");
    expect(resposta.status).toBe(403);
    expect(await resposta.text()).toBe("Sem permissão para esta operação.");
  });
});
