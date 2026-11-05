/**
 * Rateio entre herdeiros, de ponta a ponta (1.4.11).
 *
 *   npx tsx --env-file=.env scripts/verificar-rateio-e2e.ts [baseUrl] [VENDA|REEXIBICAO]
 *
 * O padrão é a porta do `npm start`; em desenvolvimento passe
 * `http://localhost:5173`.
 *
 * Confere, pela tela, os três defeitos que o cliente encontrou:
 *   1. as linhas novas aparecem na grade sem sair da tela;
 *   2. o D.C. de cada herdeiro é o percentual dele do original (antes,
 *      multiplicava);
 *   3. o herdeiro é o Participante da linha nova (antes, ia para o Papel);
 * e as travas novas: conexo "Pago" não pode ser rateado.
 *
 * Usa conexos e pessoas da base local, cria o próprio usuário e apaga, no fim,
 * tudo o que criou.
 */
import { chromium, type Page } from "playwright";
import { query, queryOne, execute, getPool } from "../src/db/client";

const BASE = process.argv[2] ?? "http://localhost:3100";
/** Opcional: VENDA ou REEXIBICAO, para escolher o conexo do teste por origem. */
const ORIGEM = process.argv[3]?.toUpperCase();
const LOGIN = "e2e-rateio";
const SENHA = "Rateio!2026#e2e";

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

async function semear() {
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  const [perfil] = await query<{ id: string }>(
    `select top (1) id from access_profiles order by len(permissions) desc`,
  );
  await execute(`delete from managed_users where login = @p0`, [LOGIN]);
  await execute(
    `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, 0, @p6, @p6)`,
    [
      nanoid(),
      "E2E Rateio",
      "rateio@local",
      LOGIN,
      await bcrypt.hash(SENHA, 12),
      perfil.id,
      new Date(),
    ],
  );
  await execute(`delete from user_preferences where user_id = @p0`, [LOGIN]);
}

const E_PAGO = `upper(isnull(sp.nome, N'')) = upper(N'Pago')`;

async function escolher() {
  const original = await queryOne<{ id: string; pessoaId: string; dc: number }>(
    `select top (1) c.id, c.pessoa_id as pessoaId, c.calc_dc_original as dc
       from conexos c left join situacoes_pagamento sp on sp.id = c.situacao_pagamento_id
      where c.pessoa_id is not null and c.calc_dc_original > 100 and not (${E_PAGO})
        and c.complemento_de_id is null
        and (@p0 is null or c.origem = @p0)
      order by c.id`,
    [ORIGEM ?? null],
  );
  const pago = await queryOne<{ id: string }>(
    `select top (1) c.id from conexos c join situacoes_pagamento sp on sp.id = c.situacao_pagamento_id
      where ${E_PAGO} order by c.id`,
  );
  if (!original || !pago) throw new Error("a base local não tem conexo aberto e pago para o teste");
  // Herdeiros: nomes que a busca devolve sozinhos (sem homônimo).
  const herdeiros = await query<{ id: string; nome: string }>(
    `select top (2) p.id, p.nome from pessoas p
      where p.id <> @p0 and len(p.nome) > 8 and p.nome like '[A-Z]%' and p.tipo_cadastro like 'PF%'
        and (select count(*) from pessoas q where q.nome = p.nome) = 1
      order by p.nome`,
    [original.pessoaId],
  );
  return { original, pago, herdeiros };
}

async function entrar(page: Page) {
  await page.goto(`${BASE}/login`, { waitUntil: "load", timeout: 120_000 });
  // Em `npm run dev` a primeira carga compila tudo: sem esperar a página
  // hidratar, o formulário é enviado pelo navegador em vez do React.
  await page.waitForLoadState("networkidle", { timeout: 120_000 });
  await page.waitForTimeout(3000);
  await page.fill("#username", LOGIN, { timeout: 60_000 });
  await page.fill("#password", SENHA);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 60_000 });
}

/** Abre a grade filtrada pelo ID e seleciona a linha dele. */
async function selecionar(page: Page, id: string) {
  const busca = page.locator('input[placeholder="Busca global..."]').first();
  await busca.fill(id);
  await busca.press("Enter");
  const linha = page.locator("tbody tr", {
    has: page.locator("td", { hasText: new RegExp(`^\\s*${id}\\s*$`) }),
  });
  await linha.first().waitFor({ timeout: 30_000 });
  await linha.first().getByRole("checkbox", { name: "Selecionar linha" }).click();
}

async function main() {
  await semear();
  const { original, pago, herdeiros } = await escolher();
  console.log(
    `Conexo ${original.id} (D.C. ${original.dc}); herdeiros ${herdeiros.map((h) => h.nome).join(" e ")}; pago ${pago.id}`,
  );
  const antes = new Set(
    (
      await query<{ id: string }>(`select id from conexos where complemento_de_id = @p0`, [
        original.id,
      ])
    ).map((r) => r.id),
  );

  const browser = await chromium
    .launch({ channel: "msedge" })
    .catch(() => chromium.launch({ channel: "chrome" }));
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const criados: string[] = [];
  try {
    await entrar(page);
    await page.goto(`${BASE}/conexos`, { waitUntil: "load", timeout: 120_000 });
    await page.locator('input[placeholder="Busca global..."]').first().waitFor({ timeout: 90_000 });

    // ── Conexo pago: o diálogo recusa ────────────────────────────────────────
    console.log("\nConexo pago");
    await selecionar(page, pago.id);
    await page.getByRole("button", { name: "Rateio herdeiros" }).click();
    const dlg = page.getByRole("dialog", { name: "Rateio para herdeiros" });
    await dlg.waitFor();
    diga(
      (await dlg.textContent())?.includes("já foi pago") === true,
      "mostra que o conexo está pago",
    );
    diga(
      await dlg.getByRole("button", { name: "Gerar rateio" }).isDisabled(),
      "botão Gerar rateio desabilitado",
    );
    await dlg.getByRole("button", { name: "Cancelar" }).click();
    await page
      .getByRole("button", { name: /Limpar seleção|Desmarcar/ })
      .first()
      .click()
      .catch(() => {});

    // ── Rateio 60/40 ─────────────────────────────────────────────────────────
    console.log("\nRateio 60% / 40%");
    await selecionar(page, original.id);
    await page.getByRole("button", { name: "Rateio herdeiros" }).click();
    await dlg.waitFor();
    // Primeira linha
    await dlg.locator("button", { hasText: "Buscar no cadastro" }).first().click();
    await page.getByPlaceholder("Buscar...").fill(herdeiros[0].nome);
    await page.locator("button", { hasText: herdeiros[0].nome }).last().click({ timeout: 20_000 });
    // Segunda linha (a primeira já não mostra "Buscar no cadastro")
    await dlg.locator("button", { hasText: "Buscar no cadastro" }).first().click();
    await page.getByPlaceholder("Buscar...").fill(herdeiros[1].nome);
    await page.locator("button", { hasText: herdeiros[1].nome }).last().click({ timeout: 20_000 });
    const pcts = dlg.locator('input[type="number"]');
    await pcts.nth(0).fill("60");
    await pcts.nth(1).fill("40");
    const gerar = dlg.getByRole("button", { name: "Gerar rateio" });
    diga(await gerar.isEnabled(), "Gerar rateio habilitado com 100% e herdeiros escolhidos");
    await gerar.click();
    await page
      .getByText(/criados pelo rateio/)
      .first()
      .waitFor({ timeout: 60_000 });
    diga(true, "aviso de sucesso");

    const novos = (
      await query<{ id: string; pessoaId: string; dc: number; papel: string | null }>(
        `select id, pessoa_id as pessoaId, calc_dc_original as dc, papel
           from conexos where complemento_de_id = @p0 order by id`,
        [original.id],
      )
    ).filter((r) => !antes.has(r.id));
    criados.push(...novos.map((n) => n.id));
    diga(novos.length === 2, "duas linhas novas gravadas", String(novos.length));

    // 1. Aparecem na grade sem recarregar
    for (const n of novos) {
      const visivel = await page
        .locator("tbody td", { hasText: new RegExp(`^\\s*${n.id}\\s*$`) })
        .first()
        .isVisible()
        .catch(() => false);
      diga(visivel, `linha ${n.id} visível na grade sem sair da tela`);
    }

    // 2. D.C. dividido
    const papelOriginal = (
      await queryOne<{ papel: string | null }>(`select papel from conexos where id = @p0`, [
        original.id,
      ])
    )?.papel;
    const esperado = [0.6, 0.4];
    novos.forEach((n, i) => {
      const alvo = original.dc * esperado[i];
      diga(
        Math.abs(n.dc - alvo) < 0.011,
        `D.C. do herdeiro ${i + 1} = ${esperado[i] * 100}% do original`,
        `${n.dc} ≠ ${alvo.toFixed(2)}`,
      );
    });
    const soma = novos.reduce((a, n) => a + n.dc, 0);
    diga(
      Math.abs(soma - original.dc) < 0.011,
      "soma dos herdeiros = D.C. do original",
      `${soma} ≠ ${original.dc}`,
    );
    const dcOriginalDepois = (
      await queryOne<{ dc: number }>(`select calc_dc_original as dc from conexos where id = @p0`, [
        original.id,
      ])
    )?.dc;
    diga(dcOriginalDepois === original.dc, "o original não mudou");

    // 3. Herdeiro é o participante; papel mantido
    novos.forEach((n, i) => {
      diga(
        n.pessoaId === herdeiros[i].id,
        `participante da linha ${i + 1} é ${herdeiros[i].nome}`,
        n.pessoaId,
      );
      diga(n.papel === papelOriginal, `papel da linha ${i + 1} mantido`, String(n.papel));
    });
  } finally {
    await browser.close();
    if (criados.length) {
      const lista = criados.map((_, i) => `@p${i}`).join(", ");
      await execute(`delete from conexos where id in (${lista})`, criados);
    }
    await execute(`delete from user_preferences where user_id = @p0`, [LOGIN]);
    await execute(`delete from managed_users where login = @p0`, [LOGIN]);
    await (await getPool()).close();
  }
  console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
  process.exit(falhas ? 1 : 0);
}

main().catch(async (e) => {
  console.error(e);
  process.exit(1);
});
