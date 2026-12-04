import { beforeEach, describe, expect, it, vi } from "vitest";

// Banco de mentira (1.4.36): só as conferências que importam aqui, com a
// idade em horas. As instruções são reconhecidas pelo texto.
interface Conferencia {
  id: string;
  status: string;
  horas: number;
  arquivo: boolean;
  mensagem?: string;
}
let banco: Conferencia[] = [];
const instrucoes: string[] = [];
/** Roda logo depois da consulta das paradas em COLUNAS (para simular a corrida). */
let depoisDaConsulta: (() => void) | null = null;

/** "criado_em < dateadd(hour, -24, …)" do texto, aplicado à linha. */
function velha(sql: string, linha: Conferencia): boolean {
  const horas = /dateadd\(hour, -(\d+),/.exec(sql);
  return !horas || linha.horas > Number(horas[1]);
}

vi.mock("@/db/client", () => ({
  query: async (sql: string) => {
    instrucoes.push(sql);
    if (!sql.includes("status = 'COLUNAS'")) return [];
    const achadas = banco
      .filter((conf) => conf.status === "COLUNAS" && velha(sql, conf))
      .map(({ id }) => ({ id }));
    depoisDaConsulta?.();
    return achadas;
  },
  execute: async (sql: string, params: unknown[] = []) => {
    instrucoes.push(sql);
    const linha = banco.find((conf) => conf.id === params[0]);
    if (sql.startsWith("update conferencias") && sql.includes("status = 'COLUNAS'")) {
      if (!linha || linha.status !== "COLUNAS" || !velha(sql, linha)) return 0;
      linha.status = "ERRO";
      linha.mensagem = String(params[1]);
      return 1;
    }
    if (sql.startsWith("delete from conferencias_arquivo") && linha?.arquivo) {
      linha.arquivo = false;
      return 1;
    }
    return 0;
  },
}));
const registrar = vi.fn();
vi.mock("@/lib/log", () => ({ registrar: (...args: unknown[]) => registrar(...args) }));

import { MSG_COLUNAS_EXPIRADA, recuperar } from "./recuperacao";

beforeEach(() => {
  instrucoes.length = 0;
  depoisDaConsulta = null;
  registrar.mockReset();
});

describe("recuperar: conferência parada em COLUNAS (1.4.36)", () => {
  it("a de mais de 24 h vira ERRO e perde a planilha; a recente fica", async () => {
    banco = [
      { id: "velha", status: "COLUNAS", horas: 25, arquivo: true },
      { id: "nova", status: "COLUNAS", horas: 2, arquivo: true },
    ];
    await recuperar();
    expect(banco[0]).toMatchObject({
      status: "ERRO",
      arquivo: false,
      mensagem: MSG_COLUNAS_EXPIRADA,
    });
    expect(banco[1]).toMatchObject({ status: "COLUNAS", arquivo: true });
    expect(registrar).toHaveBeenCalledWith(
      "aviso",
      "conferencia.interrompidas_recuperadas",
      expect.objectContaining({ expiradas_em_colunas: ["velha"] }),
    );
  });

  it("só sem dono vivo, e a gravação repete as condições (atômica)", async () => {
    banco = [];
    await recuperar();
    const consulta = instrucoes.find((sql) => sql.includes("status = 'COLUNAS'"));
    expect(consulta).toContain("not (dono is not null and vivo_ate is not null");
    banco = [{ id: "velha", status: "COLUNAS", horas: 25, arquivo: true }];
    instrucoes.length = 0;
    await recuperar();
    const gravacao = instrucoes.find(
      (sql) => sql.startsWith("update conferencias") && sql.includes("COLUNAS"),
    );
    expect(gravacao).toMatch(/where id = @p0 and status = 'COLUNAS'/);
    expect(gravacao).toContain("dateadd(hour, -24,");
    expect(gravacao).toContain("not (dono is not null");
  });

  it("respondida entre a consulta e a gravação: não mexe nem apaga a planilha", async () => {
    const linha = { id: "velha", status: "COLUNAS", horas: 25, arquivo: true };
    banco = [linha];
    // A consulta acha a conferência; antes do update, alguém responde as colunas.
    depoisDaConsulta = () => {
      linha.status = "COMPARANDO";
    };
    await recuperar();
    expect(linha).toMatchObject({ status: "COMPARANDO", arquivo: true });
    expect(instrucoes.some((sql) => sql.startsWith("delete from conferencias_arquivo"))).toBe(
      false,
    );
  });
});
