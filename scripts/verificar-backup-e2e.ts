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
 *      filtro separa erros de alertas.
 *
 * Usa o banco do .env (SQLSERVER_DATABASE), o mesmo do servidor em baseUrl.
 * Cria e apaga o próprio login SQL, o usuário do sistema, as linhas que
 * provocou e os .bak dentro do container do SQL Server de desenvolvimento.
 */
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { chromium } from "playwright";
import { execute, getPool, query } from "../src/db/client";

const BASE = process.argv[2] ?? "http://localhost:3100";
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

/** Roda a rotina como a tarefa agendada roda: um processo node solto. */
function backup(env: Record<string, string>) {
  const resultado = spawnSync(process.execPath, [join("installer", "backup-rotina.mjs")], {
    env: { ...process.env, ...env },
    encoding: "utf8",
    timeout: 300_000,
  });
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
  const n1 = backup(cliente);
  diga(n1.codigo === 0, "a tarefa termina com 0 (o backup existe)", n1.saida);
  diga(/backup\.sem_conferencia/.test(n1.saida), "o log diz que não conferiu", n1.saida);
  const n2 = backup(cliente);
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
  const sa = backup({});
  diga(sa.codigo === 0, "termina com 0", sa.saida);
  diga(/"conferido":true/.test(sa.saida), "o arquivo foi conferido", sa.saida);
  diga((await doBackup()).length === 2, "nada novo no registro");

  console.log("\n3. Backup que não acontece: continua ERRO");
  const pasta = backup({ SG_BACKUP_DIR: PASTA_RUIM });
  diga(pasta.codigo === 1, "termina com 1", pasta.saida);
  reg = await doBackup();
  diga(
    reg.length === 3 && reg[2].nivel === "erro" && /falhou/.test(reg[2].mensagem),
    "a falha entra como ERRO, com a causa",
    JSON.stringify(reg[2]),
  );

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

try {
  await main();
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
