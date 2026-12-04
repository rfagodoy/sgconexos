import { beforeEach, describe, expect, it, vi } from "vitest";

// Só a instrução importa aqui: cada `query` é um lote apagado (1.4.36).
const query = vi.fn();
vi.mock("@/db/client", async (original) => ({
  ...(await original<typeof import("@/db/client")>()),
  query: (...args: unknown[]) => query(...args),
}));

import { apagarEmLotes } from "./import-desfazer";

describe("apagarEmLotes com a posse (1.4.36)", () => {
  beforeEach(() => query.mockReset());

  it("apaga lote a lote até um lote vazio e soma o total", async () => {
    query
      .mockResolvedValueOnce([{ n: 20_000 }])
      .mockResolvedValueOnce([{ n: 5 }])
      .mockResolvedValueOnce([{ n: 0 }]);
    const total = await apagarEmLotes("conexos", "id = @p0", "c1", new AbortController().signal);
    expect(total).toBe(20_005);
    expect(query).toHaveBeenCalledTimes(3);
    expect(String(query.mock.calls[0][0])).toMatch(/delete top \(\d+\) from conexos/);
  });

  it("posse perdida entre lotes: para antes do próximo, sem apagar mais nada", async () => {
    const controle = new AbortController();
    query.mockImplementationOnce(async () => {
      // A posse se perde enquanto o primeiro lote está no banco.
      controle.abort(new Error("perdida"));
      return [{ n: 20_000 }];
    });
    await expect(apagarEmLotes("conexos", "id = @p0", "c1", controle.signal)).rejects.toThrow(
      "perdida",
    );
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("posse já perdida: não apaga nenhum lote", async () => {
    const controle = new AbortController();
    controle.abort(new Error("perdida"));
    await expect(apagarEmLotes("conexos", "id = @p0", "c1", controle.signal)).rejects.toThrow();
    expect(query).not.toHaveBeenCalled();
  });

  it("sem sinal (roteiros): o laço de sempre, numa instrução só", async () => {
    query.mockResolvedValueOnce([{ total: 42 }]);
    expect(await apagarEmLotes("conexos", "id = @p0", "c1")).toBe(42);
    expect(query).toHaveBeenCalledTimes(1);
    expect(String(query.mock.calls[0][0])).toMatch(/while @n > 0/);
  });
});
