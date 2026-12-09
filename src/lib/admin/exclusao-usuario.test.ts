import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REFERENCIAS, RECUSA_USUARIO_USADO, motivosDeUsoDoUsuario } from "./exclusao-usuario";
import type { Executor } from "@/lib/historico/registrar";

const DIR_DB = join(__dirname, "..", "..", "db");
const SQL = [
  readFileSync(join(DIR_DB, "init.sql"), "utf8"),
  ...readdirSync(join(DIR_DB, "migrations"))
    .filter((arquivo) => arquivo.endsWith(".sql"))
    .map((arquivo) => readFileSync(join(DIR_DB, "migrations", arquivo), "utf8")),
].join("\n");

describe("exclusão de usuário nunca usado (1.4.37)", () => {
  it("toda referência aponta para uma tabela e coluna que existem no esquema", () => {
    for (const { tabela, coluna } of REFERENCIAS) {
      expect(SQL, tabela).toMatch(new RegExp(`CREATE TABLE (dbo\\.)?${tabela}\\b`, "i"));
      expect(SQL, `${tabela}.${coluna}`).toMatch(new RegExp(`\\b${coluna}\\b`));
    }
  });

  it("a recusa diz os motivos e indica a inativação", () => {
    const texto = RECUSA_USUARIO_USADO(["já entrou no sistema", "fez importações"]);
    expect(texto).toContain("já entrou no sistema; fez importações");
    expect(texto).toMatch(/inative o usuário/);
  });

  it("junta 'já entrou' e as referências encontradas, sem repetir", async () => {
    const i = (tabela: string, coluna: string) =>
      REFERENCIAS.findIndex((ref) => ref.tabela === tabela && ref.coluna === coluna);
    const chamadas: Array<{ texto: string; params?: readonly unknown[] }> = [];
    const executor: Executor = {
      execute: async () => 0,
      query: async <T>(texto: string, params?: readonly unknown[]) => {
        chamadas.push({ texto, params });
        if (texto.includes("ultimo_login_em")) return [{ entrou: true }] as T[];
        return [
          { n: i("historico_alteracoes", "usuario_login") },
          { n: i("historico_alteracoes", "usuario_id") },
        ] as T[];
      },
    };
    const motivos = await motivosDeUsoDoUsuario(executor, "id-1", "fulano");
    expect(motivos).toEqual(["já entrou no sistema", "fez alterações registradas no histórico"]);
    expect(chamadas[1].params).toEqual(["id-1", "fulano"]);
  });

  it("nunca entrou e nada aponta para ele: lista vazia", async () => {
    const executor: Executor = {
      execute: async () => 0,
      query: async <T>(texto: string) =>
        (texto.includes("ultimo_login_em") ? [{ entrou: false }] : []) as T[],
    };
    expect(await motivosDeUsoDoUsuario(executor, "id-1", "fulano")).toEqual([]);
  });
});
