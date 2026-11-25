import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/db/client", () => ({ execute: vi.fn(), query: vi.fn() }));

import { migrationsDesconhecidas } from "./versao-do-banco";

describe("banco mais novo que o sistema (1.4.22)", () => {
  const pacote = ["001-a.sql", "002-b.sql", "003-c.sql"];

  it("banco igual ou mais velho que o pacote: nada a avisar", () => {
    expect(migrationsDesconhecidas(["001-a.sql", "002-b.sql", "003-c.sql"], pacote)).toEqual([]);
    expect(migrationsDesconhecidas(["001-a.sql"], pacote)).toEqual([]);
  });

  it("devolve, em ordem, o que o banco tem e o pacote não conhece", () => {
    expect(migrationsDesconhecidas(["005-e.sql", "001-a.sql", "004-d.sql"], pacote)).toEqual([
      "004-d.sql",
      "005-e.sql",
    ]);
  });

  it("sem a lista do pacote (pasta não encontrada), não opina", () => {
    expect(migrationsDesconhecidas(["001-a.sql"], [])).toEqual([]);
  });
});

describe("migrations e transação (1.4.22)", () => {
  const dir = join(__dirname, "migrations");
  const arquivos = readdirSync(dir).filter((arquivo) => arquivo.endsWith(".sql"));

  // O SQL Server recusa estes comandos dentro de uma transação. Como cada
  // migration roda numa, a que os usa precisa do marcador — senão a
  // atualização do cliente para no meio com um erro que não diz isso.
  const PROIBIDOS =
    /^\s*(ALTER\s+DATABASE|CREATE\s+DATABASE|BACKUP\s+|RESTORE\s+|CREATE\s+FULLTEXT)/im;
  const MARCADOR = /^\s*--\s*SEM-TRANSACAO\b/im;

  it("quem usa comando que não roda em transação traz o marcador SEM-TRANSACAO", () => {
    const semMarcador = arquivos.filter((arquivo) => {
      const texto = readFileSync(join(dir, arquivo), "utf8");
      return PROIBIDOS.test(texto) && !MARCADOR.test(texto);
    });
    expect(semMarcador).toEqual([]);
  });

  it("os nomes têm o número de três dígitos que define a ordem, sem repetição", () => {
    const numeros = arquivos.map((arquivo) => /^(\d{3})-/.exec(arquivo)?.[1]);
    expect(numeros.every(Boolean)).toBe(true);
    expect(new Set(numeros).size).toBe(numeros.length);
  });
});
