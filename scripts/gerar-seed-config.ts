/**
 * Gera `src/db/seed-config.sql` a partir de `src/db/lookups-padrao.ts`.
 *
 *   npm run gen:seed-config
 *
 * Por que um arquivo SQL, e não reaproveitar o `seed.ts`: quem aplica isso na
 * instalação do cliente é o `db-setup.mjs`, que roda em Node puro com o
 * `node.exe` embutido no pacote — sem TypeScript, sem tsx, sem node_modules de
 * desenvolvimento. Ele só sabe executar SQL.
 *
 * O arquivo gerado é IDEMPOTENTE (cada INSERT é guardado por `if not exists`),
 * então reaplicá-lo numa base que já tem os cadastros não duplica nada e não
 * sobrescreve o que o cliente tiver editado.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { LOOKUPS_PADRAO, linhasDoLookup } from "../src/db/lookups-padrao";

/** Caminho do SQL gerado — usado pelo gerador e pelo verificador. */
export const CAMINHO_SEED_CONFIG = join(process.cwd(), "src", "db", "seed-config.sql");

/** Literal de texto T-SQL: aspas simples dobradas, prefixo N para Unicode. */
function txt(valor: string | null): string {
  if (valor === null) return "NULL";
  return `N'${valor.replace(/'/g, "''")}'`;
}

export function gerarSeedConfigSql(): { sql: string; total: number } {
  const linhas: string[] = [
    "/* ============================================================================",
    "   SGConexos — CADASTROS BÁSICOS (configuração de negócio)",
    "   ----------------------------------------------------------------------------",
    "   ⚠️ ARQUIVO GERADO. Não edite à mão.",
    "      Fonte:  src/db/lookups-padrao.ts",
    "      Gerar:  npm run gen:seed-config",
    "      Conferir: npm run check:seed-config",
    "",
    "   Aplicado pelo `db-setup.mjs` na instalação. Idempotente: cada INSERT é",
    "   guardado por `if not exists`, então reaplicar não duplica nem sobrescreve",
    "   o que o cliente tiver editado pelas telas de Cadastros.",
    "",
    "   NÃO contém dado transacional (pessoas, contratos, produtos, conexos).",
    "   ============================================================================ */",
    "",
  ];

  let total = 0;
  for (const lookup of LOOKUPS_PADRAO) {
    const rows = linhasDoLookup(lookup);
    total += rows.length;
    linhas.push(
      `/* ── ${lookup.tabela} (${rows.length}) ${"─".repeat(Math.max(0, 60 - lookup.tabela.length))} */`,
    );
    for (const linha of rows) {
      linhas.push(
        `IF NOT EXISTS (SELECT 1 FROM ${lookup.tabela} WHERE id = ${txt(linha.id)})`,
        `  INSERT INTO ${lookup.tabela} (id, codigo, nome, status, extra)`,
        `  VALUES (${txt(linha.id)}, ${txt(linha.codigo)}, ${txt(linha.nome)}, ${txt(linha.status)}, ${txt(linha.extra)});`,
      );
    }
    linhas.push("");
  }

  linhas.push(`/* ${total} itens em ${LOOKUPS_PADRAO.length} tabelas. */`);
  return { sql: linhas.join("\n") + "\n", total };
}

// Executado direto (npm run gen:seed-config) — como módulo, só exporta.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { sql, total } = gerarSeedConfigSql();
  writeFileSync(CAMINHO_SEED_CONFIG, sql, "utf8");
  console.log(`✓ ${CAMINHO_SEED_CONFIG}`);
  console.log(`  ${total} itens em ${LOOKUPS_PADRAO.length} tabelas`);
}
