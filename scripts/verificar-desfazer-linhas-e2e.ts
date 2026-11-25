/**
 * Cobra, no navegador, os quatro itens da 1.1.11 na grade de Conexos:
 *
 *   npx tsx --env-file=.env scripts/verificar-desfazer-linhas-e2e.ts [baseUrl]
 *
 *   - item 4: "Filtros de texto" abre com a lista COMPLETA e estreita ao digitar;
 *   - item 3: Ctrl+Z no CPF (o servidor formata — o desfazer não pode desistir);
 *   - item 1: copiar uma linha inteira e Ctrl+Shift+V cria um conexo NOVO,
 *             logo abaixo da copiada, com a barra "1 linha copiada";
 *   - item 2: excluir e Ctrl+Z (volta igual); Ctrl+Z da inclusão devolve o
 *             número; Ctrl+Y recria; outra pessoa mexeu → a pergunta.
 *
 * O padrão é a porta do `npm start`; em desenvolvimento passe
 * `http://localhost:5173`.
 *
 * ⚠️ Mexe em DADO REAL: o CPF do participante da 1ª linha (devolvido pelo
 * próprio Ctrl+Z, e pelo `finally` se o teste parar no meio). Os conexos
 * criados pelo teste são apagados no fim, e a numeração realinhada.
 */
import { chromium, type Page } from "playwright";
import { query, queryOne, execute, getPool } from "../src/db/client";
import { alinharSequenceDeConexos } from "../src/lib/conexos/sequencia-ids";

const BASE = process.argv[2] ?? "http://localhost:3100";
const LOGIN = "e2e-desfazer";
const VISAO_TESTE = "vs-e2e-desfazer";
const SENHA = "Desfazer!2026#e2e";

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

/** CPF válido ao acaso — para não colidir com o de outro cadastro. */
function cpfAleatorio(): string {
  const digitos = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10));
  const dv = (base: number[]) => {
    const soma = base.reduce(
      (acumulado, digito, i) => acumulado + digito * (base.length + 1 - i),
      0,
    );
    const resto = (soma * 10) % 11;
    return resto === 10 ? 0 : resto;
  };
  digitos.push(dv(digitos));
  digitos.push(dv(digitos));
  return digitos.join("");
}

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
    [nanoid(), "E2E Desfazer", "desfazer@local", LOGIN, hash, perfil.id, new Date()],
  );
  await execute(
    `insert into visoes_sistema (id, grid_id, nome, config, padrao, ordem, criado_por)
     values (@p0, 'conexos', @p1, @p2, 0, 9999, @p3)`,
    [
      VISAO_TESTE,
      "e2e desfazer (temporária)",
      JSON.stringify({
        filters: {},
        visibleCols: { id: true, papel: true, participante: true, participanteCpf: true },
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
const painel = (page: Page) => page.locator("[data-painel-filtro]");
const idNaLinha = async (page: Page, i: number) => (await celula(page, i, "id").innerText()).trim();
const existe = async (id: string) =>
  !!(await queryOne<{ id: string }>(`select id from conexos where id = @p0`, [id]));
const esperar = (page: Page, ms: number) => page.waitForTimeout(ms);

async function main() {
  await semear();
  const browser = await chromium.launch({ channel: "msedge" });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 800 } });
  const page = await ctx.newPage();
  page.on("pageerror", (erro) => console.log("  [erro na página]", erro.message));
  page.on("console", (mensagem) => {
    if (mensagem.type() === "error") console.log("  [console]", mensagem.text().slice(0, 400));
  });

  const criados = new Set<string>();
  let cpfGuardado: { pessoaId: string; cpf: string | null } | null = null;
  try {
    await page.goto(`${BASE}/login`, { waitUntil: "load", timeout: 120_000 });
    await esperar(page, 3000);
    await page.fill("#username", LOGIN, { timeout: 60_000 });
    await page.fill("#password", SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await esperar(page, 15_000);
    if (!(await ctx.cookies()).find((cookie) => cookie.name === "sg_sessao"))
      throw new Error("login falhou");
    await page.goto(`${BASE}/conexos`, { waitUntil: "load", timeout: 120_000 });
    await celula(page, 0, "id").waitFor({ timeout: 90_000 });

    // ── Item 4: filtro de texto já com a lista ──────────────────────────────
    console.log("\nFiltros de texto (item 4)");
    await cabecalho(page, "participante").locator("[data-filtro-coluna]").click();
    await painel(page).waitFor();
    await painel(page).getByText("Filtros de texto").click();
    const previa = painel(page).locator("[data-previa-filtro]");
    await previa.locator("[data-previa-resumo]").waitFor({ timeout: 30_000 });
    const resumo0 = await previa.locator("[data-previa-resumo]").innerText();
    const itens0 = await previa.locator("li").count();
    diga(
      /^(Todos os|Os primeiros) /.test(resumo0) && itens0 > 1,
      "sem digitar nada, a prévia já traz a lista completa",
      `${resumo0} (${itens0})`,
    );
    const primeiro = (await previa.locator("li span.truncate").first().innerText()).trim();
    const trecho = primeiro.slice(0, 3);
    await painel(page).locator("input.h-8").first().fill(trecho);
    await esperar(page, 1500);
    const resumo1 = await previa.locator("[data-previa-resumo]").innerText();
    const itens1 = await previa.locator("li span.truncate").allInnerTexts();
    diga(
      /atende/.test(resumo1) &&
        itens1.length > 0 &&
        itens1.every((item) => item.toLowerCase().includes(trecho.toLowerCase())),
      `ao digitar "${trecho}", a lista estreita`,
      `${resumo1} · ${itens1.slice(0, 4).join(" | ")}`,
    );
    diga((await previa.locator("mark").count()) > 0, "o trecho digitado vem destacado");
    await painel(page).locator("input.h-8").first().fill("");
    await esperar(page, 800);
    diga(
      /^(Todos os|Os primeiros) /.test(await previa.locator("[data-previa-resumo]").innerText()),
      "apagar o texto volta à lista completa",
    );
    await page.keyboard.press("Escape");
    await esperar(page, 500);

    // ── Item 3: Ctrl+Z no CPF ───────────────────────────────────────────────
    console.log("\nCtrl+Z no CPF (item 3)");
    const idCpf = await idNaLinha(page, 0);
    const pessoa = await queryOne<{ pessoaId: string; cpf: string | null }>(
      `select p.id as pessoaId, p.cpf from conexos c join pessoas p on p.id = c.pessoa_id where c.id = @p0`,
      [idCpf],
    );
    if (!pessoa) {
      diga(false, `o conexo ${idCpf} tem participante`);
    } else {
      cpfGuardado = pessoa;
      const novoCpf = cpfAleatorio();
      // O editor só abre depois da reserva da célula (presença) — espera por
      // ele, e não por um tempo fixo.
      const editor = celula(page, 0, "participanteCpf").locator("input");
      for (let i = 0; i < 3 && !(await editor.count()); i++) {
        await celula(page, 0, "participanteCpf").dblclick();
        await editor.waitFor({ timeout: 5000 }).catch(() => {});
      }
      await editor.fill(novoCpf);
      await page.keyboard.press("Enter");
      await esperar(page, 4000);
      const erro = page.locator("[data-sonner-toast][data-type=error]");
      if (await erro.count()) console.log("  [aviso de erro]", await erro.first().innerText());
      const gravado = await queryOne<{ cpf: string | null }>(
        `select cpf from pessoas where id = @p0`,
        [pessoa.pessoaId],
      );
      diga(
        gravado?.cpf === novoCpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4"),
        "o CPF digitado sem pontos foi gravado formatado",
        String(gravado?.cpf),
      );
      await page.keyboard.press("Control+z");
      await esperar(page, 4000);
      const voltou = await queryOne<{ cpf: string | null }>(
        `select cpf from pessoas where id = @p0`,
        [pessoa.pessoaId],
      );
      diga(
        (voltou?.cpf ?? "") === (pessoa.cpf ?? ""),
        "Ctrl+Z devolveu o CPF anterior",
        `${voltou?.cpf} ≠ ${pessoa.cpf}`,
      );
      diga(
        !(await page.getByText(/não foram desfeitas/).count()),
        "sem o aviso de 'alterada por outra pessoa'",
      );

      // 1.1.12: Ctrl+Z LOGO depois do Enter, com a gravação ainda a caminho.
      // Até a 1.1.11 o desfazer conferia contra a linha de antes da gravação,
      // dizia "alterada por outra pessoa" e não desfazia.
      for (let i = 0; i < 3 && !(await editor.count()); i++) {
        await celula(page, 0, "participanteCpf").dblclick();
        await editor.waitFor({ timeout: 5000 }).catch(() => {});
      }
      await editor.fill(cpfAleatorio());
      await page.keyboard.press("Enter");
      await page.waitForTimeout(150);
      await page.keyboard.press("Control+z");
      await esperar(page, 6000);
      const voltouRapido = await queryOne<{ cpf: string | null }>(
        `select cpf from pessoas where id = @p0`,
        [pessoa.pessoaId],
      );
      diga(
        (voltouRapido?.cpf ?? "") === (pessoa.cpf ?? ""),
        "Ctrl+Z logo depois do Enter também desfaz",
        `${voltouRapido?.cpf} ≠ ${pessoa.cpf}`,
      );
      diga(
        !(await page.getByText(/não foram desfeitas/).count()),
        "e sem o aviso de 'alterada por outra pessoa'",
      );
    }

    // ── Item 1: colar como nova linha ───────────────────────────────────────
    console.log("\nColar como novas linhas (item 1)");
    const origem = await idNaLinha(page, 1);
    const totalAntes = (await queryOne<{ n: number }>(`select count(*) as n from conexos`))!.n;
    await page.locator(`td[data-numero-linha="${origem}"]`).click();
    await page.keyboard.press("Control+c");
    await esperar(page, 400);
    const barra = page.locator("[data-barra-copiadas]");
    diga(await barra.isVisible(), "a barra '1 linha copiada' aparece");
    await page.keyboard.press("Control+Shift+V");
    await page.locator('tr[data-marca-linha="novo"]').first().waitFor({ timeout: 30_000 });
    await esperar(page, 1500);
    const novo = await idNaLinha(page, 2);
    criados.add(novo);
    diga(
      (await queryOne<{ n: number }>(`select count(*) as n from conexos`))!.n === totalAntes + 1,
      "um conexo novo no banco",
    );
    diga(
      novo !== origem && (await existe(novo)),
      `a linha logo abaixo da copiada é a nova (${novo})`,
    );
    const iguais = await queryOne<{ ok: number }>(
      `select case when isnull(a.papel, '') = isnull(b.papel, '')
                    and isnull(a.pessoa_id, '') = isnull(b.pessoa_id, '')
                    and a.produto_id = b.produto_id then 1 else 0 end as ok
         from conexos a, conexos b where a.id = @p0 and b.id = @p1`,
      [origem, novo],
    );
    diga(iguais?.ok === 1, "a nova é cópia da copiada (produto, pessoa, papel)");
    diga(
      (await page.locator('tr[data-marca-linha="novo"]').count()) === 1,
      "a nova está marcada em verde",
    );

    // ── Item 2a: Ctrl+Z da inclusão devolve o número; Ctrl+Y recria ─────────
    console.log("\nCtrl+Z e Ctrl+Y da inclusão (item 2)");
    await celula(page, 0, "papel").click();
    await page.keyboard.press("Control+z");
    await esperar(page, 4000);
    diga(!(await existe(novo)), "Ctrl+Z apagou o conexo incluído");
    const piso = await queryOne<{ v: number }>(
      `select convert(bigint, current_value) as v from sys.sequences where name = 'conexos_id_seq'`,
    );
    diga(
      Number(piso?.v) <= Number(novo),
      "o número voltou a ficar livre (a sequence recuou)",
      `${piso?.v} vs ${novo}`,
    );
    await page.keyboard.press("Control+y");
    await esperar(page, 4000);
    diga(await existe(novo), "Ctrl+Y recriou o conexo com o mesmo ID");

    // ── Item 2b: excluir e Ctrl+Z ───────────────────────────────────────────
    console.log("\nExcluir e Ctrl+Z (item 2)");
    const linhaNova = page.locator(`tr:has(td[data-numero-linha="${novo}"])`);
    await linhaNova.waitFor({ timeout: 20_000 });
    await linhaNova.getByRole("checkbox", { name: "Selecionar linha" }).click();
    await page.getByRole("button", { name: "Excluir", exact: true }).first().click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Excluir" }).click();
    await esperar(page, 4000);
    diga(!(await existe(novo)), "a exclusão apagou o conexo");
    diga(
      (await page.locator("[data-botao-desfazer] [data-desfazer]").isEnabled()) === true,
      "o botão Desfazer está ativo",
    );
    await page.locator("[data-historico-desfazer]").click();
    const hist = await page.locator("[data-item-historico]").allInnerTexts();
    diga(
      /exclusão de 1 conexo/i.test(hist[0] ?? "") && /inclusão de 1 conexo/i.test(hist[1] ?? ""),
      "o histórico lista a exclusão e, antes dela, a inclusão",
      hist.join(" | "),
    );
    await page.locator('[data-item-historico="0"]').click();
    await esperar(page, 4000);
    diga(await existe(novo), "desfazer pelo histórico restaurou o conexo, com o mesmo ID");
    diga(
      (await page.locator('tr[data-marca-linha="restaurado"]').count()) +
        (await page.locator('tr[data-marca-linha="novo"]').count()) >
        0,
      "a linha restaurada aparece marcada",
    );

    // ── Item 2c: outra pessoa mexeu → a pergunta ────────────────────────────
    console.log("\nInclusão alterada por outra pessoa (item 2)");
    await execute(
      `update conexos set papel = coalesce(papel, '') + ' (outra pessoa)', atualizado_em = sysdatetimeoffset() where id = @p0`,
      [novo],
    );
    await page.locator("[data-desfazer]").click();
    const pergunta = page.locator("[data-pergunta-inclusao]");
    await pergunta.waitFor({ timeout: 20_000 });
    diga((await pergunta.innerText()).includes(novo), "a pergunta diz qual conexo foi alterado");
    await pergunta.getByRole("button", { name: "Manter" }).click();
    await esperar(page, 1500);
    diga(await existe(novo), "Manter: nada foi apagado");
    await page.locator("[data-desfazer]").click();
    await pergunta.waitFor({ timeout: 20_000 });
    await pergunta.getByRole("button", { name: "Desfazer todos" }).click();
    await esperar(page, 4000);
    diga(!(await existe(novo)), "Desfazer todos: o conexo saiu");
  } finally {
    if (cpfGuardado) {
      await execute(`update pessoas set cpf = @p1 where id = @p0`, [
        cpfGuardado.pessoaId,
        cpfGuardado.cpf,
      ]);
    }
    for (const id of criados) {
      await execute(`delete from conexos where id = @p0`, [id]).catch(() => {});
      await execute(`delete from conexos_excluidos where id = @p0`, [id]).catch(() => {});
    }
    await alinharSequenceDeConexos().catch(() => {});
    await limpar();
    await browser.close();
    await (await getPool()).close();
  }
  console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
  process.exit(falhas ? 1 : 0);
}

main().catch((erro) => {
  console.error(erro);
  process.exit(1);
});
