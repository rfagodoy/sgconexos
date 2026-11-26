/**
 * A importação da 1.1.13, de ponta a ponta no navegador:
 *
 *   SQLSERVER_DATABASE=sgconexos_teste \
 *     npx tsx --env-file=.env scripts/verificar-importacao-segundo-plano-e2e.ts <planilha.xlsx> [baseUrl]
 *
 * A planilha precisa ter IDs na faixa 994000000+ (é por ela que o teste conta e
 * limpa), mais de 20 mil linhas (dois lotes da inclusão) e algumas células
 * ilegíveis (para haver planilha de inconsistências).
 *
 *   1. envia a planilha e espera a conferência;
 *   2. baixa a planilha com as linhas a corrigir — agora gerada no servidor;
 *   3. clica em Importar e acompanha o andamento na tela (a aplicação roda em
 *      segundo plano; até a 1.1.12 o botão segurava a requisição inteira);
 *   4. confere no banco: todas as linhas viraram conexo, a carga ficou
 *      APLICADA, o staging foi apagado e a Auditoria tem a linha da carga;
 *   5. desfaz pela Auditoria e confere que os conexos saíram.
 *
 * O padrão é a porta do `npm start`; em desenvolvimento passe
 * `http://localhost:5173`. Cria um usuário temporário e apaga no fim, com os
 * cadastros que a carga criou.
 */
import { chromium, type Page } from "playwright";
import ExcelJS from "exceljs";
import { execute, getPool, query, queryOne } from "../src/db/client";

const ARQUIVO = process.argv[2];
const BASE = process.argv[3] ?? "http://localhost:3100";
const LOGIN = "e2e-1-1-13";
const SENHA = "Versao1113!2026#e2e";
const FAIXA = [994_000_000, 994_999_999] as const;

if (!ARQUIVO) {
  console.error("uso: … verificar-importacao-segundo-plano-e2e.ts <planilha.xlsx> [baseUrl]");
  process.exit(1);
}

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${det ? `  — ${det}` : ""}`);
  if (!ok) falhas++;
};

async function semear() {
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  const [perfil] = await query<{ id: string }>(
    `select top (1) id from access_profiles order by len(permissions) desc`,
  );
  if (!perfil) throw new Error("nenhum access_profile na base");
  await execute(`delete from managed_users where login = @p0`, [LOGIN]);
  await execute(
    `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, 0, @p6, @p6)`,
    [
      nanoid(),
      "E2E 1.1.13",
      "v1113@local",
      LOGIN,
      await bcrypt.hash(SENHA, 12),
      perfil.id,
      new Date(),
    ],
  );
}

const contarConexos = async () =>
  Number(
    (
      await queryOne<{ n: number }>(
        `select count(*) as n from conexos where try_convert(bigint, id) between @p0 and @p1`,
        [...FAIXA],
      )
    )?.n ?? 0,
  );

async function limpar() {
  const cargas = await query<{ id: string }>(`select id from conexos_import where usuario = @p0`, [
    LOGIN,
  ]);
  await execute(`delete from conexos where try_convert(bigint, id) between @p0 and @p1`, [
    ...FAIXA,
  ]);
  await execute(`delete from conexos_excluidos where id_numerico between @p0 and @p1`, [...FAIXA]);
  for (const tabela of ["elenco_items", "licenciamentos", "reexibicoes"])
    await execute(
      `delete from ${tabela} where produto_id in (select id from produtos where titulo like 'ZZE2E%')`,
    );
  await execute(`delete from produtos where titulo like 'ZZE2E%'`);
  await execute(`delete from pessoas where nome like 'ZZE2E%'`);
  for (const { id } of cargas) {
    for (const tabela of [
      "conexos_import_linhas",
      "conexos_import_mapa",
      "conexos_import_pendencias",
      "conexos_import_alteracoes",
    ])
      await execute(`delete from ${tabela} where import_id = @p0`, [id]);
    await execute(`delete from conexos_audit where import_id = @p0`, [id]);
    await execute(`delete from conexos_import where id = @p0`, [id]);
  }
  await execute(
    `delete from sessions where user_id in (select id from managed_users where login = @p0)`,
    [LOGIN],
  );
  await execute(`delete from managed_users where login = @p0`, [LOGIN]);
}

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
  await limpar();
  await semear();
  const browser = await chromium.launch({ channel: "msedge" });
  const page = await (
    await browser.newContext({ viewport: { width: 1366, height: 800 }, acceptDownloads: true })
  ).newPage();
  page.on("pageerror", (erro) => console.log("  [erro na página]", erro.message));
  try {
    await entrar(page);

    console.log("\n1. Conferência");
    await page.locator('input[type="file"][accept=".xlsx"]').setInputFiles(ARQUIVO);
    await page.getByText("Confirmar importação").waitFor({ timeout: 600_000 });
    diga(true, "a conferência abriu");

    console.log("\n2. Planilha com as linhas a corrigir");
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 600_000 }),
      page.getByRole("button", { name: /Baixar planilha com as linhas a corrigir/ }).click(),
    ]);
    const caminho = await download.path();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(caminho!);
    const aba = wb.getWorksheet("Conexos");
    const linhas = (aba?.rowCount ?? 0) - 2;
    diga(
      linhas > 0,
      "baixou, com as linhas marcadas",
      `${linhas} linha(s), ${download.suggestedFilename()}`,
    );
    const problema = String(aba?.getRow(3).getCell(1).value ?? "");
    diga(
      /item \d+ do Resumo/.test(problema),
      "a linha aponta o item do Resumo",
      problema.slice(0, 120),
    );
    diga(!!wb.getWorksheet("Resumo"), "tem a aba Resumo");

    console.log("\n3. Importar, em segundo plano");
    const t0 = Date.now();
    await page.getByRole("button", { name: /^Importar .* conexos?$/ }).click();
    const fases = new Set<string>();
    let viuContagem = false;
    // Desde a 1.1.15 o diálogo fecha ao aplicar e o andamento aparece no
    // cartão flutuante: a etapa em curso é a linha em destaque da lista, com a
    // contagem "· 12.000 de 25.000" quando a etapa conta linhas.
    const cartao = page.locator('section[role="status"]');
    const fim = (texto: RegExp) => cartao.filter({ hasText: texto }).count();
    for (;;) {
      if (await fim(/Importação concluída/)) break;
      if (await fim(/Importação interrompida/)) break;
      if (Date.now() - t0 > 30 * 60_000) throw new Error("a importação não terminou em 30 min");
      const atual = cartao.locator("li.font-medium").first();
      // A lista some quando a importação termina, e pode sumir ENTRE o count()
      // e a leitura: o prazo curto evita esperar 30 s por ela.
      const texto = (await atual.count())
        ? (await atual.innerText({ timeout: 2000 }).catch(() => "")).replace(/\s+/g, " ")
        : "";
      if (texto) {
        fases.add(texto.split("·")[0].trim());
        if (/\d de \d/.test(texto) && /Criando conexos/.test(texto)) {
          if (!viuContagem)
            await page.screenshot({ path: `${process.env.TEMP ?? "."}/e2e-1-1-13-andamento.png` });
          viuContagem = true;
        }
      }
      await page.waitForTimeout(1000);
    }
    const seg = ((Date.now() - t0) / 1000).toFixed(0);
    const ok = (await fim(/Importação concluída/)) > 0;
    diga(ok, "terminou com sucesso", `${seg} s`);
    diga(fases.size >= 3, "a tela mostrou as fases", [...fases].join(" → "));
    diga(viuContagem, "e a contagem de linhas na criação dos conexos");

    console.log("\n4. Banco");
    const total = await contarConexos();
    const carga = await queryOne<{ id: string; status: string; total_linhas: number }>(
      `select top 1 id, status, total_linhas from conexos_import where usuario = @p0 order by criado_em desc`,
      [LOGIN],
    );
    diga(carga?.status === "APLICADA", "a carga ficou APLICADA", carga?.status);
    diga(
      total === Number(carga?.total_linhas),
      "todas as linhas viraram conexo",
      `${total} de ${carga?.total_linhas}`,
    );
    // O staging sai DEPOIS de a carga virar APLICADA (a tela já mostrou o
    // sucesso): espera até um minuto.
    let staging = -1;
    for (let i = 0; i < 60 && staging !== 0; i++) {
      if (i) await page.waitForTimeout(1000);
      staging = Number(
        (
          await queryOne<{ n: number }>(
            `select count(*) as n from conexos_import_linhas where import_id = @p0`,
            [carga?.id],
          )
        )?.n,
      );
    }
    diga(staging === 0, "o staging foi apagado", `${staging}`);
    const audit = await queryOne<{ id: string; detalhes: string }>(
      `select id, detalhes from conexos_audit where import_id = @p0`,
      [carga?.id],
    );
    diga(
      !!audit?.detalhes.startsWith("Importação em massa"),
      "a Auditoria tem a carga",
      audit?.detalhes.slice(0, 100),
    );

    console.log("\n5. Desfazer pela Auditoria");
    const modulo = "/src/lib/conexos/import-actions.ts";
    // Importar `/src/...` pelo navegador só funciona no servidor de
    // desenvolvimento (Vite); no build de produção esta parte é pulada.
    const emDev = await page.evaluate(async (caminhoModulo) => {
      try {
        await import(/* @vite-ignore */ caminhoModulo);
        return true;
      } catch {
        return false;
      }
    }, modulo);
    if (!emDev) {
      console.log("  · pulado: só roda no servidor de desenvolvimento");
      return;
    }
    const resultado = await page.evaluate(
      async ([caminhoModulo, auditId]) => {
        const { desfazerImportacao } = await import(/* @vite-ignore */ caminhoModulo);
        return desfazerImportacao({ data: { auditId } });
      },
      [modulo, audit?.id ?? ""] as const,
    );
    diga(resultado.ok === true, "desfez", resultado.recusa ?? `${resultado.conexos} conexo(s)`);
    diga((await contarConexos()) === 0, "e os conexos saíram");
  } finally {
    await browser.close();
  }
}

try {
  await main();
} catch (erro) {
  falhas++;
  console.error(erro);
} finally {
  await limpar();
  await (await getPool()).close();
}
console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
