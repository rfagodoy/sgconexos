/**
 * Número de capítulos FRACIONADO pela tela (migração 024, 1.1.10).
 *
 *   npx tsx --env-file=.env scripts/verificar-capitulos-e2e.ts http://localhost:5173
 *
 * Cria uma obra em Produtos › Nova com "Número de capítulos" = 2,2863 e cobra:
 * o banco guardou as casas (era INT e arredondava para 2) e o detalhe da obra
 * mostra "2,2863". Apaga a obra e o usuário no fim.
 *
 * Por que obra NOVA, e não editar uma existente: as obras que vieram de
 * importação costumam ter elenco/reexibição sem os campos que o formulário
 * exige, e o "Salvar" recusa por isso — o teste ficaria vermelho por um motivo
 * que não é o dele.
 */
import { chromium } from "playwright";
import { query, execute, getPool } from "../src/db/client";

const BASE = process.argv[2] ?? "http://localhost:3100";
const LOGIN = "e2e-capitulos";
const SENHA = "Capitulos!2026#e2e";
const TITULO = `ZZ Obra Capitulos ${Date.now().toString(36)}`;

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
  if (!perfil) throw new Error("nenhum access_profile na base");
  await execute(`delete from managed_users where login = @p0`, [LOGIN]);
  await execute(
    `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, 0, @p6, @p6)`,
    [nanoid(), "E2E Capitulos", "capitulos@local", LOGIN, hash, perfil.id, new Date()],
  );
}

const browser = await chromium.launch({ channel: "msedge" });
try {
  await semear();
  const ctx = await browser.newContext({ locale: "pt-BR" });
  const page = await ctx.newPage();
  const erros: string[] = [];
  page.on("pageerror", (erro) => erros.push(String(erro.message)));

  // Login com nova tentativa: o clique pode chegar antes da hidratação (ver
  // `verificar-telas-e2e.ts`).
  const temSessao = async () => (await ctx.cookies()).some((cookie) => cookie.name === "sg_sessao");
  for (let tentativa = 1; tentativa <= 3 && !(await temSessao()); tentativa++) {
    await page.goto(`${BASE}/login`, { waitUntil: "networkidle", timeout: 120_000 });
    await page.waitForTimeout(2000);
    await page.fill("#username", LOGIN, { timeout: 60_000 });
    await page.fill("#password", SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    for (let i = 0; i < 20 && !(await temSessao()); i++) await page.waitForTimeout(1000);
  }
  diga(await temSessao(), "login");

  await page.goto(`${BASE}/produtos/novo`, { waitUntil: "load", timeout: 90_000 });
  await page.waitForTimeout(2500);
  const campo = (rotulo: string) =>
    page.locator("label", { hasText: rotulo }).first().locator("xpath=..").locator("input");

  await page.getByRole("combobox").first().click();
  await page.getByRole("option").first().click();
  await campo("Título da obra").fill(TITULO);
  await campo("Número de capítulos").fill("2.2863");
  await campo("Início da gravação").fill("2024-01-10");
  await campo("Final da gravação").fill("2024-03-10");
  await campo("Início da exibição").fill("2024-04-01");
  await campo("Término da exibição").fill("2024-06-30");
  await page.getByRole("button", { name: "Salvar", exact: true }).click();

  try {
    await page.waitForURL(/\/produtos\/(?!novo)[^/]+$/, { timeout: 30_000 });
  } catch {
    if (process.env.FOTO) await page.screenshot({ path: process.env.FOTO, fullPage: true });
  }
  await page.waitForTimeout(2000);

  const [obra] = await query<{ id: string; cap: string }>(
    `select id, convert(varchar(50), numero_capitulos) as cap from produtos where titulo = @p0`,
    [TITULO],
  );
  diga(!!obra, "obra criada pela tela", "não gravou — FOTO=caminho.png salva a tela");
  if (obra) {
    diga(obra.cap === "2.2863000000", "banco guardou 2,2863 (sem arredondar)", obra.cap);
    const corpo = await page.locator("body").innerText();
    diga(/Número de capítulos\s*2,2863\b/i.test(corpo), "detalhe da obra mostra 2,2863");
  }
  diga(erros.length === 0, "sem erro de JavaScript na tela", erros.slice(0, 2).join(" | "));
} finally {
  await browser.close();
  await execute(`delete from produtos where titulo = @p0`, [TITULO]);
  await execute(`delete from managed_users where login = @p0`, [LOGIN]);
  await getPool().then((pool) => pool.close());
}

console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);
