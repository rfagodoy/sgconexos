import { afterEach, describe, expect, it, vi } from "vitest";

// O que o servidor do sistema teria em volta (1.4.36).
let direto = "";
let encaminhado: string | undefined;
let doCabecalho: string | undefined;
vi.mock("@tanstack/react-start/server", () => ({
  getRequestIP: () => direto,
  getRequestHeader: (nome: string) =>
    nome === "x-forwarded-for" ? encaminhado : nome === "x-sg-ip-direto" ? doCabecalho : undefined,
}));
vi.mock("@/db/client", () => ({ query: vi.fn(), execute: vi.fn() }));

import { ipConfiavel, ipDoCliente } from "./limite-por-ip";

afterEach(() => {
  delete process.env.SG_PROXIES_CONFIAVEIS;
  encaminhado = undefined;
  doCabecalho = undefined;
});

describe("ipConfiavel (1.4.36)", () => {
  it("CIDR: dentro confia, fora não", () => {
    expect(ipConfiavel("10.1.2.3", "10.1.0.0/16")).toBe(true);
    expect(ipConfiavel("10.2.0.1", "10.1.0.0/16")).toBe(false);
  });
  it("loopback sempre confia, mesmo sem lista", () => {
    expect(ipConfiavel("127.0.0.1", "")).toBe(true);
    expect(ipConfiavel("::1", "")).toBe(true);
    expect(ipConfiavel("10.1.2.3", "")).toBe(false);
  });
  it("IPv4 mapeado em IPv6 casa com entrada IPv4 e com CIDR", () => {
    expect(ipConfiavel("::ffff:10.1.2.3", "10.1.2.3")).toBe(true);
    expect(ipConfiavel("::ffff:10.1.2.3", "10.1.0.0/16")).toBe(true);
    expect(ipConfiavel("::ffff:10.2.2.3", "10.1.0.0/16")).toBe(false);
  });
  it("entradas inválidas são ignoradas, as válidas continuam valendo", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(ipConfiavel("10.1.2.3", "lixo, 10.1.2.0/99, 10.1.2.3")).toBe(true);
    expect(ipConfiavel("10.9.9.9", "lixo, 10.1.2.3")).toBe(false);
  });
});

describe("ipDoCliente (1.4.36)", () => {
  it("proxy da lista: vale o último do X-Forwarded-For", () => {
    direto = "10.1.2.3";
    process.env.SG_PROXIES_CONFIAVEIS = "10.1.2.3";
    encaminhado = "200.1.1.1, 10.9.9.9";
    expect(ipDoCliente()).toBe("10.9.9.9");
  });
  it("controle: sem a lista, o cabeçalho de quem não é local é ignorado", () => {
    direto = "10.1.2.3";
    encaminhado = "200.1.1.1, 10.9.9.9";
    expect(ipDoCliente()).toBe("10.1.2.3");
  });
  it("controle: loopback continua confiando, como hoje", () => {
    direto = "127.0.0.1";
    encaminhado = "200.1.1.1, 10.9.9.9";
    expect(ipDoCliente()).toBe("10.9.9.9");
  });
  it("o endereço vem do cabeçalho do start-server quando o framework não o dá", () => {
    direto = "";
    doCabecalho = "10.1.2.3";
    process.env.SG_PROXIES_CONFIAVEIS = "10.1.2.3";
    encaminhado = "200.1.1.1, 10.9.9.9";
    expect(ipDoCliente()).toBe("10.9.9.9");
    delete process.env.SG_PROXIES_CONFIAVEIS;
    expect(ipDoCliente()).toBe("10.1.2.3");
  });
});
