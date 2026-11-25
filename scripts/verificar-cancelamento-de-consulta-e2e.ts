/**
 * Quando a tela desiste de uma consulta da grade, o SQL Server para de
 * executá-la (1.4.24).
 *
 *   npx tsx --env-file=.env scripts/verificar-cancelamento-de-consulta-e2e.ts [baseUrl]
 *
 * Contra o servidor de PRODUÇÃO (`npm start`), que é onde a ligação
 * navegador → servidor → banco é feita à mão (`start-server.mjs`).
 *
 * Como se prova: uma transação segura a tabela `conexos` (trava de esquema, que
 * barra até as leituras). A grade é aberta, e a consulta da página fica
 * esperando. A página é fechada. A consulta tem de sumir do banco ENQUANTO a
 * trava ainda está lá — se só sumisse depois, teria rodado até o fim.
 *
 * Nada é alterado: a transação é desfeita no fim. Cria e remove o próprio
 * usuário. Durante o teste (alguns segundos) a tabela de conexos fica
 * indisponível — não rode num ambiente em uso.
 */
import sql from "mssql";
import { chromium } from "playwright";
import { query, execute, getPool } from "../src/db/client";

const BASE = process.argv[2] ?? "http://localhost:3100";
const LOGIN = "e2e-cancelamento";
const SENHA = "Cancelamento!2026#e2e";
let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};
const espera = (ms: number) => new Promise((resolver) => setTimeout(resolver, ms));

const bcrypt = await import("bcryptjs");
const { nanoid } = await import("nanoid");
const [perfil] = await query<{ id: string }>(
  `select top (1) id from access_profiles order by len(permissions) desc`,
);
await execute(`delete from managed_users where login = @p0`, [LOGIN]);
await execute(
  `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
   values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, 0, @p6, @p6)`,
  [
    nanoid(),
    "E2E Cancelamento",
    "cancel@local",
    LOGIN,
    await bcrypt.hash(SENHA, 12),
    perfil.id,
    new Date(),
  ],
);

const pool = await getPool();
const tx = new sql.Transaction(pool);
let travado = false;
const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await (await browser.newContext()).newPage();
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle", timeout: 120_000 });
  await page.fill("#username", LOGIN, { timeout: 60_000 });
  await page.fill("#password", SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForTimeout(8_000);

  // A trava: DDL dentro de transação segura Sch-M até o rollback.
  await tx.begin();
  travado = true;
  await new sql.Request(tx).batch(`alter table conexos add zz_trava_e2e int null`);
  const [{ spid }] = (await new sql.Request(tx).query<{ spid: number }>(`select @@spid as spid`))
    .recordset;

  /** Consultas de PÁGINA da grade paradas atrás da trava. */
  const paradas = async () =>
    Number(
      (
        await query<{ n: number }>(
          `select count(*) as n from sys.dm_exec_requests r
            cross apply sys.dm_exec_sql_text(r.sql_handle) t
            where r.blocking_session_id = @p0 and t.text like '%rows fetch next%'`,
          [spid],
        )
      )[0].n,
    );

  void page.goto(`${BASE}/conexos`, { waitUntil: "commit", timeout: 60_000 }).catch(() => {});
  let antes = 0;
  for (let i = 0; i < 20 && !antes; i++) {
    await espera(1000);
    antes = await paradas();
  }
  diga(
    antes > 0,
    "com a tabela travada, a consulta da grade fica esperando no banco",
    String(antes),
  );

  await page.close();
  let depois = antes;
  for (let i = 0; i < 10 && depois; i++) {
    await espera(500);
    depois = await paradas();
  }
  diga(
    depois === 0,
    "fechada a página, a consulta some do banco com a trava ainda de pé",
    `${depois} ainda parada(s)`,
  );
} finally {
  if (travado) await tx.rollback().catch(() => {});
  const [col] = await query<{ c: number | null }>(
    `select col_length('dbo.conexos', 'zz_trava_e2e') as c`,
  );
  diga(col.c === null, "a tabela voltou ao que era (transação desfeita)");
  await execute(`delete from managed_users where login = @p0`, [LOGIN]).catch(() => {});
  await browser.close();
  await pool.close();
}
console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);
