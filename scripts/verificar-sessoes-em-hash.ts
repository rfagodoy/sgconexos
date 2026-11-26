/**
 * As sessões ficam no banco só como hash, e a migração 051 converte as que
 * estavam abertas sem derrubar ninguém (1.4.23).
 *
 *   npx tsx --env-file=.env scripts/verificar-sessoes-em-hash.ts [baseUrl]
 *
 * O que precisa ser verdade e não pode ser assumido: o SHA-256 que o SQL Server
 * calcula na migração é o MESMO que o Node calcula a cada requisição. Se não
 * for, a atualização desloga todo mundo — ou pior, ninguém mais entra.
 *
 * Cria e remove o próprio usuário.
 */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { query, execute, getPool } from "../src/db/client";
import { COOKIE_SESSAO, hashDoToken } from "../src/lib/auth/sessao";

const BASE = process.argv[2] ?? "http://localhost:3100";
const LOGIN = "e2e-sessao-hash";
let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

const { nanoid } = await import("nanoid");
const [perfil] = await query<{ id: string }>(
  `select top (1) id from access_profiles order by len(permissions) desc`,
);
await execute(`delete from managed_users where login = @p0`, [LOGIN]);
const userId = nanoid();
await execute(
  `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
   values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, 0, @p6, @p6)`,
  [userId, "E2E Sessão Hash", "sessao@local", LOGIN, "x", perfil.id, new Date()],
);

/** Uma rota que só responde 401 a quem não tem sessão. */
const comCookie = async (token: string) =>
  (
    await fetch(`${BASE}/api/importacao/inconsistencias`, {
      headers: { cookie: `${COOKIE_SESSAO}=${token}` },
    })
  ).status;

try {
  // Uma sessão como as de ANTES da atualização: o token gravado como veio.
  const antiga = randomBytes(64).toString("base64url");
  await execute(
    `insert into sessions (token, user_id, expira_em) values (@p0, @p1, dateadd(hour, 1, sysdatetimeoffset()))`,
    [antiga, userId],
  );
  diga(antiga.length === 86, "o token tem 86 caracteres", String(antiga.length));
  diga((await comCookie(antiga)) === 401, "antes da migração, a sessão antiga não é reconhecida");

  // A migração 051, como o instalador a aplica.
  const sql = readFileSync(
    join(process.cwd(), "src", "db", "migrations", "051-sessoes-em-hash.sql"),
    "utf8",
  );
  for (const lote of sql.split(/^\s*GO\s*$/gim).filter((trecho) => trecho.trim()))
    await execute(lote);

  const [linha] = await query<{ token: string }>(`select token from sessions where user_id = @p0`, [
    userId,
  ]);
  diga(
    linha?.token === hashDoToken(antiga),
    "o hash do SQL Server é o mesmo do Node",
    linha?.token,
  );
  diga(linha?.token !== antiga, "o token em si não está mais no banco");
  const depois = await comCookie(antiga);
  diga(depois !== 401, "depois da migração, a mesma sessão continua valendo", String(depois));

  // Rodar de novo não pode mexer no que já foi convertido.
  for (const lote of sql.split(/^\s*GO\s*$/gim).filter((trecho) => trecho.trim()))
    await execute(lote);
  const [denovo] = await query<{ token: string }>(
    `select token from sessions where user_id = @p0`,
    [userId],
  );
  diga(denovo?.token === linha?.token, "aplicar a migração de novo não muda nada");

  diga((await comCookie(hashDoToken(antiga))) === 401, "o hash, sozinho, não serve de cookie");
  diga((await comCookie("token-que-nao-existe")) === 401, "token desconhecido: 401");
  const [restantes] = await query<{ n: number }>(
    `select count(*) as n from sessions where len(token) = 86`,
  );
  diga(
    Number(restantes.n) === 0,
    "não sobrou sessão com o token cru no banco",
    String(restantes.n),
  );
} finally {
  await execute(`delete from managed_users where login = @p0`, [LOGIN]).catch(() => {});
  await getPool().then((pool) => pool.close());
}
console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);
