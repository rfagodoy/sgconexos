import { describe, expect, it } from "vitest";
import { caminhoNegado } from "./caminho-negado";

const RAIZ = "C:\\sistemas\\nxt-conexos";

describe("caminhoNegado (servidor de desenvolvimento)", () => {
  it.each([
    "/scripts/provar.ts",
    "/src/../scripts/provar.ts",
    "/%2e%2e/scripts/provar.ts",
    "/src/..%5cscripts/provar.ts",
    "/@fs/C:/sistemas/nxt-conexos/scripts/provar.ts",
    "/@fs/c:/Sistemas/Nxt-Conexos/logs/app.log",
    "/prd-server.log",
    "/prd-server.err.log",
    "/.claude/settings.local.json",
    "/.git/config",
    "/.env",
    "/start-server.mjs",
    "/docs/instalacao-producao.md",
  ])("nega %s", (url) => {
    expect(caminhoNegado(url, RAIZ)).toBe(true);
  });

  it.each([
    "/",
    "/src/main.tsx",
    "/@vite/client",
    "/@fs/C:/sistemas/nxt-conexos/node_modules/react/index.js",
    "/_serverFn/abc?x=1",
  ])("deixa passar %s", (url) => {
    expect(caminhoNegado(url, RAIZ)).toBe(false);
  });

  it("% malformado é inválido, não exceção", () => {
    expect(caminhoNegado("/%E0%A4%A", RAIZ)).toBe("invalido");
  });
});
