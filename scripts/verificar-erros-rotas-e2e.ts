/**
 * As rotas próprias da 1.1.15 no registro de erros da 1.2 (Administração › Erros):
 *
 *   npx tsx --env-file=.env scripts/verificar-erros-rotas-e2e.ts [baseUrl]
 *
 *   - recusa normal (conferência ou carga inexistente) volta 404 e NÃO entra no
 *     registro;
 *   - arquivo que não é .xlsx, na importação e na conferência: recusa clara
 *     (400) logo no envio, sem trava presa e fora do registro;
 *   - a conferência em segundo plano que quebra (o banco falha ao começar a
 *     leitura, por uma trigger temporária do teste) entra no registro, com quem
 *     enviou, e a conferência fica com status ERRO;
 *   - um .xlsx cortado ao meio é recusado (400) logo no envio (1.4.31: zip sem
 *     índice central não passa mais — era a brecha do zip-bomb).
 *
 * O padrão é a porta do `npm start`. Cria e apaga o próprio usuário, as
 * conferências e as linhas do registro que provocou.
 */
import ExcelJS from "exceljs";
import { chromium } from "playwright";
import { execute, getPool, query, queryOne } from "../src/db/client";

const BASE = process.argv[2] ?? "http://localhost:3000";
const LOGIN = "e2e-erros-rotas";
const SENHA = "ErrosRotas!2026#e2e";
const TRIGGER_DO_TESTE = "tr_e2e_erros_rotas_conferencia";

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

async function limpar() {
  await execute(`delete from conferencias where usuario = @p0`, [LOGIN]).catch(() => {});
  await execute(`delete from erros_sistema where usuario = @p0`, [LOGIN]).catch(() => {});
  await execute(`delete from managed_users where login = @p0`, [LOGIN]).catch(() => {});
  await execute(`delete from user_preferences where user_id = @p0`, [LOGIN]).catch(() => {});
}

const errosDoUsuario = () =>
  query<{ origem: string; mensagem: string; contexto: string | null }>(
    `select origem, mensagem, contexto from erros_sistema where usuario = @p0 order by id`,
    [LOGIN],
  );

async function main() {
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  await limpar();
  await execute(
    `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, 'E2E Erros', @p1, @p2, @p3, 'system-admin', 1, 0, 0, @p4, @p4)`,
    [nanoid(), `${LOGIN}@local`, LOGIN, await bcrypt.hash(SENHA, 12), new Date()],
  );

  // A conferência que quebra em segundo plano (1.4.31): um .xlsx VÁLIDO, e o
  // banco falha quando a leitura começa — uma trigger temporária recusa o
  // status LENDO das conferências deste usuário. Até a 1.4.30 a quebra vinha
  // de um .xlsx cortado ao meio; desde a 1.4.31 esse é recusado logo no envio
  // (zip sem índice central, a brecha do zip-bomb) e é testado em 2b. Arquivo
  // corrompido de outro jeito também é recusado no envio, e XML inválido vira
  // "sem cabeçalho" (recusa esperada, fora do registro).
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Planilha1");
  for (let i = 0; i < 2000; i++) ws.addRow([`ID ${i}`, i * 1.5, `texto ${i}`]);
  const inteiro = Buffer.from(await wb.xlsx.writeBuffer());
  const cortado = [...inteiro.subarray(0, Math.floor(inteiro.length / 2))];
  const valido = [...inteiro];

  const browser = await chromium.launch({ channel: "msedge" });
  try {
    const page = await (await browser.newContext()).newPage();
    await page.goto(`${BASE}/login`, { waitUntil: "load", timeout: 120_000 });
    await page.waitForTimeout(2000);
    await page.fill("#username", LOGIN, { timeout: 60_000 });
    await page.fill("#password", SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    for (
      let i = 0;
      i < 60 && !(await page.context().cookies()).find((cookie) => cookie.name === "sg_sessao");
      i++
    )
      await page.waitForTimeout(1000);

    // O login navega sozinho; as chamadas abaixo precisam de uma página parada.
    await page.goto(`${BASE}/conexos`, { waitUntil: "load", timeout: 120_000 });
    await page.waitForTimeout(2000);

    console.log("\n1. Recusas normais não entram no registro");
    const st = await page.evaluate(async () => {
      const respConferencia = await fetch("/api/conferencia/planilha?id=nao-existe");
      const respAuditoria = await fetch("/api/auditoria/planilha?id=nao-existe");
      return {
        conf: respConferencia.status,
        confTxt: await respConferencia.text(),
        aud: respAuditoria.status,
      };
    });
    diga(st.conf === 404, "planilha de conferência inexistente → 404", `${st.conf} ${st.confTxt}`);
    diga(st.aud === 404, "planilha da Auditoria inexistente → 404", String(st.aud));
    diga((await errosDoUsuario()).length === 0, "e nada no registro");

    console.log("\n2. Conferência em segundo plano que quebra");
    await execute(`
      CREATE OR ALTER TRIGGER ${TRIGGER_DO_TESTE} ON conferencias AFTER UPDATE AS
      IF EXISTS (SELECT 1 FROM inserted WHERE status = 'LENDO' AND usuario = '${LOGIN}')
        THROW 50000, 'e2e: falha provocada no banco ao começar a leitura', 1;`);
    const env = await page.evaluate(async (bytes) => {
      const resposta = await fetch("/api/conferencia/enviar", {
        method: "POST",
        headers: { "x-arquivo-nome": "valida.xlsx", "content-type": "application/octet-stream" },
        body: new Uint8Array(bytes),
      });
      return { status: resposta.status, corpo: await resposta.text() };
    }, valido);
    diga(
      env.status === 200,
      "o envio é aceito (a leitura é em segundo plano)",
      JSON.stringify(env),
    );
    const id = env.status === 200 ? (JSON.parse(env.corpo) as { id: string }).id : "";
    let status = "";
    for (let i = 0; i < 60 && id; i++) {
      status =
        (await queryOne<{ status: string }>(`select status from conferencias where id = @p0`, [id]))
          ?.status ?? "";
      if (status !== "LENDO" && status !== "COMPARANDO") break;
      await page.waitForTimeout(1000);
    }
    await execute(`DROP TRIGGER IF EXISTS ${TRIGGER_DO_TESTE}`);
    diga(status === "ERRO", "a conferência fica com status ERRO", status);
    const reg = (await errosDoUsuario()).filter(
      (erro) => erro.origem === "Conferência com o SharePoint",
    );
    diga(reg.length === 1, "o erro está no registro, com quem enviou", JSON.stringify(reg));
    diga(
      !!reg[0]?.contexto && reg[0].contexto.includes(id),
      "com o id da conferência no contexto",
      reg[0]?.contexto ?? "",
    );

    console.log("\n2b. .xlsx cortado ao meio (zip sem índice central)");
    const cortada = await page.evaluate(async (bytes) => {
      const resposta = await fetch("/api/conferencia/enviar", {
        method: "POST",
        headers: { "x-arquivo-nome": "cortada.xlsx", "content-type": "application/octet-stream" },
        body: new Uint8Array(bytes),
      });
      return { status: resposta.status, corpo: (await resposta.text()).slice(0, 200) };
    }, cortado);
    diga(cortada.status === 400, "recusado logo no envio (400)", JSON.stringify(cortada));

    console.log("\n3. Arquivo que não é .xlsx");
    const antes = (await errosDoUsuario()).length;
    // Sem função nomeada dentro do evaluate: o tsx a embrulha num `__name`
    // que não existe na página.
    const [imp, conf] = await page.evaluate(async () => {
      const lixo = new Uint8Array(4096).map((_, i) => (i * 37) % 251);
      const saida: { status: number; corpo: string }[] = [];
      for (const rota of ["/api/importacao/enviar", "/api/conferencia/enviar"]) {
        const resposta = await fetch(rota, {
          method: "POST",
          headers: {
            "x-arquivo-nome": "corrompida.xlsx",
            "content-type": "application/octet-stream",
          },
          body: lixo,
        });
        saida.push({ status: resposta.status, corpo: (await resposta.text()).slice(0, 300) });
      }
      return saida;
    });
    const recusas = { imp, conf };
    for (const [nome, recusa] of [
      ["importação", recusas.imp],
      ["conferência", recusas.conf],
    ] as const)
      diga(
        recusa.status === 400 && recusa.corpo.includes("não é uma planilha .xlsx válida"),
        `${nome}: recusa clara no envio`,
        JSON.stringify(recusa),
      );
    const novos = (await errosDoUsuario()).slice(antes);
    diga(novos.length === 0, "e nada no registro", JSON.stringify(novos));
    const presa = await queryOne<{ n: number }>(
      `select count(*) as n from conexos_import
        where usuario = @p0 and trava_ate > sysdatetimeoffset() and status <> 'ERRO'`,
      [LOGIN],
    ).catch(() => null);
    diga(!Number(presa?.n), "e não sobra carga presa", String(presa?.n));
  } finally {
    await execute(`DROP TRIGGER IF EXISTS ${TRIGGER_DO_TESTE}`).catch(() => {});
    await browser.close();
    await execute(`delete from conexos_import where usuario = @p0`, [LOGIN]).catch(() => {});
    await limpar();
    await (await getPool()).close();
  }
  console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
  process.exit(falhas ? 1 : 0);
}

void main();
