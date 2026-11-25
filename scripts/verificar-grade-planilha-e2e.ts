/**
 * Cobra, no navegador, o que a 1.1.7 trouxe para a grade de Conexos:
 *
 *   npx tsx --env-file=.env scripts/verificar-grade-planilha-e2e.ts [baseUrl]
 *
 *   - item 7: filtro com várias condições cabe na tela (Aplicar visível);
 *   - item 3: lista de valores do filtro, com pesquisa, filtra a grade;
 *   - item 8: coluna filtrada marcada no cabeçalho + etiqueta acima da grade;
 *   - item 6: clique no cabeçalho SELECIONA a coluna, não ordena;
 *   - item 5: Ctrl+C / Ctrl+V de um bloco, gravando no banco;
 *   - item 4: Ctrl+Z desfaz a colagem inteira (o banco volta ao que era);
 *   - item 10: ocultar pelo botão direito sem a visão ficar "(alterada)";
 *   - item 9: CPF do participante deixou de ser "somente leitura".
 *
 * O padrão é a porta do `npm start`; em desenvolvimento passe
 * `http://localhost:5173`.
 *
 * ⚠️ Mexe em DADO REAL (o papel de duas linhas) — e devolve. O Ctrl+Z é o
 * próprio teste da devolução; o `finally` regrava o que tinha sido guardado,
 * inclusive `atualizado_em`, para o caso de o teste parar no meio.
 */
import { chromium, type Page } from "playwright";
import { query, execute, getPool } from "../src/db/client";

const BASE = process.argv[2] ?? "http://localhost:3100";
const LOGIN = "e2e-planilha";
const VISAO_TESTE = "vs-e2e-planilha";
const SENHA = "Planilha!2026#e2e";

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
  await limpar();
  await execute(
    `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, 0, @p6, @p6)`,
    [nanoid(), "E2E Planilha", "planilha@local", LOGIN, hash, perfil.id, new Date()],
  );
  await execute(
    `insert into visoes_sistema (id, grid_id, nome, config, padrao, ordem, criado_por)
     values (@p0, 'conexos', @p1, @p2, 0, 9999, @p3)`,
    [
      VISAO_TESTE,
      "e2e planilha (temporária)",
      JSON.stringify({
        filters: {},
        visibleCols: {
          id: true,
          papel: true,
          participante: true,
          participanteCpf: true,
          tipoObra: true,
          totalPagoElenco: true,
          dataInicioGravacao: true,
        },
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
const cabecalho = (page: Page, col: string) => page.locator(`th[data-col-id="${col}"]`);

async function esperarGrade(page: Page) {
  await celula(page, 0, "id").waitFor({ timeout: 90_000 });
}

/** O painel do filtro aberto. */
const painel = (page: Page) => page.locator("[data-painel-filtro]");

async function main() {
  await semear();
  const browser = await chromium.launch({ channel: "msedge" });
  const ctx = await browser.newContext({
    viewport: { width: 1366, height: 700 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await ctx.newPage();
  page.on("pageerror", (erro) => console.log("  [erro na página]", erro.message));
  page.on("console", (mensagem) => {
    if (mensagem.type() === "error") console.log("  [console]", mensagem.text().slice(0, 400));
  });

  const guardados: { id: string; papel: string | null; v: string }[] = [];
  // O filtro por lista de NÚMERO usa a coluna "Total pago elenco". Nas cargas
  // recentes ela vem vazia em todos os conexos, e a lista só tinha "(Vazias)":
  // o roteiro escolhia `undefined` e reprovava por falta de dado, não por
  // defeito. Sem nenhum valor na base, três conexos recebem um valor
  // temporário, devolvido no fim.
  const comTotalPago: string[] = [];
  const [{ n: jaTem }] = await query<{ n: number }>(
    `select count(*) as n from conexos where total_pago_aplicacao_elenco is not null`,
  );
  if (Number(jaTem) === 0) {
    const cobaias = await query<{ id: string }>(
      `select top 3 id from conexos order by len(id), id`,
    );
    for (const [i, cobaia] of cobaias.entries()) {
      await execute(`update conexos set total_pago_aplicacao_elenco = @p1 where id = @p0`, [
        cobaia.id,
        [1234.5, 2345.75, 3456][i],
      ]);
      comTotalPago.push(cobaia.id);
    }
  }
  try {
    await page.goto(`${BASE}/login`, { waitUntil: "load", timeout: 120_000 });
    // Clicar antes da hidratação submete o <form> nativo e volta ao /login.
    await page.waitForTimeout(3000);
    await page.fill("#username", LOGIN, { timeout: 60_000 });
    await page.fill("#password", SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.waitForTimeout(15_000);
    if (!(await ctx.cookies()).find((cookie) => cookie.name === "sg_sessao"))
      throw new Error("login falhou");
    await page.goto(`${BASE}/conexos`, { waitUntil: "load", timeout: 120_000 });
    await esperarGrade(page);

    // ── Item 7: três condições, e o Aplicar continua à vista ──────────────
    console.log("\nFiltro com várias condições (item 7)");
    await cabecalho(page, "totalPagoElenco").locator("[data-filtro-coluna]").click();
    await painel(page).waitFor();
    await painel(page).getByText("Filtros de número").click();
    for (let i = 0; i < 3; i++) await painel(page).getByText("Adicionar expressão").click();
    const aplicar = painel(page).getByRole("button", { name: "Aplicar" });
    const caixa = await aplicar.boundingBox();
    diga(
      !!caixa && caixa.y + caixa.height <= 700,
      "Aplicar visível com 4 condições",
      JSON.stringify(caixa),
    );
    const ultima = painel(page).locator('[data-expressao="4"]');
    await ultima.scrollIntoViewIfNeeded();
    const cx = await ultima.boundingBox();
    diga(
      !!cx && cx.y + cx.height <= 700,
      "a 4ª condição alcança a tela pela rolagem",
      JSON.stringify(cx),
    );
    await page.keyboard.press("Escape");

    // ── Item 3 + 8: lista de valores ──────────────────────────────────────
    console.log("\nLista de valores do filtro (itens 3 e 8)");
    await cabecalho(page, "tipoObra").locator("[data-filtro-coluna]").click();
    const lista = painel(page).locator("[data-lista-valores]");
    await lista.locator("label").first().waitFor({ timeout: 30_000 });
    const rotulos = (await lista.locator("label span.truncate").allInnerTexts()).filter(
      (rotulo) => rotulo !== "(Vazias)",
    );
    diga(rotulos.length > 0, "a lista trouxe valores", "lista vazia");
    const alvo = rotulos[0];
    // A pesquisa vai ao servidor: espera a lista refletir o texto, e não um
    // tempo fixo. Com 900 ms fixos, numa máquina carregada a lista ainda era
    // a de antes — e o Aplicar logo abaixo filtrava pelos valores errados.
    const listaReflete = async (texto: string) => {
      const trecho = texto.toLowerCase();
      for (let i = 0; i < 40; i++) {
        const visiveis = await lista.locator("label span.truncate").allInnerTexts();
        if (
          visiveis.length &&
          visiveis.every(
            (rotulo) => rotulo === "(Selecionar tudo)" || rotulo.toLowerCase().includes(trecho),
          )
        )
          return visiveis;
        await page.waitForTimeout(250);
      }
      return lista.locator("label span.truncate").allInnerTexts();
    };
    await painel(page).getByPlaceholder("Pesquisar valores…").fill(alvo.slice(0, 4));
    const filtrados = (await listaReflete(alvo.slice(0, 4))).filter(
      (rotulo) => rotulo !== "(Selecionar tudo)",
    );
    diga(
      filtrados.length > 0 &&
        filtrados.every((rotulo) => rotulo.toLowerCase().includes(alvo.slice(0, 4).toLowerCase())),
      "a pesquisa filtra a lista",
      filtrados.join(" | "),
    );
    await painel(page).getByPlaceholder("Pesquisar valores…").fill(alvo);
    await listaReflete(alvo);
    await painel(page).getByRole("button", { name: "Aplicar" }).click();
    await page.waitForTimeout(2500);
    await esperarGrade(page);
    // A grade troca as linhas quando a consulta filtrada volta: numa máquina
    // carregada, 2,5 s ainda mostravam as de antes. Espera refletir (até 30 s).
    let tipos: string[] = [];
    for (let i = 0; i < 60; i++) {
      tipos = await page.locator('td[data-cel-col="tipoObra"]').allInnerTexts();
      if (tipos.length && tipos.every((tipo) => tipo.trim() === alvo)) break;
      await page.waitForTimeout(500);
    }
    diga(
      tipos.length > 0 && tipos.every((tipo) => tipo.trim() === alvo),
      `a grade mostra só "${alvo}"`,
      [...new Set(tipos)].join(" | "),
    );
    diga(
      (await cabecalho(page, "tipoObra").getAttribute("data-coluna-filtrada")) === "1",
      "cabeçalho marcado como filtrado",
    );
    diga(
      await page.locator('[data-etiqueta-filtro="tipoObra"]').isVisible(),
      "etiqueta do filtro acima da grade",
    );
    await page
      .locator('[data-etiqueta-filtro="tipoObra"]')
      .getByRole("button", { name: /Tirar/ })
      .click();
    await page.waitForTimeout(2500);
    diga(
      !(await page.locator('[data-etiqueta-filtro="tipoObra"]').count()),
      "o ✕ da etiqueta tira o filtro",
    );

    // Número e data: a chave da lista (decimal canônico, AAAA-MM-DD) tem de
    // casar com o filtro do servidor — é onde uma conversão errada apareceria.
    for (const [col, nome] of [
      ["totalPagoElenco", "número"],
      ["dataInicioGravacao", "data"],
    ] as const) {
      await cabecalho(page, col).locator("[data-filtro-coluna]").click();
      const listaValores = painel(page).locator("[data-lista-valores]");
      await listaValores.locator("label").first().waitFor({ timeout: 30_000 });
      // Data vem agrupada por ano: abre o primeiro ano para ver os dias.
      if (col === "dataInicioGravacao") {
        await listaValores
          .getByRole("button", { name: /Expandir/ })
          .first()
          .click();
      }
      const valores = (await listaValores.locator("label span.truncate").allInnerTexts()).filter(
        (rotulo) => rotulo !== "(Vazias)",
      );
      const escolhido = valores[0];
      // Desmarca tudo e marca só o escolhido.
      await listaValores.locator("text=(Selecionar tudo)").click();
      await listaValores
        .locator("label", { hasText: escolhido })
        .first()
        .locator("button[role=checkbox]")
        .click();
      await painel(page).getByRole("button", { name: "Aplicar" }).click();
      await page.waitForTimeout(2500);
      await esperarGrade(page);
      // Mesma espera do filtro de Tipo de obra: até 30 s para a grade refletir.
      let vistos: string[] = [];
      for (let i = 0; i < 60; i++) {
        vistos = await page.locator(`td[data-cel-col="${col}"]`).allInnerTexts();
        if (vistos.length && vistos.every((valor) => valor.trim() === escolhido)) break;
        await page.waitForTimeout(500);
      }
      diga(
        vistos.length > 0 && vistos.every((valor) => valor.trim() === escolhido),
        `lista de ${nome}: a grade mostra só "${escolhido}"`,
        [...new Set(vistos)].slice(0, 5).join(" | "),
      );
      await page
        .locator(`[data-etiqueta-filtro="${col}"]`)
        .getByRole("button", { name: /Tirar/ })
        .click();
      await page.waitForTimeout(2000);
    }

    // ── Item 6: clique no cabeçalho seleciona ─────────────────────────────
    console.log("\nSeleção de coluna (item 6)");
    const idsAntes = await page.locator('td[data-cel-col="id"]').allInnerTexts();
    await cabecalho(page, "papel").locator("span[role=button]").first().click();
    await page.waitForTimeout(800);
    diga(
      (await cabecalho(page, "papel").getAttribute("data-coluna-selecionada")) === "1",
      "a coluna ficou selecionada",
    );
    const idsDepois = await page.locator('td[data-cel-col="id"]').allInnerTexts();
    diga(idsAntes.join() === idsDepois.join(), "o clique não ordenou a grade");
    diga(
      await page.locator("[data-status-selecao]").isVisible(),
      "barra de status (contagem) aparece com a coluna selecionada",
    );

    // ── Itens 5 e 4: copiar, colar e desfazer ─────────────────────────────
    console.log("\nCopiar, colar e desfazer (itens 5 e 4)");
    const id0 = (await celula(page, 0, "id").innerText()).trim();
    const id1 = (await celula(page, 1, "id").innerText()).trim();
    const id2 = (await celula(page, 2, "id").innerText()).trim();
    const ids = [id0, id1, id2];
    for (const linha of await query<{ id: string; papel: string | null; v: string }>(
      `select id, papel, convert(varchar(33), atualizado_em, 127) as v from conexos where id in (@p0, @p1, @p2)`,
      ids,
    ))
      guardados.push(linha);

    // Copia o ID das linhas 0 e 1 (bloco 2×1)…
    await celula(page, 0, "id").click();
    await celula(page, 1, "id").click({ modifiers: ["Shift"] });
    await page.keyboard.press("Control+c");
    const copiado = await page.evaluate(() => navigator.clipboard.readText());
    diga(
      copiado.replace(/\r/g, "") === `${id0}\n${id1}`,
      "Ctrl+C copia o bloco no formato do Excel",
      JSON.stringify(copiado),
    );
    // …e cola no Papel das linhas 1 e 2.
    await celula(page, 1, "papel").click();
    await page.keyboard.press("Control+v");
    // Espera o banco (até 30 s), e não 4 s fixos: numa máquina carregada a
    // colagem ainda não tinha gravado, e o Ctrl+Z logo abaixo chegava antes de
    // ela entrar na pilha do desfazer.
    let depois: { id: string; papel: string | null }[] = [];
    const papelDe = (id: string) => depois.find((linha) => linha.id === id)?.papel;
    for (let i = 0; i < 60; i++) {
      depois = await query<{ id: string; papel: string | null }>(
        `select id, papel from conexos where id in (@p0, @p1)`,
        [id1, id2],
      );
      if (papelDe(id1) === id0 && papelDe(id2) === id1) break;
      await page.waitForTimeout(500);
    }
    // A pilha recebe a colagem quando a gravação volta à tela.
    await page.waitForTimeout(1500);
    diga(
      papelDe(id1) === id0 && papelDe(id2) === id1,
      "Ctrl+V gravou o bloco no banco",
      JSON.stringify(depois),
    );
    await page.keyboard.press("Control+z");
    // O desfazer grava célula a célula: numa máquina carregada, 4 s fixos
    // pegavam a 1ª já devolvida e a 2ª ainda não. Espera o banco (até 30 s).
    const original = (id: string) => guardados.find((guardado) => guardado.id === id)?.papel ?? "";
    let desfeito: { id: string; papel: string | null }[] = [];
    for (let i = 0; i < 60; i++) {
      desfeito = await query<{ id: string; papel: string | null }>(
        `select id, papel from conexos where id in (@p0, @p1)`,
        [id1, id2],
      );
      if (desfeito.every((linha) => (linha.papel ?? "") === original(linha.id))) break;
      await page.waitForTimeout(500);
    }
    diga(
      desfeito.every((linha) => (linha.papel ?? "") === original(linha.id)),
      "Ctrl+Z devolveu o valor anterior das duas células",
      JSON.stringify(desfeito),
    );

    // ── Item 10: ocultar sem alterar a visão ──────────────────────────────
    console.log("\nOcultar e reexibir (item 10)");
    await cabecalho(page, "tipoObra").click({ button: "right" });
    await page.locator("[data-menu-grade]").getByText("Ocultar coluna").click();
    await page.waitForTimeout(800);
    diga(!(await cabecalho(page, "tipoObra").count()), "a coluna saiu da grade");
    diga(
      (await page.locator("[data-marca-ocultas]").count()) > 0,
      "a marca de coluna oculta aparece",
    );
    diga(!(await page.getByText("(alterada)").count()), 'a visão NÃO ficou "(alterada)"');
    await page
      .locator("[data-etiqueta-ocultas]")
      .getByRole("button", { name: "Reexibir todas" })
      .click();
    await page.waitForTimeout(800);
    diga(
      (await cabecalho(page, "tipoObra").count()) === 1,
      "Reexibir todas traz a coluna de volta",
    );

    // ── Item 9: CPF editável ──────────────────────────────────────────────
    console.log("\nCPF editável (item 9)");
    await celula(page, 0, "participanteCpf").click();
    await page.waitForTimeout(300);
    diga(
      !(await page.locator("[data-barra-valor]").getByText("somente leitura").count()),
      "a barra de valor não diz mais 'somente leitura'",
    );
    diga(
      await page.locator("[data-aviso-edicao]").isVisible(),
      "a barra avisa que altera o cadastro da pessoa",
    );
  } catch (erro) {
    // Foto da tela no momento da falha: sem ela, "esperei e não veio" não diz nada.
    const foto = process.env.FOTO_FALHA;
    if (foto) await page.screenshot({ path: foto }).catch(() => {});
    throw erro;
  } finally {
    for (const id of comTotalPago)
      await execute(`update conexos set total_pago_aplicacao_elenco = null where id = @p0`, [
        id,
      ]).catch((erro) => console.log("  ! falha ao devolver o total pago de", id, erro));
    // Devolve o papel e a versão das linhas tocadas, haja o que houver.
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
