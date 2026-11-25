/**
 * Cobra a ordem estável da grade de Conexos (1.4.13).
 *
 *   npx tsx --env-file=.env scripts/verificar-ordem-estavel-e2e.ts http://localhost:5173
 *
 * Ordenar por coluna com valores repetidos, sem desempate, deixava o banco
 * devolver os empatados em qualquer ordem a cada consulta. Na paginação, o mesmo
 * conexo vinha em dois blocos e outro não vinha em nenhum. No modo "Todos", a
 * linha repetida virava chave duplicada no React, e a tela ficava com linhas da
 * consulta anterior ao aplicar um filtro (print da homologação, 05/11/2026).
 *
 * Cria e remove o próprio usuário. Não grava em conexo nenhum.
 */
import { chromium, type Page } from "playwright";
import { execute, query } from "../src/db/client";
import { ordemDaLinha, type PaginaConexos } from "../src/lib/conexos/pagina";

const BASE = process.argv[2] ?? "http://localhost:3100";
const USUARIO = { login: "e2e-ordem", nome: "Ordem E2E", senha: "Ord!2026#e2e" };
const ACT = "/src/lib/conexos/actions.ts";
const COLUNA_COM_REPETIDOS = "origemDespesa";
const BLOCO = 500;

let falhas = 0;
const diga = (ok: boolean, txt: string, det: unknown = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + JSON.stringify(det)}`);
  if (!ok) falhas++;
};

async function limpar() {
  await execute(`delete from managed_users where login = @p0`, [USUARIO.login]);
  await execute(`delete from user_preferences where user_id = @p0`, [USUARIO.login]);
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
      USUARIO.nome,
      `${USUARIO.login}@local`,
      USUARIO.login,
      await bcrypt.hash(USUARIO.senha, 12),
      perfil.id,
      new Date(),
    ],
  );
  await execute(
    `insert into user_preferences (id, user_id, [key], value, updated_at) values (@p0, @p1, @p2, @p3, sysdatetimeoffset())`,
    [
      `${USUARIO.login}:conexos:cols:v1`,
      USUARIO.login,
      "conexos:cols:v1",
      JSON.stringify({
        id: true,
        participante: true,
        contratada: true,
        [COLUNA_COM_REPETIDOS]: true,
      }),
    ],
  );
}

async function entrar(page: Page) {
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    await page.goto(`${BASE}/login`, { waitUntil: "load", timeout: 120_000 });
    await page.locator("#username").waitFor({ state: "visible", timeout: 90_000 });
    await page.waitForTimeout(3000); // hidratação; ver verificar-presenca-e2e.ts
    await page.fill("#username", USUARIO.login);
    await page.fill("#password", USUARIO.senha);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    for (let i = 0; i < 20; i++) {
      if ((await page.context().cookies()).some((cookie) => cookie.name === "sg_sessao")) return;
      await page.waitForTimeout(1000);
    }
  }
  throw new Error("login não concluído");
}

/** Um bloco da consulta, como a tela pede. */
const bloco = (page: Page, numeroBloco: number, filtros: Record<string, unknown>) =>
  page.evaluate(
    async ([mod, consulta]) => {
      const modulo = (await import(/* @vite-ignore */ mod as string)) as {
        listConexosPage: (a: { data: unknown }) => Promise<PaginaConexos>;
      };
      return modulo.listConexosPage({ data: consulta });
    },
    [
      ACT,
      {
        search: "",
        sort: { id: COLUNA_COM_REPETIDOS, dir: "asc" },
        filters: filtros,
        customColTypes: {},
        totalizadores: {},
        cols: ["id"],
        page: numeroBloco,
        pageSize: BLOCO,
        withMeta: numeroBloco === 0,
      },
    ] as const,
  );

const browser = await chromium.launch({ channel: "msedge" });
try {
  await semear();
  const page = await (
    await browser.newContext({ viewport: { width: 1600, height: 900 } })
  ).newPage();
  // Em desenvolvimento, o React avisa no console quando duas linhas têm a mesma
  // chave. É a chave repetida que deixa linhas órfãs na tela.
  let chavesDuplicadas = 0;
  page.on("console", (mensagem) => {
    if (mensagem.text().includes("two children with the same key")) chavesDuplicadas++;
  });
  await entrar(page);
  await page.goto(`${BASE}/conexos`, { waitUntil: "load", timeout: 120_000 });
  await page.locator("th[data-col-id]").first().waitFor({ timeout: 120_000 });
  await page.waitForTimeout(2500);

  console.log("\nblocos da consulta, ordenando por coluna com valores repetidos");
  // O filtro força o caminho de `buildOrder`: "exceto nada" não tira nenhuma linha.
  const filtros = {
    [COLUNA_COM_REPETIDOS]: {
      kind: "valores",
      valores: ["__nao_existe__"],
      vazias: false,
      exceto: true,
    },
  };
  const primeiro = await bloco(page, 0, filtros);
  const total = primeiro.total;
  const idsDe = (pagina: PaginaConexos) => {
    const i = ordemDaLinha(pagina.cols).indexOf("id");
    return pagina.rows.map((linha) => String(linha[i]));
  };
  const rodadas: string[][] = [];
  for (let rodada = 0; rodada < 2; rodada++) {
    const ids: string[] = [];
    for (let numeroBloco = 0; numeroBloco * BLOCO < total; numeroBloco++)
      ids.push(...idsDe(await bloco(page, numeroBloco, filtros)));
    rodadas.push(ids);
  }
  const unicos = new Set(rodadas[0]).size;
  diga(rodadas[0].length === total, `os blocos trazem ${total} linhas`, rodadas[0].length);
  diga(unicos === total, "nenhum conexo repetido nem perdido entre os blocos", { unicos, total });
  const diferentes = rodadas[0].filter((id, i) => id !== rodadas[1][i]).length;
  diga(diferentes === 0, "a mesma consulta devolve a mesma ordem", { diferentes });

  console.log('\nmodo "Todos": aplicar um filtro depois de rolar');
  await page.getByRole("combobox").filter({ hasText: "/ página" }).first().click();
  await page.getByRole("option", { name: "Todos" }).click();
  await page.waitForTimeout(2500);
  await page.locator('th[data-col-id="participante"] button[aria-label^="Ordenar"]').click();
  await page.waitForTimeout(2500);

  // Com filtro, como no print: é o caminho em que a ordem não tem desempate.
  await page.locator('th[data-col-id="contratada"] button[aria-label^="Filtrar"]').click();
  await page.waitForTimeout(1500);
  const painel = page.locator("[data-radix-popper-content-wrapper]");
  await painel.getByRole("checkbox").nth(2).click();
  await painel.getByRole("button", { name: "Aplicar" }).click();
  await page.waitForTimeout(2500);

  const rolar = (fracao: number) =>
    page.evaluate((proporcao) => {
      let el = document.querySelector("thead")?.parentElement as HTMLElement | null;
      while (el && el.scrollHeight <= el.clientHeight + 5) el = el.parentElement;
      if (el) el.scrollTop = el.scrollHeight * proporcao;
    }, fracao);
  // Vai e volta sobre a divisa de dois blocos, onde a linha repetida aparece.
  for (const linha of [480, 500, 520, 980, 1000, 1020, 1200, 1000, 500, 1000]) {
    await rolar(linha / total);
    await page.waitForTimeout(1200);
  }
  diga(chavesDuplicadas === 0, "nenhuma chave de linha duplicada no React", { chavesDuplicadas });

  const nome = await page.evaluate(async (mod) => {
    const modulo = (await import(/* @vite-ignore */ mod)) as {
      listarValoresColuna: (a: {
        data: unknown;
      }) => Promise<{ itens: { v: string | null; n: number }[] }>;
    };
    const resultado = await modulo.listarValoresColuna({
      data: {
        colId: "participante",
        busca: "",
        search: "",
        sort: null,
        filters: {},
        customColTypes: {},
      },
    });
    return resultado.itens.find((i) => i.v && i.n >= 1 && i.n <= 5);
  }, ACT);
  if (!nome?.v) throw new Error("nenhum participante com poucas linhas na base");

  await page.locator('th[data-col-id="participante"] button[aria-label^="Filtrar"]').click();
  await page.getByPlaceholder(/Pesquisar valores/).fill(nome.v);
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "Aplicar" }).click();
  await page.waitForTimeout(3000);

  const naTela = await page.locator('tbody tr:has([aria-label="Selecionar linha"])').count();
  diga(naTela === nome.n, `a tela mostra só as ${nome.n} linhas do filtro`, { naTela });
  if (process.env.E2E_FOTO) await page.screenshot({ path: process.env.E2E_FOTO });
} finally {
  await browser.close();
  await limpar().catch((erro) => console.error("limpeza:", erro));
}

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nOK");
process.exit(falhas ? 1 : 0);
