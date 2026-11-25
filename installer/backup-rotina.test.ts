/**
 * A limpeza do backup diário (#32) APAGA arquivo no servidor do cliente: ela
 * só pode levar os backups deste script que passaram da retenção.
 */
import { describe, expect, it } from "vitest";
// @ts-expect-error — módulo .mjs do instalador, sem declaração de tipos.
import { antigosDeAtualizacao, semPermissaoDeConferir, vencidos } from "./backup-rotina.mjs";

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
    const resultado = vencidos(pasta, "sgconexos", 14, agora).map(
      (arquivo: { nome: string }) => arquivo.nome,
    );
    expect(resultado.sort()).toEqual([
      "sgconexos_diario_20260901_0200.bak",
      "sgconexos_diario_20261001_0200.bak",
    ]);
  });

  it("nunca toca no backup de antes da atualização nem no do DBA", () => {
    const resultado = vencidos(pasta, "sgconexos", 1, agora).map(
      (arquivo: { nome: string }) => arquivo.nome,
    );
    expect(resultado).not.toContain("sgconexos_antes_de_1.1.13_20260914.bak");
    expect(resultado).not.toContain("sgconexos_completo_dba.bak");
    expect(resultado).not.toContain("outrobanco_diario_20260901_0200.bak");
  });

  it("o nome do banco é comparado sem caixa (o Windows não distingue)", () => {
    const resultado = vencidos(
      [arq("SGConexos_diario_20260901_0200.BAK", 44)],
      "sgconexos",
      14,
      agora,
    );
    expect(resultado).toHaveLength(1);
  });
});

describe("backups de antes da atualização (1.4.21)", () => {
  const nomes = (lista: Array<{ nome: string }>) => lista.map((arquivo) => arquivo.nome).sort();

  it("mantém sempre os 3 mais recentes, por mais velhos que sejam", () => {
    const pasta = [
      arq("sgconexos_antes_de_1.4.1_a.bak", 400),
      arq("sgconexos_antes_de_1.4.2_b.bak", 300),
      arq("sgconexos_antes_de_1.4.3_c.bak", 200),
    ];
    expect(antigosDeAtualizacao(pasta, "sgconexos", agora)).toEqual([]);
  });

  it("além dos 3 mais recentes, só sai o que tem mais de 90 dias", () => {
    const pasta = [
      arq("sgconexos_antes_de_1.4.1_a.bak", 400),
      arq("sgconexos_antes_de_1.4.2_b.bak", 120),
      arq("sgconexos_antes_de_1.4.3_c.bak", 80),
      arq("sgconexos_antes_de_1.4.4_d.bak", 30),
      arq("sgconexos_antes_de_1.4.5_e.bak", 10),
      arq("sgconexos_antes_de_1.4.6_f.bak", 1),
    ];
    // d, e, f ficam por serem os 3 mais recentes; c fica por ter menos de 90 dias.
    expect(nomes(antigosDeAtualizacao(pasta, "sgconexos", agora))).toEqual([
      "sgconexos_antes_de_1.4.1_a.bak",
      "sgconexos_antes_de_1.4.2_b.bak",
    ]);
  });

  it("não toca nos diários, nos de outro banco nem nos do DBA", () => {
    const pasta = [
      arq("sgconexos_diario_20250101_0200.bak", 500),
      arq("outrobanco_antes_de_1.0.0_x.bak", 500),
      arq("sgconexos_completo_dba.bak", 500),
      arq("sgconexos_antes_de_1.0.0_x.log", 500),
      arq("sgconexos_antes_de_1.4.4_d.bak", 30),
      arq("sgconexos_antes_de_1.4.5_e.bak", 10),
      arq("sgconexos_antes_de_1.4.6_f.bak", 1),
    ];
    expect(antigosDeAtualizacao(pasta, "sgconexos", agora)).toEqual([]);
  });

  it("o nome do banco é comparado sem caixa", () => {
    const pasta = [
      arq("SGConexos_antes_de_1.4.0_z.BAK", 500),
      arq("sgconexos_antes_de_1.4.4_d.bak", 30),
      arq("sgconexos_antes_de_1.4.5_e.bak", 10),
      arq("sgconexos_antes_de_1.4.6_f.bak", 1),
    ];
    expect(nomes(antigosDeAtualizacao(pasta, "sgconexos", agora))).toEqual([
      "SGConexos_antes_de_1.4.0_z.BAK",
    ]);
  });
});

describe("semPermissaoDeConferir (1.2.2)", () => {
  // Como o mssql entrega a recusa do cliente em 17/10: a causa (262) vem antes.
  const recusa = Object.assign(new Error("VERIFY DATABASE is terminating abnormally."), {
    number: 3013,
    precedingErrors: [
      Object.assign(new Error("CREATE DATABASE permission denied in database 'master'."), {
        number: 262,
      }),
    ],
  });

  it("reconhece a falta de permissão para conferir", () => {
    expect(semPermissaoDeConferir(recusa)).toBe(true);
  });

  it("um backup corrompido continua sendo erro", () => {
    const corrompido = Object.assign(new Error("VERIFY DATABASE is terminating abnormally."), {
      number: 3013,
      precedingErrors: [
        Object.assign(new Error("The backup set on file 1 is not valid."), { number: 3241 }),
      ],
    });
    expect(semPermissaoDeConferir(corrompido)).toBe(false);
    expect(semPermissaoDeConferir(new Error("Operating system error 112 (disco cheio)."))).toBe(
      false,
    );
  });
});
