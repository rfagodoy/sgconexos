/**
 * Aplica um arquivo de `src/db/migrations` no banco configurado no .env.
 *
 *   npx tsx --env-file=.env scripts/aplicar-migration.ts 009-indices-fk.sql
 *
 * As migrations são idempotentes por contrato, então reaplicar é seguro.
 *
 * `GO` é separador de LOTE do cliente (sqlcmd/SSMS), não comando T-SQL — nem
 * `query()` nem `batch()` do driver o entendem. Por isso o arquivo é dividido
 * aqui e cada pedaço vai em `batch()` separado.
 */
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { getPool } from "../src/db/client";

const nome = process.argv[2];
if (!nome) {
  console.error("uso: aplicar-migration.ts <arquivo.sql>");
  process.exit(1);
}

const caminho = join(process.cwd(), "src", "db", "migrations", nome);
if (!existsSync(caminho)) {
  console.error(`não encontrei ${caminho}`);
  process.exit(1);
}

async function main() {
  const sqlText = readFileSync(caminho, "utf8");
  // Só `GO` sozinho numa linha separa lote; a palavra dentro de comentário ou
  // de identificador não conta.
  const lotes = sqlText
    .split(/^\s*GO\s*$/gim)
    .map((trecho) => trecho.trim())
    .filter(Boolean);

  const pool = await getPool();
  const t0 = performance.now();
  for (let i = 0; i < lotes.length; i++) {
    try {
      await pool.request().batch(lotes[i]);
    } catch (erro) {
      console.error(`\nfalhou no lote ${i + 1}/${lotes.length}:`);
      console.error(lotes[i].slice(0, 300));
      throw erro;
    }
  }
  console.log(
    `✓ ${nome} aplicada em ${((performance.now() - t0) / 1000).toFixed(2)}s (${lotes.length} lote(s))`,
  );
  await pool.close();
  process.exit(0);
}

main().catch((erro) => {
  console.error("falhou:", erro);
  process.exit(1);
});
