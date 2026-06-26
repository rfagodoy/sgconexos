/**
 * Garante o banco (cria se não existir) e aplica o schema (src/db/init.sql)
 * no SQL Server configurado no .env. Execute com: npm run db:init
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import sql from "mssql";
import { getPool } from "./client";

const here = dirname(fileURLToPath(import.meta.url));

function baseOptions() {
  const { SQLSERVER_ENCRYPT, SQLSERVER_TRUST_CERT, SQLSERVER_INSTANCE } = process.env;
  return {
    encrypt: SQLSERVER_ENCRYPT ? SQLSERVER_ENCRYPT !== "false" : true,
    trustServerCertificate: SQLSERVER_TRUST_CERT ? SQLSERVER_TRUST_CERT !== "false" : true,
    ...(SQLSERVER_INSTANCE ? { instanceName: SQLSERVER_INSTANCE } : {}),
    enableArithAbort: true,
  };
}

/** Conecta no `master` e cria o banco-alvo se ainda não existir. */
async function ensureDatabase() {
  const dbName = process.env.SQLSERVER_DATABASE;
  if (!dbName) throw new Error("SQLSERVER_DATABASE não definida.");
  const master = await new sql.ConnectionPool({
    server: process.env.SQLSERVER_HOST || "localhost",
    port: process.env.SQLSERVER_PORT ? Number(process.env.SQLSERVER_PORT) : 1433,
    user: process.env.SQLSERVER_USER,
    password: process.env.SQLSERVER_PASSWORD,
    database: "master",
    options: baseOptions(),
  }).connect();
  // dbName vem da config do projeto (não é entrada de usuário) → interpolação segura.
  await master.request().query(`if db_id('${dbName}') is null create database [${dbName}]`);
  await master.close();
  console.log(`  ✓ banco "${dbName}" pronto`);
}

async function main() {
  console.log("=== Aplicando init.sql ===");
  await ensureDatabase();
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
