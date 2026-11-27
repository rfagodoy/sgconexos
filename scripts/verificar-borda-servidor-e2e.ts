/**
 * Bordas do servidor (1.4.31, revisão do teste de invasão): o que acontece
 * ANTES de qualquer função da aplicação.
 *
 *   npm run build && npm start      (em outro terminal)
 *   npx tsx --env-file=.env scripts/verificar-borda-servidor-e2e.ts [baseUrl]
 *
 * Roda contra o BUILD (`start-server.mjs`): os limites de corpo moram lá, e o
 * servidor de desenvolvimento não os tem. Confere:
 *   1. envio > 1 MB sem cookie: 413, sem ler o corpo;
 *   2. envio > 1 MB com cookie de sessão que não vale: 401, não 413;
 *   3. gravação com sessão válida vinda de outro site, na rota de envio de
 *      planilha: 403 (a conferência de origem cobre as rotas de envio);
 *   4. envio > 1 MB com sessão válida e da própria origem: passa do limite e
 *      chega à aplicação, que recusa o arquivo por não ser .xlsx (400);
 *   5. server function que não existe: 404;
 *   6. server function que exige sessão, repetida sem o cookie: 401, antes
 *      do validador e do corpo da função;
 *   7. a função pública de login continua respondendo sem sessão;
 *   8. (1.4.32) `/_serverFn/` sem id: 404, sem linha em Administração › Erros;
 *   9. (1.4.32) TRACE, PUT, PROPFIND e DELETE: 405 na hora;
 *  10. (1.4.32) corpo de server function ilegível: 400, não 500;
 *  11. (1.4.32) as páginas saem com CSP de nonce (sem 'unsafe-inline'), todo
 *      <script> do HTML traz o nonce, e as telas principais abrem sem nenhum
 *      bloqueio de CSP no console do navegador.
 *
 * Cria e apaga o próprio usuário. Nenhum caso grava nada.
 */
import { chromium } from "playwright";
import { execute, getPool, query } from "../src/db/client";

const BASE = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const LOGIN = "e2e-borda-servidor";
const SENHA = "BordaServidor!2026#e2e";

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok || !det ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

const DOIS_MB = new Uint8Array(2 * 1024 * 1024).fill(0x41);

async function enviar(
  caminho: string,
  opcoes: {
    cookie?: string;
    origem?: string;
    corpo?: Uint8Array;
    cabecalhos?: Record<string, string>;
  },
) {
  const headers: Record<string, string> = {
    "content-type": "application/octet-stream",
    "x-arquivo-nome": "nao-e-planilha.xlsx",
    ...(opcoes.cabecalhos ?? {}),
  };
  if (opcoes.cookie) headers.cookie = opcoes.cookie;
  if (opcoes.origem) {
    headers.origin = opcoes.origem;
    headers["sec-fetch-site"] = opcoes.origem === BASE ? "same-origin" : "cross-site";
  }
  try {
    const resposta = await fetch(`${BASE}${caminho}`, {
      method: "POST",
      headers,
      body: (opcoes.corpo ?? new Uint8Array(10)) as unknown as BodyInit,
    });
    return { status: resposta.status, corpo: (await resposta.text()).slice(0, 200) };
  } catch (erro) {
    // O servidor pode fechar a conexão depois de responder 413/401 enquanto o
    // corpo ainda sobe; o fetch do Node às vezes só vê o fechamento.
    return { status: -1, corpo: String((erro as Error).cause ?? erro) };
  }
}

async function main() {
  console.log(`base: ${BASE}\n`);
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  await execute(`delete from managed_users where login = @p0`, [LOGIN]);
  await execute(
    `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, 'E2E borda do servidor', '', @p1, @p2, 'system-admin', 1, 0, 0, @p3, @p3)`,
    [nanoid(), LOGIN, await bcrypt.hash(SENHA, 12), new Date()],
  );

  const browser = await chromium.launch({ channel: "msedge" });
  try {
    const contexto = await browser.newContext();
    const page = await contexto.newPage();
    // Bloqueio de CSP aparece como erro no console (caso 11).
    const bloqueiosCsp: string[] = [];
    page.on("console", (mensagem) => {
      if (/Content Security Policy|Refused to (execute|load)/i.test(mensagem.text()))
        bloqueiosCsp.push(`${page.url()}: ${mensagem.text().slice(0, 160)}`);
    });
    // Guarda as chamadas reais de server function (o corpo vai no formato do
    // TanStack), para repeti-las sem o cookie nos casos 6 e 7.
    type Chamada = { url: string; headers: Record<string, string>; corpo: string | null };
    const chamadas: Chamada[] = [];
    page.on("request", (requisicao) => {
      const url = requisicao.url();
      if (!url.includes("/_serverFn/") || requisicao.method() !== "POST") return;
      chamadas.push({ url, headers: requisicao.headers(), corpo: requisicao.postData() });
    });

    await page.goto(`${BASE}/login`, { waitUntil: "networkidle", timeout: 120_000 });
    await page.fill("#username", LOGIN, { timeout: 60_000 });
    await page.fill("#password", SENHA);
    await page.getByRole("button", { name: "Entrar" }).click();
    await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 60_000 });
    // A primeira chamada POST é a do login (pública); as seguintes exigem sessão.
    const publica = chamadas[0] ?? null;
    await page.goto(`${BASE}/conexos`, { waitUntil: "load", timeout: 120_000 });
    await page.waitForTimeout(3000);
    const sessao = (await contexto.cookies()).find((cookie) => cookie.name === "sg_sessao");
    if (!sessao) throw new Error("o login não deixou o cookie sg_sessao");
    const cookie = `sg_sessao=${sessao.value}`;

    console.log("1. Envio grande sem sessão");
    const r1 = await enviar("/api/conferencia/enviar", { origem: BASE, corpo: DOIS_MB });
    diga(
      r1.status === 413 || r1.status === -1,
      "recusado (413) antes de ler o corpo",
      JSON.stringify(r1),
    );

    console.log("\n2. Envio grande com cookie que não vale");
    const r2 = await enviar("/api/conferencia/enviar", {
      origem: BASE,
      cookie: "sg_sessao=nao-vale",
      corpo: DOIS_MB,
    });
    diga(r2.status === 401, "recusado com 401 (sessão), não 413", JSON.stringify(r2));

    console.log("\n3. Envio com sessão válida vindo de outro site");
    const r3 = await enviar("/api/conferencia/enviar", {
      origem: "https://outro-site.exemplo",
      cookie,
    });
    diga(r3.status === 403, "recusado (403) pela conferência de origem", JSON.stringify(r3));

    console.log("\n4. Envio grande com sessão válida, da própria origem");
    const r4 = await enviar("/api/conferencia/enviar", { origem: BASE, cookie, corpo: DOIS_MB });
    diga(
      r4.status === 400,
      "passa do limite e a aplicação recusa o arquivo (400, não é .xlsx)",
      JSON.stringify(r4),
    );

    console.log("\n5. Server function que não existe");
    const r5 = await fetch(`${BASE}/_serverFn/nao-existe-${nanoid(6)}`, {
      headers: { cookie, "x-tsr-serverfn": "true" },
    });
    diga(r5.status === 404, "404", String(r5.status));

    const semCookie = (headers: Record<string, string>) =>
      Object.fromEntries(
        Object.entries(headers).filter(([nome]) => nome.toLowerCase() !== "cookie"),
      );

    console.log("\n6. Server function protegida, repetida sem o cookie");
    const protegida = chamadas.slice(1).find((chamada) => chamada.corpo !== null) ?? null;
    if (!protegida) diga(false, "nenhuma chamada POST de server function capturada na grade");
    else {
      const r6 = await fetch(protegida.url, {
        method: "POST",
        headers: { ...semCookie(protegida.headers), origin: BASE, "sec-fetch-site": "same-origin" },
        body: protegida.corpo,
      });
      diga(r6.status === 401, "401", `${r6.status} ${(await r6.text()).slice(0, 200)}`);
    }

    console.log("\n7. Função pública (login) sem sessão");
    if (!publica) diga(false, "a chamada do login não foi capturada");
    else {
      const r7 = await fetch(publica.url, {
        method: "POST",
        headers: { ...semCookie(publica.headers), origin: BASE, "sec-fetch-site": "same-origin" },
        body: publica.corpo,
      });
      diga(r7.status === 200, "responde sem exigir sessão (200)", String(r7.status));
    }

    const contarErros = async () =>
      Number((await query<{ n: number }>(`select count(*) as n from erros_sistema`))[0]?.n ?? 0);

    console.log("\n8. /_serverFn/ sem id");
    const errosAntes = await contarErros();
    const r8 = await fetch(`${BASE}/_serverFn/`);
    const r8b = await fetch(`${BASE}/_serverFn//`, { method: "POST" });
    diga(r8.status === 404 && r8b.status === 404, "404", `${r8.status} ${r8b.status}`);
    diga((await contarErros()) === errosAntes, "nenhuma linha nova em Administração › Erros");

    console.log("\n9. Métodos que o sistema não usa");
    // node:http, e não fetch: o fetch se recusa a mandar TRACE.
    const { request: pedir } = await import("node:http");
    const statusDoMetodo = (metodo: string) =>
      new Promise<number>((resolver) => {
        const pedido = pedir(`${BASE}/conexos`, { method: metodo, timeout: 5000 }, (resposta) => {
          resposta.resume();
          resolver(resposta.statusCode ?? -1);
        });
        pedido.on("timeout", () => {
          pedido.destroy();
          resolver(-1);
        });
        pedido.on("error", () => resolver(-1));
        pedido.end();
      });
    for (const metodo of ["TRACE", "PUT", "PROPFIND", "DELETE"]) {
      const r9 = await statusDoMetodo(metodo);
      diga(r9 === 405, `${metodo}: 405 na hora`, String(r9));
    }

    console.log("\n10. Corpo de server function ilegível");
    if (!protegida) diga(false, "nenhuma chamada capturada");
    else {
      const r10 = await fetch(protegida.url, {
        method: "POST",
        headers: { ...protegida.headers, cookie, origin: BASE, "sec-fetch-site": "same-origin" },
        body: '{"t":99999999999999999999,"i":"x"}',
      });
      diga(r10.status === 400, "400", String(r10.status));
    }

    console.log("\n11. CSP com nonce nas páginas");
    const rPagina = await fetch(`${BASE}/login`);
    const csp = rPagina.headers.get("content-security-policy") ?? "";
    const html = await rPagina.text();
    const nonce = /'nonce-([^']+)'/.exec(csp)?.[1] ?? "";
    diga(
      !!nonce && !/script-src[^;]*unsafe-inline/.test(csp),
      "script-src com nonce, sem 'unsafe-inline'",
      csp,
    );
    const scripts = html.match(/<script\b[^>]*>/g) ?? [];
    diga(
      scripts.length > 0 && scripts.every((tag) => tag.includes(`nonce="${nonce}"`)),
      `os ${scripts.length} <script> da página trazem o nonce`,
      scripts.filter((tag) => !tag.includes("nonce")).join(" "),
    );
    for (const caminho of [
      "/",
      "/conexos",
      "/cadastros/pessoas",
      "/contratos",
      "/produtos",
      "/cadastros/moedas",
      "/administracao",
    ]) {
      await page.goto(`${BASE}${caminho}`, { waitUntil: "load", timeout: 120_000 });
      await page.waitForTimeout(2500);
    }
    // O script do tema rodou (ele põe a classe no <html>).
    const tema = await page.evaluate(() => document.documentElement.className);
    diga(/\b(light|dark)\b/.test(tema), "o script do tema rodou", tema);
    diga(bloqueiosCsp.length === 0, "nenhum bloqueio de CSP no console", bloqueiosCsp.join(" | "));
  } finally {
    await browser.close();
    await execute(
      `delete from sessions where user_id in (select id from managed_users where login = @p0)`,
      [LOGIN],
    ).catch(() => {});
    await execute(`delete from managed_users where login = @p0`, [LOGIN]);
    await (await getPool()).close();
  }
  console.log(falhas ? `\n✗ ${falhas} falha(s)` : "\n✓ tudo certo");
  process.exit(falhas ? 1 : 0);
}

main().catch(async (erro) => {
  console.error(erro);
  process.exit(1);
});
