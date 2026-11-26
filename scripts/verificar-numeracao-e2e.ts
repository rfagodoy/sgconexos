/**
 * A aba Administração › Numeração (1.1.9), no navegador:
 *
 *   npx tsx --env-file=.env scripts/verificar-numeracao-e2e.ts [baseUrl]
 *
 *   - a aba abre e mostra os mesmos números do diagnóstico do servidor;
 *   - a tabela de faixas e as conferências aparecem;
 *   - "Reiniciar" NÃO aparece com conexos na base;
 *   - quando o contador está fora do lugar, Realinhar → confirmar o alinha.
 *
 * O padrão é a porta do `npm start`; em desenvolvimento passe
 * `http://localhost:5173`.
 *
 * ⚠️ O Realinhar mexe no contador da base — no fim ele é devolvido ao valor de
 * antes, e o registro da Auditoria criado pelo teste é apagado.
 */
import { chromium, type Page } from "playwright";
import { execute, getPool, query } from "../src/db/client";
import { diagnosticarNumeracao } from "../src/lib/conexos/numeracao";

const BASE = process.argv[2] ?? "http://localhost:3100";
const LOGIN = "e2e-numeracao";
const SENHA = "Numeracao!2026#e2e";

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};
const fmt = (numero: number) => numero.toLocaleString("pt-BR");

async function semear() {
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  const [perfil] = await query<{ id: string }>(
    `select top (1) id from access_profiles
      where permissions like '%administracao.configuracoes%'
      order by len(permissions) desc`,
  );
  if (!perfil) throw new Error("nenhum perfil com administracao.configuracoes");
  await limpar();
  await execute(
    `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, 0, @p6, @p6)`,
    [
      nanoid(),
      "E2E Numeração",
      "numeracao@local",
      LOGIN,
      await bcrypt.hash(SENHA, 12),
      perfil.id,
      new Date(),
    ],
  );
}

async function limpar() {
  await execute(`delete from managed_users where login = @p0`, [LOGIN]).catch(() => {});
  await execute(`delete from user_preferences where user_id = @p0`, [LOGIN]).catch(() => {});
}

async function entrar(page: Page) {
  // A primeira carga do Vite em dev compila por dezenas de segundos; clicar
  // antes da hidratação submete o <form> nativo. Tenta de novo.
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    await page.goto(`${BASE}/login`, { waitUntil: "load", timeout: 120_000 });
    await page.waitForTimeout(tentativa === 1 ? 8000 : 4000);
    await page.fill("#username", LOGIN, { timeout: 60_000 });
    await page.fill("#password", SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.waitForTimeout(10_000);
    if ((await page.context().cookies()).some((cookie) => cookie.name === "sg_sessao")) return;
  }
  throw new Error("login falhou");
}

async function main() {
  const antes = await diagnosticarNumeracao();
  await semear();
  const browser = await chromium.launch({ channel: "msedge" });
  const page = await (
    await browser.newContext({ viewport: { width: 1366, height: 900 } })
  ).newPage();
  page.on("pageerror", (erro) => console.log("  [erro na página]", erro.message));
  try {
    await entrar(page);
    await page.goto(`${BASE}/administracao`, { waitUntil: "load", timeout: 120_000 });
    await page.getByRole("tab", { name: /Numeração/ }).click();
    const painel = page.locator("[data-painel-numeracao]");
    await painel.locator("[data-estado-numeracao]").waitFor({ timeout: 60_000 });

    console.log("\nPainel de numeração");
    // FOTO=caminho.png: foto do painel como ele abriu, para conferir o visual.
    if (process.env.FOTO) await painel.screenshot({ path: process.env.FOTO });
    const texto = await painel.innerText();
    diga(
      texto.includes(fmt(antes.proximoDaImportacao)),
      `mostra o próximo ID da importação (${fmt(antes.proximoDaImportacao)})`,
    );
    diga(
      texto.includes(fmt(antes.conexos)),
      `mostra os conexos cadastrados (${fmt(antes.conexos)})`,
    );
    const faixas = await painel.locator("[data-faixas-numeracao] tbody tr").count();
    diga(
      faixas === Math.min(antes.faixas.length, 200),
      `tabela com as faixas ausentes (${faixas})`,
      `esperado ${antes.faixas.length}`,
    );
    diga(
      (await painel.locator("[data-conferencias-numeracao] li").count()) ===
        antes.conferencias.length,
      "lista as conferências",
    );
    diga(
      (await painel.locator("[data-secao-reiniciar]").count()) === (antes.conexos === 0 ? 1 : 0),
      antes.conexos === 0
        ? "Reiniciar aparece com a base vazia"
        : "Reiniciar NÃO aparece com conexos",
    );
    const estado = await painel
      .locator("[data-estado-numeracao]")
      .getAttribute("data-estado-numeracao");
    diga(
      antes.contador === "alinhado" ? estado === "ok" : estado !== "ok",
      `faixa do topo condiz com o contador (${antes.contador} → ${estado})`,
    );

    const botao = painel.locator("[data-botao-realinhar]");
    diga(
      (await botao.isEnabled()) === antes.podeRealinhar,
      "Realinhar habilitado só quando precisa",
    );

    if (antes.podeRealinhar) {
      console.log("\nRealinhar contador");
      await botao.click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Realinhar" }).click();
      await page.getByText("Contador realinhado").first().waitFor({ timeout: 30_000 });
      await page.waitForTimeout(1500);
      const depois = await diagnosticarNumeracao();
      diga(
        depois.contador === "alinhado" && depois.proximoDoContador === antes.proximoDaImportacao,
        `o contador foi para ${fmt(antes.proximoDaImportacao)}`,
        JSON.stringify({ c: depois.contador, p: depois.proximoDoContador }),
      );
      diga(
        (await painel.locator("[data-estado-numeracao]").getAttribute("data-estado-numeracao")) ===
          "ok",
        "o painel recarregou com a numeração em ordem",
      );
      diga(await botao.isDisabled(), "Realinhar ficou desabilitado");
      const [aud] = await query<{ n: number }>(
        `select count(*) as n from conexos_audit where usuario = @p0 and tipo = 'NUMERACAO'`,
        [LOGIN],
      );
      diga(Number(aud.n) === 1, "ficou registrado na Auditoria");
    }
  } catch (erro) {
    const foto = process.env.FOTO_FALHA;
    if (foto) await page.screenshot({ path: foto, fullPage: true }).catch(() => {});
    throw erro;
  } finally {
    // Devolve o contador ao que era (o teste não decide por quem usa a base).
    if (antes.proximoDoContador !== null)
      await execute(`alter sequence conexos_id_seq restart with ${antes.proximoDoContador}`).catch(
        (erro) => console.log("  ! contador não devolvido", erro),
      );
    await execute(`delete from conexos_audit where usuario = @p0 and tipo = 'NUMERACAO'`, [
      LOGIN,
    ]).catch(() => {});
    await browser.close();
    await limpar();
    await (await getPool()).close();
  }
  console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
  process.exit(falhas ? 1 : 0);
}

main().catch((erro) => {
  console.error(erro);
  process.exit(1);
});
