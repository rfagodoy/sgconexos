/**
 * Cobra, no navegador, os cinco itens da 1.1.15:
 *
 *   npx tsx --env-file=.env scripts/verificar-melhorias-1-1-15-e2e.ts [baseUrl]
 *
 *   1. a planilha da carga é guardada pelo SERVIDOR e baixa da Auditoria pela
 *      rota própria, byte a byte igual à enviada (e já durante a aplicação);
 *   2. o próprio avatar aparece mesmo com uma pessoa só na tela;
 *   3. a etapa "Layout da planilha" mostra um cartão por trecho, com a ação;
 *   4. quem importa acompanha pelo cartão flutuante: envio com %, aplicação e
 *      o resultado, com o atalho "Ver na Auditoria";
 *   5. a coluna ID totaliza a quantidade de registros, e o rótulo "Totais"
 *      não esconde mais o total dela.
 *
 * O padrão é a porta do `npm start`; em desenvolvimento passe
 * `http://localhost:5173`. Tira capturas em `%TEMP%\melhorias-1-1-15-*.png`.
 *
 * A carga do teste é desfeita pelo botão Desfazer da Auditoria; o usuário e os
 * registros de auditoria do teste são apagados no fim.
 */
import ExcelJS from "exceljs";
import { createHash } from "node:crypto";
import { readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { chromium } from "playwright";
import { execute, getPool, query, queryOne } from "../src/db/client";
import { escreverWorkbook } from "../src/lib/conexos/export-xlsx";

const BASE = process.argv[2] ?? "http://localhost:3100";
const LOGIN = "e2e-1115";
const NOME = "E2E Versao Quinze";
const SENHA = "Quinze!2026#e2e";
const SUFIXO = Date.now().toString(36);
const VISAO = `E2E 1.1.15 ${SUFIXO}`;

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

async function limpar() {
  await execute(
    `delete from conexos_import where usuario = @p0 and status in ('LENDO', 'PRONTA', 'ERRO')`,
    [LOGIN],
  ).catch(() => {});
  await execute(`delete from managed_users where login = @p0`, [LOGIN]).catch(() => {});
  await execute(`delete from user_preferences where user_id = @p0`, [LOGIN]).catch(() => {});
  await execute(`delete from conexos_audit where usuario = @p0`, [LOGIN]).catch(() => {});
  await execute(`delete from visoes_sistema where nome like 'E2E 1.1.15 %'`).catch(() => {});
}

async function gravar(
  nome: string,
  cols: [string, string][],
  linhas: Record<string, unknown>[],
  lastroMb = 0,
) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Conexos");
  ws.addRow(cols.map(([id]) => id));
  ws.addRow(cols.map(([, rotulo]) => rotulo));
  for (const linha of linhas) ws.addRow(cols.map(([id]) => linha[id] ?? null));
  // Lastro numa SEGUNDA aba (a importação só lê a primeira): texto aleatório,
  // que não comprime, para o envio durar o bastante para ser visto.
  if (lastroMb > 0) {
    const { randomBytes } = await import("node:crypto");
    const extra = wb.addWorksheet("Lastro");
    for (let i = 0; i < lastroMb * 8; i++)
      extra.addRow([randomBytes(64 * 1024).toString("base64")]);
  }
  const arquivo = join(tmpdir(), nome);
  await writeFile(arquivo, Buffer.from(await escreverWorkbook(wb)));
  return arquivo;
}

/** A planilha torta do item 3: o caso do cliente de `verificar-layout-planilha`. */
async function planilhaTorta() {
  const LAYOUT: [string, string][] = [
    ["id", "ID"],
    ["origemDespesa", "Origem"],
    ["tipoObra", "Tipo de obra"],
    ["produto", "Título da obra"],
    ["dataInicioExibicao", "Início da exibição"],
    ["contratada", "Contratada"],
    ["contratadaCnpj", "CNPJ (Contratada)"],
    ["contratadaCpf", "CPF (Contratada)"],
    ["contratante", "Cliente"],
    ["contratoVendaInstrumento", "Instrumento de licenciamento"],
    ["contratoVendaVendaBruta", "Venda bruta"],
    ["contratoVendaTaxaConversao", "Taxa de conversão"],
    ["contratoVendaDeducoes", "Deduções"],
    ["contratoVendaValorLiquido", "Valor líquido (Repasse)"],
    ["situacao", "Situação de pagamento"],
    ["participante", "Participante"],
    ["funcao", "Forma de Participação"],
  ];
  const ids = LAYOUT.map(([id]) => id);
  const linhas = Array.from({ length: 60 }, (_, i) => {
    const linha: Record<string, string> = {
      origemDespesa: "Venda",
      tipoObra: "Novela",
      produto: `Obra Torta E2E ${SUFIXO}`,
      dataInicioExibicao: "2024-03-15",
      contratada: `Produtora ${i % 7} Ltda`,
      contratadaCnpj: "12.345.678/0001-90",
      contratadaCpf: "123.456.789-09",
      contratante: `Rede Norte TV ${i % 3}`,
      contratoVendaInstrumento: `LIC-2024-${String(i).padStart(3, "0")}`,
      contratoVendaVendaBruta: `${12500 + i},00`,
      contratoVendaTaxaConversao: "5,1",
      contratoVendaDeducoes: "500",
      contratoVendaValorLiquido: `${12000 + i},00`,
      situacao: "Em aberto",
      participante: `Ana Prado ${i}`,
      funcao: "Ator",
    };
    // Cliente→Deduções uma coluna à direita: Cliente fica vazia.
    const inicio = ids.indexOf("contratante");
    const fim = ids.indexOf("contratoVendaDeducoes");
    const orig = { ...linha };
    for (let j = inicio; j <= fim; j++) delete linha[ids[j]];
    for (let j = inicio; j <= fim; j++) linha[ids[j + 1]] = orig[ids[j]];
    return linha;
  });
  return gravar(`carga-torta-${SUFIXO}.xlsx`, LAYOUT, linhas);
}

/** A planilha boa dos itens 1 e 4: três conexos novos. */
async function planilhaBoa() {
  const COLS: [string, string][] = [
    ["id", "ID"],
    ["tipoObra", "Tipo de obra"],
    ["produto", "Obra"],
    ["participante", "Participante"],
    ["funcao", "Forma de Participação"],
    ["origemDespesa", "Origem da Despesa"],
    ["situacao", "Situação"],
    ["totalMediaAplicacaoPeriodo", "Total/Média"],
  ];
  const linhas = ["A", "B", "C"].map((letra) => ({
    id: null,
    tipoObra: "Novela",
    produto: `Obra E2E ${SUFIXO}`,
    participante: `Pessoa E2E ${letra} ${SUFIXO}`,
    funcao: "Ator",
    origemDespesa: "Reexibição",
    situacao: "Em aberto",
    totalMediaAplicacaoPeriodo: 1000,
  }));
  return gravar(`carga-e2e-${SUFIXO}.xlsx`, COLS, linhas, 3);
}

async function main() {
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  await limpar();
  const [perfil] = await query<{ id: string }>(
    `select top (1) id from access_profiles order by len(permissions) desc`,
  );
  await execute(
    `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, 0, @p6, @p6)`,
    [nanoid(), NOME, "quinze@local", LOGIN, await bcrypt.hash(SENHA, 12), perfil.id, new Date()],
  );
  const torta = await planilhaTorta();
  const boa = await planilhaBoa();

  const browser = await chromium.launch({ channel: "msedge" });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  page.on("pageerror", (erro) => console.log("  [erro na página]", erro.message));
  const foto = (nome: string) =>
    page.screenshot({ path: join(tmpdir(), `melhorias-1-1-15-${nome}.png`) });

  try {
    await page.goto(`${BASE}/login`, { waitUntil: "load", timeout: 120_000 });
    await page.waitForTimeout(3000);
    await page.fill("#username", LOGIN, { timeout: 60_000 });
    await page.fill("#password", SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    // Em dev a primeira compilação das rotas passa fácil de 15 s.
    for (
      let i = 0;
      i < 60 && !(await ctx.cookies()).find((cookie) => cookie.name === "sg_sessao");
      i++
    )
      await page.waitForTimeout(2000);
    if (!(await ctx.cookies()).find((cookie) => cookie.name === "sg_sessao"))
      throw new Error("login falhou");
    await page.goto(`${BASE}/conexos`, { waitUntil: "load", timeout: 120_000 });
    // "Importar XLS" virou um item do botão "Planilha" (1.2.1).
    await page.locator(`[data-acao="planilha"]`).waitFor({ timeout: 90_000 });
    await page.waitForTimeout(4000);

    // ── 2. Iniciais com uma pessoa só ─────────────────────────────────────────
    console.log("\n2. Iniciais com uma pessoa só na tela");
    const sozinho = page.getByRole("button", { name: "Só você nesta tela" });
    // A presença chega pelo canal ao vivo, depois da grade: espera, não olha uma vez só.
    const apareceu = await sozinho
      .waitFor({ timeout: 30_000 })
      .then(() => true)
      .catch(() => false);
    diga(apareceu, "o próprio avatar aparece, e se diz sozinho");
    await sozinho.hover();
    await page.waitForTimeout(600);
    const lista = await page.getByText("Nesta tela agora").locator("..").innerText();
    diga(/Você/i.test(lista), 'a lista marca a pessoa como "Você"', lista);
    await foto("2-iniciais");
    await page.mouse.move(700, 600);
    await page.waitForTimeout(400);

    // ── 5. Totalizar o ID ────────────────────────────────────────────────────
    console.log("\n5. Totalizar a coluna ID");
    await page.getByRole("button", { name: "Filtrar ID", exact: true }).click();
    await page.getByRole("button", { name: /Totalizar no rodapé/ }).click();
    const opcoes = await page
      .locator("button", { hasText: /^(Quantidade de registros|Registros em branco|Soma)/ })
      .allInnerTexts();
    diga(
      opcoes.length === 1 && /Quantidade de registros/.test(opcoes[0]),
      'o ID oferece só "Quantidade de registros"',
      JSON.stringify(opcoes),
    );
    await foto("5-menu");
    await page.getByRole("button", { name: /Quantidade de registros/ }).click();
    // Sem visão aplicada, a grade pede para salvar a alteração como visão nova
    // (comportamento de antes). Uma visão de teste, apagada no fim.
    const salvarVisao = page.getByRole("dialog", { name: /Salvar como nova visão/ });
    if (await salvarVisao.isVisible({ timeout: 3000 }).catch(() => false)) {
      await salvarVisao.getByRole("textbox").fill(VISAO);
      await salvarVisao.getByRole("button", { name: "Salvar" }).click();
    }
    await page.waitForTimeout(5000);
    const total = await queryOne<{ n: number }>(`select count(*) as n from conexos`);
    const rodape = await page
      .locator("tr", { hasText: "Totais" })
      .last()
      .innerText({ timeout: 10_000 })
      .catch(() => "(sem rodapé)");
    const esperado = Number(total?.n ?? 0).toLocaleString("pt-BR");
    diga(
      rodape.replace(/\s+/g, " ").includes(`n ${esperado}`),
      `o rodapé mostra "n ${esperado}" no ID`,
      rodape,
    );
    await foto("5-rodape");

    // ── 3. Conferir o layout ─────────────────────────────────────────────────
    console.log("\n3. Conferir o layout da planilha");
    await page.locator('input[type="file"][accept=".xlsx"]').setInputFiles(torta);
    const resumoLayout = page.getByText(/trechos? da planilha (está|estão) fora do lugar/);
    await resumoLayout.waitFor({ timeout: 120_000 }).catch(async (erro) => {
      await foto("3-falha");
      throw erro;
    });
    diga(true, "a frase-resumo diz quantos trechos estão fora do lugar");
    const acao = page.getByText(/Na planilha, mova/);
    diga((await acao.count()) >= 1, "o primeiro cartão já vem aberto com a ação escrita");
    const titulo = await page.locator("button[aria-expanded]", { hasText: "ficou vazia" }).first();
    diga(
      /"Cliente" ficou vazia/.test(await titulo.innerText()),
      'o cartão diz que "Cliente" ficou vazia',
      await titulo.innerText(),
    );
    diga(
      await page.getByRole("button", { name: /Continuar para a conferência/ }).isDisabled(),
      "Continuar continua bloqueado",
    );
    await foto("3-layout");
    await page.getByRole("button", { name: /Ver o detalhe coluna a coluna/ }).click();
    await page.waitForTimeout(400);
    await foto("3-layout-detalhe");
    await page.getByRole("button", { name: "Cancelar e corrigir a planilha" }).click();
    await page.waitForTimeout(3000);

    // ── 4 e 1. Progresso de quem importa e planilha na Auditoria ────────────
    console.log("\n4. Progresso para quem importa");
    // Envio lento de propósito, para o cartão do envio aparecer.
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: 200 * 1024,
    });
    await page.locator('input[type="file"][accept=".xlsx"]').setInputFiles(boa);
    await page.waitForTimeout(4000);
    const cartaoEnvio = page.locator('section[role="status"]', { hasText: "Sua importação" });
    const textoEnvio = (await cartaoEnvio.count()) ? await cartaoEnvio.innerText() : "";
    diga(
      /Enviando/.test(textoEnvio) && /MB enviados/.test(textoEnvio),
      "o cartão mostra o envio",
      textoEnvio,
    );
    await foto("4-envio");
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });

    const resumo = page.locator("[data-resumo-importacao]");
    await resumo.waitFor({ timeout: 120_000 });
    await page.getByRole("button", { name: /^Importar 3 conexos$/ }).click();
    await resumo.waitFor({ state: "detached", timeout: 60_000 });
    diga(true, "o diálogo fecha ao aplicar");
    await page.waitForTimeout(800);
    await foto("4-aplicando");

    // O registro da Auditoria já existe e tem a planilha, enquanto aplica ou logo depois.
    const reg = await queryOne<{ id: string }>(
      `select top 1 id from conexos_audit where usuario = @p0 order by criado_em desc`,
      [LOGIN],
    );
    diga(!!reg, "a linha da Auditoria nasce ao aplicar");

    const concluida = page.locator('section[role="status"]', { hasText: "Importação concluída" });
    await concluida.waitFor({ timeout: 180_000 });
    const textoFim = await concluida.innerText();
    diga(/Conexos criados\s*3/.test(textoFim), "o cartão mostra o resultado (3 criados)", textoFim);
    await foto("4-concluida");
    await concluida.getByRole("button", { name: "Ver na Auditoria" }).click();
    await page.waitForTimeout(3000);
    diga(
      (await page.getByRole("tab", { name: "Auditoria" }).getAttribute("aria-selected")) === "true",
      '"Ver na Auditoria" abre a aba Auditoria',
    );

    console.log("\n1. Planilha na Auditoria");
    const linhaCarga = page.locator("tr", { hasText: `carga-e2e-${SUFIXO}` }).first();
    await linhaCarga.waitFor({ timeout: 60_000 });
    const botaoBaixar = linhaCarga.getByRole("button", { name: /carga-e2e-/ });
    diga(await botaoBaixar.isVisible(), "a carga tem o link de download");
    await foto("1-auditoria");
    const baixado = await page.evaluate(async (id) => {
      const resposta = await fetch(`/api/auditoria/planilha?id=${encodeURIComponent(id)}`);
      const bytes = new Uint8Array(await resposta.arrayBuffer());
      const hashBytes = await crypto.subtle.digest("SHA-256", bytes);
      return {
        status: resposta.status,
        tipo: resposta.headers.get("content-type"),
        hash: [...new Uint8Array(hashBytes)]
          .map((byte) => byte.toString(16).padStart(2, "0"))
          .join(""),
      };
    }, reg!.id);
    const original = createHash("sha256")
      .update(await readFile(boa))
      .digest("hex");
    diga(baixado.status === 200, "a rota devolve 200", JSON.stringify(baixado));
    diga(baixado.hash === original, "o arquivo baixado é idêntico ao enviado");
    diga(/spreadsheetml/.test(baixado.tipo ?? ""), "como planilha do Excel", String(baixado.tipo));
    const sobra = await queryOne<{ n: number }>(
      `select count(*) as n from conexos_import_arquivo a
         join conexos_import i on i.id = a.import_id where i.usuario = @p0`,
      [LOGIN],
    );
    diga(Number(sobra?.n) === 0, "a cópia de envio saiu do staging ao passar para a Auditoria");
    const semSessao = await fetch(`${BASE}/api/auditoria/planilha?id=${reg!.id}`);
    diga(semSessao.status === 401, "sem sessão, a rota recusa", String(semSessao.status));

    // Desfaz a carga do teste pelo botão da Auditoria.
    await linhaCarga.getByRole("button", { name: "Desfazer" }).click();
    await page.getByRole("button", { name: "Desfazer importação" }).click();
    await page.waitForTimeout(8000);
  } finally {
    await browser.close();
    await limpar();
    await unlink(torta).catch(() => {});
    await unlink(boa).catch(() => {});
    await (await getPool()).close();
  }
  console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
  process.exit(falhas ? 1 : 0);
}

main().catch((erro) => {
  console.error(erro);
  process.exit(1);
});
