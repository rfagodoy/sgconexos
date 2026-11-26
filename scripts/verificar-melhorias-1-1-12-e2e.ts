/**
 * Cobra, no navegador, a tela de confirmação da importação e a Auditoria da
 * 1.1.12:
 *
 *   npx tsx --env-file=.env scripts/verificar-melhorias-1-1-12-e2e.ts [baseUrl]
 *
 *   - Confirmar importação (painel com filtros): o resumo desconta as linhas
 *     que ficam de fora ("Incluir 1", "Fica de fora 2"), os filtros por tipo, o
 *     "O que fazer" de cada caso e o botão "Importar 1 conexo";
 *   - Auditoria: a importação aparece com QUEM importou (carimbado pelo
 *     servidor), o filtro por pessoa, e o Desfazer grava QUEM desfez.
 *
 * O padrão é a porta do `npm start`; em desenvolvimento passe
 * `http://localhost:5173`. Tira capturas em `%TEMP%\melhorias-1-1-12-*.png`.
 *
 * A carga do teste é desfeita pelo próprio botão Desfazer da Auditoria; o
 * usuário, o ID "excluído" de mentira e os registros de auditoria do teste
 * são apagados no fim.
 */
import ExcelJS from "exceljs";
import { writeFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { chromium } from "playwright";
import { execute, getPool, query, queryOne } from "../src/db/client";
import { escreverWorkbook } from "../src/lib/conexos/export-xlsx";

const BASE = process.argv[2] ?? "http://localhost:3100";
const LOGIN = "e2e-melhorias";
const NOME = "E2E Melhorias";
const SENHA = "Melhorias!2026#e2e";
const SUFIXO = Date.now().toString(36);

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

async function limpar(idExcluido: string | null) {
  // Carga do teste que parou na conferência: segura a trava de importação.
  await execute(
    `delete from conexos_import where usuario = @p0 and status in ('LENDO', 'PRONTA', 'ERRO')`,
    [LOGIN],
  ).catch(() => {});
  await execute(`delete from managed_users where login = @p0`, [LOGIN]).catch(() => {});
  await execute(`delete from user_preferences where user_id = @p0`, [LOGIN]).catch(() => {});
  await execute(`delete from conexos_audit where usuario = @p0`, [LOGIN]).catch(() => {});
  if (idExcluido)
    await execute(`delete from conexos_excluidos where id = @p0 and motivo = 'EXCLUSAO'`, [
      idExcluido,
    ]).catch(() => {});
}

async function main() {
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  await limpar(null);
  const [perfil] = await query<{ id: string }>(
    `select top (1) id from access_profiles order by len(permissions) desc`,
  );
  await execute(
    `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, 0, @p6, @p6)`,
    [nanoid(), NOME, "melhorias@local", LOGIN, await bcrypt.hash(SENHA, 12), perfil.id, new Date()],
  );

  // Um número livre, abaixo do maior, registrado como EXCLUÍDO: a linha que
  // o traz fica de fora.
  const livre = await queryOne<{ id: number }>(
    `select top 1 n.id from (select top 200000 row_number() over (order by (select null)) as id
                               from sys.all_objects a cross join sys.all_objects b) n
      where not exists (select 1 from conexos c where c.id = cast(n.id as nvarchar(150)))
        and not exists (select 1 from conexos_excluidos x where x.id = cast(n.id as nvarchar(150)))
      order by n.id`,
  );
  const idExcluido = String(livre!.id);
  await execute(
    `insert into conexos_excluidos (id, id_numerico, usuario, motivo) values (@p0, @p1, @p2, 'EXCLUSAO')`,
    [idExcluido, Number(idExcluido), LOGIN],
  );

  // A planilha: 1 linha boa, 1 com o ID excluído, 1 com Origem desconhecida.
  const COLS: Array<[string, string]> = [
    ["id", "ID"],
    ["tipoObra", "Tipo de obra"],
    ["produto", "Obra"],
    ["participante", "Participante"],
    ["funcao", "Forma de Participação"],
    ["origemDespesa", "Origem da Despesa"],
    ["situacao", "Situação"],
    ["totalMediaAplicacaoPeriodo", "Total/Média"],
  ];
  const base = {
    tipoObra: "Novela",
    produto: `Obra E2E ${SUFIXO}`,
    funcao: "Ator",
    origemDespesa: "Reexibição",
    situacao: "Em aberto",
    totalMediaAplicacaoPeriodo: 1000,
  };
  const linhas: Array<Record<string, string | number | null>> = [
    { ...base, id: null, participante: `Pessoa E2E A ${SUFIXO}` },
    { ...base, id: idExcluido, participante: `Pessoa E2E B ${SUFIXO}` },
    { ...base, id: null, participante: `Pessoa E2E C ${SUFIXO}`, origemDespesa: "Licença avulsa" },
  ];
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Conexos");
  ws.addRow(COLS.map(([id]) => id));
  ws.addRow(COLS.map(([, rotulo]) => rotulo));
  for (const linha of linhas) ws.addRow(COLS.map(([id]) => linha[id] ?? null));
  const arquivo = join(tmpdir(), `carga-e2e-${SUFIXO}.xlsx`);
  await writeFile(arquivo, Buffer.from(await escreverWorkbook(wb)));

  const browser = await chromium.launch({ channel: "msedge" });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  page.on("pageerror", (erro) => console.log("  [erro na página]", erro.message));
  const foto = (nome: string) =>
    page.screenshot({ path: join(tmpdir(), `melhorias-1-1-12-${nome}.png`) });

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
    // "Importar XLS" virou um item do botão "Planilha" (1.2.1).
    await page.locator(`[data-acao="planilha"]`).waitFor({ timeout: 90_000 });

    // ── Confirmar importação ────────────────────────────────────────────────
    console.log("\nConfirmar importação (painel com filtros)");
    await page.locator('input[type="file"][accept=".xlsx"]').setInputFiles(arquivo);
    const resumo = page.locator("[data-resumo-importacao]");
    await resumo.waitFor({ timeout: 120_000 });
    const textoResumo = await resumo.innerText();
    diga(/Incluir\s*1\b/.test(textoResumo), "o resumo diz Incluir 1", textoResumo);
    diga(/Fica de fora\s*2\b/.test(textoResumo), "o resumo diz Fica de fora 2", textoResumo);
    const botao = page.getByRole("button", { name: /^Importar 1 conexo$/ });
    diga(await botao.isVisible(), 'o botão diz "Importar 1 conexo"');
    await foto("confirmar");

    await page.locator('[data-filtro-gravidade="recusa"]').click();
    const casos = page.locator('[data-inconsistencia="recusa"]');
    diga(
      (await casos.count()) === 2,
      "o filtro Fica de fora mostra os 2 casos",
      String(await casos.count()),
    );
    diga(
      (await page.locator('[data-inconsistencia]:not([data-inconsistencia="recusa"])').count()) ===
        0,
      "e só eles",
    );
    const excluido = casos.filter({ hasText: "ID de conexo excluído" });
    await excluido.locator("button").first().click();
    const aberto = await excluido.innerText();
    diga(
      /O que fazer/i.test(aberto) && /Apague o ID/i.test(aberto),
      "o caso aberto diz o que fazer",
      aberto,
    );
    await foto("confirmar-filtro");

    await botao.click();
    await page.locator("[data-resumo-importacao]").waitFor({ state: "detached", timeout: 180_000 });
    await page.waitForTimeout(3000);

    // ── Auditoria ───────────────────────────────────────────────────────────
    console.log("\nAuditoria");
    await page.getByRole("tab", { name: "Auditoria" }).click();
    await page.waitForTimeout(4000);
    const linhaCarga = page.locator("tr", { hasText: `carga-e2e-${SUFIXO}` }).first();
    await linhaCarga.waitFor({ timeout: 60_000 });
    diga((await linhaCarga.innerText()).includes(NOME), "a importação aparece com quem importou");

    await page.getByRole("combobox", { name: "Filtrar por quem fez" }).click();
    await page.getByRole("option", { name: NOME }).click();
    await page.waitForTimeout(1500);
    const linhasVisiveis = await page.locator("tbody tr").allInnerTexts();
    diga(
      linhasVisiveis.length > 0 && linhasVisiveis.every((texto) => texto.includes(NOME)),
      "o filtro por pessoa deixa só os registros dela",
      String(linhasVisiveis.length),
    );
    await foto("auditoria");

    await linhaCarga.getByRole("button", { name: "Desfazer" }).click();
    await page.getByRole("button", { name: "Desfazer importação" }).click();
    await page.waitForTimeout(8000);
    const depois = await page
      .locator("tr", { hasText: `carga-e2e-${SUFIXO}` })
      .first()
      .innerText();
    diga(
      new RegExp(`Desfeita em .* por ${NOME}`).test(depois.replace(/\s+/g, " ")),
      "o Desfazer mostra quem desfez",
      depois,
    );
    const reg = await queryOne<{ por: string | null }>(
      `select desfeito_por as por from conexos_audit where arquivo_nome like @p0`,
      [`carga-e2e-${SUFIXO}%`],
    );
    diga(reg?.por === LOGIN, "e o banco guardou o login", String(reg?.por));
    await foto("auditoria-desfeita");
  } finally {
    await browser.close();
    await limpar(idExcluido);
    await unlink(arquivo).catch(() => {});
    await (await getPool()).close();
  }
  console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
  process.exit(falhas ? 1 : 0);
}

main().catch((erro) => {
  console.error(erro);
  process.exit(1);
});
