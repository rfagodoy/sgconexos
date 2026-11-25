/**
 * Layout padrão da grade (1.4.19): a constante da tela e a migração 048 têm
 * de ser a MESMA visão. Se alguém mexer numa e esquecer da outra, a produção
 * nasceria com uma ordem e a tela "sem visão" mostraria outra.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  COLUNAS_USUARIO_PADRAO,
  FIXAS_PADRAO_CONEXOS,
  OCULTAS_PADRAO_CONEXOS,
  ORDEM_PADRAO_CONEXOS,
  configVisaoPadraoConexos,
  layoutPadraoConexos,
} from "./layout-padrao";

describe("layout padrão de Conexos", () => {
  it("77 à mostra e 27 ocultas, sem repetição nem coluna nos dois lados", () => {
    expect(ORDEM_PADRAO_CONEXOS).toHaveLength(77);
    expect(OCULTAS_PADRAO_CONEXOS).toHaveLength(27);
    const todas = [...ORDEM_PADRAO_CONEXOS, ...OCULTAS_PADRAO_CONEXOS];
    expect(new Set(todas).size).toBe(todas.length);
  });

  it("começa no ID, e as fixas estão à mostra", () => {
    expect(ORDEM_PADRAO_CONEXOS[0]).toBe("id");
    for (const fixa of FIXAS_PADRAO_CONEXOS) expect(ORDEM_PADRAO_CONEXOS).toContain(fixa);
  });

  it("a ordem vai de 1 em diante, sem o ID, como o arrastar grava", () => {
    const { colOrder } = layoutPadraoConexos();
    expect(colOrder.id).toBeUndefined();
    expect(colOrder.orcamento).toBe(1);
    expect(colOrder.participanteOriginal).toBe(76);
  });

  it("a migração 048 grava exatamente este layout", () => {
    const sql = readFileSync(
      join(__dirname, "../../db/migrations/048-visao-padrao-conexos.sql"),
      "utf8",
    );
    const casamento = /DECLARE @config NVARCHAR\(MAX\) = N'((?:[^']|'')*)';/.exec(sql);
    expect(casamento).not.toBeNull();
    expect(casamento![1].replace(/''/g, "'")).toBe(configVisaoPadraoConexos());
  });

  it("toda coluna de usuário da ordem padrão tem definição, e a 049 a cria", () => {
    const sql = readFileSync(
      join(__dirname, "../../db/migrations/049-colunas-usuario-padrao.sql"),
      "utf8",
    );
    const definidas = COLUNAS_USUARIO_PADRAO.map((coluna) => `cf:${coluna.nomeTecnico}`);
    const naOrdem = ORDEM_PADRAO_CONEXOS.filter((id) => id.startsWith("cf:"));
    expect([...definidas].sort()).toEqual([...naOrdem].sort());
    for (const coluna of COLUNAS_USUARIO_PADRAO) {
      const linha = `(N'${coluna.nomeTecnico}', N'${coluna.rotulo.replace(/'/g, "''")}', N'${coluna.tipo}', ${coluna.tamanhoMax ?? "NULL"})`;
      expect(sql).toContain(linha);
    }
  });
});
