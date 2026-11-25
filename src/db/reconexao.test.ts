import { describe, expect, it, vi } from "vitest";
import { falhaDeConexao, tentarComReconexao } from "./client";

/** Como o driver devolve a falha de abrir conexão. */
const semConexao = () =>
  Object.assign(new Error("Failed to connect to RRDVHOA0301:1433 in 15000ms"), {
    name: "ConnectionError",
    code: "ETIMEOUT",
  });

/** Como o driver devolve a queda no meio de uma instrução. */
const quedaNoMeio = () =>
  Object.assign(new Error("Connection lost - read ECONNRESET"), {
    name: "RequestError",
    code: "ESOCKET",
  });

/** Relógio de mentira: dormir só avança o tempo. */
function relogio() {
  let tempo = 0;
  return { agora: () => tempo, dormir: async (ms: number) => void (tempo += ms) };
}

describe("falhaDeConexao", () => {
  it("só reconhece a falha de abrir conexão", () => {
    expect(falhaDeConexao(semConexao())).toBe(true);
    expect(falhaDeConexao(quedaNoMeio())).toBe(false);
    expect(falhaDeConexao(new Error("Invalid column name"))).toBe(false);
    expect(falhaDeConexao(null)).toBe(false);
  });
});

describe("tentarComReconexao", () => {
  it("espera o banco voltar e segue", async () => {
    const rel = relogio();
    const fn = vi
      .fn()
      .mockRejectedValueOnce(semConexao())
      .mockRejectedValueOnce(semConexao())
      .mockResolvedValue(42);
    await expect(tentarComReconexao(fn, 60_000, rel.dormir, rel.agora)).resolves.toBe(42);
    expect(fn).toHaveBeenCalledTimes(3);
    expect(rel.agora()).toBe(1000 + 2000);
  });

  it("não repete a queda no meio de uma instrução", async () => {
    const rel = relogio();
    const fn = vi.fn().mockRejectedValue(quedaNoMeio());
    await expect(tentarComReconexao(fn, 60_000, rel.dormir, rel.agora)).rejects.toThrow(
      "Connection lost",
    );
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("desiste quando a paciência acaba", async () => {
    const rel = relogio();
    const fn = vi.fn().mockRejectedValue(semConexao());
    await expect(tentarComReconexao(fn, 10_000, rel.dormir, rel.agora)).rejects.toThrow(
      "Failed to connect",
    );
    // Esperas de 1 s, 2 s e 4 s cabem em 10 s; a de 8 s não.
    expect(fn).toHaveBeenCalledTimes(4);
    expect(rel.agora()).toBeLessThanOrEqual(10_000);
  });

  it("a espera entre tentativas não passa de 30 s", async () => {
    const rel = relogio();
    const esperas: number[] = [];
    const dormir = async (ms: number) => {
      esperas.push(ms);
      await rel.dormir(ms);
    };
    const fn = vi.fn().mockRejectedValue(semConexao());
    await expect(tentarComReconexao(fn, 5 * 60_000, dormir, rel.agora)).rejects.toThrow();
    expect(Math.max(...esperas)).toBe(30_000);
  });
});
