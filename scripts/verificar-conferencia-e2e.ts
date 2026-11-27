/**
 * A Conferência com o SharePoint no navegador (1.1.15):
 *
 *   npx tsx --env-file=.env scripts/verificar-conferencia-e2e.ts [baseUrl]
 *
 *   - a aba Conferências aparece com a permissão e some sem ela (e a rota
 *     recusa);
 *   - a primeira conferência usa uma planilha com o cabeçalho "D.C. PAGOS"
 *     renomeado: o sistema pergunta qual coluna é, a pessoa aponta, e segue;
 *   - o resultado: a resposta no topo, os cartões dos motivos plantados, o
 *     exemplo real, "Baixar a comparação" e a planilha de correção (1.2.2):
 *     a de um cartão e "Baixar todas para corrigir", conferidas por dentro;
 *   - a planilha de correção IMPORTADA DE VOLTA: só as células verdes mudam,
 *     e a segunda conferência dá os dois motivos como resolvidos. A carga é
 *     desfeita no fim;
 *   - a segunda conferência (planilha normal) lembra a escolha de coluna e
 *     compara com a anterior.
 *
 * O padrão é a porta do `npm start`; em desenvolvimento passe
 * `http://localhost:5173`. Capturas em `%TEMP%\conferencia-1-1-15-*.png`.
 * Cria e apaga os próprios usuários, perfil e conferências. Os conexos mudam
 * só pela carga de correção, que é desfeita no fim.
 */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import JSZip from "jszip";
import { join } from "node:path";
import { tmpdir } from "node:os";
import ExcelJS from "exceljs";
import { chromium, type Page } from "playwright";
import { execute, getPool, query, queryOne } from "../src/db/client";
import { montarPlanilhaSharepoint } from "./lib-sharepoint-teste";

const BASE = process.argv[2] ?? "http://localhost:3100";
const LOGIN = "e2e-conferencia";
const LOGIN_SEM = "e2e-conferencia-sem";
const SENHA = "Conferencia!2026#e2e";
const PERFIL_SEM = "e2e-perfil-sem-conferencia";

let falhas = 0;
/** A carga da planilha de correção, desfeita no fim. */
let cargaImportada: string | null = null;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

async function limpar() {
  await execute(`delete from conferencias where usuario in (@p0, @p1)`, [LOGIN, LOGIN_SEM]).catch(
    () => {},
  );
  await execute(`delete from conferencias_colunas where escolhido_por = @p0`, [LOGIN]).catch(
    () => {},
  );
  await execute(`delete from managed_users where login in (@p0, @p1)`, [LOGIN, LOGIN_SEM]).catch(
    () => {},
  );
  await execute(`delete from user_preferences where user_id in (@p0, @p1)`, [
    LOGIN,
    LOGIN_SEM,
  ]).catch(() => {});
  await execute(`delete from access_profiles where id = @p0`, [PERFIL_SEM]).catch(() => {});
}

async function entrar(page: Page, login: string) {
  await page.goto(`${BASE}/login`, { waitUntil: "load", timeout: 120_000 });
  await page.waitForTimeout(2000);
  await page.fill("#username", login, { timeout: 60_000 });
  await page.fill("#password", SENHA);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  for (
    let i = 0;
    i < 60 && !(await page.context().cookies()).find((cookie) => cookie.name === "sg_sessao");
    i++
  )
    await page.waitForTimeout(2000);
  if (!(await page.context().cookies()).find((cookie) => cookie.name === "sg_sessao"))
    throw new Error(`login de ${login} falhou`);
  await page.goto(`${BASE}/conexos`, { waitUntil: "load", timeout: 120_000 });
  await page.getByRole("tab", { name: "Auditoria" }).waitFor({ timeout: 90_000 });
  await page.waitForTimeout(2000);
}

async function main() {
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  await limpar();
  const admin = await queryOne<{ permissions: string }>(
    `select permissions from access_profiles where id = 'system-admin'`,
  );
  if (!admin || !JSON.parse(admin.permissions).includes("conexos.conferir_sharepoint")) {
    console.error(
      "O perfil Administrador não tem a permissão nova: rode `npm run db:migrate` (migração 031).",
    );
    process.exit(2);
  }
  const semPerms = (JSON.parse(admin.permissions) as string[]).filter(
    (permissao) => permissao !== "conexos.conferir_sharepoint",
  );
  await execute(
    `insert into access_profiles (id, name, description, permissions, is_system, created_at, updated_at)
     values (@p0, 'E2E sem conferência', '', @p1, 0, sysdatetimeoffset(), sysdatetimeoffset())`,
    [PERFIL_SEM, JSON.stringify(semPerms)],
  );
  const hash = await bcrypt.hash(SENHA, 12);
  for (const [login, perfil, nome] of [
    [LOGIN, "system-admin", "E2E Conferência"],
    [LOGIN_SEM, PERFIL_SEM, "E2E Sem Conferência"],
  ])
    await execute(
      `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
       values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, 0, @p6, @p6)`,
      [nanoid(), nome, `${login}@local`, login, hash, perfil, new Date()],
    );

  const pasta = await mkdtemp(join(tmpdir(), "sgconexos-conf-e2e-"));
  const renomeada = join(pasta, "sharepoint-renomeado.xlsx");
  const normal = join(pasta, "sharepoint.xlsx");
  await montarPlanilhaSharepoint(renomeada, { renomear: { "D.C. Original": "Valor DC original" } });
  const plantado = await montarPlanilhaSharepoint(normal);

  const browser = await chromium.launch({ channel: "msedge" });
  try {
    // ── Sem a permissão ─────────────────────────────────────────────────────
    console.log("\nPermissão");
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await ctx.newPage();
      await entrar(page, LOGIN_SEM);
      diga(
        (await page.getByRole("tab", { name: "Conferências" }).count()) === 0,
        "sem a permissão, a aba não aparece",
      );
      const st = await page.evaluate(
        async () => (await fetch("/api/conferencia/planilha?id=x")).status,
      );
      diga(st === 403, "e a rota recusa", String(st));
      await ctx.close();
    }

    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      acceptDownloads: true,
    });
    const page = await ctx.newPage();
    page.on("pageerror", (erro) => console.log("  [erro na página]", erro.message));
    const foto = (nome: string) =>
      page.screenshot({ path: join(tmpdir(), `conferencia-1-1-15-${nome}.png`), fullPage: true });
    await entrar(page, LOGIN);
    diga(
      await page.getByRole("tab", { name: "Conferências" }).isVisible(),
      "com a permissão, a aba aparece",
    );
    await page.getByRole("tab", { name: "Conferências" }).click();
    // Com conferências na base, a aba abre a mais recente (1.4.31: o teste
    // supunha base sem nenhuma e esperava para sempre pela tela inicial).
    const novaConferencia = page.getByRole("button", { name: "Nova conferência" });
    await novaConferencia.waitFor({ timeout: 30_000 });
    if (await novaConferencia.isEnabled()) await novaConferencia.click();
    await page.getByText("Conferir com o SharePoint").first().waitFor({ timeout: 30_000 });
    await foto("1-comecar");

    // ── 1ª conferência: coluna renomeada ────────────────────────────────────
    console.log("\nColuna que o sistema não reconhece");
    await page.locator('input[type="file"][accept=".xlsx"]').last().setInputFiles(renomeada);
    await page.getByRole("button", { name: "Conferir", exact: true }).click();
    await page
      .getByText(/Não encontramos a coluna “D\.C\. Original”/)
      .waitFor({ timeout: 120_000 });
    diga(true, "pergunta qual coluna é o D.C. Original");
    await foto("2-coluna");
    const select = page.locator("select").first();
    const opcao = await select
      .locator("option", { hasText: "Valor DC original" })
      .first()
      .getAttribute("value");
    await select.selectOption(opcao ?? "Valor DC original");
    await page.getByRole("button", { name: "Continuar" }).click();
    // A espera (1.2.3): fases lado a lado. Pode passar rápido; só fotografa.
    if (
      await page
        .locator("[data-andamento-conferencia]")
        .waitFor({ timeout: 15_000 })
        .then(() => true)
        .catch(() => false)
    )
      await foto("2-conferindo");

    const resposta = page.getByText(/Os números não batem em \d+ de 19 colunas/);
    await resposta.waitFor({ timeout: 180_000 }).catch(async (erro) => {
      await foto("falha-resultado");
      console.log(
        "  estado:",
        JSON.stringify(
          await query(`select status, mensagem, andamento from conferencias where usuario = @p0`, [
            LOGIN,
          ]),
        ),
      );
      throw erro;
    });
    diga(true, "o resultado abre com a resposta no topo");
    const texto = await page.locator(".relatorio-conferencia").innerText();
    diga(/A Variação está diferente do SharePoint/.test(texto), "cartão da Variação");
    diga(/A Total\/Média está diferente do SharePoint/.test(texto), "cartão do Total/Média");
    diga(/Pagamento não compensado/.test(texto), "cartão do Pagamento não compensado");
    diga(
      /está no SharePoint e não no sistema/.test(texto) &&
        /está no sistema e não no SharePoint/.test(texto),
      "os conexos de um lado só",
    );
    diga(/Exemplo · Conexo \d+/i.test(texto), "com um conexo de exemplo");
    diga(/Como corrigir/.test(texto), "e o como corrigir");
    diga(/explicam toda a diferença/.test(texto), "os motivos explicam toda a diferença");
    const escolha = await queryOne<{ cabecalho: string }>(
      `select cabecalho from conferencias_colunas where campo = 'dcOriginal'`,
    );
    diga(
      escolha?.cabecalho === "Valor DC original",
      "a escolha de coluna foi guardada",
      String(escolha?.cabecalho),
    );
    await foto("3-resultado");

    console.log("\nDensidade");
    // Compacta, Média, Alta (1.2.3): a linha da tabela de colunas segue, e a
    // escolha fica nas preferências do usuário.
    const alturaLinha = () =>
      page
        .locator("[data-colunas-conferencia] tbody tr")
        .first()
        .evaluate((tr) => Math.round(tr.getBoundingClientRect().height));
    diga((await alturaLinha()) === 20, "Compacta: linha de 20 px", String(await alturaLinha()));
    await page.locator('[data-densidade-opcao="alta"]').click();
    await page
      .locator('.relatorio-conferencia[data-densidade="alta"]')
      .waitFor({ timeout: 10_000 });
    diga((await alturaLinha()) === 32, "Alta: linha de 32 px", String(await alturaLinha()));
    await foto("3-resultado-alta");
    let guardada: string | undefined;
    for (let i = 0; i < 20 && guardada !== '"alta"'; i++) {
      await page.waitForTimeout(500);
      guardada = (
        await queryOne<{ value: string }>(
          // user_id guarda o LOGIN (ver preferences/actions.ts).
          `select value from user_preferences where user_id = @p0 and [key] = 'conferencias.densidade'`,
          [LOGIN],
        )
      )?.value;
    }
    diga(guardada === '"alta"', "a escolha fica nas preferências", String(guardada));
    await page.locator('[data-densidade-opcao="compacta"]').click();
    await page
      .locator('.relatorio-conferencia[data-densidade="compacta"]')
      .waitFor({ timeout: 10_000 });

    console.log("\nPDF");
    // O que "Gerar PDF" imprime: a classe que o botão põe, na mídia de impressão.
    // O mesmo que o botão faz antes de `window.print()`.
    await page.evaluate(() => {
      const area = document.createElement("div");
      area.id = "impressao-conferencia";
      area.appendChild(document.querySelector(".relatorio-conferencia")!.cloneNode(true));
      document.body.appendChild(area);
      document.body.classList.add("imprimindo-conferencia");
    });
    await page.emulateMedia({ media: "print" });
    await foto("5-impressao");
    const pdf = join(tmpdir(), "conferencia-1-1-15-relatorio.pdf");
    await page.pdf({ path: pdf, format: "A4", printBackground: true });
    await page.emulateMedia({ media: "screen" });
    await page.evaluate(() => {
      document.body.classList.remove("imprimindo-conferencia");
      document.getElementById("impressao-conferencia")?.remove();
    });
    const tamanho = (await import("node:fs")).statSync(pdf).size;
    diga(tamanho > 10_000, "o relatório sai em PDF", `${tamanho} bytes em ${pdf}`);

    console.log("\nDownloads");
    const cartaoVar = page.locator("article", {
      hasText: "A Variação está diferente do SharePoint",
    });
    const [d1] = await Promise.all([
      page.waitForEvent("download", { timeout: 60_000 }),
      cartaoVar.getByRole("button", { name: "Baixar a comparação" }).click(),
    ]);
    diga(
      /ajustes - A Variação/.test(d1.suggestedFilename()),
      "Baixar a comparação",
      d1.suggestedFilename(),
    );
    // A planilha de correção (1.2.2): o layout do modelo de importação (é uma
    // conferência da base inteira), a Variação do SharePoint em verde.
    const [d2] = await Promise.all([
      page.waitForEvent("download", { timeout: 60_000 }),
      cartaoVar.getByRole("button", { name: /Baixar os 5 conexos já corrigidos/ }).click(),
    ]);
    diga(
      /^corrigida - A Variação/.test(d2.suggestedFilename()),
      "Baixar os 5 conexos já corrigidos",
      d2.suggestedFilename(),
    );
    {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.readFile((await d2.path())!);
      const aba = wb.worksheets[0];
      const ids = (aba.getRow(1).values as unknown[]).slice(1).map((valor) => String(valor ?? ""));
      const cVar = ids.indexOf("variacao") + 1;
      const cel = aba.getRow(3).getCell(cVar);
      diga(
        aba.name === "Conexos" &&
          ids.slice(0, 3).every((valor) => !valor) &&
          ids[3] === "id" &&
          ids.includes("produto") &&
          ids.includes("origemDespesa") &&
          !ids.includes("valorBrutoReais"),
        "no layout do modelo de importação: ID, obra, origem… e nenhuma calculada",
        ids.slice(0, 12).join(","),
      );
      const idConexo = String(aba.getRow(3).getCell(4).value);
      diga(
        plantado.variar.has(idConexo) &&
          (cel.fill as ExcelJS.FillPattern | undefined)?.fgColor?.argb === "FFC6EFCE" &&
          /Antes:/.test(JSON.stringify(cel.note ?? "")),
        "a Variação vem em verde, com o valor antigo no comentário",
        `${idConexo}: ${cel.value}`,
      );
      diga(
        aba.views?.[0]?.activeCell === cel.address,
        "abre com o cursor na célula a corrigir",
        `${aba.views?.[0]?.activeCell} × ${cel.address}`,
      );
      // A célula fica à vista: o painel de dados e o cabeçalho congelado rolam
      // juntos até ela (o ExcelJS só grava a rolagem do painel de baixo).
      const xml = await (await JSZip.loadAsync(await readFile((await d2.path())!)))
        .file("xl/worksheets/sheet1.xml")!
        .async("string");
      const coluna = cel.address.replace(/\d+$/, "");
      const topo = /<sheetView [^>]*topLeftCell="([A-Z]+)1"/.exec(xml)?.[1];
      const painel = /<pane [^>]*topLeftCell="([A-Z]+)3"/.exec(xml)?.[1];
      diga(
        !!topo &&
          topo === painel &&
          topo.length <= coluna.length &&
          topo <= coluna.padStart(topo.length),
        "e à vista: cabeçalho e dados rolados juntos até a coluna dela",
        `cabeçalho ${topo}, dados ${painel}, célula ${cel.address}`,
      );
    }
    const [d3] = await Promise.all([
      page.waitForEvent("download", { timeout: 60_000 }),
      page.getByRole("button", { name: "Baixar todas as diferenças" }).click(),
    ]);
    diga(
      /^ajustes - /.test(d3.suggestedFilename()),
      "Baixar todas as diferenças",
      d3.suggestedFilename(),
    );
    diga(
      (await page
        .locator("article", { hasText: "Pagamento não compensado" })
        .locator('[data-acao="baixar-corrigida"]')
        .count()) === 0,
      "regra do SharePoint não oferece planilha de correção",
    );
    const [d4] = await Promise.all([
      page.waitForEvent("download", { timeout: 60_000 }),
      page.getByRole("button", { name: "Baixar todas para corrigir" }).click(),
    ]);
    // Com o nome de verdade: a tela confere a extensão .xlsx antes de enviar,
    // e o arquivo temporário do download não tem extensão.
    const todasPath = join(pasta, d4.suggestedFilename());
    await d4.saveAs(todasPath);
    {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.readFile(todasPath);
      let conexos = 0;
      let grupos = 0;
      wb.worksheets[0].eachRow((linha, numeroLinha) => {
        if (numeroLinha <= 2) return;
        if (linha.outlineLevel === 1) conexos++;
        else if (/^\d+ · /.test(String(linha.getCell(1).value ?? ""))) grupos++;
      });
      diga(
        conexos === 8 && grupos === 2 && wb.worksheets[1]?.name === "Resumo",
        "Baixar todas para corrigir: 8 conexos em 2 grupos, e o Resumo",
        `${conexos} conexo(s), ${grupos} grupo(s), ${d4.suggestedFilename()}`,
      );
    }

    // ── E volta para o sistema: importar a planilha corrigida ──────────────
    console.log("\nImportar a planilha de correção");
    const antesDaCarga = new Date();
    await page.getByRole("tab", { name: "Consulta" }).click();
    // O campo da importação é o da aba Consulta (o da conferência também é .xlsx).
    await page.locator('[data-acao="planilha"]').waitFor({ timeout: 60_000 });
    await page.waitForTimeout(2000);
    await page.locator('[data-acao="arquivo-importacao"]').setInputFiles(todasPath);
    const dialogo = page.getByRole("dialog");
    await dialogo
      .getByText(/Confirmar importação|Conferir o layout da planilha/)
      .first()
      .waitFor({ timeout: 120_000 })
      .catch(async (erro) => {
        await foto("falha-importar");
        console.log("  na tela:", (await page.locator("body").innerText()).slice(0, 1500));
        throw erro;
      });
    if (await dialogo.getByText("Conferir o layout da planilha").count()) {
      diga(false, "o assistente de layout não deveria parar a planilha do próprio sistema");
      await dialogo.getByRole("button", { name: /Continuar para a conferência/ }).click();
    }
    await dialogo.getByText("Confirmar importação").waitFor({ timeout: 300_000 });
    const faixa = await dialogo.locator("[data-resumo-importacao]").innerText();
    const numero = (rotulo: string) =>
      Number(new RegExp(`${rotulo}\\s*([\\d.]+)`).exec(faixa)?.[1] ?? -1);
    diga(
      numero("Incluir") === 0 && numero("Alterar") === 8 && numero("Fica de fora") === 0,
      "a importação reconhece 8 conexos a alterar, nada a incluir",
      faixa.replace(/\s+/g, " "),
    );
    await foto("6-importar-correcao");
    await dialogo.getByRole("button", { name: /^Importar \d+ conexos?$/ }).click();
    await page
      .locator('section[role="status"]', { hasText: /Importação concluída/ })
      .waitFor({ timeout: 300_000 });
    const carga = await queryOne<{ id: string }>(
      `select top 1 id from conexos_import where usuario = @p0 and criado_em >= @p1 order by criado_em desc`,
      [LOGIN, antesDaCarga],
    );
    cargaImportada = carga?.id ?? null;
    const alteracoes = await query<{
      registro_id: string;
      campo: string;
      valor_anterior: string | null;
      valor_novo: string | null;
    }>(
      `select registro_id, campo, valor_anterior, valor_novo from conexos_import_alteracoes
        where import_id = @p0`,
      [cargaImportada ?? ""],
    );
    // Desde a 1.2.2 a importação só registra o campo que MUDOU de valor: a
    // planilha traz todas as colunas do layout, mas o rastro tem de ter só as
    // 8 células verdes, sem "30000.0000000000 → 30000".
    const mudou = alteracoes;
    const porCampo = (campo: string) => mudou.filter((alteracao) => alteracao.campo === campo);
    diga(
      mudou.length === 8 &&
        porCampo("variacao").length === 5 &&
        porCampo("variacao").every((alteracao) =>
          plantado.variar.has(String(alteracao.registro_id)),
        ) &&
        porCampo("total_media_aplicacao_periodo").length === 3,
      "o rastro da carga tem só as células verdes: Variação em 5, Total/Média em 3",
      JSON.stringify(
        mudou.map(
          (alteracao) =>
            `${alteracao.registro_id}:${alteracao.campo} ${alteracao.valor_anterior} → ${alteracao.valor_novo}`,
        ),
      ),
    );

    // ── 2ª conferência: lembra a coluna e compara com a anterior ────────────
    console.log("\nSegunda conferência");
    await page.getByRole("tab", { name: "Conferências" }).click();
    await page.getByRole("button", { name: "Nova conferência" }).click();
    await page.locator('input[type="file"][accept=".xlsx"]').last().setInputFiles(normal);
    await page.getByRole("button", { name: "Conferir", exact: true }).click();
    await page.getByText(/Na conferência de .* eram/).waitFor({ timeout: 180_000 });
    diga(true, "compara com a conferência anterior");
    diga(
      (await page.getByText(/2 foram resolvidos/).count()) > 0,
      "a correção importada resolveu a Variação e o Total/Média",
    );
    diga(
      (await page.getByText(/Não encontramos a coluna/).count()) === 0,
      "não pergunta a coluna de novo",
    );
    // O histórico é um seletor na barra desde a 1.2.1 (antes, uma coluna).
    await page.getByRole("combobox", { name: "Conferências feitas" }).click();
    const itens = await page.getByRole("option", { name: /motivo/ }).count();
    await page.keyboard.press("Escape");
    diga(itens >= 2, "as duas aparecem no histórico", String(itens));
    await foto("4-segunda");

    const conf = await query<{ status: string }>(
      `select status from conferencias where usuario = @p0`,
      [LOGIN],
    );
    diga(
      conf.length === 2 && conf.every((conferencia) => conferencia.status === "PRONTA"),
      "duas conferências prontas",
      JSON.stringify(conf),
    );
    void plantado;
  } finally {
    await browser.close();
    if (cargaImportada) {
      const { desfazerImportacaoCompleta } = await import("../src/lib/conexos/import-desfazer");
      await desfazerImportacaoCompleta(cargaImportada).catch((erro) =>
        console.log("  (não consegui desfazer a carga de teste)", erro),
      );
    }
    await limpar();
    await rm(pasta, { recursive: true, force: true }).catch(() => {});
    await (await getPool()).close();
  }
  console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
  process.exit(falhas ? 1 : 0);
}

main().catch((erro) => {
  console.error(erro);
  process.exit(1);
});
