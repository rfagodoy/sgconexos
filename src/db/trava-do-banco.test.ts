import { beforeEach, describe, expect, it, vi } from "vitest";

// Transação de mentira (1.4.36): o que importa é o que `comTravaDoBanco`
// devolve quando a trava vem, não vem, `fn` lança ou o commit falha.
const { estado, Transaction, Request } = vi.hoisted(() => {
  const estado = { resultadoTrava: 0, commitFalha: false, commits: 0, rollbacks: 0 };
  class Transaction {
    async begin() {}
    async commit() {
      estado.commits++;
      if (estado.commitFalha) throw new Error("conexão caiu");
    }
    async rollback() {
      estado.rollbacks++;
    }
  }
  class Request {
    input() {}
    async query() {
      return { recordset: [{ r: estado.resultadoTrava }] };
    }
  }
  return { estado, Transaction, Request };
});
vi.mock("@/db/client", () => ({
  getPool: async () => ({}),
  sql: { Transaction, Request, NVarChar: () => "nvarchar", Int: "int" },
}));
const registrarAviso = vi.fn();
vi.mock("@/lib/log", () => ({
  registrarAviso: (...args: unknown[]) => registrarAviso(...args),
}));

import { comTravaDoBanco } from "./trava-do-banco";

beforeEach(() => {
  Object.assign(estado, { resultadoTrava: 0, commitFalha: false, commits: 0, rollbacks: 0 });
  registrarAviso.mockReset();
});

describe("comTravaDoBanco", () => {
  it("com a trava: executa, faz commit e devolve o resultado", async () => {
    expect(await comTravaDoBanco("x", async () => 42)).toBe(42);
    expect(estado.commits).toBe(1);
  });

  it("sem a trava: não executa e devolve undefined", async () => {
    estado.resultadoTrava = -1;
    const fn = vi.fn(async () => 1);
    expect(await comTravaDoBanco("x", fn)).toBeUndefined();
    expect(fn).not.toHaveBeenCalled();
  });

  it("fn lança: desfaz e repassa o erro", async () => {
    await expect(
      comTravaDoBanco("x", async () => {
        throw new Error("falhou");
      }),
    ).rejects.toThrow("falhou");
    expect(estado.rollbacks).toBe(1);
    expect(estado.commits).toBe(0);
  });

  it("commit falha depois de fn terminar: avisa e devolve o resultado (1.4.36)", async () => {
    estado.commitFalha = true;
    expect(await comTravaDoBanco("rotina", async () => "feito")).toBe("feito");
    expect(registrarAviso).toHaveBeenCalledWith("trava_do_banco.commit_falhou", expect.any(Error), {
      nome: "rotina",
    });
  });
});
