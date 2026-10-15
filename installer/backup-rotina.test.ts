/**
 * A limpeza do backup diário (#32) APAGA arquivo no servidor do cliente: ela
 * só pode levar os backups deste script que passaram da retenção.
 */
import { describe, expect, it } from "vitest";
// @ts-expect-error — módulo .mjs do instalador, sem declaração de tipos.
import { vencidos } from "./backup-rotina.mjs";

const DIA = 24 * 3600 * 1000;
const agora = Date.UTC(2026, 9, 15, 2, 0);
const arq = (nome: string, diasAtras: number) => ({ nome, modificado: agora - diasAtras * DIA });

describe("retenção do backup diário", () => {
  const pasta = [
    arq("sgconexos_diario_20261001_0200.bak", 14.5),
    arq("sgconexos_diario_20261002_0200.bak", 13),
    arq("sgconexos_diario_20260901_0200.bak", 44),
    // O backup que o instalador faz antes de atualizar: nunca é da rotina.
    arq("sgconexos_antes_de_1.1.13_20260914.bak", 31),
    // Backup de outro banco na mesma pasta, e um do DBA.
    arq("outrobanco_diario_20260901_0200.bak", 44),
    arq("sgconexos_completo_dba.bak", 90),
    // Mesmo prefixo, outra extensão.
    arq("sgconexos_diario_20260901_0200.log", 44),
  ];

  it("apaga só os diários deste banco que passaram dos dias de retenção", () => {
    const r = vencidos(pasta, "sgconexos", 14, agora).map((a: { nome: string }) => a.nome);
    expect(r.sort()).toEqual([
      "sgconexos_diario_20260901_0200.bak",
      "sgconexos_diario_20261001_0200.bak",
    ]);
  });

  it("nunca toca no backup de antes da atualização nem no do DBA", () => {
    const r = vencidos(pasta, "sgconexos", 1, agora).map((a: { nome: string }) => a.nome);
    expect(r).not.toContain("sgconexos_antes_de_1.1.13_20260914.bak");
    expect(r).not.toContain("sgconexos_completo_dba.bak");
    expect(r).not.toContain("outrobanco_diario_20260901_0200.bak");
  });

  it("o nome do banco é comparado sem caixa (o Windows não distingue)", () => {
    const r = vencidos([arq("SGConexos_diario_20260901_0200.BAK", 44)], "sgconexos", 14, agora);
    expect(r).toHaveLength(1);
  });
});
