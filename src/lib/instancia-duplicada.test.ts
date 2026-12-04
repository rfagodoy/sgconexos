import { beforeEach, describe, expect, it, vi } from "vitest";

// O que importa (1.4.36): o que se pergunta ao banco e quando se avisa.
const query = vi.fn<(sql: string, params?: unknown[]) => Promise<unknown[]>>();
const execute = vi.fn<(sql: string, params?: unknown[]) => Promise<number>>();
vi.mock("@/db/client", () => ({
  query: (sql: string, params?: unknown[]) => query(sql, params),
  execute: (sql: string, params?: unknown[]) => execute(sql, params),
}));
const registrar = vi.fn();
vi.mock("@/lib/log", () => ({ registrar: (...args: unknown[]) => registrar(...args) }));

import { nomeInstancia } from "./instancia";
import { procurarNomeDuplicado, reiniciarParaTestes } from "./instancia-duplicada";

const OUTRO = () => `${nomeInstancia()}:${process.pid + 1}:abcdef`;

beforeEach(() => {
  reiniciarParaTestes();
  query.mockReset();
  execute.mockReset();
  execute.mockResolvedValue(1);
  registrar.mockReset();
});

describe("procurarNomeDuplicado (1.4.36)", () => {
  it("a primeira passada só anota o relógio do banco: o processo antigo, morto, não é acusado", async () => {
    query.mockResolvedValueOnce([{ agora: "2026-12-04T10:00:00.000-03:00" }]);
    expect(await procurarNomeDuplicado()).toBeNull();
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][0]).toContain("sysdatetimeoffset()");
    expect(registrar).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });

  it("procura o meu nome com outro pid, renovado depois da primeira olhada e há menos de 2 min", async () => {
    query.mockResolvedValueOnce([{ agora: "2026-12-04T10:00:00.000-03:00" }]);
    await procurarNomeDuplicado();
    query.mockResolvedValueOnce([]);
    expect(await procurarNomeDuplicado()).toBeNull();
    const [sql, params] = query.mock.calls[1];
    for (const tabela of [
      "conexos_import",
      "conferencias",
      "conferencias_cargas",
      "tarefas_avulsas",
      "exportacoes",
    ])
      expect(sql).toContain(`from ${tabela}`);
    expect(sql).toContain("dono like @p0 + N':%' and dono not like @p1 + N':%'");
    expect(sql).toContain("cast(@p2 as datetimeoffset)");
    expect(sql).toContain("-120000, sysdatetimeoffset()");
    expect(params).toEqual([
      nomeInstancia(),
      `${nomeInstancia()}:${process.pid}`,
      "2026-12-04T10:00:00.000-03:00",
    ]);
    expect(registrar).not.toHaveBeenCalled();
  });

  it("achou: registra o erro e grava um alerta (um por dia), uma vez só", async () => {
    query.mockResolvedValueOnce([{ agora: "2026-12-04T10:00:00.000-03:00" }]);
    await procurarNomeDuplicado();
    query.mockResolvedValueOnce([{ tabela: "exportacoes", dono: OUTRO() }]);
    expect(await procurarNomeDuplicado()).toBe(OUTRO());
    expect(registrar).toHaveBeenCalledWith(
      "erro",
      "instancia.nome_duplicado",
      expect.objectContaining({ nome: nomeInstancia(), outro: OUTRO(), tabela: "exportacoes" }),
    );
    expect(execute).toHaveBeenCalledTimes(1);
    const [sql, params] = execute.mock.calls[0];
    expect(sql).toContain("quando > dateadd(day, -1, sysdatetimeoffset())");
    expect(String(params?.[1])).toContain("SG_NOME_INSTANCIA");
    // Avisado, não consulta mais.
    expect(await procurarNomeDuplicado()).toBeNull();
    expect(query).toHaveBeenCalledTimes(2);
    expect(registrar).toHaveBeenCalledTimes(1);
  });
});
