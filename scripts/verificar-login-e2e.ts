/**
 * Regras de entrada: login por e-mail e o bloqueio local quando o SSO está ligado.
 *
 *   npx tsx --env-file=.env scripts/verificar-login-e2e.ts [baseUrl]
 *
 * Sobe um navegador, faz login de verdade e chama os MESMOS server functions
 * que a aplicação chama — é o que prova a rota inteira, e não só o SQL.
 *
 * O padrão é a porta do `npm start`; em desenvolvimento (`npm run dev`) passe
 * o endereço: `... scripts/verificar-login-e2e.ts http://localhost:5173`.
 *
 * Cria e remove os próprios usuários — não depende de credencial de ninguém.
 */
import { chromium, type Page } from "playwright";
import { query, execute, getPool } from "../src/db/client";
import { LOGIN_EMERGENCIA } from "../src/lib/auth/sso-config";

const BASE = process.argv[2] ?? "http://localhost:3100";
const COMUM = "e2e-comum";
const EMAIL = "e2e.comum@exemplo.com";
const SENHA = "Login!2026#e2e";

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

async function criar(login: string, email: string) {
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  const hash = await bcrypt.hash(SENHA, 12);
  const [perfil] = await query<{ id: string }>(
    `select top (1) id from access_profiles order by len(permissions) desc`,
  );
  await execute(`delete from managed_users where login = @p0`, [login]);
  await execute(
    `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, 0, @p6, @p6)`,
    [nanoid(), "E2E " + login, email, login, hash, perfil.id, new Date()],
  );
}

/** Tenta entrar e diz se criou sessão; devolve também a mensagem de erro da tela. */
async function tentar(page: Page, usuario: string): Promise<{ entrou: boolean; msg: string }> {
  const ctx = page.context();
  await ctx.clearCookies();
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle", timeout: 120_000 });
  // Com o SSO ligado a tela mostra só o botão do provedor: os campos locais
  // ficam atrás do link da saída de emergência. É o desenho — e por isso o
  // teste passa por ele, em vez de supor que o formulário está sempre visível.
  const linkLocal = page.getByRole("button", {
    name: "Entrar com a conta de administração do sistema",
  });
  if (await linkLocal.isVisible().catch(() => false)) await linkLocal.click();
  await page.fill("#username", usuario, { timeout: 60_000 });
  await page.fill("#password", SENHA);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await page.waitForTimeout(6_000);
  const entrou = !!(await ctx.cookies()).find((cookie) => cookie.name === "sg_sessao");
  const msg = entrou ? "" : await page.locator("body").innerText();
  return { entrou, msg };
}

const SSO_ID = "system:sso";
let ssoAntes: string | null = null;
/** Hash original do `admin`, para devolver a conta como estava. */
let adminHashAntes: string | null = null;
let adminCriado = false;

const browser = await chromium.launch({ channel: "msedge" });
try {
  await criar(COMUM, EMAIL);
  const [linha] = await query<{ v: string }>(
    `select value as v from user_preferences where id = @p0`,
    [SSO_ID],
  );
  ssoAntes = linha?.v ?? null;

  const page = await (await browser.newContext()).newPage();

  // ── SSO desligado: entra por login e por e-mail ────────────────────────────
  await execute(`delete from user_preferences where id = @p0`, [SSO_ID]);
  diga((await tentar(page, COMUM)).entrou, "entra pelo LOGIN (SSO desligado)");
  diga((await tentar(page, EMAIL)).entrou, "entra pelo E-MAIL (SSO desligado)");

  // ── SSO ligado: contas normais entram pelo AD; só o admin entra local ──────
  const cfg = {
    habilitado: true,
    tipo: "entra",
    tenantId: "00000000-0000-0000-0000-000000000000",
    adfsHost: "",
    clientId: "cliente-teste",
    clientSecret: "segredo-teste",
    urlBase: BASE,
    claimGrupos: "groups",
    mapeamentos: [],
    rotuloBotao: "Entrar com a conta da empresa",
  };
  await execute(
    `insert into user_preferences (id, user_id, [key], value, updated_at) values (@p0, 'system', 'sso', @p1, @p2)`,
    [SSO_ID, JSON.stringify(cfg), new Date()],
  );

  const bloqueado = await tentar(page, COMUM);
  diga(!bloqueado.entrou, "conta comum NÃO entra pela senha local com SSO ligado");
  diga(
    /conta da empresa/i.test(bloqueado.msg),
    "e a tela explica que a entrada é pela empresa",
    bloqueado.msg.replace(/\s+/g, " ").slice(0, 140),
  );

  const porEmail = await tentar(page, EMAIL);
  diga(!porEmail.entrou, "nem pelo E-MAIL da conta comum (a guarda olha o login do cadastro)");

  // O admin é a saída de emergência — e continua entrando.
  // ⚠️ A guarda é sobre o login CHAMADO `admin` — o teste tem de usar essa conta,
  // não uma cópia. Então a senha dela é trocada por uma conhecida e o hash
  // ORIGINAL volta no `finally`: um teste não pode deixar o administrador de um
  // ambiente real com a senha que este arquivo publica.
  const [adm] = await query<{ hash: string }>(
    `select password_hash as hash from managed_users where login = @p0`,
    [LOGIN_EMERGENCIA],
  );
  const bcrypt = await import("bcryptjs");
  if (!adm) {
    console.log(`  · usuário "${LOGIN_EMERGENCIA}" não existe nesta base — criado para o teste`);
    await criar(LOGIN_EMERGENCIA, "admin@exemplo.com");
    adminCriado = true;
  } else {
    adminHashAntes = adm.hash;
    await execute(`update managed_users set password_hash = @p1 where login = @p0`, [
      LOGIN_EMERGENCIA,
      await bcrypt.hash(SENHA, 12),
    ]);
  }
  diga(
    (await tentar(page, LOGIN_EMERGENCIA)).entrou,
    `"${LOGIN_EMERGENCIA}" continua entrando sem o AD (saída de emergência)`,
  );
} finally {
  await browser.close();
  await execute(`delete from user_preferences where id = @p0`, [SSO_ID]).catch(() => {});
  if (ssoAntes)
    await execute(
      `insert into user_preferences (id, user_id, [key], value, updated_at) values (@p0, 'system', 'sso', @p1, @p2)`,
      [SSO_ID, ssoAntes, new Date()],
    ).catch(() => {});
  await execute(`delete from managed_users where login = @p0`, [COMUM]).catch(() => {});
  if (adminCriado)
    await execute(`delete from managed_users where login = @p0`, [LOGIN_EMERGENCIA]).catch(
      () => {},
    );
  else if (adminHashAntes)
    await execute(`update managed_users set password_hash = @p1 where login = @p0`, [
      LOGIN_EMERGENCIA,
      adminHashAntes,
    ]).catch(() => {});
  await getPool().then((pool) => pool.close());
}

console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);
