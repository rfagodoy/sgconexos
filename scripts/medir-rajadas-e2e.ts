/**
 * Mede quantas requisições por segundo a tela gera em cada ação do usuário.
 *
 *   npx tsx --env-file=.env scripts/medir-rajadas-e2e.ts [baseUrl]
 *
 * Motivo: em 01/12/2026 o WAF da produção, com limite de 100 requisições por
 * segundo, passou a bloquear o uso normal do sistema. Aqui a tela é usada como
 * um usuário usaria (navegador de verdade, build de produção) e cada requisição
 * é registrada. Para cada cenário, sai o pico em qualquer janela de 1 s, o
 * total e o máximo de requisições simultâneas.
 *
 * Só lê. Cria e remove o próprio usuário.
 */
import { chromium, type Page } from "playwright";
import { query, execute, getPool } from "../src/db/client";

const BASE = process.argv[2] ?? "http://localhost:3200";
const LOGIN = "e2e-medir-rajadas";
const SENHA = "Rajadas!2026#e2e";

type Registro = { t: number; metodo: string; url: string; fim?: number };
const registros: Registro[] = [];

async function limpar() {
  await execute(`delete from user_preferences where user_id = @p0`, [LOGIN]);
  await execute(`delete from managed_users where login = @p0`, [LOGIN]);
}

async function semear() {
  await limpar();
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  const [perfil] = await query<{ id: string }>(
    `select top (1) id from access_profiles order by len(permissions) desc`,
  );
  await execute(
    `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, 0, @p6, @p6)`,
    [
      nanoid(),
      "E2E Medir Rajadas",
      "rajadas@local",
      LOGIN,
      await bcrypt.hash(SENHA, 12),
      perfil.id,
      new Date(),
    ],
  );
}

const ehServerFn = (reg: Registro) => reg.url.includes("/_serverFn/");

/** Pico em qualquer janela deslizante de 1 s. */
function pico(lista: Registro[]) {
  const ts = lista.map((reg) => reg.t).sort((um, outro) => um - outro);
  let melhor = 0;
  for (let i = 0, j = 0; i < ts.length; i++) {
    while (ts[i] - ts[j] >= 1000) j++;
    melhor = Math.max(melhor, i - j + 1);
  }
  return melhor;
}

/** Máximo de requisições em voo ao mesmo tempo. */
function simultaneas(lista: Registro[]) {
  const eventos: Array<[number, number]> = [];
  for (const reg of lista) {
    eventos.push([reg.t, 1]);
    eventos.push([reg.fim ?? reg.t, -1]);
  }
  eventos.sort((um, outro) => um[0] - outro[0] || um[1] - outro[1]);
  let atual = 0;
  let maximo = 0;
  for (const [, delta] of eventos) maximo = Math.max(maximo, (atual += delta));
  return maximo;
}

const resultados: Array<{ nome: string; todas: Registro[]; fns: Registro[]; s: number }> = [];

async function cenario(nome: string, acao: () => Promise<void>, assentar = 3000) {
  const inicio = Date.now();
  const desde = registros.length;
  await acao();
  await new Promise((pronto) => setTimeout(pronto, assentar)); // deixa as respostas chegarem
  const todas = registros.slice(desde);
  resultados.push({
    nome,
    todas,
    fns: todas.filter(ehServerFn),
    s: (Date.now() - inicio) / 1000,
  });
}

async function entrar(page: Page) {
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    await page.goto(`${BASE}/login`, { waitUntil: "load", timeout: 120_000 });
    await page.locator("#username").waitFor({ state: "visible", timeout: 90_000 });
    await page.waitForTimeout(2000); // hidratação
    await page.fill("#username", LOGIN);
    await page.fill("#password", SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    for (let i = 0; i < 20; i++) {
      if ((await page.context().cookies()).some((cookie) => cookie.name === "sg_sessao")) {
        await page.waitForLoadState("networkidle").catch(() => {});
        return;
      }
      await page.waitForTimeout(500);
    }
  }
  throw new Error("login não concluído");
}

/** O elemento que rola a grade (o primeiro ancestral do thead com rolagem). */
const caixaDaGrade = (page: Page) =>
  page.evaluateHandle(() => {
    let el = document.querySelector("thead")?.parentElement as HTMLElement | null;
    while (el && el.scrollHeight <= el.clientHeight + 5) el = el.parentElement;
    return el;
  });

const rolarPara = (page: Page, fracao: number) =>
  page.evaluate((proporcao) => {
    let el = document.querySelector("thead")?.parentElement as HTMLElement | null;
    while (el && el.scrollHeight <= el.clientHeight + 5) el = el.parentElement;
    if (el) el.scrollTop = (el.scrollHeight - el.clientHeight) * proporcao;
  }, fracao);

async function abrirConexos(page: Page) {
  await page.goto(`${BASE}/conexos`, { waitUntil: "load", timeout: 120_000 });
  await page.locator("th[data-col-id]").first().waitFor({ timeout: 120_000 });
}

const [{ total }] = await query<{ total: number }>(`select count(*) as total from conexos`);
await semear();
const browser = await chromium.launch({ channel: "msedge" });
try {
  const contexto = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const page = await contexto.newPage();
  const emVoo = new Map<unknown, Registro>();
  page.on("request", (req) => {
    const reg: Registro = { t: Date.now(), metodo: req.method(), url: req.url() };
    registros.push(reg);
    emVoo.set(req, reg);
  });
  const terminar = (req: unknown) => {
    const reg = emVoo.get(req);
    if (reg) reg.fim = Date.now();
    emVoo.delete(req);
  };
  page.on("requestfinished", terminar);
  page.on("requestfailed", terminar);

  await cenario("login e tela inicial", () => entrar(page));
  await cenario("abrir Conexos (50 / página)", () => abrirConexos(page));

  await cenario('trocar para "Todos"', async () => {
    await page.getByRole("combobox").filter({ hasText: "/ página" }).first().click();
    await page.getByRole("option", { name: "Todos" }).click();
    await page.waitForTimeout(2000);
    await page.waitForLoadState("networkidle").catch(() => {});
  });

  await cenario("rolagem normal com a roda do mouse (10 s)", async () => {
    const caixa = await caixaDaGrade(page);
    const box = await caixa.asElement()?.boundingBox();
    if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    for (let i = 0; i < 100; i++) {
      await page.mouse.wheel(0, 300);
      await page.waitForTimeout(100);
    }
  });

  await cenario("rolagem rápida com a roda (girar forte, 3 s)", async () => {
    for (let i = 0; i < 100; i++) {
      await page.mouse.wheel(0, 1500);
      await page.waitForTimeout(30);
    }
  });

  await cenario("arrastar a barra do topo ao fim (≈1 s)", async () => {
    await rolarPara(page, 0);
    await page.waitForTimeout(1500);
    for (let i = 1; i <= 60; i++) {
      await rolarPara(page, i / 60);
      await page.waitForTimeout(16);
    }
  });

  await cenario("arrastar a barra para cima e para baixo (4 s)", async () => {
    for (let i = 0; i <= 240; i++) {
      const fase = (i % 120) / 120;
      await rolarPara(page, i % 240 < 120 ? 1 - fase : fase);
      await page.waitForTimeout(16);
    }
  });

  await cenario("saltos: início, fim, meio (Ctrl+Home/End)", async () => {
    for (const fracao of [0, 1, 0.5, 0.25, 0.75]) {
      await rolarPara(page, fracao);
      await page.waitForTimeout(400);
    }
  });

  await cenario("navegar pelas telas (Contratos, Produtos, Pessoas, Painel, Conexos)", async () => {
    for (const rota of ["/contratos", "/produtos", "/cadastros/pessoas", "/", "/conexos"]) {
      await page.goto(`${BASE}${rota}`, { waitUntil: "load", timeout: 120_000 });
      await page.waitForLoadState("networkidle").catch(() => {});
    }
  });

  await cenario("parado na tela de Conexos (60 s)", () => page.waitForTimeout(60_000), 0);
} finally {
  await browser.close();
  await limpar().catch((erro) => console.error("limpeza:", erro));
  await getPool().then((pool) => pool.close());
}

console.log(`\nbase: ${Number(total).toLocaleString("pt-BR")} conexos — servidor ${BASE}\n`);
const linha = (...celulas: Array<string | number>) =>
  console.log(
    String(celulas[0]).padEnd(70) +
      celulas
        .slice(1)
        .map((valor) => String(valor).padStart(10))
        .join(""),
  );
linha("cenário", "fn pico/s", "fn total", "fn simult", "tudo pico", "tudo tot", "dur (s)");
for (const res of resultados)
  linha(
    res.nome,
    pico(res.fns),
    res.fns.length,
    simultaneas(res.fns),
    pico(res.todas),
    res.todas.length,
    res.s.toFixed(1),
  );

const fns = registros.filter(ehServerFn);
console.log(
  `\nsessão inteira: pico ${pico(fns)}/s em server functions, ${pico(registros)}/s contando tudo; ` +
    `${fns.filter((reg) => reg.metodo === "POST").length} POST e ${fns.filter((reg) => reg.metodo === "GET").length} GET em server functions`,
);

// Quais funções mais aparecem (pelo id na URL) — ajuda a cruzar com o log do WAF.
const porFn = new Map<string, number>();
for (const reg of fns) {
  const id = decodeURIComponent(reg.url.split("/_serverFn/")[1]?.split("?")[0] ?? "?");
  porFn.set(id, (porFn.get(id) ?? 0) + 1);
}
console.log("\nfunções mais chamadas:");
for (const [id, vezes] of [...porFn.entries()].sort((um, outro) => outro[1] - um[1]).slice(0, 12))
  console.log(`  ${String(vezes).padStart(5)}  ${id.slice(0, 110)}`);
