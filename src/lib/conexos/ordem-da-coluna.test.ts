/**
 * Ordem estável da grade (1.4.13). Sem o desempate pelo ID, a paginação repete e
 * perde conexos ao ordenar por coluna com valores repetidos. O defeito depende do
 * plano que o banco escolhe, então só o texto da consulta dá para cobrar sempre.
 */
import { describe, expect, it } from "vitest";
import { ordemDaColuna } from "./columns-sql";

describe("ordemDaColuna", () => {
  it("termina no ID, a chave que não se repete", () => {
    expect(ordemDaColuna("pe.nome", "asc")).toMatch(/pe\.nome asc, c\.id_ordem, c\.id$/);
  });

  it("descendente também tem desempate", () => {
    expect(ordemDaColuna("pe.nome", "desc")).toMatch(/pe\.nome desc, c\.id_ordem, c\.id$/);
  });

  it("mantém os vazios por último", () => {
    expect(ordemDaColuna("pe.nome", "asc")).toContain(
      "case when (pe.nome) is null then 1 else 0 end",
    );
  });
});
