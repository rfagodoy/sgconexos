/**
 * O backup diário (installer/backup-rotina.mjs) com o login do CLIENTE, e o
 * que ele deixa em Administração › Erros.
 *
 *   npx tsx --env-file=.env scripts/verificar-backup-e2e.ts [baseUrl]
 *
 * Nasceu do primeiro backup no cliente (17/10/2026, 1.2.1): o login do sistema
 * é db_owner só do banco (o que o guia recomenda) e o RESTORE VERIFYONLY exige
 * permissão de criar bancos. O backup foi gravado e a tarefa registrou ERRO. O
 * teste da 1.2.0 não pegou porque rodou com o `sa`. Aqui roda com os dois:
 *
 *   1. login só db_owner, duas noites: sai com 0 e grava dois ALERTAS iguais;
 *   2. `sa`: confere o arquivo, sai com 0 e não grava nada;
 *   3. pasta que não existe: sai com 1 e grava ERRO;
 *   4. a tela agrupa os dois alertas numa linha ("2×"), lista as datas, e o
 *      filtro separa erros de alertas;
 *   5. (1.4.36) duas máquinas no mesmo banco: a rotina chamada nas duas ao
 *      mesmo tempo faz UM backup, e a outra sai com 0 sem registrar erro; as
 *      migrations pedidas pelas duas ao mesmo tempo são aplicadas uma vez.
 *
 *   npx tsx --env-file=.env scripts/verificar-backup-e2e.ts --duas-maquinas
 *
 * roda só o item 5 (sem navegador e sem servidor). O roteiro de dois
 * servidores (verificar-dois-servidores-e2e.ts) usa os mesmos casos.
 *
 * Usa o banco do .env (SQLSERVER_DATABASE), o mesmo do servidor em baseUrl.
 * Cria e apaga o próprio login SQL, o usuário do sistema, as linhas que
 * provocou e os .bak dentro do container do SQL Server de desenvolvimento.
 */
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { execute, getPool, query, queryOne } from "../src/db/client";

const argumentos = process.argv.slice(2);
const BASE = argumentos.find((argumento) => !argumento.startsWith("--")) ?? "http://localhost:3100";
const BANCO = process.env.SQLSERVER_DATABASE!;
const LOGIN_SQL = "e2e_backup_dbowner";
const SENHA_SQL = "Backup!2026#e2e";
const LOGIN = "e2e-backup";
const SENHA = "Backup!2026#e2e";
const CONTAINER = "sgconexos-sql";
const inicio = new Date();
// A pasta inexistente leva a marca desta execução: a base de teste pode ter
// falhas de backup de execuções antigas, com o mesmo texto.
const PASTA_RUIM = `/pasta/que/nao/existe/e2e-${inicio.getTime()}`;

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

/** A marca "backup de hoje já feito" (1.4.36), em `tarefas_avulsas`. */
const CHAVE_BACKUP = "backup-diario";
const esquecerBackupDeHoje = () =>
  execute(`delete from tarefas_avulsas where chave = @p0`, [CHAVE_BACKUP]);

/**
 * Roda a rotina como a tarefa agendada roda: um processo node solto, com
 * `--agendado` (1.4.36). Os itens 1 a 3 simulam noites diferentes: a marca
 * do dia é apagada antes.
 */
async function backup(env: Record<string, string>) {
  await esquecerBackupDeHoje();
  const resultado = spawnSync(
    process.execPath,
    [join("installer", "backup-rotina.mjs"), "--agendado"],
    {
      env: { ...process.env, ...env },
      encoding: "utf8",
      timeout: 300_000,
    },
  );
  return { codigo: resultado.status, saida: `${resultado.stdout}\n${resultado.stderr}` };
}

const doBackup = () =>
  query<{ nivel: string; mensagem: string; contexto: string | null }>(
    `select nivel, mensagem, contexto from erros_sistema
      where origem = N'Backup diário' and quando >= @p0 order by id`,
    [inicio],
  );

async function limpar() {
  await execute(`delete from erros_sistema where origem = N'Backup diário' and quando >= @p0`, [
    inicio,
  ]).catch(() => {});
  await execute(`delete from managed_users where login = @p0`, [LOGIN]).catch(() => {});
  await esquecerBackupDeHoje().catch(() => {});
  await execute(
    `if user_id(@p0) is not null exec('drop user [${LOGIN_SQL}]');
     declare @s int;
     declare c cursor local for select session_id from sys.dm_exec_sessions where login_name = @p0;
     open c; fetch next from c into @s;
     while @@fetch_status = 0 begin exec('kill ' + @s); fetch next from c into @s; end
     close c; deallocate c;
     if suser_id(@p0) is not null exec('drop login [${LOGIN_SQL}]');`,
    [LOGIN_SQL],
  ).catch((erro) => console.warn("  (não apaguei o login SQL de teste)", erro.message));
  // Os .bak ficam no container; fora dele não há o que apagar.
  spawnSync(
    "docker",
    ["exec", CONTAINER, "sh", "-c", `rm -f /var/opt/mssql/data/${BANCO}_diario_*.bak`],
    { encoding: "utf8" },
  );
}

async function main() {
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  await limpar();

  await execute(
    `if suser_id(@p0) is null
       exec('create login [${LOGIN_SQL}] with password = ''${SENHA_SQL}'', check_policy = off');
     if user_id(@p0) is null exec('create user [${LOGIN_SQL}] for login [${LOGIN_SQL}]');
     exec('alter role db_owner add member [${LOGIN_SQL}]');`,
    [LOGIN_SQL],
  );

  console.log(`\n1. Login só db_owner em ${BANCO} (como no cliente), duas noites`);
  const cliente = { SQLSERVER_USER: LOGIN_SQL, SQLSERVER_PASSWORD: SENHA_SQL };
  const n1 = await backup(cliente);
  diga(n1.codigo === 0, "a tarefa termina com 0 (o backup existe)", n1.saida);
  diga(/backup\.sem_conferencia/.test(n1.saida), "o log diz que não conferiu", n1.saida);
  const n2 = await backup(cliente);
  diga(n2.codigo === 0, "a segunda noite também termina com 0", n2.saida);
  let reg = await doBackup();
  diga(
    reg.length === 2 && reg.every((registro) => registro.nivel === "alerta"),
    "duas linhas, as duas ALERTA",
    JSON.stringify(reg),
  );
  diga(
    reg.length === 2 && reg[0].mensagem === reg[1].mensagem,
    "com o mesmo texto (é o que a tela agrupa)",
  );
  diga(
    reg.every((registro) =>
      /_diario_.*\.bak/.test(JSON.parse(registro.contexto ?? "{}").arquivo ?? ""),
    ),
    "o arquivo de cada noite vai no contexto",
    JSON.stringify(reg.map((registro) => registro.contexto)),
  );

  console.log("\n2. Login com permissão (sa): confere e não registra nada");
  const sa = await backup({});
  diga(sa.codigo === 0, "termina com 0", sa.saida);
  diga(/"conferido":true/.test(sa.saida), "o arquivo foi conferido", sa.saida);
  diga((await doBackup()).length === 2, "nada novo no registro");

  console.log("\n3. Backup que não acontece: continua ERRO");
  const pasta = await backup({ SG_BACKUP_DIR: PASTA_RUIM });
  diga(pasta.codigo === 1, "termina com 1", pasta.saida);
  reg = await doBackup();
  diga(
    reg.length === 3 && reg[2].nivel === "erro" && /falhou/.test(reg[2].mensagem),
    "a falha entra como ERRO, com a causa",
    JSON.stringify(reg[2]),
  );
  diga(!(await marcaDoBackup()), "o backup que falhou não marca o dia como feito (1.4.36)");

  console.log("\n4. A tela agrupa");
  await execute(
    `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, 'E2E Backup', @p1, @p2, @p3, 'system-admin', 1, 0, 0, @p4, @p4)`,
    [nanoid(), `${LOGIN}@local`, LOGIN, await bcrypt.hash(SENHA, 12), new Date()],
  );
  const browser = await chromium.launch({ channel: "msedge" });
  try {
    const page = await (await browser.newContext()).newPage();
    await page.goto(`${BASE}/login`, { waitUntil: "load", timeout: 120_000 });
    await page.waitForTimeout(2000);
    await page.fill("#username", LOGIN, { timeout: 60_000 });
    await page.fill("#password", SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    for (
      let i = 0;
      i < 60 && !(await page.context().cookies()).find((cookie) => cookie.name === "sg_sessao");
      i++
    )
      await page.waitForTimeout(1000);
    await page.goto(`${BASE}/administracao`, { waitUntil: "load", timeout: 120_000 });
    await page.waitForTimeout(2000);
    await page.getByRole("tab", { name: "Erros" }).click();
    // Só as linhas deste teste: a busca pela origem.
    await page.getByLabel("Buscar erros").fill("Backup diário");

    const alerta = page.locator('tr[data-nivel="alerta"]', { hasText: "não conferido" });
    await alerta.first().waitFor({ timeout: 30_000 });
    diga(
      (await alerta.count()) === 1,
      "os dois alertas viram UMA linha",
      String(await alerta.count()),
    );
    diga(
      (await alerta.first().getAttribute("data-vezes")) === "2" &&
        /2×/.test(await alerta.first().innerText()),
      'com "2×"',
      await alerta.first().innerText(),
    );
    const erro = page.locator('tr[data-nivel="erro"]', { hasText: `e2e-${inicio.getTime()}` });
    diga((await erro.count()) === 1, "o erro fica numa linha à parte");

    await alerta.first().click();
    const datas = page.locator("[data-ocorrencias] span.rounded-full");
    await datas.first().waitFor({ timeout: 15_000 });
    diga(
      (await datas.count()) === 2,
      "abrir a linha lista as duas datas",
      String(await datas.count()),
    );

    await page.getByRole("group", { name: "Tipo" }).getByRole("button", { name: /Erros/ }).click();
    await page.waitForTimeout(1500);
    diga(
      (await page.locator('tr[data-nivel="alerta"]').count()) === 0 && (await erro.count()) === 1,
      'o filtro "Erros" mostra só o erro',
    );
    await page
      .getByRole("group", { name: "Tipo" })
      .getByRole("button", { name: /Alertas/ })
      .click();
    await page.waitForTimeout(1500);
    diga(
      (await page.locator('tr[data-nivel="erro"]').count()) === 0 && (await alerta.count()) === 1,
      'o filtro "Alertas" mostra só o alerta',
    );
  } finally {
    await browser.close();
  }
}

// ─── 5. Duas máquinas no mesmo banco (1.4.36) ────────────────────────────────

type Diga = (ok: boolean, txt: string, det?: string) => void;

/** A marca do último backup diário, e a data de hoje pelo relógio do BANCO. */
async function marcaDoBackup() {
  return queryOne<{ resultado: string | null; hoje: string }>(
    `select resultado, convert(char(10), sysdatetime(), 23) as hoje
       from tarefas_avulsas where chave = @p0`,
    [CHAVE_BACKUP],
  );
}

/** A rotina num processo solto, sem esperar: para chamar duas ao mesmo tempo. */
function backupEmSegundoPlano(env: Record<string, string>, argumentos: string[] = ["--agendado"]) {
  return new Promise<{ codigo: number | null; saida: string }>((resolver) => {
    const filho = spawn(process.execPath, [join("installer", "backup-rotina.mjs"), ...argumentos], {
      env: { ...process.env, ...env },
    });
    let saida = "";
    filho.stdout.on("data", (pedaco) => (saida += pedaco));
    filho.stderr.on("data", (pedaco) => (saida += pedaco));
    filho.on("close", (codigo) => resolver({ codigo, saida }));
  });
}

/** Os .bak de um prefixo dentro do container do SQL Server de desenvolvimento. */
function arquivosNoContainer(prefixo: string): string[] {
  const saida = spawnSync(
    "docker",
    ["exec", CONTAINER, "sh", "-c", `ls -1 /var/opt/mssql/data/ | grep '^${prefixo}' || true`],
    { encoding: "utf8" },
  );
  return saida.stdout
    .split("\n")
    .map((linha) => linha.trim())
    .filter(Boolean);
}

/**
 * A tarefa agendada (`--agendado`) existe nas duas máquinas e as duas
 * disparam às 02:00: só uma faz o backup; a outra sai com 0, só com
 * `backup.em_andamento` (trava ocupada) ou `backup.ja_feito_hoje` (chegou
 * depois do dia marcado) no log, sem linha em Administração › Erros. E a
 * marca do dia fica gravada, então uma terceira chamada agendada no mesmo dia
 * também não repete. Já o backup à mão (sem argumento) faz sempre um arquivo
 * novo, e não mexe na marca. Os .bak criados aqui são apagados no fim.
 */
export async function casoBackupEmParalelo(diga: Diga): Promise<void> {
  const desde = new Date();
  await esquecerBackupDeHoje();
  const antes = new Set(arquivosNoContainer(`${BANCO}_diario_`));
  const [um, dois] = await Promise.all([
    backupEmSegundoPlano({ SG_NOME_INSTANCIA: "e2e-maquina-1" }),
    backupEmSegundoPlano({ SG_NOME_INSTANCIA: "e2e-maquina-2" }),
  ]);
  const saidas = [um.saida, dois.saida];
  diga(um.codigo === 0 && dois.codigo === 0, "as duas terminam com 0", saidas.join("\n---\n"));
  diga(
    saidas.filter((saida) => /backup\.ok/.test(saida)).length === 1,
    "só uma fez o backup",
    saidas.join("\n---\n"),
  );
  diga(
    saidas.filter(
      (saida) => !/backup\.ok/.test(saida) && /backup\.(em_andamento|ja_feito_hoje)/.test(saida),
    ).length === 1,
    "a outra registrou só backup.em_andamento (ou backup.ja_feito_hoje, se chegou depois)",
    saidas.join("\n---\n"),
  );
  const novos = arquivosNoContainer(`${BANCO}_diario_`).filter((nome) => !antes.has(nome));
  diga(novos.length === 1, "um arquivo novo", JSON.stringify(novos));
  const erros = await query<{ mensagem: string }>(
    `select mensagem from erros_sistema
      where origem = N'Backup diário' and nivel = N'erro' and quando >= @p0`,
    [desde],
  );
  diga(erros.length === 0, "nenhum ERRO novo em Administração › Erros", JSON.stringify(erros));
  const marca = await marcaDoBackup();
  diga(
    !!marca && marca.resultado === marca.hoje,
    "o dia ficou marcado como feito, pela data do banco",
    JSON.stringify(marca),
  );
  const terceira = await backupEmSegundoPlano({ SG_NOME_INSTANCIA: "e2e-maquina-1" });
  diga(
    terceira.codigo === 0 && /backup\.ja_feito_hoje/.test(terceira.saida),
    "uma terceira chamada no mesmo dia também não repete",
    terceira.saida,
  );
  diga(
    arquivosNoContainer(`${BANCO}_diario_`).filter((nome) => !antes.has(nome)).length === 1,
    "e não cria outro arquivo",
  );
  const manual = await backupEmSegundoPlano({ SG_NOME_INSTANCIA: "e2e-maquina-2" }, []);
  diga(
    manual.codigo === 0 && /backup\.ok/.test(manual.saida),
    "à mão (sem --agendado), no mesmo dia, faz o backup",
    manual.saida,
  );
  const depois = arquivosNoContainer(`${BANCO}_diario_`).filter((nome) => !antes.has(nome));
  diga(depois.length === 2, "e cria um arquivo novo", JSON.stringify(depois));
  const marcaDepois = await marcaDoBackup();
  diga(
    marcaDepois?.resultado === marca?.resultado,
    "sem mexer na marca do dia",
    JSON.stringify(marcaDepois),
  );
  const quarta = await backupEmSegundoPlano({ SG_NOME_INSTANCIA: "e2e-maquina-1" });
  diga(
    quarta.codigo === 0 && /backup\.ja_feito_hoje/.test(quarta.saida),
    "e o agendado continua dispensado",
    quarta.saida,
  );
  const [manualA, manualB] = await Promise.all([
    backupEmSegundoPlano({ SG_NOME_INSTANCIA: "e2e-maquina-1" }, []),
    backupEmSegundoPlano({ SG_NOME_INSTANCIA: "e2e-maquina-2" }, []),
  ]);
  const manuais = [manualA.saida, manualB.saida];
  diga(
    manualA.codigo === 0 &&
      manualB.codigo === 0 &&
      manuais.filter((saida) => /backup\.ok/.test(saida)).length === 1 &&
      manuais.filter((saida) => /backup\.em_andamento/.test(saida)).length === 1,
    "dois à mão ao mesmo tempo: um faz, o outro avisa backup.em_andamento e sai com 0",
    manuais.join("\n---\n"),
  );
  // Higiene: os .bak deste caso e a marca do dia saem.
  for (const nome of arquivosNoContainer(`${BANCO}_diario_`).filter((nome) => !antes.has(nome)))
    spawnSync("docker", ["exec", CONTAINER, "rm", "-f", `/var/opt/mssql/data/${nome}`], {
      encoding: "utf8",
    });
  await esquecerBackupDeHoje();
}

const MIGRACAO_TESTE = "999-e2e-migracao-paralela.sql";
const VERSAO_TESTE = "e2e-paralelo";

/**
 * Instalador rodando nas duas máquinas ao mesmo tempo, com uma migration
 * pendente: ela é aplicada uma vez, com um backup "antes de migrar" só, e as
 * duas chamadas terminam sem erro. A migration demora 3 s, para as duas se
 * sobreporem de verdade.
 */
export async function casoMigracoesEmParalelo(diga: Diga): Promise<void> {
  const pasta = mkdtempSync(join(tmpdir(), "sg-migracoes-"));
  mkdirSync(join(pasta, "migrations"));
  writeFileSync(
    join(pasta, "migrations", MIGRACAO_TESTE),
    `IF OBJECT_ID('dbo.e2e_migracao_paralela','U') IS NULL
  CREATE TABLE e2e_migracao_paralela (id INT IDENTITY(1,1) PRIMARY KEY);
GO
WAITFOR DELAY '00:00:03';
INSERT INTO e2e_migracao_paralela DEFAULT VALUES;
`,
  );
  const limparMigracao = async () => {
    await execute(`if object_id('dbo.e2e_migracao_paralela','U') is not null
                     drop table e2e_migracao_paralela`);
    await execute(`delete from schema_migrations where nome = @p0`, [MIGRACAO_TESTE]);
    spawnSync(
      "docker",
      [
        "exec",
        CONTAINER,
        "sh",
        "-c",
        `rm -f /var/opt/mssql/data/${BANCO}_antes_de_${VERSAO_TESTE}_*.bak`,
      ],
      { encoding: "utf8" },
    );
  };
  await limparMigracao();
  // O db-setup.mjs roda sozinho quando importado, a não ser com esta marca.
  const importadoAntes = process.env.SG_DB_SETUP_IMPORTADO;
  process.env.SG_DB_SETUP_IMPORTADO = "1";
  const versaoAntes = process.env.SG_VERSAO;
  process.env.SG_VERSAO = VERSAO_TESTE;
  const setup = await import(pathToFileURL(resolve("installer", "db-setup.mjs")).href);
  // Uma conexão (pool) por "máquina", como dois instaladores.
  const abrir = () => new setup.sql.ConnectionPool(setup.conexao(BANCO)).connect();
  const [poolA, poolB] = await Promise.all([abrir(), abrir()]);
  try {
    const chamar = (pool: unknown) =>
      setup
        .etapaDasMigracoes({ pool, dbName: BANCO, dir: pasta })
        .then((aplicou: number) => ({ aplicou, erro: null as unknown }))
        .catch((erro: unknown) => ({ aplicou: 0, erro }));
    const [deA, deB] = await Promise.all([chamar(poolA), chamar(poolB)]);
    diga(
      !deA.erro && !deB.erro,
      "as duas chamadas terminam sem erro",
      String((deA.erro as Error)?.message ?? "") +
        " | " +
        String((deB.erro as Error)?.message ?? ""),
    );
    diga(
      deA.aplicou + deB.aplicou === 1,
      "a migration foi aplicada uma vez",
      `${deA.aplicou} + ${deB.aplicou}`,
    );
    const registro = await queryOne<{ n: number }>(
      `select count(*) as n from schema_migrations where nome = @p0`,
      [MIGRACAO_TESTE],
    );
    diga(Number(registro?.n) === 1, "registrada uma vez em schema_migrations", String(registro?.n));
    const linhas = await queryOne<{ n: number }>(
      `select count(*) as n from e2e_migracao_paralela`,
    ).catch(() => null);
    diga(Number(linhas?.n) === 1, "o que ela faz aconteceu uma vez", String(linhas?.n));
    const backups = arquivosNoContainer(`${BANCO}_antes_de_${VERSAO_TESTE}_`);
    diga(backups.length === 1, 'um backup "antes de migrar" só', JSON.stringify(backups));
  } finally {
    await Promise.all([poolA.close(), poolB.close()]);
    if (versaoAntes === undefined) delete process.env.SG_VERSAO;
    else process.env.SG_VERSAO = versaoAntes;
    if (importadoAntes === undefined) delete process.env.SG_DB_SETUP_IMPORTADO;
    else process.env.SG_DB_SETUP_IMPORTADO = importadoAntes;
    await limparMigracao().catch((erro) => console.warn("  (limpeza da migration falhou)", erro));
    rmSync(pasta, { recursive: true, force: true });
  }
}

async function duasMaquinas() {
  console.log("\n5. Duas máquinas no mesmo banco (1.4.36)");
  console.log("\n  backup chamado nas duas ao mesmo tempo");
  await casoBackupEmParalelo(diga);
  console.log("\n  migrations pedidas pelas duas ao mesmo tempo");
  await casoMigracoesEmParalelo(diga);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    if (argumentos.includes("--duas-maquinas")) await duasMaquinas();
    else {
      await main();
      await duasMaquinas();
    }
  } catch (erro) {
    diga(
      false,
      "o teste quebrou",
      erro instanceof Error ? (erro.stack ?? erro.message) : String(erro),
    );
  } finally {
    await limpar();
    await (await getPool()).close();
  }
  console.log(falhas === 0 ? "\n=== Backup diário OK ===\n" : `\n=== ${falhas} FALHA(S) ===\n`);
  process.exit(falhas === 0 ? 0 : 1);
}
