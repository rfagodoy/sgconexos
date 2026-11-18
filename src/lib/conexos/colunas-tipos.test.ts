import { describe, expect, it } from "vitest";
import { CONEXO_COLUMNS } from "./columns-sql";
import { TIPO_DA_COLUNA } from "./colunas-tipos";

describe("tipos das colunas para a tela (1.4.25)", () => {
  it("o arquivo gerado bate com o catálogo — senão rode `npm run gen:colunas`", () => {
    const doCatalogo = Object.fromEntries(
      Object.entries(CONEXO_COLUMNS).map(([id, meta]) => [id, meta.type]),
    );
    expect(TIPO_DA_COLUNA).toEqual(doCatalogo);
  });

  it("não leva nenhuma expressão SQL", () => {
    const texto = JSON.stringify(TIPO_DA_COLUNA);
    expect(texto).not.toMatch(/select|from |c\.[a-z_]+/i);
  });
});
