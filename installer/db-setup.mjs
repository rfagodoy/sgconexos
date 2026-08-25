/**
 * Setup do banco para a INSTALAÇÃO — Node puro (sem tsx/TypeScript), para rodar
 * no pacote de produção com o `node.exe` embutido.
 *
 *   node db-setup.mjs
 *
 * Faz, na ordem:
 *   1. cria o banco (SQLSERVER_DATABASE) se ainda não existir;
 *   2. se o schema ainda não existe, aplica o `init.sql` (schema completo);
 *   3. aplica as migrations pendentes e registra em `schema_migrations`;
 *   4. aplica o `seed-config.sql` — os cadastros básicos (funções, situações
 *      de pagamento, índices, moedas…). Sem ele o cliente instala e encontra
 *      todas as listas de Cadastros vazias; pior, uma função cadastrada à mão
 *      sem a marca `considerar` faz o cálculo do RF007 sair errado em silêncio.
 *
 * Idempotente: rodar de novo numa instalação já feita não recria o schema e só
 * aplica migration que faltar. Serve tanto para instalação nova quanto para
 * atualização de versão.
 *
 * A conexão vem das variáveis SQLSERVER_* (do .env ao lado, ou já no ambiente).
 */
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";

const aqui = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const sql = require("mssql");

// ── .env ao lado do script (se as variáveis ainda não estiverem no ambiente) ──
function carregarEnv() {
  for (const cand of [join(aqui, ".env"), join(aqui, "..", ".env")]) {
    if (!existsSync(cand)) continue;
    for (const linha of readFileSync(cand, "utf8").split("\n")) {
      const t = linha.trim();
      if (!t || t.startsWith("#")) continue;
      const i = t.indexOf("=");
      if (i === -1) continue;
      const k = t.slice(0, i).trim();
      let v = t.slice(i + 1).trim();
      if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
      if (!(k in process.env)) process.env[k] = v;
    }
    break;
  }
}

// Onde estão init.sql e migrations: `db/` no pacote de produção, ou `src/db/`
// quando o script roda de dentro do repositório.
function localBanco() {
  for (const base of [join(aqui, "db"), join(aqui, "..", "src", "db")]) {
    if (existsSync(join(base, "init.sql"))) return base;
  }
  throw new Error("init.sql não encontrado (procurei em db/ e ../src/db).");
}

function opcoesBase() {
  const { SQLSERVER_ENCRYPT, SQLSERVER_TRUST_CERT, SQLSERVER_INSTANCE } = process.env;
  return {
    encrypt: SQLSERVER_ENCRYPT ? SQLSERVER_ENCRYPT !== "false" : true,
    trustServerCertificate: SQLSERVER_TRUST_CERT ? SQLSERVER_TRUST_CERT !== "false" : true,
    ...(SQLSERVER_INSTANCE ? { instanceName: SQLSERVER_INSTANCE } : {}),
    enableArithAbort: true,
  };
}

function conexao(database) {
  return {
    server: process.env.SQLSERVER_HOST || "localhost",
    port: process.env.SQLSERVER_PORT ? Number(process.env.SQLSERVER_PORT) : 1433,
    user: process.env.SQLSERVER_USER,
    password: process.env.SQLSERVER_PASSWORD,
    database,
    options: opcoesBase(),
    requestTimeout: 300000,
  };
}

async function main() {
  carregarEnv();
  const dbName = process.env.SQLSERVER_DATABASE;
  if (!dbName) throw new Error("SQLSERVER_DATABASE não definida (verifique o .env).");
  const dir = localBanco();

  // 1. Cria o banco se não existir (conectando no master).
  const master = await new sql.ConnectionPool(conexao("master")).connect();
  await master.request().query(`if db_id('${dbName}') is null create database [${dbName}]`);
  await master.close();
  console.log(`✓ banco "${dbName}" pronto`);

  const pool = await new sql.ConnectionPool(conexao(dbName)).connect();

  // 2. Schema completo — só numa base nova (init.sql não é idempotente).
  const jaTemSchema = await pool
    .request()
    .query(`select object_id('dbo.managed_users','U') as id`);
  if (!jaTemSchema.recordset[0].id) {
    await pool.request().batch(readFileSync(join(dir, "init.sql"), "utf8"));
    console.log("✓ schema criado (init.sql)");
  } else {
    console.log("· schema já existe — pulando init.sql");
  }

  // 3. Migrations pendentes + controle de versão.
  await pool.request().batch(`
    IF OBJECT_ID('dbo.schema_migrations','U') IS NULL
      CREATE TABLE schema_migrations (
        nome NVARCHAR(200) NOT NULL CONSTRAINT pk_schema_migrations PRIMARY KEY,
        aplicado_em DATETIMEOFFSET NOT NULL CONSTRAINT df_schema_migrations_data DEFAULT SYSDATETIMEOFFSET()
      );`);
  const aplicadas = new Set(
    (await pool.request().query(`select nome from schema_migrations`)).recordset.map((r) => r.nome),
  );
  const migDir = join(dir, "migrations");
  const arquivos = existsSync(migDir)
    ? readdirSync(migDir)
        .filter((f) => f.endsWith(".sql"))
        .sort()
    : [];
  let aplicou = 0;
  for (const nome of arquivos) {
    if (aplicadas.has(nome)) continue;
    const lotes = readFileSync(join(migDir, nome), "utf8")
      .split(/^\s*GO\s*$/gim)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const lote of lotes) await pool.request().batch(lote);
    await pool.request().input("nome", nome).query(`insert into schema_migrations (nome) values (@nome)`);
    console.log(`✓ migration ${nome}`);
    aplicou++;
  }
  console.log(aplicou ? `✓ ${aplicou} migration(s) aplicada(s)` : "· nenhuma migration pendente");

  // 4. Cadastros básicos. Idempotente por construção (cada INSERT é guardado
  //    por `if not exists`), então numa atualização de versão ele repõe o que
  //    faltar sem tocar no que o cliente já editou pelas telas.
  const seedConfig = join(dir, "seed-config.sql");
  if (existsSync(seedConfig)) {
    const lotes = readFileSync(seedConfig, "utf8")
      .split(/^\s*GO\s*$/gim)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const lote of lotes) await pool.request().batch(lote);
    const n = await pool.request().query(`select count(*) as n from funcoes`);
    console.log(`✓ cadastros básicos aplicados (${n.recordset[0].n} funções)`);
  } else {
    console.log("· seed-config.sql ausente — cadastros NÃO foram populados");
  }

  await pool.close();
  console.log("\n=== Banco pronto para uso ===");
  process.exit(0);
}

main().catch((e) => {
  console.error("Setup do banco falhou:", e);
  process.exit(1);
});
