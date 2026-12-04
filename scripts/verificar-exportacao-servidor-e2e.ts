/**
 * A exportação em segundo plano, pela tela (1.4.27).
 *
 *   npx tsx --env-file=.env scripts/verificar-exportacao-servidor-e2e.ts [baseUrl]
 *
 * Precisa de uma base com mais de 10 mil conexos (o limite a partir do qual a
 * planilha vai para o servidor). Confere:
 *
 *   • com filtro pequeno, a planilha continua saindo na hora, do navegador;
 *   • com a base inteira, a tela avisa "Gerando a planilha", dá para cancelar,
 *     dá para trocar de tela e o aviso continua, e ao recarregar a página ele
 *     volta;
 *   • pronta, o botão "Baixar" entrega o arquivo com todas as linhas;
 *   • uma segunda exportação da mesma pessoa, com uma em andamento, é recusada;
 *   • o endereço do download não entrega nada para um id que não é da pessoa.
 *
 * Só lê a base. Cria e apaga o usuário de teste.
 */
import ExcelJS from "exceljs";
import { chromium, type Page } from "playwright";
import { execute, getPool, query } from "../src/db/client";

const BASE = process.argv[2] ?? "http://localhost:5173";
const LOGIN = "e2e-exportacao";
const SENHA = "Exportar!2026#e2e";

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

async function limpar() {
  await execute(
    `delete from sessions where user_id in (select id from managed_users where login = @p0)`,
    [LOGIN],
  ).catch(() => {});
  await execute(`delete from managed_users where login = @p0`, [LOGIN]).catch(() => {});
  await execute(`delete from user_preferences where user_id = @p0`, [LOGIN]).catch(() => {});
  // Desde a 1.4.36 as exportações (e os arquivos) ficam no banco.
  await execute(`delete from exportacoes where login = @p0`, [LOGIN]).catch(() => {});
}

const [{ total }] = await query<{ total: number }>(`select count(*) as total from conexos`);
if (Number(total) <= 10_000) {
  console.log(`A base tem ${total} conexos; este roteiro precisa de mais de 10 mil.`);
  await (await getPool()).close();
  process.exit(1);
}
// Um pedaço de nome que traga poucas linhas, para a exportação do navegador.
const [pouco] = await query<{ nome: string; n: number }>(
  `select top 1 p.nome, count(*) as n from conexos c join pessoas p on p.id = c.pessoa_id
    where len(p.nome) > 12 group by p.nome having count(*) between 20 and 2000 order by count(*) desc`,
);
const bcrypt = await import("bcryptjs");
const { nanoid } = await import("nanoid");
const [perfil] = await query<{ id: string }>(
  `select top (1) id from access_profiles order by len(permissions) desc`,
);
await limpar();
await execute(
  `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
   values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, 0, @p6, @p6)`,
  [
    nanoid(),
    "E2E Exportação",
    "exportacao@local",
    LOGIN,
    await bcrypt.hash(SENHA, 12),
    perfil.id,
    new Date(),
  ],
);

const aviso = (page: Page, texto: RegExp) =>
  page.locator("[data-sonner-toast]").filter({ hasText: texto });
async function pedirDados(page: Page) {
  // O menu às vezes ainda está fechando do clique anterior: tenta de novo.
  const item = page.getByRole("menuitem", { name: /Dados atuais/ });
  for (let i = 0; i < 5; i++) {
    await page.locator('[data-acao="planilha"]').click();
    if (
      await item.waitFor({ timeout: 3000 }).then(
        () => true,
        () => false,
      )
    )
      break;
    await page.keyboard.press("Escape");
    await page.waitForTimeout(500);
  }
  await item.click();
}
async function linhasDoArquivo(caminho: string): Promise<number> {
  const leitor = new ExcelJS.stream.xlsx.WorkbookReader(caminho, {
    entries: "emit",
    sharedStrings: "cache",
    styles: "ignore",
    worksheets: "emit",
  });
  let contagem = 0;
  for await (const aba of leitor) {
    if ((aba as unknown as { name: string }).name !== "Conexos") continue;
    for await (const _linha of aba) contagem++;
  }
  return contagem;
}

const browser = await chromium.launch({ channel: "msedge" });
try {
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`, { waitUntil: "load", timeout: 120_000 });
  await page.waitForTimeout(3000);
  await page.fill("#username", LOGIN, { timeout: 60_000 });
  await page.fill("#password", SENHA);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  for (
    let i = 0;
    i < 60 && !(await ctx.cookies()).find((cookie) => cookie.name === "sg_sessao");
    i++
  )
    await page.waitForTimeout(500);
  await page.goto(`${BASE}/conexos`, { waitUntil: "load", timeout: 120_000 });
  await page.locator('td[data-cel-col="id"]').first().waitFor({ timeout: 120_000 });

  console.log("\nExportação pequena: sai do navegador, na hora");
  await page.getByPlaceholder("Busca global...").fill(pouco.nome);
  await page.waitForTimeout(4000);
  const [pequena] = await Promise.all([
    page.waitForEvent("download", { timeout: 120_000 }),
    pedirDados(page),
  ]);
  const linhasPequena = await linhasDoArquivo(await pequena.path());
  diga(linhasPequena >= 3 && linhasPequena < 10_002, `baixou ${linhasPequena - 2} linhas`, "");
  diga(
    (await aviso(page, /Gerando a planilha|na fila/).count()) === 0,
    'sem aviso de "Gerando a planilha"',
  );
  await page.getByPlaceholder("Busca global...").fill("");
  await page.waitForTimeout(4000);

  console.log("\nExportação grande: no servidor, em segundo plano");
  await pedirDados(page);
  await aviso(page, /Gerando a planilha|na fila/).waitFor({ timeout: 30_000 });
  diga(true, 'a tela avisa "Gerando a planilha"');
  await aviso(page, /Gerando a planilha: [\d.]+ de [\d.]+ linhas/).waitFor({ timeout: 120_000 });
  diga(true, "com o andamento em linhas");

  await aviso(page, /Gerando a planilha/)
    .getByRole("button", { name: "Cancelar" })
    .click();
  await aviso(page, /Exportação cancelada/).waitFor({ timeout: 60_000 });
  // O aviso sai com animação: espera ele deixar a tela, em vez de contar na hora.
  const saiu = await aviso(page, /Gerando a planilha/)
    .waitFor({ state: "detached", timeout: 10_000 })
    .then(
      () => true,
      () => false,
    );
  diga(saiu, "Cancelar tira o aviso e cancela");
  await page.waitForTimeout(1500);

  await pedirDados(page);
  await aviso(page, /Gerando a planilha|na fila/).waitFor({ timeout: 30_000 });
  // Segunda exportação com uma em andamento: recusada.
  await pedirDados(page);
  await aviso(page, /já tem uma exportação em andamento/).waitFor({ timeout: 30_000 });
  diga(true, "segunda exportação ao mesmo tempo é recusada, com aviso");

  // Troca de tela: o aviso continua.
  await page.locator('a[href="/contratos"]').first().click();
  await page.waitForURL(/\/contratos/, { timeout: 60_000 });
  await page.waitForTimeout(3000);
  diga(
    (await aviso(page, /Gerando a planilha|Planilha pronta/).count()) === 1,
    "trocar de tela não tira o aviso",
  );
  // Recarregar a página: o aviso volta, porque a situação vem do servidor.
  await page.reload({ waitUntil: "load" });
  await aviso(page, /Gerando a planilha|Planilha pronta/).waitFor({ timeout: 60_000 });
  diga(true, "recarregar a página traz o aviso de volta");

  const inicioEspera = Date.now();
  await aviso(page, /Planilha pronta/).waitFor({ timeout: 900_000 });
  const texto = (await aviso(page, /Planilha pronta/).innerText()).replace(/\s+/g, " ");
  diga(
    texto.includes(Number(total).toLocaleString("pt-BR")),
    `"${texto.slice(0, 60)}" (${Math.round((Date.now() - inicioEspera) / 1000)} s depois de recarregar)`,
    `esperava ${total} linhas`,
  );

  const outro = await page.evaluate(async () => {
    const resposta = await fetch("/api/conexos/exportacao?id=nao-existe");
    return resposta.status;
  });
  diga(outro === 404, "id que não é da pessoa: 404", String(outro));

  const [grande] = await Promise.all([
    page.waitForEvent("download", { timeout: 120_000 }),
    aviso(page, /Planilha pronta/)
      .getByRole("button", { name: "Baixar" })
      .click(),
  ]);
  const caminho = await grande.path();
  diga(/^conexos-\d{4}-\d{2}-\d{2}\.xlsx$/.test(grande.suggestedFilename()), "nome do arquivo");
  const linhas = await linhasDoArquivo(caminho);
  diga(linhas === Number(total) + 2, `o arquivo tem as ${total} linhas`, `${linhas - 2}`);
  await page.waitForTimeout(1500);
  diga((await aviso(page, /Planilha pronta/).count()) === 0, "depois de baixar, o aviso sai");
  await page.reload({ waitUntil: "load" });
  await page.waitForTimeout(5000);
  diga((await aviso(page, /Planilha pronta/).count()) === 0, "e não volta ao recarregar");
} catch (erro) {
  diga(
    false,
    "o roteiro quebrou",
    erro instanceof Error ? (erro.stack ?? erro.message) : String(erro),
  );
} finally {
  await browser.close();
  await limpar();
  await (await getPool()).close();
}
console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);
