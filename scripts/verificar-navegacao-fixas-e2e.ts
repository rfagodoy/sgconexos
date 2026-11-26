/**
 * Navegação pelas setas com colunas fixas que NÃO são vizinhas (1.4.18).
 *
 *   npx tsx --env-file=.env scripts/verificar-navegacao-fixas-e2e.ts [baseUrl]
 *
 * ID, Obra e Participante são fixas, e entre Obra e Participante há colunas
 * comuns. Até a 1.4.17, nessas colunas do meio, a seta rolava a grade de volta
 * a cada passo: a rolagem tomava o Participante — ainda na posição natural,
 * mais à direita — como se cobrisse a borda esquerda. Só depois de passar dele
 * a navegação ficava normal.
 *
 * O teste anda com a seta para a direita do começo do meio até depois do
 * Participante, e volta com a seta para a esquerda. A cada passo, a célula
 * ativa tem de estar INTEIRA à vista: nada fixo por cima dela, nem fora da área
 * da grade. Não grava nada; só cria e apaga o usuário de teste.
 */
import { chromium, type Page } from "playwright";
import { execute, getPool, query } from "../src/db/client";

const BASE = process.argv[2] ?? "http://localhost:3100";
const LOGIN = "e2e-fixas";
const SENHA = "Fixas!2026#e2e";
const VISAO = "vs-e2e-fixas";
/** Obra, dez colunas comuns e o Participante, e mais quatro depois dele. */
const COLUNAS = [
  "id",
  "produto",
  "numeroCapitulos",
  "totalPagoElenco",
  "dataInicioGravacao",
  "dataFimGravacao",
  "dataInicioExibicao",
  "dataFimExibicao",
  "numeroContrato",
  "numeroContratoSUse",
  "contratoSaTipo",
  "contratante",
  "participante",
  "funcao",
  "papel",
  "contratoVendaTipo",
  "contratoVendaPais",
];

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

async function limpar() {
  await execute(`delete from managed_users where login = @p0`, [LOGIN]).catch(() => {});
  await execute(`delete from user_preferences where user_id = @p0`, [LOGIN]).catch(() => {});
  await execute(`delete from visoes_sistema where id = @p0`, [VISAO]).catch(() => {});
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
      "E2E Fixas",
      "fixas@local",
      LOGIN,
      await bcrypt.hash(SENHA, 12),
      perfil.id,
      new Date(),
    ],
  );
  await execute(
    `insert into visoes_sistema (id, grid_id, nome, config, padrao, ordem, criado_por)
     values (@p0, 'conexos', @p1, @p2, 0, 9999, @p3)`,
    [
      VISAO,
      "e2e fixas (temporária)",
      JSON.stringify({
        filters: {},
        visibleCols: Object.fromEntries(COLUNAS.map((coluna) => [coluna, true])),
      }),
      LOGIN,
    ],
  );
  await execute(
    `insert into user_preferences (id, user_id, [key], value, updated_at)
     values (@p0, @p1, 'conexos:visao-atual:v1', @p2, sysdatetimeoffset())`,
    [`${LOGIN}:conexos:visao-atual:v1`, LOGIN, JSON.stringify(VISAO)],
  );
}

/** A célula está inteira à vista? Devolve o motivo quando não está. */
async function problemaDeVisibilidade(page: Page, col: string): Promise<string | null> {
  return page.evaluate((col) => {
    const td = document.querySelector<HTMLElement>(
      `td[data-cel-linha="0"][data-cel-col="${CSS.escape(col)}"]`,
    );
    if (!td) return "a célula não está no DOM";
    let caixa: HTMLElement | null = td.parentElement;
    while (caixa && !(caixa.scrollWidth > caixa.clientWidth + 1)) caixa = caixa.parentElement;
    if (!caixa) return "área rolável não encontrada";
    const retCaixa = caixa.getBoundingClientRect();
    const retCelula = td.getBoundingClientRect();
    if (retCelula.right > retCaixa.left + caixa.clientLeft + caixa.clientWidth + 1)
      return `passa da borda direita (${Math.round(retCelula.right)} > ${Math.round(retCaixa.right)})`;
    // Ninguém por cima: o ponto do meio e as duas pontas caem na própria célula.
    const meioVertical = retCelula.top + retCelula.height / 2;
    for (const horizontal of [
      retCelula.left + 3,
      retCelula.left + retCelula.width / 2,
      retCelula.right - 3,
    ]) {
      const el = document.elementFromPoint(horizontal, meioVertical);
      if (!el || !(el === td || td.contains(el)))
        return `coberta em x=${Math.round(horizontal)} por ${(el as HTMLElement | null)?.closest("td")?.dataset.celCol ?? el?.tagName}`;
    }
    return null;
  }, col);
}

async function main() {
  await semear();
  // O Edge instalado na máquina (mesmo motor do Chrome): dispensa o `npx playwright install`.
  const browser = await chromium.launch({ channel: process.env.E2E_CANAL ?? "msedge" });
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 700 } });
  const page = await ctx.newPage();
  page.on("pageerror", (erro) => console.log("  [erro na página]", erro.message));
  try {
    await page.goto(`${BASE}/login`, { waitUntil: "load", timeout: 120_000 });
    await page.waitForTimeout(3000);
    await page.fill("#username", LOGIN, { timeout: 60_000 });
    await page.fill("#password", SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.waitForTimeout(15_000);
    if (!(await ctx.cookies()).find((cookie) => cookie.name === "sg_sessao"))
      throw new Error("login falhou");
    await page.goto(`${BASE}/conexos`, { waitUntil: "load", timeout: 120_000 });
    await page.locator(`td[data-cel-linha="0"][data-cel-col="id"]`).waitFor({ timeout: 90_000 });
    await page.waitForTimeout(1500);
    if (process.env.E2E_FOTO) {
      await page.screenshot({ path: process.env.E2E_FOTO });
      console.log(
        "cabeçalhos:",
        (
          await page.$$eval("th[data-col-id]", (cabecalhos) =>
            cabecalhos.map((cabecalho) => (cabecalho as HTMLElement).dataset.colId),
          )
        ).join(", "),
      );
    }

    const ordem = await page.$$eval(`td[data-cel-linha="0"][data-cel-col]`, (tds) =>
      tds.map((celula) => (celula as HTMLElement).dataset.celCol!),
    );
    const iObra = ordem.indexOf("produto");
    const iPart = ordem.indexOf("participante");
    if (iObra < 0 || iPart < 0 || iPart - iObra < 3)
      throw new Error(
        `layout inesperado: Obra em ${iObra}, Participante em ${iPart}; colunas: ${ordem.join(", ")}`,
      );
    const inicio = iObra + 1;
    const fim = Math.min(ordem.length - 1, iPart + 4);
    console.log(
      `\nColunas entre Obra e Participante: ${iPart - iObra - 1}; trajeto de "${ordem[inicio]}" até "${ordem[fim]}"`,
    );

    await page.locator(`td[data-cel-linha="0"][data-cel-col="${ordem[inicio]}"]`).click();
    await page.waitForTimeout(300);

    const ruinsDireita: string[] = [];
    for (let i = inicio + 1; i <= fim; i++) {
      await page.keyboard.press("ArrowRight");
      await page.waitForTimeout(250);
      const problema = await problemaDeVisibilidade(page, ordem[i]);
      if (problema) ruinsDireita.push(`${ordem[i]}: ${problema}`);
    }
    diga(
      !ruinsDireita.length,
      "seta → : toda célula ativa fica inteira à vista",
      ruinsDireita.join(" | "),
    );

    const ruinsEsquerda: string[] = [];
    for (let i = fim - 1; i >= inicio; i--) {
      await page.keyboard.press("ArrowLeft");
      await page.waitForTimeout(250);
      const problema = await problemaDeVisibilidade(page, ordem[i]);
      if (problema) ruinsEsquerda.push(`${ordem[i]}: ${problema}`);
    }
    diga(
      !ruinsEsquerda.length,
      "seta ← : toda célula ativa fica inteira à vista",
      ruinsEsquerda.join(" | "),
    );
  } finally {
    await browser.close();
    await limpar();
    await (await getPool()).close();
  }
  console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
  process.exit(falhas ? 1 : 0);
}

main().catch(async (erro) => {
  console.error(erro);
  await limpar();
  process.exit(1);
});
