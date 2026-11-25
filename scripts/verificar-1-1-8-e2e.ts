/**
 * Cobra, no navegador, os itens da 1.1.8 na grade de Conexos:
 *
 *   npx tsx --env-file=.env scripts/verificar-1-1-8-e2e.ts [baseUrl]
 *
 *   - item 4: com um filtro aplicado, editar uma célula tira a linha do filtro;
 *     o Ctrl+Z desfaz, a linha volta e aparece o aviso "saiu do filtro";
 *   - item 1: "Filtros de texto" mostram a prévia enquanto se digita, e a grade
 *     só muda no Aplicar;
 *   - item 2: a faixa de números seleciona linhas inteiras; Ctrl+C / Ctrl+V
 *     copiam e colam linhas, e um Ctrl+Z desfaz a colagem.
 *
 * O padrão é a porta do `npm start`; em desenvolvimento passe
 * `http://localhost:5173`.
 *
 * ⚠️ Mexe em DADO REAL (o papel de cinco linhas) — e devolve no
 * `finally`, inclusive `atualizado_em`.
 */
import { chromium, type Page } from "playwright";
import { query, execute, getPool } from "../src/db/client";
import { CONEXO_COLUMNS } from "../src/lib/conexos/columns-sql";

/** As únicas colunas que a visão de teste mostra. */
const VISIVEIS = ["id", "papel", "participante", "totalPagarVenda"];

/**
 * `visibleCols` da visão. Coluna AUSENTE do mapa conta como visível (a regra é
 * `!== false`), então todas entram com `false` e só as de `VISIVEIS` com `true`
 * — inclusive as colunas de usuário. Uma visão `{ id: true, … }` mostrava as 97.
 */
async function colunasVisiveis(): Promise<Record<string, boolean>> {
  const cf = await query<{ n: string }>(`select nome_tecnico as n from conexos_colunas_usuario`);
  const todas = [
    ...Object.keys(CONEXO_COLUMNS),
    ...cf.map((colunaUsuario) => `cf:${colunaUsuario.n}`),
  ];
  return Object.fromEntries(todas.map((id) => [id, VISIVEIS.includes(id)]));
}

const BASE = process.argv[2] ?? "http://localhost:3100";
const LOGIN = "e2e-1-1-8";
const VISAO_TESTE = "vs-e2e-1-1-8";
const SENHA = "Versao118!2026#e2e";
const MARCA = "E2E-FILTRO-118";

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

async function semear(filtros: Record<string, unknown>) {
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  const hash = await bcrypt.hash(SENHA, 12);
  const [perfil] = await query<{ id: string }>(
    `select top (1) id from access_profiles order by len(permissions) desc`,
  );
  if (!perfil) throw new Error("nenhum access_profile na base");
  await limpar();
  await execute(
    `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, 0, @p6, @p6)`,
    [nanoid(), "E2E 1.1.8", "v118@local", LOGIN, hash, perfil.id, new Date()],
  );
  await execute(
    `insert into visoes_sistema (id, grid_id, nome, config, padrao, ordem, criado_por)
     values (@p0, 'conexos', @p1, @p2, 0, 9999, @p3)`,
    [
      VISAO_TESTE,
      "e2e 1.1.8 (temporária)",
      JSON.stringify({
        filters: filtros,
        visibleCols: await colunasVisiveis(),
      }),
      LOGIN,
    ],
  );
  await execute(
    `insert into user_preferences (id, user_id, [key], value, updated_at)
     values (@p0, @p1, 'conexos:visao-atual:v1', @p2, sysdatetimeoffset())`,
    [`${LOGIN}:conexos:visao-atual:v1`, LOGIN, JSON.stringify(VISAO_TESTE)],
  );
}

async function limpar() {
  await execute(`delete from managed_users where login = @p0`, [LOGIN]).catch(() => {});
  await execute(`delete from user_preferences where user_id = @p0`, [LOGIN]).catch(() => {});
  await execute(`delete from visoes_sistema where id = @p0`, [VISAO_TESTE]).catch(() => {});
}

const celula = (page: Page, linha: number, col: string) =>
  page.locator(`td[data-cel-linha="${linha}"][data-cel-col="${col}"]`);

async function entrar(page: Page) {
  // Clicar antes da hidratação submete o <form> nativo e volta ao /login — e a
  // primeira carga do Vite em dev compila por dezenas de segundos. Tenta de novo.
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    await page.goto(`${BASE}/login`, { waitUntil: "load", timeout: 120_000 });
    await page.waitForTimeout(tentativa === 1 ? 8000 : 4000);
    await page.fill("#username", LOGIN, { timeout: 60_000 });
    await page.fill("#password", SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.waitForTimeout(10_000);
    if ((await page.context().cookies()).some((cookie) => cookie.name === "sg_sessao")) break;
    if (tentativa === 3) throw new Error("login falhou");
  }
  await page.goto(`${BASE}/conexos`, { waitUntil: "load", timeout: 120_000 });
}

async function main() {
  // As linhas de teste: as cinco primeiras da grade. A 1ª é marcada com um
  // papel único que o filtro da visão procura (item 4); a 2ª e a 3ª são as que
  // o item 2 copia, coladas sobre a 4ª e a 5ª.
  const cinco = await query<{ id: string; papel: string | null; v: string }>(
    `select top (5) id, papel, convert(varchar(33), atualizado_em, 127) as v
       from conexos order by id_ordem, id`,
  );
  if (cinco.length < 5) throw new Error("a base precisa de ao menos 5 conexos");
  const alvo = cinco[0];
  const guardados = cinco;
  await execute(`update conexos set papel = @p1 where id = @p0`, [alvo.id, MARCA]);
  await execute(`update conexos set papel = N'E2E-L1' where id = @p0`, [cinco[1].id]);
  await execute(`update conexos set papel = N'E2E-L2' where id = @p0`, [cinco[2].id]);
  await execute(`update conexos set papel = null where id in (@p0, @p1)`, [
    cinco[3].id,
    cinco[4].id,
  ]);
  await semear({ papel: { kind: "text", op: "equals", value: MARCA } });

  const browser = await chromium.launch({ channel: "msedge" });
  const ctx = await browser.newContext({
    viewport: { width: 1366, height: 700 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await ctx.newPage();
  page.on("pageerror", (erro) => console.log("  [erro na página]", erro.message));
  try {
    await entrar(page);

    // ── Item 4: Ctrl+Z com a linha fora do filtro ────────────────────────
    console.log("\nDesfazer com filtro (item 4)");
    await celula(page, 0, "papel").waitFor({ timeout: 90_000 });
    // O filtro da visão chega depois da primeira página: espera a grade assentar.
    let ids0: string[] = [];
    for (let i = 0; i < 30; i++) {
      ids0 = await page.locator('td[data-cel-col="id"]').allInnerTexts();
      if (ids0.length === 1) break;
      await page.waitForTimeout(1000);
    }
    diga(
      ids0.length === 1 && ids0[0].trim() === alvo.id,
      "o filtro mostra só a linha de teste",
      JSON.stringify(ids0.slice(0, 5)),
    );
    await celula(page, 0, "papel").dblclick();
    await celula(page, 0, "papel").locator("input").fill("E2E-OUTRO");
    await page.keyboard.press("Enter");
    // O aviso some sozinho: espera ele aparecer, em vez de olhar depois.
    const avisoSaiu = await page
      .getByText("não atende mais ao filtro")
      .first()
      .waitFor({ timeout: 15_000 })
      .then(() => true)
      .catch(() => false);
    await page.waitForTimeout(1500);
    const [gravado] = await query<{ papel: string }>(`select papel from conexos where id = @p0`, [
      alvo.id,
    ]);
    diga(gravado?.papel === "E2E-OUTRO", "a edição gravou", JSON.stringify(gravado));
    diga(
      (await page.locator('td[data-cel-col="id"]').count()) === 0,
      "a linha saiu da grade (não atende mais ao filtro)",
    );
    diga(avisoSaiu, 'aviso "não atende mais ao filtro"');
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(5000);
    const [desfeito] = await query<{ papel: string }>(`select papel from conexos where id = @p0`, [
      alvo.id,
    ]);
    diga(desfeito?.papel === MARCA, "Ctrl+Z devolveu o valor no banco", JSON.stringify(desfeito));
    diga((await page.locator('td[data-cel-col="id"]').count()) === 1, "a linha voltou ao filtro");

    // ── Item 1: prévia dos Filtros de texto ──────────────────────────────
    console.log("\nPrévia dos Filtros de texto (item 1)");
    await page
      .locator('[data-etiqueta-filtro="papel"]')
      .getByRole("button", { name: /Tirar/ })
      .click();
    await page.waitForTimeout(3000);
    const linhasAntes = await page.locator('td[data-cel-col="id"]').count();
    const nomes = (await page.locator('td[data-cel-col="participante"]').allInnerTexts())
      .map((texto) => texto.trim())
      .filter((texto) => texto.length >= 4 && texto !== "—");
    const termo = nomes[0].slice(1, 4);
    await page.locator('th[data-col-id="participante"]').locator("[data-filtro-coluna]").click();
    const painel = page.locator("[data-painel-filtro]");
    await painel.getByText("Filtros de texto").click();
    await painel.locator("input").first().fill(termo);
    await painel.locator("[data-previa-resumo]").waitFor({ timeout: 30_000 });
    const resumo = await painel.locator("[data-previa-resumo]").innerText();
    const itens = await painel.locator("[data-previa-filtro] li span.truncate").allInnerTexts();
    diga(/atende/.test(resumo), `a prévia mostra o resumo ("${resumo}")`, resumo);
    diga(
      itens.length > 0 && itens.every((texto) => texto.toLowerCase().includes(termo.toLowerCase())),
      `os valores da prévia contêm "${termo}"`,
      itens.slice(0, 5).join(" | "),
    );
    diga(
      (await page.locator('td[data-cel-col="id"]').count()) === linhasAntes,
      "a grade NÃO mudou antes do Aplicar",
    );
    await painel.getByRole("button", { name: "Aplicar" }).click();
    await page.waitForTimeout(3000);
    const naGrade = await page.locator('td[data-cel-col="participante"]').allInnerTexts();
    diga(
      naGrade.length > 0 &&
        naGrade.every((texto) => texto.toLowerCase().includes(termo.toLowerCase())),
      "depois do Aplicar, a grade mostra só o que a prévia mostrou",
      naGrade.slice(0, 5).join(" | "),
    );
    await page
      .locator('[data-etiqueta-filtro="participante"]')
      .getByRole("button", { name: /Tirar/ })
      .click();
    await page.waitForTimeout(3000);

    // ── Item 2: copiar e colar linhas inteiras ───────────────────────────
    console.log("\nCopiar e colar linhas inteiras (item 2)");
    // "Participante" sai da grade: colar linhas grava em toda coluna editável,
    // e essa altera o CADASTRO da pessoa — não é coisa para um teste mexer.
    await page.locator('th[data-col-id="participante"]').click({ button: "right" });
    await page.locator("[data-menu-grade]").getByText("Ocultar coluna").click();
    await page.waitForTimeout(800);
    const quatro = cinco.slice(1).map((coluna) => coluna.id);
    // TRAVA: colar linhas inteiras grava em TODA coluna editável visível. Se a
    // grade não estiver só com as colunas esperadas, o teste para aqui em vez
    // de gravar em cadastro (obra, contrato, pessoa) de dado real.
    const naTela = (await page
      .locator("th[data-col-id]")
      .evaluateAll((ths) =>
        ths.map((cabecalho) => cabecalho.getAttribute("data-col-id")),
      )) as string[];
    const esperadas = VISIVEIS.filter((coluna) => coluna !== "participante");
    if (
      naTela.length !== esperadas.length ||
      !esperadas.every((coluna) => naTela.includes(coluna))
    ) {
      throw new Error(`grade com colunas inesperadas, colagem abortada: ${naTela.join(", ")}`);
    }
    const numero = (i: number) => page.locator(`td[data-numero-linha="${quatro[i]}"]`);
    diga((await numero(0).innerText()).trim() === "2", "a faixa numera as linhas (2ª = 2)");
    await numero(0).click();
    await numero(1).click({ modifiers: ["Shift"] });
    await page.waitForTimeout(300);
    const selecionadas = await page.locator('td[data-na-selecao="1"]').count();
    const colunasVisiveis = await page.locator("th[data-col-id]").count();
    diga(
      selecionadas === 2 * colunasVisiveis,
      `Shift+clique seleciona 2 linhas inteiras (${colunasVisiveis} colunas)`,
      `${selecionadas} células marcadas`,
    );
    await page.keyboard.press("Control+c");
    const copiado = (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r/g, "");
    const linhasCopiadas = copiado.split("\n").filter(Boolean);
    diga(
      linhasCopiadas.length === 2 &&
        linhasCopiadas[0].split("\t").length === colunasVisiveis &&
        linhasCopiadas[0].includes("E2E-L1") &&
        linhasCopiadas[1].includes("E2E-L2"),
      "Ctrl+C copia as 2 linhas com todas as colunas visíveis",
      JSON.stringify(copiado),
    );
    await numero(2).click();
    await page.keyboard.press("Control+v");
    const avisoFora = await page
      .getByText(/em coluna calculada ou só de leitura/)
      .first()
      .waitFor({ timeout: 15_000 })
      .then(() => true)
      .catch(() => false);
    // Espera o banco (até 30 s), e não 4 s fixos: numa máquina carregada o
    // Ctrl+Z abaixo chegava antes de a colagem entrar na pilha do desfazer.
    let colados: { id: string; papel: string | null }[] = [];
    const papelDe = (id: string) => colados.find((colado) => colado.id === id)?.papel;
    for (let i = 0; i < 60; i++) {
      colados = await query<{ id: string; papel: string | null }>(
        `select id, papel from conexos where id in (@p0, @p1)`,
        [quatro[2], quatro[3]],
      );
      if (papelDe(quatro[2]) === "E2E-L1" && papelDe(quatro[3]) === "E2E-L2") break;
      await page.waitForTimeout(500);
    }
    await page.waitForTimeout(1500);
    diga(
      papelDe(quatro[2]) === "E2E-L1" && papelDe(quatro[3]) === "E2E-L2",
      "Ctrl+V na 3ª linha gravou as 2 linhas a partir dela",
      JSON.stringify(colados),
    );
    diga(avisoFora, "o aviso diz que ID e calculadas ficaram de fora");
    await page.keyboard.press("Control+z");
    let desfeitos: { id: string; papel: string | null }[] = [];
    for (let i = 0; i < 60; i++) {
      desfeitos = await query<{ id: string; papel: string | null }>(
        `select id, papel from conexos where id in (@p0, @p1)`,
        [quatro[2], quatro[3]],
      );
      if (desfeitos.every((conexo) => (conexo.papel ?? "") === "")) break;
      await page.waitForTimeout(500);
    }
    diga(
      desfeitos.every((conexo) => (conexo.papel ?? "") === ""),
      "um Ctrl+Z desfaz a colagem das linhas inteira",
      JSON.stringify(desfeitos),
    );
    await page.keyboard.press("Escape");
    await celula(page, 1, "papel").click();
    await page.keyboard.press("Shift+Space");
    await page.waitForTimeout(300);
    diga(
      (await page.locator('td[data-na-selecao="1"]').count()) === colunasVisiveis,
      "Shift+Espaço seleciona a linha da célula ativa",
    );
  } catch (erro) {
    const foto = process.env.FOTO_FALHA;
    if (foto) await page.screenshot({ path: foto }).catch(() => {});
    throw erro;
  } finally {
    for (const guardado of guardados) {
      await execute(
        `update conexos set papel = @p1, atualizado_em = convert(datetimeoffset(3), @p2, 127) where id = @p0`,
        [guardado.id, guardado.papel, guardado.v],
      ).catch((erro) => console.log("  ! falha ao devolver", guardado.id, erro));
    }
    await browser.close();
    await limpar();
    await getPool()
      .then((pool) => pool.close())
      .catch(() => {});
  }
  console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
  process.exit(falhas ? 1 : 0);
}

main().catch((erro) => {
  console.error(erro);
  process.exit(1);
});
