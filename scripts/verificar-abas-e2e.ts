/**
 * Abas de trabalho e recusa de documento repetido (1.4.19).
 *
 *   npx tsx --env-file=.env scripts/verificar-abas-e2e.ts [baseUrl]
 *
 * Abas: Ctrl + clique no menu abre a tela numa aba (iframe, sem menu lateral);
 * a principal (Conexos) continua montada; o botão direito na grade abre o
 * cadastro do participante; com uma aba ativa, o clique normal no menu troca a
 * tela DENTRO dela; o F5 reabre as abas; o X fecha.
 *
 * Pessoas: incluir com CPF, CNPJ ou Código SAP que já são de outro cadastro é
 * recusado, com o nome de quem já tem. Não grava pessoa nenhuma; só cria e
 * apaga o usuário de teste.
 */
import { chromium, type Page } from "playwright";
import { execute, getPool, query } from "../src/db/client";

const BASE = process.argv[2] ?? "http://localhost:5173";
const LOGIN = "e2e-abas";
const SENHA = "Abas!2026#e2e";
const SAIDA = process.env.E2E_SAIDA ?? ".";

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

async function limpar() {
  await execute(
    `delete from sessions where user_id in (select id from managed_users where login = @p0)`,
    [LOGIN],
  ).catch(() => {});
  await execute(`delete from managed_users where login = @p0`, [LOGIN]).catch(() => {});
  await execute(`delete from user_preferences where user_id = @p0`, [LOGIN]).catch(() => {});
}

async function semear() {
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  const [perfil] = await query<{ id: string }>(
    `select top (1) id from access_profiles order by len(permissions) desc`,
  );
  if (!perfil) throw new Error("nenhum access_profile na base");
  await limpar();
  await execute(
    `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, 0, @p6, @p6)`,
    [
      nanoid(),
      "E2E Abas",
      "abas@local",
      LOGIN,
      await bcrypt.hash(SENHA, 12),
      perfil.id,
      new Date(),
    ],
  );
}

/** CPF válido ao acaso (o teste do SAP não pode esbarrar no CPF). */
function cpfNovo(): string {
  const digitos = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10));
  for (const pesoInicial of [10, 11]) {
    const soma = digitos.reduce(
      (acumulado, digito, i) => acumulado + digito * (pesoInicial - i),
      0,
    );
    const resto = (soma * 10) % 11;
    digitos.push(resto === 10 ? 0 : resto);
  }
  return digitos.join("");
}

const quadros = (page: Page) => page.locator('iframe[name^="sgc-aba-"]');
const abasDaBarra = (page: Page) => page.locator('[aria-label="Telas abertas"] [role="tab"]');

async function abaAtiva(page: Page): Promise<string> {
  return (
    (await page
      .locator('[aria-label="Telas abertas"] [role="tab"][aria-selected="true"]')
      .textContent()) ?? ""
  ).trim();
}

async function main() {
  await semear();
  const browser = await chromium.launch({ channel: process.env.E2E_CANAL ?? "msedge" });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  // Conexões ao canal de eventos (SSE): uma por janela, por mais abas que haja.
  // Conta as ABERTAS: uma que fecha e reabre (o React monta os efeitos duas
  // vezes no modo dev) termina em `requestfailed`/`requestfinished`.
  //
  // A contagem começa ANTES do login. Até a 1.4.25 começava depois, e a tela
  // que o login abre às vezes já tinha aberto o canal: o fechamento dele era
  // descontado sem a abertura ter sido somada, a conta ficava um a menos e o
  // roteiro reprovava com "0 abertas" — de vez em quando, conforme o tempo.
  let canais = 0;
  const ehCanal = (url: string) => new URL(url).pathname === "/api/eventos";
  ctx.on("request", (requisicao) => {
    if (ehCanal(requisicao.url())) canais++;
  });
  ctx.on("requestfailed", (requisicao) => {
    if (ehCanal(requisicao.url())) canais--;
  });
  ctx.on("requestfinished", (requisicao) => {
    if (ehCanal(requisicao.url())) canais--;
  });
  try {
    await page.goto(`${BASE}/login`, { waitUntil: "load", timeout: 120_000 });
    await page.waitForTimeout(3000); // hidratação: antes dela o formulário recarrega
    await page.fill("#username", LOGIN, { timeout: 60_000 });
    await page.fill("#password", SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    for (
      let i = 0;
      i < 60 && !(await ctx.cookies()).find((cookie) => cookie.name === "sg_sessao");
      i++
    )
      await page.waitForTimeout(500);
    if (!(await ctx.cookies()).find((cookie) => cookie.name === "sg_sessao"))
      throw new Error("login falhou");
    await page.goto(`${BASE}/conexos`, { waitUntil: "load", timeout: 120_000 });
    await page.locator('td[data-cel-col="id"]').first().waitFor({ timeout: 120_000 });

    console.log("Abas");
    diga(
      (await page.locator('[aria-label="Telas abertas"]').count()) === 0,
      "sem abas, não há barra",
    );

    // Ctrl + clique em Moedas (o grupo Cadastros abre antes).
    await page.getByRole("button", { name: "Cadastros" }).click();
    await page.getByRole("link", { name: "Moedas" }).click({ modifiers: ["Control"] });
    await quadros(page).first().waitFor({ timeout: 30_000 });
    diga(page.url().endsWith("/conexos"), "a janela principal continua em /conexos", page.url());
    diga((await abasDaBarra(page).count()) === 2, "barra com Conexos + Moedas");
    diga((await abaAtiva(page)) === "Moedas", "Moedas é a aba ativa", await abaAtiva(page));
    const moedas = page.frameLocator('iframe[name^="sgc-aba-"]').first();
    await moedas.locator("main").first().waitFor({ timeout: 60_000 });
    await moedas.locator("main table, main [role=table]").first().waitFor({ timeout: 60_000 });
    diga(
      (await moedas.locator('[data-sidebar="sidebar"]').count()) === 0,
      "dentro da aba não há menu lateral",
    );
    await page.screenshot({ path: `${SAIDA}/abas-1-moedas.png` });

    // Volta à principal: a grade está lá, como estava.
    await abasDaBarra(page).first().click();
    diga(
      await page.locator('td[data-cel-col="id"]').first().isVisible(),
      "de volta a Conexos, a grade aparece",
    );
    diga(!(await quadros(page).first().isVisible()), "o quadro de Moedas fica escondido");

    // Botão direito no participante → abrir o cadastro numa nova aba.
    const cel = page.locator('td[data-cel-col="id"]').first();
    const nome = ((await cel.textContent()) ?? "").trim();
    await cel.click({ button: "right" });
    const item = page.getByRole("menuitem", { name: /Abrir o participante numa nova aba/ });
    diga(await item.isVisible(), "menu da célula oferece abrir o participante");
    await page.screenshot({ path: `${SAIDA}/abas-2-menu.png` });
    await item.click();
    await page.waitForFunction(
      () => document.querySelectorAll('iframe[name^="sgc-aba-"]').length === 2,
      null,
      { timeout: 30_000 },
    );
    const titulo = await abaAtiva(page);
    diga(titulo.startsWith("Pessoa"), `aba do participante ativa ("${titulo}")`, nome);
    const pessoa = page.frameLocator('iframe[name^="sgc-aba-"]').nth(1);
    await pessoa.locator("main").first().waitFor({ timeout: 60_000 });
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `${SAIDA}/abas-3-pessoa.png` });

    // Clique normal no menu com a aba ativa: troca DENTRO dela.
    await page.getByRole("link", { name: "Países" }).click();
    await page.waitForFunction(
      () =>
        document
          .querySelector('[aria-label="Telas abertas"] [role="tab"][aria-selected="true"]')
          ?.textContent?.includes("Países"),
      null,
      { timeout: 30_000 },
    );
    diga(true, "clique normal no menu trocou a tela da aba ativa para Países");
    diga(page.url().endsWith("/conexos"), "e a principal não saiu de /conexos", page.url());
    diga((await abasDaBarra(page).count()) === 3, "continuam 3 abas");

    diga(
      canais === 1,
      "uma só conexão de eventos aberta com Conexos + 2 abas",
      `${canais} abertas`,
    );

    // F5: as abas voltam.
    await page.reload({ waitUntil: "load" });
    await page.locator('[aria-label="Telas abertas"]').waitFor({ timeout: 60_000 });
    diga((await abasDaBarra(page).count()) === 3, "o F5 reabre as abas");
    diga(
      (await abaAtiva(page)).includes("Países"),
      "e a ativa continua Países",
      await abaAtiva(page),
    );

    // Fechar as duas pelo X.
    await page.getByRole("button", { name: /Fechar a aba Países/ }).click();
    await page.getByRole("button", { name: /Fechar a aba Moedas/ }).click();
    diga(
      (await page.locator('[aria-label="Telas abertas"]').count()) === 0,
      "fechadas, a barra some",
    );
    diga(
      await page.locator('td[data-cel-col="id"]').first().isVisible(),
      "e Conexos volta à frente",
    );

    console.log("Pessoas — documento repetido");
    const [pf] = await query<{ cpf: string; nome: string }>(
      `select top (1) cpf, nome from pessoas where tipo_cadastro = 'PF_BRASILEIRA' and len(cpf) >= 11 order by nome`,
    );
    const [pj] = await query<{ cnpj: string; nome: string }>(
      `select top (1) cnpj, nome from pessoas where tipo_cadastro = 'PJ_BRASILEIRA' and len(cnpj) >= 14 order by nome`,
    );
    const [sap] = await query<{ codigo_sap: string; nome: string }>(
      `select top (1) codigo_sap, nome from pessoas where codigo_sap <> '' order by nome`,
    );
    const sapLivre = String(9_000_000_000 + Math.floor(Math.random() * 99_999_999));

    const tentar = async (
      tipo: string,
      campos: Record<string, string>,
      esperado: RegExp,
      txt: string,
    ) => {
      await page.goto(`${BASE}/cadastros/pessoas/novo`, { waitUntil: "load" });
      await page.locator(`#tipo-${tipo}`).click();
      for (const [ph, valor] of Object.entries(campos)) await page.getByPlaceholder(ph).fill(valor);
      await page.getByRole("button", { name: "Cadastrar", exact: true }).click();
      const erro = page.locator("p.text-destructive", { hasText: esperado });
      const ok = await erro
        .first()
        .waitFor({ timeout: 15_000 })
        .then(
          () => true,
          () => false,
        );
      diga(ok, txt, ok ? "" : `sem a mensagem ${esperado}`);
      if (ok) console.log(`      “${(await erro.first().textContent())?.trim()}”`);
      diga(page.url().includes("/novo"), "  e não gravou (continua no formulário)");
    };

    if (pf) {
      await tentar(
        "PF_BRASILEIRA",
        {
          "Ex.: José da Silva": "E2E CPF repetido",
          "000.000.000-00": pf.cpf.replace(/\D/g, ""),
          "Somente números": sapLivre,
          "contato@empresa.com": "e2e@local",
        },
        /Já existe um cadastro com o CPF/,
        `CPF repetido recusado (dono: ${pf.nome})`,
      );
    } else console.log("  (sem PF com CPF na base)");
    if (pj) {
      await tentar(
        "PJ_BRASILEIRA",
        {
          "Ex.: Rádio e Televisão Record S.A.": "E2E CNPJ repetido",
          "AB.CDE.FGH/IJKL-00": pj.cnpj.replace(/[^A-Za-z0-9]/g, ""),
          "Somente números": sapLivre,
          "contato@empresa.com": "e2e@local",
        },
        /Já existe um cadastro com o CNPJ/,
        `CNPJ repetido recusado (dono: ${pj.nome})`,
      );
    } else console.log("  (sem PJ com CNPJ na base)");
    if (sap) {
      await tentar(
        "PF_BRASILEIRA",
        {
          "Ex.: José da Silva": "E2E SAP repetido",
          "000.000.000-00": cpfNovo(),
          "Somente números": sap.codigo_sap,
          "contato@empresa.com": "e2e@local",
        },
        /Já existe um cadastro com o Código SAP/,
        `Código SAP repetido recusado (dono: ${sap.nome})`,
      );
    }
  } finally {
    await browser.close();
    await limpar();
    await (await getPool()).close();
  }
  console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
  process.exit(falhas ? 1 : 0);
}

main().catch(async (erro) => {
  console.error(erro);
  await limpar().catch(() => {});
  process.exit(1);
});
