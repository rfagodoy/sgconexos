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
  for (const login of [LOGIN, ALVO])
    await execute(`delete from managed_users where login = @p0`, [login]);
  await execute(
    `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, 0, @p6, @p6)`,
    [nanoid(), "E2E Admin", "admin@local", LOGIN, hash, perfil.id, new Date()],
  );
  return perfil.id;
}

const browser = await chromium.launch({ channel: "msedge" });
let perfilId = "";
try {
  perfilId = await semear();
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  // Até 3 tentativas: clicar "Entrar" antes de a página hidratar dispara o
  // envio nativo do formulário e não entra (ver verificar-concorrencia-e2e).
  // O sintoma era o teste inteiro cair em "Sessão expirada ou inexistente".
  const temSessao = async () => (await ctx.cookies()).some((cookie) => cookie.name === "sg_sessao");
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

  const MOD_USUARIOS = "/src/lib/admin/user-actions.ts";
  const MOD_PERFIS = "/src/lib/admin/profile-actions.ts";
  const MOD_VISOES = "/src/lib/admin/visoes-actions.ts";
  const MOD_CONFIG = "/src/lib/admin/system-config-actions.ts";
  const MOD_SSO = "/src/lib/admin/sso-actions.ts";

  // ── Usuários ───────────────────────────────────────────────────────────────
  const criado = await chamar<{ id: string }>(MOD_USUARIOS, "createUserAction", {
    name: "E2E Alvo",
    email: "alvo@exemplo.com",
    login: ALVO,
    password: "Senha!Inicial#1",
    profileId: perfilId,
    active: true,
    adSync: false,
  });
  diga(!!criado?.id, "criar usuário", JSON.stringify(criado)?.slice(0, 120));

  const lista = await chamar<{ login: string }[]>(MOD_USUARIOS, "listUsers");
  diga(Array.isArray(lista) && lista.some((usuario) => usuario.login === ALVO), "listar usuários");

  // FIX 1 desta sessão: senha definida pelo admin SEMPRE obriga a troca.
  await execute(`update managed_users set must_change_password = 0 where login = @p0`, [ALVO]);
  await chamar<unknown>(MOD_USUARIOS, "updateUserAction", {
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
  await chamar<unknown>(MOD_USUARIOS, "unlockUserAction", { id: criado.id });
  const depois = await bloqueioEmMinutos(ALVO);
  diga(depois === null, "desbloqueio manual libera na hora, sem esperar o tempo", String(depois));

  // ── Inativar e reativar com motivo; sem exclusão (1.2.2) ───────────────────
  const dadosAlvo = (active: boolean, motivoStatus?: string) => ({
    id: criado.id,
    name: "E2E Alvo",
    email: "alvo@exemplo.com",
    login: ALVO,
    profileId: perfilId,
    active,
    adSync: false,
    ...(motivoStatus !== undefined ? { motivoStatus } : {}),
  });
  const recusa = (promessa: Promise<unknown>) =>
    promessa.then(
      () => "",
      (erro: unknown) => (erro instanceof Error ? erro.message : String(erro)),
    );
  const ativoNoBanco = async () =>
    (
      await query<{ a: boolean }>(`select active as a from managed_users where id = @p0`, [
        criado.id,
      ])
    )[0]?.a;
  const historicoNoBanco = () =>
    query<{ acao: string; motivo: string; quem: string }>(
      `select acao, motivo, feito_por_nome as quem from usuarios_historico_status
        where usuario_id = @p0 order by id`,
      [criado.id],
    );

  const semMotivo = await recusa(chamar(MOD_USUARIOS, "updateUserAction", dadosAlvo(false)));
  diga(
    /motivo da inativa/i.test(semMotivo) && (await ativoNoBanco()) === true,
    "inativar sem motivo é recusado e o usuário continua ativo",
    semMotivo,
  );
  const emBranco = await recusa(chamar(MOD_USUARIOS, "updateUserAction", dadosAlvo(false, "   ")));
  diga(/motivo/i.test(emBranco), "motivo só com espaços também é recusado", emBranco);

  await chamar(MOD_USUARIOS, "updateUserAction", dadosAlvo(false, "Desligamento (teste e2e)"));
  diga((await ativoNoBanco()) === false, "inativar com motivo grava o status");

  const semMotivoVolta = await recusa(chamar(MOD_USUARIOS, "updateUserAction", dadosAlvo(true)));
  diga(
    /motivo da reativa/i.test(semMotivoVolta) && (await ativoNoBanco()) === false,
    "reativar sem motivo é recusado e o usuário continua inativo",
    semMotivoVolta,
  );
  await chamar(MOD_USUARIOS, "updateUserAction", dadosAlvo(true, "Retorno (teste e2e)"));
  await chamar(
    MOD_USUARIOS,
    "updateUserAction",
    dadosAlvo(false, "Segunda inativação (teste e2e)"),
  );
  await chamar(MOD_USUARIOS, "updateUserAction", dadosAlvo(true, "Segunda reativação (teste e2e)"));
  // Salvar sem trocar o status não pede motivo nem entra no histórico.
  await chamar(MOD_USUARIOS, "updateUserAction", dadosAlvo(true));
  const hist = await historicoNoBanco();
  diga(
    hist.map((registro) => registro.acao).join(",") ===
      "inativacao,reativacao,inativacao,reativacao",
    "histórico guarda cada inativação e reativação, inclusive repetidas",
    JSON.stringify(hist),
  );
  diga(
    hist[0]?.motivo === "Desligamento (teste e2e)" && hist[0]?.quem === "E2E Admin",
    "o histórico guarda o motivo e quem fez",
    JSON.stringify(hist[0]),
  );
  const pelaAcao = await chamar<{ acao: string }[]>(MOD_USUARIOS, "listarHistoricoStatusUsuario", {
    id: criado.id,
  });
  diga(
    pelaAcao?.length === 4 && pelaAcao[0].acao === "reativacao",
    "a tela lê o histórico do mais recente para o mais antigo",
    JSON.stringify(pelaAcao)?.slice(0, 160),
  );

  const nasceInativo = await recusa(
    chamar(MOD_USUARIOS, "createUserAction", {
      name: "E2E Inativo",
      email: "inativo@exemplo.com",
      login: `${ALVO}-inativo`,
      password: "Senha!Inicial#1",
      profileId: perfilId,
      active: false,
      adSync: false,
    }),
  );
  diga(/motivo da inativa/i.test(nasceInativo), "criar já inativo pede o motivo", nasceInativo);

  // 1.4.37: a exclusão voltou como `excluirUsuarioAction`, só para quem nunca
  // foi usado (ver verificar-usuarios-e2e.ts). A ação antiga, que excluía sem
  // condição, continua sem existir.
  const excluir = await recusa(chamar(MOD_USUARIOS, "deleteUserAction", { id: criado.id }));
  const [{ n }] = await query<{ n: number }>(
    `select count(*) as n from managed_users where login = @p0`,
    [ALVO],
  );
  diga(
    n === 1 && excluir !== "",
    "a ação antiga de excluir sem condição (deleteUserAction) não existe",
    excluir || String(n),
  );

  // Pela TELA: sem botão de excluir NA LISTA (a exclusão de quem nunca foi
  // usado fica dentro do cadastro, 1.4.37); o switch pede o motivo e mostra o
  // histórico.
  await page.reload({ waitUntil: "load" });
  await page.waitForTimeout(5000);
  await page.getByRole("tab", { name: "Usuários" }).click();
  const linha = page.locator("tr", { hasText: ALVO }).first();
  await linha.waitFor({ timeout: 60_000 });
  diga(
    (await page.locator("button .lucide-trash2, button .lucide-trash-2").count()) === 0,
    "a lista de usuários não tem botão de excluir",
  );
  await linha.locator("button").first().click();
  const sheet = page.locator("[role=dialog]");
  await sheet.locator("[data-historico-status] li").first().waitFor({ timeout: 30_000 });
  diga(
    (await sheet.locator("[data-historico-status] li").count()) === 4,
    "o formulário mostra o histórico (4 trocas)",
  );
  diga(
    (await sheet.locator('[data-campo="motivo-status"]').count()) === 0,
    "sem trocar o status, o campo Motivo não aparece",
  );
  await sheet.locator('[data-campo="ativo"]').click();
  const motivo = sheet.locator('[data-campo="motivo-status"]');
  diga(await motivo.isVisible(), 'desligar "Usuário ativo" mostra o campo Motivo');
  diga(
    (await sheet.getByText("Motivo da inativação").count()) > 0,
    'o campo se chama "Motivo da inativação"',
  );
  await sheet.getByRole("button", { name: "Salvar alterações" }).click();
  await page.waitForTimeout(800);
  diga(
    (await sheet.getByText("Informe o motivo da inativação.").count()) > 0 &&
      (await ativoNoBanco()) === true,
    "salvar sem motivo mostra o aviso e não inativa",
  );
  await motivo.fill("Inativado pela tela (teste e2e)");
  await sheet.getByRole("button", { name: "Salvar alterações" }).click();
  for (let i = 0; i < 20 && (await ativoNoBanco()) !== false; i++) await page.waitForTimeout(500);
  const ultimo = (await historicoNoBanco()).at(-1);
  diga(
    (await ativoNoBanco()) === false &&
      ultimo?.acao === "inativacao" &&
      ultimo?.motivo === "Inativado pela tela (teste e2e)",
    "com o motivo, a tela inativa e o histórico registra",
    JSON.stringify(ultimo),
  );
  await page.waitForTimeout(1500);
  await linha.locator("button").first().click();
  await sheet.locator("[data-historico-status] li").first().waitFor({ timeout: 30_000 });
  await sheet.locator('[data-campo="ativo"]').click();
  diga(
    (await sheet.getByText("Motivo da reativação").count()) > 0,
    'religar mostra "Motivo da reativação"',
  );
  await sheet.locator('[data-campo="motivo-status"]').fill("Reativado pela tela (teste e2e)");
  await sheet.getByRole("button", { name: "Salvar alterações" }).click();
  for (let i = 0; i < 20 && (await ativoNoBanco()) !== true; i++) await page.waitForTimeout(500);
  diga(
    (await ativoNoBanco()) === true && (await historicoNoBanco()).length === 6,
    "a tela reativa com o motivo, e o histórico chega a 6 trocas",
  );

  // ── Perfis ─────────────────────────────────────────────────────────────────
  const perf = await chamar<{ id: string }>(MOD_PERFIS, "createProfileAction", {
    name: "E2E Perfil",
    description: "temporário",
    permissions: ["conexos.visualizar"],
  });
  diga(!!perf?.id, "criar perfil", JSON.stringify(perf)?.slice(0, 120));
  await chamar<unknown>(MOD_PERFIS, "updateProfileAction", {
    id: perf.id,
    name: "E2E Perfil 2",
    description: "t",
    permissions: ["conexos.visualizar", "conexos.editar"],
  });
  const perfis = await chamar<{ id: string; name: string; permissions: string[] }[]>(
    MOD_PERFIS,
    "listProfiles",
  );
  const achado = perfis?.find((perfil) => perfil.id === perf.id);
  diga(
    achado?.name === "E2E Perfil 2" && achado?.permissions?.length === 2,
    "editar perfil",
    JSON.stringify(achado)?.slice(0, 120),
  );
  await chamar<unknown>(MOD_PERFIS, "deleteProfileAction", { id: perf.id });
  const perfis2 = await chamar<{ id: string; name: string; permissions: string[] }[]>(
    MOD_PERFIS,
    "listProfiles",
  );
  diga(!perfis2?.some((perfil) => perfil.id === perf.id), "excluir perfil");

  // Visões são todas compartilhadas (1.0.8), e nenhuma é obrigatória: sem
  // visão, a grade abre só com o ID. O que se cobra é a listagem responder e
  // cada visão dizer de quem é — é o autor que pode alterá-la.
  const visoes = await chamar<{ nome: string; criadoPor?: string | null }[]>(
    MOD_VISOES,
    "listVisoesSistema",
    { gridId: "conexos" },
  );
  diga(Array.isArray(visoes), "a lista de visões responde", JSON.stringify(visoes)?.slice(0, 160));
  diga(
    Array.isArray(visoes) && visoes.every((visao) => "criadoPor" in visao),
    "cada visão informa o autor",
    JSON.stringify(visoes?.map((visao) => visao.nome)),
  );

  // ── SMTP / SSO: a configuração abre e responde ─────────────────────────────
  const smtp = await chamar<{ erro?: string }>(MOD_CONFIG, "getSmtpConfig").catch((erro) => ({
    erro: String(erro),
  }));
  diga(!smtp?.erro, "configuração de e-mail (SMTP) responde", smtp?.erro);
  const sso = await chamar<Record<string, unknown> & { erro?: string }>(
    MOD_SSO,
    "getSsoConfig",
  ).catch((erro) => ({ erro: String(erro) }));
  diga(!sso?.erro, "configuração de SSO responde", sso?.erro);
  diga(
    sso && !("clientSecret" in sso),
    "SSO nunca devolve o segredo ao navegador",
    JSON.stringify(Object.keys(sso ?? {})),
  );
} finally {
  await browser.close();
  for (const login of [LOGIN, ALVO, `${ALVO}-inativo`])
    await execute(`delete from managed_users where login = @p0`, [login]).catch(() => {});
  await execute(`delete from access_profiles where name like 'E2E Perfil%'`).catch(() => {});
  await getPool().then((pool) => pool.close());
}

console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);
