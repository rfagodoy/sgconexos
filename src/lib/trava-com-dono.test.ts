import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// O pulso grava no banco; aqui importa O QUE ele grava e QUANDO.
const execute = vi.fn<(sql: string, params?: unknown[]) => Promise<number>>();
vi.mock("@/db/client", () => ({
  execute: (sql: string, params?: unknown[]) => execute(sql, params),
}));

import { instancia, nomeInstancia } from "./instancia";
import { iniciarPulso, prazoMs, PULSO_MS, sqlDonoVivo } from "./trava-com-dono";

const CHAVE = Symbol.for("sgconexos.instancia");

beforeEach(() => {
  vi.useFakeTimers();
  execute.mockReset();
  execute.mockResolvedValue(1);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("instancia: quem sou eu no banco (1.4.36)", () => {
  it("é <máquina>:<pid>:<6 aleatórios> e não muda entre chamadas", () => {
    expect(instancia()).toMatch(/^[^:]+:\d+:[A-Za-z0-9_-]{6}$/);
    expect(instancia()).toBe(instancia());
    expect(instancia()).toContain(`:${process.pid}:`);
  });

  it("usa SG_NOME_INSTANCIA quando definida", () => {
    const guardado = (globalThis as Record<symbol, unknown>)[CHAVE];
    delete (globalThis as Record<symbol, unknown>)[CHAVE];
    try {
      vi.stubEnv("SG_NOME_INSTANCIA", "no-a");
      expect(instancia().startsWith("no-a:")).toBe(true);
    } finally {
      (globalThis as Record<symbol, unknown>)[CHAVE] = guardado;
    }
  });
});

describe("nomeInstancia: limpo para o like de sqlDonoVivo", () => {
  it("troca o que não é letra, número, ponto ou hífen por hífen", () => {
    const guardado = (globalThis as Record<symbol, unknown>)[CHAVE];
    delete (globalThis as Record<symbol, unknown>)[CHAVE];
    try {
      vi.stubEnv("SG_NOME_INSTANCIA", "SRV_APP1");
      expect(nomeInstancia()).toBe("SRV-APP1");
      expect(instancia().startsWith("SRV-APP1:")).toBe(true);
    } finally {
      (globalThis as Record<symbol, unknown>)[CHAVE] = guardado;
    }
  });
});

describe("prazoMs: quanto vale a posse sem pulso", () => {
  it("35 minutos sem variável (paciência de 30 min + 5)", () => {
    vi.stubEnv("SG_PRAZO_DONO_MS", "");
    expect(prazoMs()).toBe(35 * 60_000);
  });

  it("respeita SG_PRAZO_DONO_MS (roteiros e2e)", () => {
    vi.stubEnv("SG_PRAZO_DONO_MS", "5000");
    expect(prazoMs()).toBe(5000);
  });
});

describe("iniciarPulso", () => {
  it("renova a posse a cada PULSO_MS, conferindo o dono", async () => {
    const posse = iniciarPulso("conexos_import", "id", "id-1");
    expect(execute).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(PULSO_MS);
    expect(execute).toHaveBeenCalledTimes(1);
    const [texto, params] = execute.mock.calls[0];
    expect(texto).toMatch(/update conexos_import\s+set vivo_ate = dateadd/);
    expect(texto).toContain("where id = @p0 and dono = @p1");
    expect(params).toEqual(["id-1", instancia()]);
    expect(posse.perdida()).toBe(false);
    await posse.soltar();
  });

  it("0 linhas alteradas = perdeu a posse: aborta o sinal", async () => {
    execute.mockResolvedValue(0);
    const posse = iniciarPulso("conferencias", "id", "id-1");
    await vi.advanceTimersByTimeAsync(PULSO_MS);
    expect(posse.sinal.aborted).toBe(true);
    expect(posse.perdida()).toBe(true);
    await posse.soltar();
  });

  it("banco fora: só desiste depois do prazo, nunca antes", async () => {
    vi.stubEnv("SG_PRAZO_DONO_MS", "");
    execute.mockRejectedValue(Object.assign(new Error("sem banco"), { name: "ConnectionError" }));
    const posse = iniciarPulso("tarefas_avulsas", "chave", "zerar-carga");
    await vi.advanceTimersByTimeAsync(prazoMs() - 1);
    expect(execute).toHaveBeenCalled();
    expect(posse.sinal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(PULSO_MS);
    expect(posse.sinal.aborted).toBe(true);
    expect(posse.perdida()).toBe(true);
    await posse.soltar();
  });

  it("pulso renovando sempre: a posse não vence, nem depois do prazo", async () => {
    vi.stubEnv("SG_PRAZO_DONO_MS", "");
    const posse = iniciarPulso("conexos_import", "id", "id-1");
    await vi.advanceTimersByTimeAsync(40 * 60_000);
    expect(posse.sinal.aborted).toBe(false);
    expect(posse.perdida()).toBe(false);
    await posse.soltar();
  });

  it("tomadaEm no passado: a primeira desistência conta de lá", async () => {
    vi.stubEnv("SG_PRAZO_DONO_MS", "");
    execute.mockRejectedValue(new Error("sem banco"));
    const posse = iniciarPulso("conferencias", "id", "id-1", Date.now() - (prazoMs() - 1000));
    await vi.advanceTimersByTimeAsync(999);
    expect(posse.sinal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(posse.sinal.aborted).toBe(true);
    await posse.soltar();
  });

  it("perdida a posse, o pulso para na hora", async () => {
    execute.mockResolvedValue(0);
    const posse = iniciarPulso("conferencias", "id", "id-1");
    await vi.advanceTimersByTimeAsync(PULSO_MS);
    expect(posse.perdida()).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    await posse.soltar();
  });

  it("soltar para o pulso e limpa dono/vivo_ate", async () => {
    const posse = iniciarPulso("conferencias_cargas", "id", "id-9");
    await posse.soltar();
    expect(execute).toHaveBeenCalledTimes(1);
    const [texto, params] = execute.mock.calls[0];
    expect(texto).toMatch(/set dono = null, vivo_ate = null/);
    expect(texto).toContain("where id = @p0 and dono = @p1");
    expect(params).toEqual(["id-9", instancia()]);
    await vi.advanceTimersByTimeAsync(PULSO_MS * 5);
    expect(execute).toHaveBeenCalledTimes(1);
  });
});

describe("sqlDonoVivo", () => {
  it("vivo pelo relógio do banco; dono da mesma máquina com outro pid não conta", () => {
    const fragmento = sqlDonoVivo("@p0", "@p1");
    expect(fragmento).toContain("vivo_ate > sysdatetimeoffset()");
    expect(fragmento).toContain("not like @p1 + N':%'");
    expect(fragmento).toContain("dono = @p0");
  });
  it("dono preenchido com vivo_ate nulo: não é vivo (o not (…) fica VERDADEIRO)", () => {
    // Com `vivo_ate` nulo, `vivo_ate > …` é UNKNOWN; só o `is not null`
    // explícito, num AND, torna o fragmento inteiro FALSO.
    const fragmento = sqlDonoVivo("@p0", "@p1");
    expect(fragmento).toMatch(
      /dono is not null and vivo_ate is not null and vivo_ate > sysdatetimeoffset\(\)/,
    );
  });
});
