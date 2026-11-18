/**
 * As colunas criadas pelo usuário têm os mesmos recursos das nativas (1.3.0),
 * no navegador.
 *
 *   npx tsx --env-file=.env scripts/verificar-colunas-usuario-e2e.ts [baseUrl]
 *
 * Cria quatro colunas de usuário (texto, valor, data e lista), põe valores em
 * três conexos marcados e confere, na grade:
 *   1. os valores aparecem formatados pelo tipo;
 *   2. ordenar pela coluna de valor (crescente e decrescente);
 *   3. a lista de valores do filtro (lista e data), e o filtro aplicado;
 *   4. o filtro por expressão ("Filtros de número");
 *   5. o totalizador do rodapé (soma);
 *   6. a busca global acha o texto da coluna de usuário;
 *   7. no Gerenciar colunas, digitar o número de ordem reposiciona a coluna.
 *
 * O padrão é a porta do `npm start`; em desenvolvimento passe
 * `http://localhost:5173`.
 *
 * ⚠️ Mexe em DADO REAL (três conexos) e devolve tudo no `finally`.
 */
import { chromium, type Page } from "playwright";
import { query, execute, getPool } from "../src/db/client";
import { CONEXO_COLUMNS } from "../src/lib/conexos/columns-sql";
import { recalcularConexos } from "../src/lib/conexos/recalculo";

const BASE = process.argv[2] ?? "http://localhost:3100";
const LOGIN = "e2e-colunas-usuario";
const SENHA = "Colunas!2026#e2e";
const VISAO = "vs-e2e-colunas-usuario";
const MARCA = "E2E-COLUNAS-USUARIO";
const P = "e2e_cu_"; // prefixo dos nomes técnicos
const COLUNAS = [
  { nome: `${P}txt`, rotulo: "E2E Texto", tipo: "texto", opcoes: null },
  { nome: `${P}val`, rotulo: "E2E Valor", tipo: "valor", opcoes: null },
  { nome: `${P}dat`, rotulo: "E2E Data", tipo: "data", opcoes: null },
  { nome: `${P}lst`, rotulo: "E2E Lista", tipo: "lista", opcoes: ["Alfa", "Beta"] },
];
const cf = (n: string) => `cf:${P}${n}`;
// Três conexos: o texto de B é a agulha da busca global.
const VALORES = [
  { txt: "zebra-e2e-a", val: 10.5, dat: "2024-03-15", lst: "Alfa" },
  { txt: "zebra-e2e-b", val: 200, dat: "2025-01-02", lst: "Beta" },
  { txt: "zebra-e2e-c", val: 3.25, dat: "2023-12-31", lst: "Alfa" },
];

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

const conexos = await query<{
  id: string;
  papel: string | null;
  custom_fields: string | null;
  atualizado_em: string;
}>(
  `select top 3 id, papel, custom_fields, convert(varchar(40), atualizado_em, 127) as atualizado_em
     from conexos order by id_ordem`,
);
const ids = conexos.map((c) => c.id);

async function limpar() {
  await execute(`delete from managed_users where login = @p0`, [LOGIN]).catch(() => {});
  await execute(`delete from user_preferences where user_id = @p0`, [LOGIN]).catch(() => {});
  await execute(`delete from visoes_sistema where id = @p0`, [VISAO]).catch(() => {});
  await execute(`delete from conexos_colunas_usuario where nome_tecnico like @p0`, [`${P}%`]);
}

const celula = (page: Page, linha: number, col: string) =>
  page.locator(`td[data-cel-linha="${linha}"][data-cel-col="${col}"]`);
const cabecalho = (page: Page, col: string) => page.locator(`th[data-col-id="${col}"]`);
// O aberto: o que acabou de fechar ainda fica no DOM durante a animação.
const painel = (page: Page) => page.locator('[data-painel-filtro][data-state="open"]');
const ids0 = (page: Page) => page.locator('td[data-cel-col="id"]').allInnerTexts();

/** Espera a coluna `id` da grade satisfazer `cond` (até 30 s). */
async function esperarIds(page: Page, cond: (v: string[]) => boolean) {
  let v: string[] = [];
  for (let i = 0; i < 60; i++) {
    v = (await ids0(page)).map((t) => t.trim());
    if (cond(v)) break;
    await page.waitForTimeout(500);
  }
  return v;
}

async function tirarFiltro(page: Page, col: string) {
  await page
    .locator(`[data-etiqueta-filtro="${col}"]`)
    .getByRole("button", { name: /Tirar/ })
    .click();
  await esperarIds(page, (v) => v.length === 3);
}

async function main() {
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  const [perfil] = await query<{ id: string }>(
    `select top (1) id from access_profiles order by len(permissions) desc`,
  );
  await limpar();
  for (const c of COLUNAS)
    await execute(
      `insert into conexos_colunas_usuario (id, nome_tecnico, rotulo, tipo, opcoes, criado_por)
       values (@p0, @p1, @p2, @p3, @p4, @p5)`,
      [`cu-${c.nome}`, c.nome, c.rotulo, c.tipo, c.opcoes && JSON.stringify(c.opcoes), LOGIN],
    );
  await execute(
    `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, 'E2E Colunas', @p1, @p2, @p3, @p4, 1, 0, 0, @p5, @p5)`,
    [nanoid(), `${LOGIN}@local`, LOGIN, await bcrypt.hash(SENHA, 12), perfil.id, new Date()],
  );
  const visiveis = ["id", "papel", ...COLUNAS.map((c) => `cf:${c.nome}`)];
  await execute(
    `insert into visoes_sistema (id, grid_id, nome, config, padrao, ordem, criado_por)
     values (@p0, 'conexos', 'e2e colunas de usuário (temporária)', @p1, 0, 9999, @p2)`,
    [
      VISAO,
      JSON.stringify({
        filters: { papel: { kind: "text", op: "equals", value: MARCA } },
        visibleCols: Object.fromEntries([
          ...Object.keys(CONEXO_COLUMNS).map((k) => [k, visiveis.includes(k)]),
          ...COLUNAS.map((c) => [`cf:${c.nome}`, true]),
        ]),
      }),
      LOGIN,
    ],
  );
  await execute(
    `insert into user_preferences (id, user_id, [key], value, updated_at)
     values (@p0, @p1, 'conexos:visao-atual:v1', @p2, sysdatetimeoffset())`,
    [`${LOGIN}:conexos:visao-atual:v1`, LOGIN, JSON.stringify(VISAO)],
  );
  for (const [i, c] of conexos.entries()) {
    const v = VALORES[i];
    const json = {
      ...(c.custom_fields ? JSON.parse(c.custom_fields) : {}),
      [`${P}txt`]: v.txt,
      [`${P}val`]: v.val,
      [`${P}dat`]: v.dat,
      [`${P}lst`]: v.lst,
    };
    await execute(`update conexos set papel = @p1, custom_fields = @p2 where id = @p0`, [
      c.id,
      MARCA,
      JSON.stringify(json),
    ]);
  }
  // A busca global lê a coluna materializada: o recálculo a refaz.
  await recalcularConexos({ tipo: "conexos", ids });

  const browser = await chromium.launch({ channel: "msedge" });
  const page = await (
    await browser.newContext({ viewport: { width: 1500, height: 800 } })
  ).newPage();
  try {
    page.on("pageerror", (e) => console.log("  [erro na página]", e.message));
    for (let t = 1; t <= 3; t++) {
      await page.goto(`${BASE}/login`, { waitUntil: "load", timeout: 120_000 });
      await page.waitForTimeout(t === 1 ? 8000 : 4000);
      await page.fill("#username", LOGIN, { timeout: 60_000 });
      await page.fill("#password", SENHA);
      await page.getByRole("button", { name: "Entrar", exact: true }).click();
      await page.waitForTimeout(8000);
      if ((await page.context().cookies()).some((c) => c.name === "sg_sessao")) break;
      if (t === 3) throw new Error("login falhou");
    }
    await page.goto(`${BASE}/conexos`, { waitUntil: "load", timeout: 120_000 });
    await celula(page, 0, cf("txt")).waitFor({ timeout: 90_000 });
    await esperarIds(page, (v) => v.length === 3);
    const linhaDe = async (id: string) => (await ids0(page)).map((t) => t.trim()).indexOf(id);
    const [a, b, c] = ids;

    console.log("\n1. Os valores, formatados pelo tipo");
    const la = await linhaDe(a);
    const txt = async (col: string) => (await celula(page, la, cf(col)).innerText()).trim();
    diga((await txt("txt")) === "zebra-e2e-a", "texto", await txt("txt"));
    diga((await txt("val")).includes("10,50"), "valor", await txt("val"));
    diga((await txt("dat")) === "15/03/2024", "data", await txt("dat"));
    diga((await txt("lst")) === "Alfa", "lista", await txt("lst"));

    console.log("\n2. Ordenar pela coluna de valor");
    await cabecalho(page, cf("val")).hover();
    await page.locator(`[data-ordenar-coluna="${cf("val")}"]`).click();
    let v = await esperarIds(page, (x) => x.join() === [c, a, b].join());
    diga(v.join() === [c, a, b].join(), "crescente", v.join());
    await page.locator(`[data-ordenar-coluna="${cf("val")}"]`).click();
    v = await esperarIds(page, (x) => x.join() === [b, a, c].join());
    diga(v.join() === [b, a, c].join(), "decrescente", v.join());
    await page.locator(`[data-ordenar-coluna="${cf("val")}"]`).click();

    console.log("\n3. Lista de valores do filtro");
    await cabecalho(page, cf("lst")).locator("[data-filtro-coluna]").click();
    const lista = painel(page).locator("[data-lista-valores]");
    await lista.locator("label").first().waitFor({ timeout: 30_000 });
    const rotulos = await lista.locator("label span.truncate").allInnerTexts();
    diga(
      rotulos.includes("Alfa") && rotulos.includes("Beta"),
      "a lista traz Alfa e Beta",
      rotulos.join(" | "),
    );
    await lista.locator("text=(Selecionar tudo)").click();
    await lista
      .locator("label", { hasText: "Beta" })
      .first()
      .locator("button[role=checkbox]")
      .click();
    await painel(page).getByRole("button", { name: "Aplicar" }).click();
    v = await esperarIds(page, (x) => x.join() === b);
    diga(v.join() === b, "filtrar Beta deixa só o conexo B", v.join());
    await tirarFiltro(page, cf("lst"));

    await cabecalho(page, cf("dat")).locator("[data-filtro-coluna]").click();
    const ld = painel(page).locator("[data-lista-valores]");
    await ld.getByText("2024").first().waitFor({ timeout: 30_000 });
    const anos = await ld.innerText();
    diga(
      ["2023", "2024", "2025"].every((y) => anos.includes(y)),
      "a data vem agrupada por ano",
      anos,
    );
    await page.keyboard.press("Escape");

    console.log("\n4. Filtro por expressão");
    await cabecalho(page, cf("val")).locator("[data-filtro-coluna]").click();
    await painel(page).waitFor();
    const exprs = await painel(page).getByText("Filtros de número").count();
    diga(exprs > 0, 'o painel oferece "Filtros de número"');
    await page.keyboard.press("Escape");

    console.log("\n5. Totalizador do rodapé");
    await cabecalho(page, cf("val")).locator("[data-filtro-coluna]").click();
    await painel(page).getByText("Totalizar no rodapé").click();
    await painel(page).getByText("Soma dos valores").click();
    let rodape = "";
    for (let i = 0; i < 40; i++) {
      rodape = await page
        .locator("td", { has: page.locator("span", { hasText: /^Σ$/ }) })
        .first()
        .innerText()
        .catch(() => "");
      if (rodape.includes("213,75")) break;
      await page.waitForTimeout(500);
    }
    diga(rodape.includes("213,75"), "soma 213,75", rodape);

    console.log("\n6. Busca global");
    await page.getByPlaceholder("Busca global...").fill("zebra-e2e-b");
    v = await esperarIds(page, (x) => x.join() === b);
    diga(v.join() === b, "acha o texto da coluna de usuário", v.join());
    await page.getByPlaceholder("Busca global...").fill("");
    await esperarIds(page, (x) => x.length === 3);

    console.log("\n7. Gerenciar colunas: digitar a posição");
    const ordemDaGrade = async () =>
      (
        await page
          .locator("th[data-col-id]")
          .evaluateAll((ths) => ths.map((t) => t.getAttribute("data-col-id") ?? ""))
      ).filter((id) => id === "papel" || id.startsWith("cf:"));
    const antes = await ordemDaGrade();
    await page.getByRole("button", { name: /Gerenciar colunas/ }).click();
    const pos = page.getByLabel("Posição de E2E Lista");
    await pos.waitFor({ timeout: 15_000 });
    // A posição conta todas as colunas, e as de usuário que a base já tinha
    // vêm antes das deste roteiro: numa base sem nenhuma a Lista é a 6ª; com
    // as 6 colunas padrão da homologação (migração 049, 1.4.19), a 12ª. O
    // número era fixo em 6 e reprovava em toda base posterior à 1.4.19.
    const [{ outras }] = await query<{ outras: number }>(
      `select count(*) as outras from conexos_colunas_usuario where nome_tecnico not like @p0`,
      [`${P}%`],
    );
    const esperada = String(6 + Number(outras));
    diga(
      (await pos.inputValue()) === esperada,
      `a Lista está na posição ${esperada}`,
      await pos.inputValue(),
    );
    await pos.fill("2");
    await pos.press("Enter");
    let depois: string[] = [];
    for (let i = 0; i < 30; i++) {
      depois = await ordemDaGrade();
      if (depois[0] === cf("lst")) break;
      await page.waitForTimeout(500);
    }
    diga(
      depois.join() === [cf("lst"), ...antes.filter((x) => x !== cf("lst"))].join(),
      "digitar 2 leva a coluna para logo depois do ID",
      depois.join(),
    );
    diga(
      (await page.getByLabel("Posição de E2E Lista").inputValue()) === "2",
      "e o número acompanha",
    );
    // Esc desiste e não fecha a janela; número fora da faixa vai para a ponta.
    const papel = page.getByLabel("Posição de Papel");
    await papel.fill("4");
    await papel.press("Escape");
    diga(
      (await papel.inputValue()) === "3" && (await page.getByRole("dialog").count()) > 0,
      "Esc devolve o número e a janela continua aberta",
      await papel.inputValue(),
    );
    await papel.fill("99");
    await papel.press("Enter");
    for (let i = 0; i < 30; i++) {
      depois = await ordemDaGrade();
      if (depois.at(-1) === "papel") break;
      await page.waitForTimeout(500);
    }
    diga(depois.at(-1) === "papel", "99 leva para a última posição", depois.join());
  } catch (e) {
    const arq = `${process.env.TEMP ?? "."}/e2e-colunas-usuario.png`;
    await page.screenshot({ path: arq }).catch(() => {});
    console.log(`  (tela no momento da falha: ${arq})`);
    throw e;
  } finally {
    await browser.close();
  }
}

try {
  await main();
} catch (e) {
  diga(false, "o teste quebrou", e instanceof Error ? (e.stack ?? e.message) : String(e));
} finally {
  for (const c of conexos)
    await execute(
      `update conexos set papel = @p1, custom_fields = @p2,
              atualizado_em = convert(datetimeoffset(3), @p3, 127)
        where id = @p0`,
      [c.id, c.papel, c.custom_fields, c.atualizado_em],
    );
  await recalcularConexos({ tipo: "conexos", ids });
  await limpar();
  await (await getPool()).close();
}
console.log(falhas === 0 ? "\n=== Colunas de usuário OK ===\n" : `\n=== ${falhas} FALHA(S) ===\n`);
process.exit(falhas === 0 ? 0 : 1);
