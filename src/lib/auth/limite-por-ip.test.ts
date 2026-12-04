import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
const registrar = vi.fn();
vi.mock("@/lib/log", () => ({ registrar: (...args: unknown[]) => registrar(...args) }));

import {
  ipConfiavel,
  ipDoCliente,
  normalizarEndereco,
  reiniciarAvisoDeProxyParaTestes,
} from "./limite-por-ip";

beforeEach(() => {
  reiniciarAvisoDeProxyParaTestes();
  registrar.mockReset();
});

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

describe("normalizarEndereco (1.4.36)", () => {
  it("tira a porta do IPv4 e do IPv6 entre colchetes", () => {
    expect(normalizarEndereco("200.1.1.1:5432")).toBe("200.1.1.1");
    expect(normalizarEndereco("[2001:db8::1]:443")).toBe("2001:db8::1");
    expect(normalizarEndereco("[2001:db8::1]")).toBe("2001:db8::1");
  });
  it("IPv6 sem colchetes não é cortado nos dois-pontos", () => {
    expect(normalizarEndereco("2001:db8::1")).toBe("2001:db8::1");
    expect(normalizarEndereco("2001:db8::1:443")).toBe("2001:db8::1:443");
  });
  it("tira o mapeamento IPv4, com ou sem porta", () => {
    expect(normalizarEndereco("::ffff:10.1.2.3")).toBe("10.1.2.3");
    expect(normalizarEndereco("[::ffff:10.1.2.3]:80")).toBe("10.1.2.3");
  });
});

describe("ipDoCliente: cadeia de proxies (1.4.36)", () => {
  it("NetScaler -> nginx local: com o NetScaler na lista, o cliente é o da esquerda", () => {
    direto = "127.0.0.1";
    process.env.SG_PROXIES_CONFIAVEIS = "10.5.5.5";
    encaminhado = "200.1.1.1, 10.5.5.5";
    expect(ipDoCliente()).toBe("200.1.1.1");
  });
  it("mesma cadeia com a lista vazia: o último (o NetScaler), como documentado", () => {
    direto = "127.0.0.1";
    encaminhado = "200.1.1.1, 10.5.5.5";
    expect(ipDoCliente()).toBe("10.5.5.5");
  });
  it("máquina única, um nginx local, uma entrada: essa entrada", () => {
    direto = "127.0.0.1";
    encaminhado = "200.1.1.1";
    expect(ipDoCliente()).toBe("200.1.1.1");
  });
  it("conexão direta não confiável: o cabeçalho é ignorado", () => {
    direto = "198.51.100.9";
    process.env.SG_PROXIES_CONFIAVEIS = "10.5.5.5";
    encaminhado = "200.1.1.1, 10.5.5.5";
    expect(ipDoCliente()).toBe("198.51.100.9");
  });
  it("portas em todos os saltos são ignoradas (IIS/ARR)", () => {
    direto = "127.0.0.1";
    process.env.SG_PROXIES_CONFIAVEIS = "10.5.5.0/24";
    encaminhado = "200.1.1.1:51234, 10.5.5.5:443, [::ffff:127.0.0.1]:80";
    expect(ipDoCliente()).toBe("200.1.1.1");
    encaminhado = "200.1.1.1:60000, 10.5.5.5:443";
    expect(ipDoCliente()).toBe("200.1.1.1");
  });
  it("saltos IPv4 mapeados casam com a lista", () => {
    direto = "::ffff:127.0.0.1";
    process.env.SG_PROXIES_CONFIAVEIS = "10.5.5.5";
    encaminhado = "::ffff:200.1.1.1, ::ffff:10.5.5.5";
    expect(ipDoCliente()).toBe("200.1.1.1");
  });
  it("todos de confiança: vale o da ponta esquerda", () => {
    direto = "127.0.0.1";
    process.env.SG_PROXIES_CONFIAVEIS = "10.5.5.5";
    encaminhado = "10.5.5.5, 127.0.0.1";
    expect(ipDoCliente()).toBe("10.5.5.5");
  });
});

describe("ipDoCliente: aviso de proxy mal configurado (1.4.36)", () => {
  const avisos = () =>
    registrar.mock.calls.filter(([, evento]) => evento === "login.ip_parece_proxy");

  it("conexão de confiança e cliente = último salto com outros à esquerda: avisa, uma vez", () => {
    // nginx local na frente, NetScaler (10.5.5.5) fora da lista.
    direto = "127.0.0.1";
    encaminhado = "200.1.1.1, 10.5.5.5";
    expect(ipDoCliente()).toBe("10.5.5.5");
    expect(ipDoCliente()).toBe("10.5.5.5");
    expect(avisos()).toHaveLength(1);
    expect(avisos()[0][0]).toBe("aviso");
    expect(avisos()[0][2]).toMatchObject({ ip_direto: "127.0.0.1" });
  });

  it("conexão de fora da lista com X-Forwarded-For: avisa, uma vez", () => {
    direto = "10.5.5.5";
    encaminhado = "200.1.1.1";
    expect(ipDoCliente()).toBe("10.5.5.5");
    encaminhado = "200.1.1.2";
    expect(ipDoCliente()).toBe("10.5.5.5");
    expect(avisos()).toHaveLength(1);
    expect(avisos()[0][2]).toMatchObject({ ip_direto: "10.5.5.5", x_forwarded_for: "200.1.1.1" });
  });

  it("configuração certa não avisa", () => {
    // Um nginx local, uma entrada só.
    direto = "127.0.0.1";
    encaminhado = "200.1.1.1";
    expect(ipDoCliente()).toBe("200.1.1.1");
    // NetScaler na lista, atrás de um nginx local.
    process.env.SG_PROXIES_CONFIAVEIS = "10.5.5.5";
    encaminhado = "200.1.1.1, 10.5.5.5";
    expect(ipDoCliente()).toBe("200.1.1.1");
    // Sem X-Forwarded-For, de fora: acesso direto, nada a dizer.
    direto = "10.9.9.9";
    encaminhado = undefined;
    expect(ipDoCliente()).toBe("10.9.9.9");
    expect(avisos()).toHaveLength(0);
  });
});
