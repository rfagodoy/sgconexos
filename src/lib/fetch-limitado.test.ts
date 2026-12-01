import { describe, expect, it, vi } from "vitest";
import { criarFetchLimitado, dormirAbortavel, type OpcoesFetchLimitado } from "./fetch-limitado";

/** Relógio de mentira: `dormir` avança o tempo em vez de esperar. */
function relogio() {
  let tempo = 0;
  const esperas: number[] = [];
  return {
    agora: () => tempo,
    esperas,
    avancar: (ms: number) => (tempo += ms),
    dormir: async (ms: number, sinal?: AbortSignal | null) => {
      if (sinal?.aborted) throw sinal.reason;
      esperas.push(ms);
      tempo += ms;
    },
  };
}

const ok = () => new Response("{}", { status: 200, headers: { "x-tss-serialized": "true" } });
const wafRecusa = (cabecalhos: Record<string, string> = {}) =>
  new Response("<html>bloqueado</html>", { status: 429, headers: cabecalhos });

function montar(base: typeof fetch, extra: Partial<OpcoesFetchLimitado> = {}) {
  const rel = relogio();
  const limitado = criarFetchLimitado(base, {
    capacidade: 5,
    porSegundo: 10,
    tentativas: 3,
    esperaMaximaMs: 10_000,
    agora: rel.agora,
    dormir: rel.dormir,
    ...extra,
  });
  return { limitado, rel };
}

describe("fetch limitado — teto de ritmo", () => {
  it("deixa passar a rajada que cabe no balde sem esperar", async () => {
    const base = vi.fn(async () => ok());
    const { limitado, rel } = montar(base as unknown as typeof fetch);
    await Promise.all(
      Array.from({ length: 5 }, () => limitado("/_serverFn/x", { method: "POST" })),
    );
    expect(base).toHaveBeenCalledTimes(5);
    expect(rel.esperas).toEqual([]);
  });

  it("acima do balde, segura no ritmo sustentado", async () => {
    const base = vi.fn(async () => ok());
    const { limitado, rel } = montar(base as unknown as typeof fetch);
    for (let i = 0; i < 8; i++) await limitado("/_serverFn/x", { method: "POST" });
    expect(base).toHaveBeenCalledTimes(8);
    // 10 por segundo = uma a cada 100 ms depois que o balde de 5 esvazia.
    expect(rel.esperas.map(Math.round)).toEqual([100, 100, 100]);
  });

  it("recarrega o balde com o tempo parado", async () => {
    const base = vi.fn(async () => ok());
    const { limitado, rel } = montar(base as unknown as typeof fetch);
    for (let i = 0; i < 5; i++) await limitado("/x", {});
    rel.avancar(1000);
    for (let i = 0; i < 5; i++) await limitado("/x", {});
    expect(rel.esperas).toEqual([]);
  });

  it("chamada cancelada na fila não sai e devolve a vaga", async () => {
    const base = vi.fn(async () => ok());
    const { limitado } = montar(base as unknown as typeof fetch, { capacidade: 1 });
    await limitado("/x", {});
    const cancelar = new AbortController();
    cancelar.abort(new DOMException("trocou a consulta", "AbortError"));
    await expect(limitado("/x", { signal: cancelar.signal })).rejects.toThrow("trocou a consulta");
    expect(base).toHaveBeenCalledTimes(1);
  });
});

describe("fetch limitado — 429 do WAF", () => {
  it("tenta de novo e devolve a resposta boa", async () => {
    const respostas = [wafRecusa(), wafRecusa(), ok()];
    const base = vi.fn(async () => respostas.shift()!);
    const { limitado, rel } = montar(base as unknown as typeof fetch, { capacidade: 100 });
    const res = await limitado("/_serverFn/x", { method: "POST", body: "{}" });
    expect(res.status).toBe(200);
    expect(base).toHaveBeenCalledTimes(3);
    expect(rel.esperas).toEqual([500, 1000]);
  });

  it("respeita o Retry-After, com teto", async () => {
    const respostas = [wafRecusa({ "retry-after": "2" }), wafRecusa({ "retry-after": "60" }), ok()];
    const base = vi.fn(async () => respostas.shift()!);
    const { limitado, rel } = montar(base as unknown as typeof fetch, { capacidade: 100 });
    await limitado("/x", { method: "POST", body: "{}" });
    expect(rel.esperas).toEqual([2000, 10_000]);
  });

  it("desiste depois das tentativas e entrega o 429 à tela", async () => {
    const base = vi.fn(async () => wafRecusa());
    const { limitado } = montar(base as unknown as typeof fetch, { capacidade: 100 });
    const res = await limitado("/x", { method: "POST", body: "{}" });
    expect(res.status).toBe(429);
    expect(base).toHaveBeenCalledTimes(4); // 1 + 3 tentativas
  });

  it("não repete o 429 do próprio sistema (login bloqueado)", async () => {
    const doSistema = new Response("{}", { status: 429, headers: { "x-tss-serialized": "true" } });
    const base = vi.fn(async () => doSistema);
    const { limitado, rel } = montar(base as unknown as typeof fetch, { capacidade: 100 });
    const res = await limitado("/_serverFn/login", { method: "POST", body: "{}" });
    expect(res.status).toBe(429);
    expect(base).toHaveBeenCalledTimes(1);
    expect(rel.esperas).toEqual([]);
  });

  it("não repete outros erros", async () => {
    const base = vi.fn(async () => new Response("x", { status: 403 }));
    const { limitado } = montar(base as unknown as typeof fetch, { capacidade: 100 });
    expect((await limitado("/x", {})).status).toBe(403);
    expect(base).toHaveBeenCalledTimes(1);
  });
});

describe("dormirAbortavel", () => {
  it("rejeita na hora quando o sinal aborta", async () => {
    const cancelar = new AbortController();
    const espera = dormirAbortavel(60_000, cancelar.signal);
    cancelar.abort(new Error("cancelado"));
    await expect(espera).rejects.toThrow("cancelado");
  });
});
