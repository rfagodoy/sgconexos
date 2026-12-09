/**
 * Regras de entrada: login por e-mail, o bloqueio local quando o SSO está ligado
 * e — desde a 1.4.37 — que a entrada pela conta da empresa não cai na troca de
 * senha obrigatória.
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
import { gravarEntradaSso } from "../src/lib/admin/entrada-sso";
import { executorDireto } from "../src/lib/historico/registrar";
import { hashDoToken } from "../src/lib/auth/sessao";

const BASE = process.argv[2] ?? "http://localhost:3100";
const COMUM = "e2e-comum";
/** Cadastrado pela tela, entra pela conta da empresa (1.4.37). */
const PELO_AD = "e2e-pelo-ad@exemplo.com";
const EMAIL = "e2e.comum@exemplo.com";
const SENHA = "Login!2026#e2e";

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

async function criar(login: string, email: string, trocarSenha = false) {
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  const hash = await bcrypt.hash(SENHA, 12);
  const [perfil] = await query<{ id: string }>(
    `select top (1) id from access_profiles order by len(permissions) desc`,
  );
  await execute(`delete from managed_users where login = @p0`, [login]);
  await execute(
    `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, @p7, @p6, @p6)`,
    [nanoid(), "E2E " + login, email, login, hash, perfil.id, new Date(), trocarSenha],
  );
}

/**
 * Abre a aplicação com uma sessão posta direto no banco, como `criarSessao`
 * faz depois do provedor, e diz para onde a tela mandou a pessoa.
 */
async function abrirComSessao(page: Page, userId: string): Promise<string> {
  const { randomBytes } = await import("node:crypto");
  const token = randomBytes(64).toString("base64url");
  await execute(
    `insert into sessions (token, user_id, expira_em)
     values (@p0, @p1, dateadd(hour, 1, sysdatetimeoffset()))`,
    [hashDoToken(token), userId],
  );
  const ctx = page.context();
  await ctx.clearCookies();
  await ctx.addCookies([{ name: "sg_sessao", value: token, url: BASE }]);
  await page.goto(`${BASE}/`, { waitUntil: "load", timeout: 120_000 });
  // A tela decide o destino depois de ler a sessão (`meAction`).
  for (let i = 0; i < 30; i++) {
    await page.waitForTimeout(1000);
    const caminho = new URL(page.url()).pathname;
    if (caminho !== "/" || (await page.locator("nav, aside").count()) > 0) break;
  }
  return new URL(page.url()).pathname;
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

  // ── Entrada pela conta da empresa não pede troca de senha (1.4.37) ─────────
  // O provedor de verdade não existe aqui; o que vem depois dele, sim: o MESMO
  // UPDATE de `concluirLoginSso` (`gravarEntradaSso`) e a sessão.
  // O cadastro nasce como `createUserAction` o grava: troca obrigatória.
  await criar(PELO_AD, PELO_AD, true);
  const [pelo] = await query<{ id: string; perfil: string }>(
    `select id, profile_id as perfil from managed_users where login = @p0`,
    [PELO_AD],
  );
  // Controle: sem a entrada pelo provedor, a mesma sessão cai na troca de
  // senha — é o defeito, e prova que o teste o enxerga.
  const antes = await abrirComSessao(page, pelo.id);
  diga(
    antes === "/change-password",
    "controle: cadastro novo, sem a entrada pelo provedor, vai para a troca de senha",
    antes,
  );
  await gravarEntradaSso(executorDireto, {
    id: pelo.id,
    perfilId: pelo.perfil,
    nome: "E2E Pelo AD",
    email: PELO_AD,
  });
  const [gravado] = await query<{ troca: boolean; ad: boolean }>(
    `select must_change_password as troca, ad_sync as ad from managed_users where id = @p0`,
    [pelo.id],
  );
  diga(
    gravado?.troca === false && gravado?.ad === true,
    "a entrada pelo provedor grava must_change_password = 0 (e ad_sync = 1)",
    JSON.stringify(gravado),
  );
  const depois = await abrirComSessao(page, pelo.id);
  diga(
    depois !== "/change-password" && depois !== "/login",
    "depois da entrada pelo provedor, a pessoa entra direto, sem trocar senha",
    depois,
  );
} finally {
  await browser.close();
  await execute(`delete from user_preferences where id = @p0`, [SSO_ID]).catch(() => {});
  if (ssoAntes)
    await execute(
      `insert into user_preferences (id, user_id, [key], value, updated_at) values (@p0, 'system', 'sso', @p1, @p2)`,
      [SSO_ID, ssoAntes, new Date()],
    ).catch(() => {});
  for (const login of [COMUM, PELO_AD])
    await execute(`delete from managed_users where login = @p0`, [login]).catch(() => {});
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
