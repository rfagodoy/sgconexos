/**
 * Tira uma FOTO do gerenciador de colunas, para conferir o visual sem depender
 * de alguém abrir a tela.
 *
 *   npx tsx --env-file=.env scripts/foto-gerenciador.ts [baseUrl] [saida.png]
 *
 * Monta o próprio usuário (perfil mais completo da base) e o desmonta no fim,
 * como os `verificar-*-e2e`. Descartável: serve à conferência de um redesenho,
 * não é rede de segurança de nada.
 */
import { chromium } from "playwright";
import { query, execute, getPool } from "../src/db/client";

const BASE = process.argv[2] ?? "http://localhost:3100";
const SAIDA = process.argv[3] ?? "gerenciador.png";
const LOGIN = "foto-colunas";
const SENHA = "Foto!2026#colunas";
const VISAO = "Foto e2e (descartar)";

const bcrypt = await import("bcryptjs");
const { nanoid } = await import("nanoid");
const [perfil] = await query<{ id: string }>(
  `select top (1) id from access_profiles order by len(permissions) desc`,
);
if (!perfil) throw new Error("nenhum access_profile na base");
await execute(`delete from managed_users where login = @p0`, [LOGIN]);
await execute(
  `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
   values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, 0, @p6, @p6)`,
  [
    nanoid(),
    "Foto Colunas",
    "foto@local",
    LOGIN,
    await bcrypt.hash(SENHA, 12),
    perfil.id,
    new Date(),
  ],
);

const navegador = await chromium.launch({ channel: "msedge" });
try {
  // A tela do cliente é um notebook 1366×768 com zoom de 125% — o que sobra
  // são ~1093×614 px de CSS. Foi ali que o gerenciador vazou para fora do
  // diálogo, e numa tela 1440×940 isso nunca aparece. Para reproduzir:
  //   FOTO_LARGURA=1093 FOTO_ALTURA=614 FOTO_ESCALA=1.25
  const ctx = await navegador.newContext({
    viewport: {
      width: Number(process.env.FOTO_LARGURA ?? 1440),
      height: Number(process.env.FOTO_ALTURA ?? 940),
    },
    deviceScaleFactor: Number(process.env.FOTO_ESCALA ?? 1),
  });
  const page = await ctx.newPage();
  page.on("dialog", (caixaDeDialogo) => void caixaDeDialogo.accept());

  await page.goto(`${BASE}/login`, { waitUntil: "load", timeout: 120_000 });
  await page.locator("#username").waitFor({ state: "visible", timeout: 60_000 });
  await page.waitForTimeout(3000); // hidratação — ver a dívida dos verificar-*-e2e
  await page.fill("#username", LOGIN);
  await page.fill("#password", SENHA);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  for (let i = 0; i < 25; i++) {
    if ((await ctx.cookies()).some((cookie) => cookie.name === "sg_sessao")) break;
    await page.waitForTimeout(1000);
  }

  await page.goto(`${BASE}/conexos`, { waitUntil: "load", timeout: 180_000 });
  await page.getByRole("button", { name: /Gerenciar colunas/ }).waitFor({ timeout: 180_000 });
  await page.waitForTimeout(3000);
  await page.getByRole("button", { name: /Gerenciar colunas/ }).click();
  await page.getByRole("dialog").waitFor({ timeout: 60_000 });
  await page.waitForTimeout(1500);

  // Um usuário novo abre sem visão, e aí a grade só tem o ID — retrato honesto,
  // mas inútil para conferir o visual da lista cheia. Traz algumas colunas e
  // salva a visão (a primeira pede uma), para fotografar a tela em uso.
  const dialogo = page.getByRole("dialog").filter({ hasText: "Manutenção de colunas" });
  const disponiveis = dialogo.locator('[data-painel="disponiveis"]');
  const trazerPrimeira = async () =>
    disponiveis
      .locator("[data-col-key]")
      .first()
      .getByRole("button", { name: /^Trazer/ })
      .click();

  await trazerPrimeira();
  const novaVisao = page.getByRole("dialog").filter({ hasText: "Salvar como nova visão" });
  await novaVisao.waitFor({ timeout: 20_000 }).catch(() => {});
  if (await novaVisao.isVisible()) {
    await novaVisao.locator("input").fill(VISAO);
    await novaVisao.getByRole("button", { name: "Salvar" }).click();
    await page.waitForTimeout(2000);
    await page.getByRole("button", { name: /Gerenciar colunas/ }).click();
    await dialogo.waitFor({ timeout: 30_000 });
  }
  // FOTO_TRAZER: quantas colunas trazer. O cliente abriu com ~75 na grade, e
  // os rótulos longos (os de contrato) só entram na lista da direita assim.
  for (let i = 0; i < Number(process.env.FOTO_TRAZER ?? 7); i++) {
    await trazerPrimeira();
    await page.waitForTimeout(350);
  }
  await page.waitForTimeout(900);
  await page.screenshot({ path: SAIDA });
  console.log(`foto: ${SAIDA}`);

  // Com o mouse sobre uma linha de cada lado: as ações das linhas só acendem
  // no hover, e é isso que a foto em repouso não mostra.
  await dialogo.locator('[data-painel="grade"] [data-col-key]').nth(2).hover();
  await page.waitForTimeout(400);
  await page.screenshot({ path: SAIDA.replace(/\.png$/, "-hover.png") });
  console.log(`foto: ${SAIDA.replace(/\.png$/, "-hover.png")}`);

  // Com a ajuda aberta, para conferir o texto que saiu do topo.
  await page.getByRole("button", { name: /Como funciona/ }).click();
  await page.waitForTimeout(700);
  await page.screenshot({ path: SAIDA.replace(/\.png$/, "-ajuda.png") });
  console.log(`foto: ${SAIDA.replace(/\.png$/, "-ajuda.png")}`);
} finally {
  await navegador.close();
  await execute(`delete from visoes_sistema where nome = @p0`, [VISAO]);
  await execute(`delete from managed_users where login = @p0`, [LOGIN]);
  await (await getPool()).close();
}
process.exit(0);
