/**
 * Aplica o schema (src/db/init.sql) no SQL Server configurado no .env.
 * Execute com: npm run db:init
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { getPool } from "./client";

const here = dirname(fileURLToPath(import.meta.url));

async function main() {
  console.log("=== Aplicando init.sql ===");
  const sqlText = readFileSync(join(here, "init.sql"), "utf8");
  const pool = await getPool();
  await pool.request().batch(sqlText);
  console.log("=== Schema criado ===");
  await pool.close();
  process.exit(0);
}

main().catch((err) => {
  console.error("Init falhou:", err);
  process.exit(1);
});
