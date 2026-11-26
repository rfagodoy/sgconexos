/**
 * Log de transações CHEIO e o instalador destravando (1.4.1), contra o SQL
 * Server de desenvolvimento.
 *
 *   npx tsx --env-file=.env scripts/verificar-log-cheio.ts
 *
 * Reproduz a base do cliente em 26/10/2026 num banco SEPARADO
 * (`sgconexos_logcheio`, apagado no fim): modo FULL, backup completo (sem ele o
 * SQL Server ainda trata o FULL como SIMPLE), log sem crescimento e enchido até
 * o erro 9002 por LOG_BACKUP. Depois roda o `installer/db-setup.mjs` como o
 * instalador roda:
 *
 *   - SG_LOG_SIMPLE=perguntar  sai com o código 4 sem gravar nada;
 *   - SG_LOG_SIMPLE=1          passa para SIMPLE, libera o log e conclui;
 *   - depois disso o banco volta a aceitar gravação.
 *
 * A pergunta e o "Sim" rodam com um login que é só `db_owner` do banco, como
 * o recomendado no manual e o do cliente: é com ele que o instalador muda o
 * modo. Montar o cenário pede um login com permissão de criar banco, login e
 * BACKUP (o `sa` do contêiner de desenvolvimento).
 */
import { spawnSync } from "node:child_process";
import sql from "mssql";

const BANCO = "sgconexos_logcheio";
const DONO = { user: "sg_logcheio_dono", password: "LogCheio!2026#dono" };
const cfg = (database: string): sql.config => ({
  server: process.env.SQLSERVER_HOST ?? "localhost",
  port: Number(process.env.SQLSERVER_PORT ?? 1433),
  user: process.env.SQLSERVER_USER,
  password: process.env.SQLSERVER_PASSWORD,
  database,
  options: { encrypt: false, trustServerCertificate: true },
  requestTimeout: 300_000,
});

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok || !det ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

const dbSetup = (logSimple: string, comoDono = false) =>
  spawnSync(process.execPath, ["installer/db-setup.mjs"], {
    env: {
      ...process.env,
      SQLSERVER_DATABASE: BANCO,
      SG_BACKUP_ANTES: "0",
      SG_LOG_SIMPLE: logSimple,
      ...(comoDono ? { SQLSERVER_USER: DONO.user, SQLSERVER_PASSWORD: DONO.password } : {}),
    },
    encoding: "utf8",
  });

async function apagar(master: sql.ConnectionPool) {
  await master.request().batch(
    `if db_id('${BANCO}') is not null begin
         alter database [${BANCO}] set single_user with rollback immediate;
         drop database [${BANCO}];
       end;
     if suser_id('${DONO.user}') is not null drop login [${DONO.user}];`,
  );
}

const master = await new sql.ConnectionPool(cfg("master")).connect();
try {
  await apagar(master);

  // 1. Banco de teste com o schema do SGConexos (o db-setup cria tudo).
  console.log("Montando o banco de teste...");
  const montar = dbSetup("0");
  if (montar.status !== 0)
    throw new Error(`db-setup falhou ao montar:\n${montar.stdout}${montar.stderr}`);

  // Login só db_owner, criado ANTES de encher o log (depois nada grava).
  await master.request().batch(`
    create login [${DONO.user}] with password = '${DONO.password}', check_policy = off;
    use [${BANCO}];
    create user [${DONO.user}] for login [${DONO.user}];
    alter role db_owner add member [${DONO.user}];`);

  // 2. FULL de verdade + log que não cresce, enchido até o 9002.
  await master.request().batch(`
    alter database [${BANCO}] set recovery full;
    backup database [${BANCO}] to disk = '/var/opt/mssql/data/${BANCO}.bak' with init, format;`);
  const banco = await new sql.ConnectionPool(cfg(BANCO)).connect();
  const logs = await banco.request().query(`select name from sys.database_files where type = 1`);
  const nomeLog = logs.recordset[0].name as string;
  await master
    .request()
    .batch(`alter database [${BANCO}] modify file (name = '${nomeLog}', filegrowth = 0)`);
  await banco.request().batch(`create table enche_log (x char(8000) not null default 'x')`);
  let erro: { number?: number; message?: string } | null = null;
  for (let i = 0; i < 5000 && !erro; i++) {
    try {
      await banco.request().batch(`insert into enche_log default values; delete from enche_log;`);
      // O delete também vai para o log, e no FULL nada é reaproveitado.
    } catch (excecao) {
      erro = excecao as { number?: number; message?: string };
    }
  }
  diga(
    erro?.number === 9002,
    "log cheio: o banco recusa gravar (9002)",
    erro?.message ?? "não encheu",
  );
  const espera = await banco
    .request()
    .query(`select log_reuse_wait_desc as e from sys.databases where name = db_name()`);
  diga(
    espera.recordset[0].e === "LOG_BACKUP",
    "esperando LOG_BACKUP, como no cliente",
    espera.recordset[0].e,
  );
  await banco.close();

  // 3. O instalador pergunta: o db-setup para com o código 4, sem gravar.
  const pergunta = dbSetup("perguntar", true);
  diga(
    pergunta.status === 4,
    "SG_LOG_SIMPLE=perguntar sai com o código 4",
    `saiu ${pergunta.status}`,
  );
  diga(
    /=== PERGUNTA: MODO SIMPLE ===/.test(pergunta.stdout + pergunta.stderr),
    "deixa no log o marcador da pergunta",
  );
  diga(
    !/schema já existe|migration/.test(pergunta.stdout),
    "parou antes do schema e das migrations",
  );

  // 4. "Sim": passa para SIMPLE, libera o log, a atualização conclui.
  const sim = dbSetup("1", true);
  const saida = sim.stdout + sim.stderr;
  diga(
    sim.status === 0,
    "SG_LOG_SIMPLE=1, com login só db_owner, conclui a configuração do banco",
    saida.slice(-600),
  );
  diga(/passou para o modo de recuperação SIMPLE/.test(saida), "avisa que passou para SIMPLE");
  diga(
    !/=== AVISO: LOG DE TRANSACOES ===/.test(saida),
    "sem aviso no fim, porque já está resolvido",
  );

  const depois = await new sql.ConnectionPool(cfg(BANCO)).connect();
  const modo = await depois
    .request()
    .query(`select recovery_model_desc as m from sys.databases where name = db_name()`);
  diga(modo.recordset[0].m === "SIMPLE", "o banco está no modo SIMPLE", modo.recordset[0].m);
  try {
    for (let i = 0; i < 200; i++)
      await depois.request().batch(`insert into enche_log default values; delete from enche_log;`);
    diga(true, "o banco volta a aceitar gravação (200 gravações de 8 KB)");
  } catch (excecao) {
    diga(false, "o banco volta a aceitar gravação", (excecao as Error).message);
  }
  await depois.close();
} catch (excecao) {
  console.error(excecao);
  falhas++;
} finally {
  await apagar(master).catch(() => {});
  await master.close();
}
console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
