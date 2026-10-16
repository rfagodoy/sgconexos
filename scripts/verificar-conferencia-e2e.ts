/**
 * A Conferência com o SharePoint no navegador (1.1.15):
 *
 *   npx tsx --env-file=.env scripts/verificar-conferencia-e2e.ts [baseUrl]
 *
 *   - a aba Conferências aparece com a permissão e some sem ela (e a rota
 *     recusa);
 *   - a primeira conferência usa uma planilha com o cabeçalho "D.C. PAGOS"
 *     renomeado: o sistema pergunta qual coluna é, a pessoa aponta, e segue;
 *   - o resultado: a resposta no topo, os cartões dos motivos plantados, o
 *     exemplo real, "Baixar os N conexos" e "Baixar já corrigida";
 *   - a segunda conferência (planilha normal) lembra a escolha de coluna e
 *     compara com a anterior.
 *
 * O padrão é a porta do `npm start`; em desenvolvimento passe
 * `http://localhost:5173`. Capturas em `%TEMP%\conferencia-1-1-15-*.png`.
 * Cria e apaga os próprios usuários, perfil e conferências; nada nos conexos
 * é alterado.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { chromium, type Page } from "playwright";
import { execute, getPool, query, queryOne } from "../src/db/client";
import { montarPlanilhaSharepoint } from "./lib-sharepoint-teste";

const BASE = process.argv[2] ?? "http://localhost:3100";
const LOGIN = "e2e-conferencia";
const LOGIN_SEM = "e2e-conferencia-sem";
const SENHA = "Conferencia!2026#e2e";
const PERFIL_SEM = "e2e-perfil-sem-conferencia";

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

async function limpar() {
  await execute(`delete from conferencias where usuario in (@p0, @p1)`, [LOGIN, LOGIN_SEM]).catch(
    () => {},
  );
  await execute(`delete from conferencias_colunas where escolhido_por = @p0`, [LOGIN]).catch(
    () => {},
  );
  await execute(`delete from managed_users where login in (@p0, @p1)`, [LOGIN, LOGIN_SEM]).catch(
    () => {},
  );
  await execute(`delete from user_preferences where user_id in (@p0, @p1)`, [
    LOGIN,
    LOGIN_SEM,
  ]).catch(() => {});
  await execute(`delete from access_profiles where id = @p0`, [PERFIL_SEM]).catch(() => {});
}

async function entrar(page: Page, login: string) {
  await page.goto(`${BASE}/login`, { waitUntil: "load", timeout: 120_000 });
  await page.waitForTimeout(2000);
  await page.fill("#username", login, { timeout: 60_000 });
  await page.fill("#password", SENHA);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  for (
    let i = 0;
    i < 60 && !(await page.context().cookies()).find((c) => c.name === "sg_sessao");
    i++
  )
    await page.waitForTimeout(2000);
  if (!(await page.context().cookies()).find((c) => c.name === "sg_sessao"))
    throw new Error(`login de ${login} falhou`);
  await page.goto(`${BASE}/conexos`, { waitUntil: "load", timeout: 120_000 });
  await page.getByRole("tab", { name: "Auditoria" }).waitFor({ timeout: 90_000 });
  await page.waitForTimeout(2000);
}

async function main() {
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  await limpar();
  const admin = await queryOne<{ permissions: string }>(
    `select permissions from access_profiles where id = 'system-admin'`,
  );
  if (!admin || !JSON.parse(admin.permissions).includes("conexos.conferir_sharepoint")) {
    console.error(
      "O perfil Administrador não tem a permissão nova: rode `npm run db:migrate` (migração 031).",
    );
    process.exit(2);
  }
  const semPerms = (JSON.parse(admin.permissions) as string[]).filter(
    (p) => p !== "conexos.conferir_sharepoint",
  );
  await execute(
    `insert into access_profiles (id, name, description, permissions, is_system, created_at, updated_at)
     values (@p0, 'E2E sem conferência', '', @p1, 0, sysdatetimeoffset(), sysdatetimeoffset())`,
    [PERFIL_SEM, JSON.stringify(semPerms)],
  );
  const hash = await bcrypt.hash(SENHA, 12);
  for (const [login, perfil, nome] of [
    [LOGIN, "system-admin", "E2E Conferência"],
    [LOGIN_SEM, PERFIL_SEM, "E2E Sem Conferência"],
  ])
    await execute(
      `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
       values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, 0, @p6, @p6)`,
      [nanoid(), nome, `${login}@local`, login, hash, perfil, new Date()],
    );

  const pasta = await mkdtemp(join(tmpdir(), "sgconexos-conf-e2e-"));
  const renomeada = join(pasta, "sharepoint-renomeado.xlsx");
  const normal = join(pasta, "sharepoint.xlsx");
  await montarPlanilhaSharepoint(renomeada, { renomear: { "D.C. Original": "Valor DC original" } });
  const plantado = await montarPlanilhaSharepoint(normal);

  const browser = await chromium.launch();
  try {
    // ── Sem a permissão ─────────────────────────────────────────────────────
    console.log("\nPermissão");
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await ctx.newPage();
      await entrar(page, LOGIN_SEM);
      diga(
        (await page.getByRole("tab", { name: "Conferências" }).count()) === 0,
        "sem a permissão, a aba não aparece",
      );
      const st = await page.evaluate(
        async () => (await fetch("/api/conferencia/planilha?id=x")).status,
      );
      diga(st === 403, "e a rota recusa", String(st));
      await ctx.close();
    }

    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      acceptDownloads: true,
    });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => console.log("  [erro na página]", e.message));
    const foto = (n: string) =>
      page.screenshot({ path: join(tmpdir(), `conferencia-1-1-15-${n}.png`), fullPage: true });
    await entrar(page, LOGIN);
    diga(
      await page.getByRole("tab", { name: "Conferências" }).isVisible(),
      "com a permissão, a aba aparece",
    );
    await page.getByRole("tab", { name: "Conferências" }).click();
    await page.getByText("Conferir com o SharePoint").first().waitFor({ timeout: 30_000 });
    await foto("1-comecar");

    // ── 1ª conferência: coluna renomeada ────────────────────────────────────
    console.log("\nColuna que o sistema não reconhece");
    await page.locator('input[type="file"][accept=".xlsx"]').last().setInputFiles(renomeada);
    await page.getByRole("button", { name: "Conferir", exact: true }).click();
    await page
      .getByText(/Não encontramos a coluna “D\.C\. Original”/)
      .waitFor({ timeout: 120_000 });
    diga(true, "pergunta qual coluna é o D.C. Original");
    await foto("2-coluna");
    const select = page.locator("select").first();
    const opcao = await select
      .locator("option", { hasText: "Valor DC original" })
      .first()
      .getAttribute("value");
    await select.selectOption(opcao ?? "Valor DC original");
    await page.getByRole("button", { name: "Continuar" }).click();

    const resposta = page.getByText(/Os números não batem em \d+ de 19 colunas/);
    await resposta.waitFor({ timeout: 180_000 }).catch(async (e) => {
      await foto("falha-resultado");
      console.log(
        "  estado:",
        JSON.stringify(
          await query(`select status, mensagem, andamento from conferencias where usuario = @p0`, [
            LOGIN,
          ]),
        ),
      );
      throw e;
    });
    diga(true, "o resultado abre com a resposta no topo");
    const texto = await page.locator(".relatorio-conferencia").innerText();
    diga(/A Variação está diferente do SharePoint/.test(texto), "cartão da Variação");
    diga(/A Total\/Média está diferente do SharePoint/.test(texto), "cartão do Total/Média");
    diga(/Pagamento não compensado/.test(texto), "cartão do Pagamento não compensado");
    diga(
      /está no SharePoint e não no sistema/.test(texto) &&
        /está no sistema e não no SharePoint/.test(texto),
      "os conexos de um lado só",
    );
    diga(/Exemplo · Conexo \d+/i.test(texto), "com um conexo de exemplo");
    diga(/Como corrigir/.test(texto), "e o como corrigir");
    diga(/explicam toda a diferença/.test(texto), "os motivos explicam toda a diferença");
    const escolha = await queryOne<{ cabecalho: string }>(
      `select cabecalho from conferencias_colunas where campo = 'dcOriginal'`,
    );
    diga(
      escolha?.cabecalho === "Valor DC original",
      "a escolha de coluna foi guardada",
      String(escolha?.cabecalho),
    );
    await foto("3-resultado");

    console.log("\nPDF");
    // O que "Gerar PDF" imprime: a classe que o botão põe, na mídia de impressão.
    // O mesmo que o botão faz antes de `window.print()`.
    await page.evaluate(() => {
      const c = document.createElement("div");
      c.id = "impressao-conferencia";
      c.appendChild(document.querySelector(".relatorio-conferencia")!.cloneNode(true));
      document.body.appendChild(c);
      document.body.classList.add("imprimindo-conferencia");
    });
    await page.emulateMedia({ media: "print" });
    await foto("5-impressao");
    const pdf = join(tmpdir(), "conferencia-1-1-15-relatorio.pdf");
    await page.pdf({ path: pdf, format: "A4", printBackground: true });
    await page.emulateMedia({ media: "screen" });
    await page.evaluate(() => {
      document.body.classList.remove("imprimindo-conferencia");
      document.getElementById("impressao-conferencia")?.remove();
    });
    const tamanho = (await import("node:fs")).statSync(pdf).size;
    diga(tamanho > 10_000, "o relatório sai em PDF", `${tamanho} bytes em ${pdf}`);

    console.log("\nDownloads");
    const cartaoVar = page.locator("article", {
      hasText: "A Variação está diferente do SharePoint",
    });
    const [d1] = await Promise.all([
      page.waitForEvent("download", { timeout: 60_000 }),
      cartaoVar.getByRole("button", { name: /Baixar os 5 conexos/ }).click(),
    ]);
    diga(
      /ajustes - A Variação/.test(d1.suggestedFilename()),
      "Baixar os 5 conexos",
      d1.suggestedFilename(),
    );
    const [d2] = await Promise.all([
      page.waitForEvent("download", { timeout: 60_000 }),
      cartaoVar.getByRole("button", { name: "Baixar já corrigida com o SharePoint" }).click(),
    ]);
    diga(
      /corrigida com o SharePoint/.test(d2.suggestedFilename()),
      "Baixar já corrigida",
      d2.suggestedFilename(),
    );
    const [d3] = await Promise.all([
      page.waitForEvent("download", { timeout: 60_000 }),
      page.getByRole("button", { name: "Baixar todas as diferenças" }).click(),
    ]);
    diga(
      /^ajustes - /.test(d3.suggestedFilename()),
      "Baixar todas as diferenças",
      d3.suggestedFilename(),
    );
    diga(
      (await page
        .locator("article", { hasText: "Pagamento não compensado" })
        .getByRole("button", { name: "Baixar já corrigida com o SharePoint" })
        .count()) === 0,
      "regra do SharePoint não oferece planilha corrigida",
    );

    // ── 2ª conferência: lembra a coluna e compara com a anterior ────────────
    console.log("\nSegunda conferência");
    await page.getByRole("button", { name: "Nova conferência" }).click();
    await page.locator('input[type="file"][accept=".xlsx"]').last().setInputFiles(normal);
    await page.getByRole("button", { name: "Conferir", exact: true }).click();
    await page.getByText(/Na conferência de .* eram/).waitFor({ timeout: 180_000 });
    diga(true, "compara com a conferência anterior");
    diga(
      (await page.getByText(/Não encontramos a coluna/).count()) === 0,
      "não pergunta a coluna de novo",
    );
    // O histórico é um seletor na barra desde a 1.2.1 (antes, uma coluna).
    await page.getByRole("combobox", { name: "Conferências feitas" }).click();
    const itens = await page.getByRole("option", { name: /motivo/ }).count();
    await page.keyboard.press("Escape");
    diga(itens >= 2, "as duas aparecem no histórico", String(itens));
    await foto("4-segunda");

    const conf = await query<{ status: string }>(
      `select status from conferencias where usuario = @p0`,
      [LOGIN],
    );
    diga(
      conf.length === 2 && conf.every((c) => c.status === "PRONTA"),
      "duas conferências prontas",
      JSON.stringify(conf),
    );
    void plantado;
  } finally {
    await browser.close();
    await limpar();
    await rm(pasta, { recursive: true, force: true }).catch(() => {});
    await (await getPool()).close();
  }
  console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
  process.exit(falhas ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
