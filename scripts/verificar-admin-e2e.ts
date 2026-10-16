/**
 * Administração: usuários, perfis, visões de sistema, bloqueio e SMTP.
 *
 *   npx tsx --env-file=.env scripts/verificar-admin-e2e.ts [baseUrl]
 *
 * Sobe um navegador, faz login de verdade e chama os MESMOS server functions
 * que a aplicação chama — é o que prova a rota inteira, e não só o SQL.
 *
 * O padrão é a porta do `npm start`; em desenvolvimento (`npm run dev`) passe
 * o endereço: `... scripts/verificar-admin-e2e.ts http://localhost:5173`.
 *
 * Cria e remove os próprios usuários — não depende de credencial de ninguém.
 */
import { chromium } from "playwright";
import { query, execute, getPool } from "../src/db/client";

const BASE = process.argv[2] ?? "http://localhost:3100";
const LOGIN = "e2e-admin";
const SENHA = "Admin!2026#e2e";
const ALVO = "e2e-alvo";

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

async function semear() {
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  const hash = await bcrypt.hash(SENHA, 12);
  const [perfil] = await query<{ id: string }>(
    `select top (1) id from access_profiles order by len(permissions) desc`,
  );
  for (const l of [LOGIN, ALVO]) await execute(`delete from managed_users where login = @p0`, [l]);
  await execute(
    `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, 0, @p6, @p6)`,
    [nanoid(), "E2E Admin", "admin@local", LOGIN, hash, perfil.id, new Date()],
  );
  return perfil.id;
}

const browser = await chromium.launch();
let perfilId = "";
try {
  perfilId = await semear();
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  // Até 3 tentativas: clicar "Entrar" antes de a página hidratar dispara o
  // envio nativo do formulário e não entra (ver verificar-concorrencia-e2e).
  // O sintoma era o teste inteiro cair em "Sessão expirada ou inexistente".
  const temSessao = async () => (await ctx.cookies()).some((c) => c.name === "sg_sessao");
  for (let tentativa = 1; tentativa <= 3 && !(await temSessao()); tentativa++) {
    await page.goto(`${BASE}/login`, { waitUntil: "load", timeout: 120_000 });
    await page.locator("#username").waitFor({ state: "visible", timeout: 90_000 });
    await page.waitForTimeout(3000); // hidratação
    await page.fill("#username", LOGIN, { timeout: 60_000 });
    await page.fill("#password", SENHA);
    await page.getByRole("button", { name: "Entrar" }).click();
    for (let i = 0; i < 20 && !(await temSessao()); i++) await page.waitForTimeout(1000);
  }
  // `load`, e não `networkidle`: depois do login a página mantém o canal de
  // eventos (`/api/eventos`, SSE) aberto de propósito, e uma requisição que
  // nunca termina faz `networkidle` esperar para sempre. Quem dá o tempo de
  // assentar aqui é o `waitForTimeout` logo abaixo, como sempre foi.
  await page.goto(`${BASE}/administracao`, { waitUntil: "load", timeout: 120_000 });
  await page.waitForTimeout(6_000);

  const chamar = <T>(mod: string, fn: string, data?: unknown): Promise<T> =>
    page.evaluate(
      async ([m, f, d]) => {
        const mm = (await import(/* @vite-ignore */ m as string)) as Record<
          string,
          (arg?: { data: unknown }) => Promise<unknown>
        >;
        const r = await mm[f as string](d === null ? undefined : { data: d });
        return JSON.parse(JSON.stringify(r ?? null));
      },
      [mod, fn, data ?? null] as const,
    ) as Promise<T>;

  const U = "/src/lib/admin/user-actions.ts";
  const P = "/src/lib/admin/profile-actions.ts";
  const V = "/src/lib/admin/visoes-actions.ts";
  const E = "/src/lib/admin/system-config-actions.ts";
  const S = "/src/lib/admin/sso-actions.ts";

  // ── Usuários ───────────────────────────────────────────────────────────────
  const criado = await chamar<{ id: string }>(U, "createUserAction", {
    name: "E2E Alvo",
    email: "alvo@exemplo.com",
    login: ALVO,
    password: "Senha!Inicial#1",
    profileId: perfilId,
    active: true,
    adSync: false,
  });
  diga(!!criado?.id, "criar usuário", JSON.stringify(criado)?.slice(0, 120));

  const lista = await chamar<{ login: string }[]>(U, "listUsers");
  diga(Array.isArray(lista) && lista.some((u) => u.login === ALVO), "listar usuários");

  // FIX 1 desta sessão: senha definida pelo admin SEMPRE obriga a troca.
  await execute(`update managed_users set must_change_password = 0 where login = @p0`, [ALVO]);
  await chamar<unknown>(U, "updateUserAction", {
    id: criado.id,
    name: "E2E Alvo",
    email: "alvo@exemplo.com",
    login: ALVO,
    profileId: perfilId,
    active: true,
    adSync: false,
    newPassword: "Senha!Trocada#2",
  });
  const [u1] = await query<{ m: boolean }>(
    `select must_change_password as m from managed_users where login = @p0`,
    [ALVO],
  );
  diga(!!u1?.m, "senha definida pelo admin volta a exigir troca (2ª vez também)", String(u1?.m));

  // FIX 2 desta sessão: desbloqueio manual, independente do tempo.
  const { registrarFalhaLogin, bloqueioEmMinutos, TENTATIVAS_MAX } =
    await import("../src/lib/auth/bloqueio-login");
  for (let i = 0; i < TENTATIVAS_MAX + 1; i++) await registrarFalhaLogin(ALVO);
  const min = await bloqueioEmMinutos(ALVO);
  diga(min !== null && min > 0, `${TENTATIVAS_MAX + 1} falhas bloqueiam o login`, String(min));
  await chamar<unknown>(U, "unlockUserAction", { id: criado.id });
  const depois = await bloqueioEmMinutos(ALVO);
  diga(depois === null, "desbloqueio manual libera na hora, sem esperar o tempo", String(depois));

  await chamar<unknown>(U, "deleteUserAction", { id: criado.id });
  const [{ n }] = await query<{ n: number }>(
    `select count(*) as n from managed_users where login = @p0`,
    [ALVO],
  );
  diga(n === 0, "excluir usuário", String(n));

  // ── Perfis ─────────────────────────────────────────────────────────────────
  const perf = await chamar<{ id: string }>(P, "createProfileAction", {
    name: "E2E Perfil",
    description: "temporário",
    permissions: ["conexos.visualizar"],
  });
  diga(!!perf?.id, "criar perfil", JSON.stringify(perf)?.slice(0, 120));
  await chamar<unknown>(P, "updateProfileAction", {
    id: perf.id,
    name: "E2E Perfil 2",
    description: "t",
    permissions: ["conexos.visualizar", "conexos.editar"],
  });
  const perfis = await chamar<{ id: string; name: string; permissions: string[] }[]>(
    P,
    "listProfiles",
  );
  const achado = perfis?.find((x) => x.id === perf.id);
  diga(
    achado?.name === "E2E Perfil 2" && achado?.permissions?.length === 2,
    "editar perfil",
    JSON.stringify(achado)?.slice(0, 120),
  );
  await chamar<unknown>(P, "deleteProfileAction", { id: perf.id });
  const perfis2 = await chamar<{ id: string; name: string; permissions: string[] }[]>(
    P,
    "listProfiles",
  );
  diga(!perfis2?.some((x) => x.id === perf.id), "excluir perfil");

  // Visões são todas compartilhadas (1.0.8), e nenhuma é obrigatória: sem
  // visão, a grade abre só com o ID. O que se cobra é a listagem responder e
  // cada visão dizer de quem é — é o autor que pode alterá-la.
  const visoes = await chamar<{ nome: string; criadoPor?: string | null }[]>(
    V,
    "listVisoesSistema",
    { gridId: "conexos" },
  );
  diga(Array.isArray(visoes), "a lista de visões responde", JSON.stringify(visoes)?.slice(0, 160));
  diga(
    Array.isArray(visoes) && visoes.every((v) => "criadoPor" in v),
    "cada visão informa o autor",
    JSON.stringify(visoes?.map((v) => v.nome)),
  );

  // ── SMTP / SSO: a configuração abre e responde ─────────────────────────────
  const smtp = await chamar<{ erro?: string }>(E, "getSmtpConfig").catch((e) => ({
    erro: String(e),
  }));
  diga(!smtp?.erro, "configuração de e-mail (SMTP) responde", smtp?.erro);
  const sso = await chamar<Record<string, unknown> & { erro?: string }>(S, "getSsoConfig").catch(
    (e) => ({ erro: String(e) }),
  );
  diga(!sso?.erro, "configuração de SSO responde", sso?.erro);
  diga(
    sso && !("clientSecret" in sso),
    "SSO nunca devolve o segredo ao navegador",
    JSON.stringify(Object.keys(sso ?? {})),
  );
} finally {
  await browser.close();
  for (const l of [LOGIN, ALVO])
    await execute(`delete from managed_users where login = @p0`, [l]).catch(() => {});
  await execute(`delete from access_profiles where name like 'E2E Perfil%'`).catch(() => {});
  await getPool().then((p) => p.close());
}

console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);
