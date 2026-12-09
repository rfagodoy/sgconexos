/**
 * Administração › Usuários (1.4.37): troca de login, exclusão de quem nunca
 * foi usado e a inclusão com o login pela conta da empresa ligado.
 *
 *   npx tsx --env-file=.env scripts/verificar-usuarios-e2e.ts [baseUrl]
 *
 * Sobe um navegador, faz login de verdade e chama os MESMOS server functions
 * que a aplicação chama; depois repete os dois casos pela TELA, com as
 * confirmações.
 *
 * O padrão é a porta do `npm start`; em desenvolvimento (`npm run dev`) passe
 * o endereço: `... scripts/verificar-usuarios-e2e.ts http://localhost:5173`.
 *
 * Cria e remove os próprios usuários; a configuração do SSO volta como estava.
 */
import { chromium } from "playwright";
import { query, execute, getPool } from "../src/db/client";

const BASE = process.argv[2] ?? "http://localhost:3100";
const ADMIN = "e2e-usr-admin";
const SENHA = "Usuarios!2026#e2e";
const PREFIXO = "e2e-usr-"; // prefixo de tudo que este teste cria
const SSO_ID = "system:sso";

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

const idDe = async (login: string) =>
  (await query<{ id: string }>(`select id from managed_users where login = @p0`, [login]))[0]?.id;
const historicoDe = (id: string) =>
  query<{ acao: string; campos: string; quem: string | null }>(
    `select acao, campos, usuario_login as quem from historico_alteracoes
      where cadastro = 'usuarios' and registro_id = @p0 order by id`,
    [id],
  );

let ssoAntes: string | null = null;
const browser = await chromium.launch({ channel: "msedge" });
try {
  // ── Semente: o administrador que conduz o teste ────────────────────────────
  await execute(`delete from managed_users where login like @p0`, [`${PREFIXO}%`]);
  await execute(`delete from user_preferences where user_id like @p0`, [`${PREFIXO}%`]);
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  const [perfil] = await query<{ id: string }>(
    `select top (1) id from access_profiles order by len(permissions) desc`,
  );
  await execute(
    `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, 'E2E Usuarios Admin', 'usr-admin@exemplo.com', @p1, @p2, @p3, 1, 0, 0, @p4, @p4)`,
    [nanoid(), ADMIN, await bcrypt.hash(SENHA, 12), perfil.id, new Date()],
  );
  const [linhaSso] = await query<{ v: string }>(
    `select value as v from user_preferences where id = @p0`,
    [SSO_ID],
  );
  ssoAntes = linhaSso?.v ?? null;
  await execute(`delete from user_preferences where id = @p0`, [SSO_ID]);

  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const temSessao = async () => (await ctx.cookies()).some((cookie) => cookie.name === "sg_sessao");
  for (let tentativa = 1; tentativa <= 3 && !(await temSessao()); tentativa++) {
    await page.goto(`${BASE}/login`, { waitUntil: "load", timeout: 120_000 });
    await page.locator("#username").waitFor({ state: "visible", timeout: 90_000 });
    await page.waitForTimeout(3000); // hidratação
    await page.fill("#username", ADMIN, { timeout: 60_000 });
    await page.fill("#password", SENHA);
    await page.getByRole("button", { name: "Entrar" }).click();
    for (let i = 0; i < 20 && !(await temSessao()); i++) await page.waitForTimeout(1000);
  }
  await page.goto(`${BASE}/administracao`, { waitUntil: "load", timeout: 120_000 });
  await page.waitForTimeout(6_000);

  const chamar = <T>(mod: string, fn: string, data?: unknown): Promise<T> =>
    page.evaluate(
      async ([caminho, nomeFuncao, dados]) => {
        const mm = (await import(/* @vite-ignore */ caminho as string)) as Record<
          string,
          (arg?: { data: unknown }) => Promise<unknown>
        >;
        const resultado = await mm[nomeFuncao as string](
          dados === null ? undefined : { data: dados },
        );
        return JSON.parse(JSON.stringify(resultado ?? null));
      },
      [mod, fn, data ?? null] as const,
    ) as Promise<T>;
  const recusa = (promessa: Promise<unknown>) =>
    promessa.then(
      () => "",
      (erro: unknown) => (erro instanceof Error ? erro.message : String(erro)),
    );
  const MOD = "/src/lib/admin/user-actions.ts";
  const criar = (login: string) =>
    chamar<{ id: string }>(MOD, "createUserAction", {
      name: `E2E ${login}`,
      email: `${login}@exemplo.com`,
      login,
      profileId: perfil.id,
      active: true,
    });
  const dados = (id: string, login: string, nomeLogin = login) => ({
    id,
    name: `E2E ${nomeLogin}`,
    email: `${nomeLogin}@exemplo.com`,
    login,
    profileId: perfil.id,
    active: true,
  });

  // ── Último acesso: o login de verdade grava ────────────────────────────────
  const [adm] = await query<{ u: Date | null }>(
    `select ultimo_login_em as u from managed_users where login = @p0`,
    [ADMIN],
  );
  diga(!!adm?.u, "entrar grava o último acesso (ultimo_login_em)", String(adm?.u));

  // ── 1. Troca de login ──────────────────────────────────────────────────────
  console.log("\nTroca de login");
  const antigo = `${PREFIXO}antigo`;
  const novo = `${PREFIXO}novo`;
  const u1 = await criar(antigo);
  await execute(
    `insert into user_preferences (id, user_id, [key], value, updated_at) values (@p0, @p1, 'grade', '{"x":1}', @p2)`,
    [`${antigo}:grade`, antigo, new Date()],
  );

  const emUso = await recusa(chamar(MOD, "updateUserAction", dados(u1.id, ADMIN, antigo)));
  diga(
    /já está em uso/.test(emUso) && (await idDe(antigo)) === u1.id,
    "login de outro usuário é recusado e nada muda",
    emUso,
  );

  // 1.4.38: com carga pendente o login não muda — só quem enviou a planilha
  // aplica ou cancela, e a carga ficaria sem dono.
  const cargaId = `${PREFIXO}carga`;
  const visaoId = `${PREFIXO}visao`;
  await execute(
    `insert into conexos_import (id, status, usuario, usuario_nome, arquivo_nome) values (@p0, 'PRONTA', @p1, 'E2E', 'planilha-e2e.xlsx')`,
    [cargaId, antigo],
  );
  await execute(
    `insert into visoes_sistema (id, grid_id, nome, config, criado_por) values (@p0, 'e2e-usuarios', 'E2E visão', '{}', @p1)`,
    [visaoId, antigo],
  );
  const comCarga = await recusa(chamar(MOD, "updateUserAction", dados(u1.id, novo, antigo)));
  diga(
    /importação em andamento/.test(comCarga) &&
      comCarga.includes("planilha-e2e.xlsx") &&
      (await idDe(antigo)) === u1.id,
    "com importação pendente, a troca de login é recusada com o motivo e nada muda",
    comCarga,
  );
  await execute(`update conexos_import set status = 'APLICADA' where id = @p0`, [cargaId]);

  await chamar(MOD, "updateUserAction", dados(u1.id, novo, antigo));
  diga(
    (await idDe(novo)) === u1.id && !(await idDe(antigo)),
    "carga aplicada: o login é trocado no cadastro",
  );
  const [visao] = await query<{ criado: string }>(
    `select criado_por as criado from visoes_sistema where id = @p0`,
    [visaoId],
  );
  const [carga] = await query<{ usuario: string }>(
    `select usuario from conexos_import where id = @p0`,
    [cargaId],
  );
  diga(
    visao?.criado === novo && carga?.usuario === antigo,
    "a visão do sistema criada pela pessoa passa para o login novo; a carga aplicada guarda o antigo",
    JSON.stringify({ visao, carga }),
  );
  const prefs = await query<{ id: string; user_id: string }>(
    `select id, user_id from user_preferences where user_id in (@p0, @p1)`,
    [antigo, novo],
  );
  diga(
    prefs.length === 1 && prefs[0].user_id === novo && prefs[0].id === `${novo}:grade`,
    "as preferências acompanham o login novo",
    JSON.stringify(prefs),
  );
  const h1 = (await historicoDe(u1.id)).at(-1);
  diga(
    h1?.acao === "alteracao" &&
      h1.quem === ADMIN &&
      /"campo":"login"/.test(h1.campos) &&
      h1.campos.includes(antigo) &&
      h1.campos.includes(novo),
    "a troca entra no histórico de alterações (antes e depois, com o autor)",
    JSON.stringify(h1),
  );

  // ── 2. Exclusão ────────────────────────────────────────────────────────────
  console.log("\nExclusão");
  const MOD_EXCLUIR = MOD;
  const livre = await criar(`${PREFIXO}livre`);
  await chamar(MOD_EXCLUIR, "excluirUsuarioAction", { id: livre.id });
  const hLivre = await historicoDe(livre.id);
  diga(!(await idDe(`${PREFIXO}livre`)), "usuário nunca usado é excluído");
  diga(
    hLivre.at(-1)?.acao === "exclusao" && hLivre.at(-1)?.quem === ADMIN,
    "a exclusão entra no histórico de alterações, com o autor",
    JSON.stringify(hLivre.map((linha) => linha.acao)),
  );

  const entrou = await criar(`${PREFIXO}entrou`);
  await execute(`update managed_users set ultimo_login_em = sysdatetimeoffset() where id = @p0`, [
    entrou.id,
  ]);
  const r1 = await recusa(chamar(MOD_EXCLUIR, "excluirUsuarioAction", { id: entrou.id }));
  diga(
    /já foi utilizado/.test(r1) &&
      /já entrou no sistema/.test(r1) &&
      /inative/.test(r1) &&
      !!(await idDe(`${PREFIXO}entrou`)),
    "quem já entrou não é excluído, e a mensagem diz o motivo e indica inativar",
    r1,
  );

  const comRegistro = await criar(`${PREFIXO}registro`);
  await execute(
    `insert into user_preferences (id, user_id, [key], value, updated_at) values (@p0, @p1, 'grade', '{}', @p2)`,
    [`${PREFIXO}registro:grade`, `${PREFIXO}registro`, new Date()],
  );
  const r2 = await recusa(chamar(MOD_EXCLUIR, "excluirUsuarioAction", { id: comRegistro.id }));
  diga(
    /gravou preferências/.test(r2) && !!(await idDe(`${PREFIXO}registro`)),
    "quem tem registro vinculado não é excluído, com o motivo",
    r2,
  );

  const adminId = (await idDe(ADMIN))!;
  const r3 = await recusa(chamar(MOD_EXCLUIR, "excluirUsuarioAction", { id: adminId }));
  diga(/próprio usuário/.test(r3) && !!(await idDe(ADMIN)), "ninguém exclui a si mesmo", r3);

  // ── 3. Pela TELA, com as confirmações ──────────────────────────────────────
  console.log("\nPela tela");
  const pelaTela = await criar(`${PREFIXO}tela`);
  const usado = entrou;
  await page.reload({ waitUntil: "load" });
  await page.waitForTimeout(5000);
  await page.getByRole("tab", { name: "Usuários" }).click();
  const sheet = page.locator("[role=dialog]").filter({ has: page.locator("#u-login") });
  const confirmacao = page.locator("[role=alertdialog]");
  const abrir = async (login: string) => {
    const linha = page.locator("tr", { hasText: login }).first();
    await linha.waitFor({ timeout: 60_000 });
    await linha.locator("button").first().click();
    await sheet.locator("#u-login").waitFor({ timeout: 30_000 });
    await page.waitForTimeout(800);
  };

  await abrir(`${PREFIXO}tela`);
  diga(await sheet.locator("#u-login").isEnabled(), "o campo Login fica editável no cadastro");
  await sheet.locator("#u-login").fill(`${PREFIXO}tela2`);
  await sheet.getByRole("button", { name: "Salvar alterações" }).click();
  await confirmacao.waitFor({ timeout: 10_000 });
  diga(
    (await confirmacao.getByText("Alterar o login?").count()) > 0,
    "salvar com o login trocado pede confirmação",
  );
  await confirmacao.getByRole("button", { name: "Cancelar" }).click();
  await page.waitForTimeout(1000);
  diga(
    (await idDe(`${PREFIXO}tela`)) === pelaTela.id,
    "cancelar a confirmação não grava o login novo",
  );
  await sheet.getByRole("button", { name: "Salvar alterações" }).click();
  await confirmacao.getByRole("button", { name: "Alterar o login" }).click();
  for (let i = 0; i < 20 && !(await idDe(`${PREFIXO}tela2`)); i++) await page.waitForTimeout(500);
  diga((await idDe(`${PREFIXO}tela2`)) === pelaTela.id, "confirmando, o login novo é gravado");
  await page.waitForTimeout(1500);

  await abrir(`${PREFIXO}entrou`);
  await sheet.locator('[data-acao="excluir-usuario"]').click();
  await confirmacao.waitFor({ timeout: 10_000 });
  diga((await confirmacao.getByText("Excluir o usuário?").count()) > 0, "excluir pede confirmação");
  await confirmacao.getByRole("button", { name: "Excluir" }).click();
  await sheet
    .getByText(/já foi utilizado/)
    .waitFor({ timeout: 15_000 })
    .catch(() => {});
  diga(
    (await sheet.getByText(/já foi utilizado/).count()) > 0 &&
      (await idDe(`${PREFIXO}entrou`)) === usado.id,
    "usuário já usado: a tela mostra o motivo da recusa e o cadastro fica",
  );
  await page.keyboard.press("Escape");
  await page.waitForTimeout(1500);

  await abrir(`${PREFIXO}tela2`);
  await sheet.locator('[data-acao="excluir-usuario"]').click();
  await confirmacao.getByRole("button", { name: "Excluir" }).click();
  for (let i = 0; i < 20 && (await idDe(`${PREFIXO}tela2`)); i++) await page.waitForTimeout(500);
  diga(!(await idDe(`${PREFIXO}tela2`)), "usuário nunca usado: a tela exclui depois de confirmar");
  await page.waitForTimeout(1500);

  // ── 4. Inclusão com e sem o login pela conta da empresa ────────────────────
  console.log("\nInclusão e o login pela conta da empresa");
  const abrirNovo = async () => {
    await page.getByRole("button", { name: "Novo usuário" }).click();
    await sheet.locator("#u-login").waitFor({ timeout: 30_000 });
    await page.waitForTimeout(1500);
  };
  await abrirNovo();
  diga(
    (await sheet.getByText(/Active Directory em planejamento/).count()) === 0,
    "o aviso 'Integração com Active Directory em planejamento' saiu",
  );
  diga(
    (await sheet.getByText(/enviada por e-mail ao usuário/).count()) > 0 &&
      (await sheet.getByRole("button", { name: "Criar e enviar credenciais" }).count()) > 0,
    "SSO desligado: continua o aviso da senha por e-mail e o botão de enviar credenciais",
  );
  await page.keyboard.press("Escape");
  await page.waitForTimeout(1000);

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
  await abrirNovo();
  diga(
    (await sheet.getByText(/enviada por e-mail ao usuário/).count()) === 0 &&
      (await sheet.locator('[data-aviso="entrada-pela-empresa"]').count()) === 1,
    "SSO ligado: sem o aviso de senha enviada; diz que a entrada é pela empresa",
  );
  const botaoCriar = sheet.getByRole("button", { name: "Criar usuário" });
  diga((await botaoCriar.count()) === 1, 'SSO ligado: o botão é "Criar usuário"');
  const viaSso = `${PREFIXO}sso@exemplo.com`;
  await sheet.locator("#u-name").fill("E2E Via SSO");
  await sheet.locator("#u-login").fill(viaSso);
  await sheet.locator("#u-email").fill(viaSso);
  await sheet.locator("#u-profile").click();
  await page.locator('[role="option"]').first().click();
  await botaoCriar.click();
  for (let i = 0; i < 20 && !(await idDe(viaSso)); i++) await page.waitForTimeout(500);
  const idSso = await idDe(viaSso);
  await sheet
    .getByText("Nenhuma senha foi enviada.")
    .waitFor({ timeout: 10_000 })
    .catch(() => {});
  diga(
    (await sheet.getByText("Nenhuma senha foi enviada.").count()) > 0,
    "SSO ligado: a tela confirma a inclusão sem senha enviada",
  );
  await page.waitForTimeout(2500);
  const hSso = idSso ? await historicoDe(idSso) : [];
  diga(
    !!idSso && hSso.length === 1 && hSso[0].acao === "inclusao",
    "SSO ligado: o usuário é criado e nenhuma senha é gerada depois (sem e-mail de boas-vindas)",
    JSON.stringify(hSso.map((linha) => [linha.acao, linha.campos.slice(0, 60)])),
  );
} finally {
  await browser.close();
  await execute(`delete from user_preferences where id = @p0`, [SSO_ID]).catch(() => {});
  if (ssoAntes)
    await execute(
      `insert into user_preferences (id, user_id, [key], value, updated_at) values (@p0, 'system', 'sso', @p1, @p2)`,
      [SSO_ID, ssoAntes, new Date()],
    ).catch(() => {});
  await execute(`delete from user_preferences where user_id like @p0`, [`${PREFIXO}%`]).catch(
    () => {},
  );
  await execute(`delete from conexos_import where id like @p0`, [`${PREFIXO}%`]).catch(() => {});
  await execute(`delete from visoes_sistema where id like @p0`, [`${PREFIXO}%`]).catch(() => {});
  await execute(`delete from managed_users where login like @p0`, [`${PREFIXO}%`]).catch(() => {});
  await getPool().then((pool) => pool.close());
}

console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);
