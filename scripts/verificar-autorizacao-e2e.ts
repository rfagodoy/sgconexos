/**
 * Prova, de ponta a ponta, que o servidor recusa quem não tem sessão.
 *
 *   npx tsx --env-file=.env scripts/verificar-autorizacao-e2e.ts [baseUrl]
 *
 * `verificar-autorizacao.ts` garante que todo server function DECLARA uma
 * guarda; este aqui garante que a guarda FUNCIONA — sobe um navegador, faz login
 * de verdade, captura a URL real de uma chamada protegida e repete essa mesma
 * chamada de um contexto SEM cookie.
 *
 * Antes da correção, essa segunda chamada devolvia os dados. É exatamente o
 * buraco que a auditoria encontrou (F8.1/F8.2): sessão só no `localStorage`,
 * nenhum server function conferindo nada.
 *
 * Cria e remove um usuário próprio (`auditoria-e2e`) para não depender de
 * credencial de ninguém nem deixar rastro.
 */
import { chromium } from "playwright";
import { query, execute, getPool } from "../src/db/client";

const BASE = process.argv[2] ?? "http://localhost:3100";
const LOGIN = "auditoria-e2e";
const SENHA = "Auditoria!2026#e2e";

let ok = true;
const diga = (passou: boolean, texto: string, detalhe = "") => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}${passou ? "" : "  → " + detalhe}`);
  if (!passou) ok = false;
};

async function semearUsuario(): Promise<string> {
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  const hash = await bcrypt.hash(SENHA, 12);

  // Usa o perfil que já tiver mais permissões, para o teste alcançar rotas reais.
  const [perfil] = await query<{ id: string }>(
    `select top (1) id from access_profiles order by len(permissions) desc`,
  );
  if (!perfil) throw new Error("nenhum access_profile na base");

  await execute(`delete from managed_users where login = @p0`, [LOGIN]);
  const id = nanoid();
  await execute(
    `insert into managed_users
       (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, 0, @p6, @p6)`,
    [id, "Auditoria E2E", "e2e@local", LOGIN, hash, perfil.id, new Date()],
  );
  return id;
}

async function removerUsuario() {
  // As sessões caem por ON DELETE CASCADE.
  await execute(`delete from managed_users where login = @p0`, [LOGIN]);
}

async function main() {
  console.log(`base: ${BASE}\n`);
  await semearUsuario();

  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();

    // Captura as chamadas de server function que a aplicação realmente faz.
    //
    // O id na URL é base64 de um JSON com o arquivo e o nome exportado — dá para
    // saber QUAL função é cada chamada, e é assim que se descarta as públicas
    // (login/me/logout), que não provariam nada.
    const chamadas: Array<{
      url: string;
      metodo: string;
      nome: string;
      headers: Record<string, string>;
      body: string | null;
    }> = [];
    page.on("request", (r) => {
      const u = r.url();
      if (!u.includes("_serverFn") || chamadas.some((c) => c.url === u)) return;
      let nome = "?";
      try {
        const id = decodeURIComponent(u.split("/_serverFn/")[1] ?? "");
        nome = Buffer.from(id, "base64").toString("utf8");
      } catch {
        /* mantém "?" */
      }
      // Os headers importam: sem os que o cliente do TanStack envia, a
      // requisição nem chega ao handler de server function — cai no roteador da
      // aplicação e devolve 500, o que passaria por "recusado" sem ter sido.
      chamadas.push({
        url: u,
        metodo: r.method(),
        nome,
        headers: r.headers(),
        body: r.postData(),
      });
    });

    await page.goto(`${BASE}/login`, { waitUntil: "networkidle", timeout: 120_000 });
    await page.fill("#username", LOGIN, { timeout: 60_000 });
    await page.fill("#password", SENHA);
    // O botão é `type="button"` com onClick — não há submit de formulário.
    await page.getByRole("button", { name: "Entrar" }).click();
    // A tela navega e dispara as chamadas do layout; dá tempo de o Vite compilar.
    await page.waitForTimeout(15_000);

    const cookies = await ctx.cookies();
    const sessao = cookies.find((c) => c.name === "sg_sessao");
    diga(!!sessao, "login criou o cookie de sessão");
    diga(sessao?.httpOnly === true, "cookie é HttpOnly (script da página não lê)");
    diga(sessao?.sameSite === "Lax", `cookie é SameSite=Lax`, String(sessao?.sameSite));

    const [naBase] = await query<{ n: number }>(
      `select count(*) as n from sessions s join managed_users u on u.id = s.user_id where u.login = @p0`,
      [LOGIN],
    );
    diga(naBase.n === 1, "sessão gravada no banco", `${naBase.n} linhas`);

    const arquivoDe = (nome: string) => /"file":"([^"]+)"/.exec(nome)?.[1] ?? "?";

    console.log(`\n  chamadas observadas: ${chamadas.length}`);
    for (const c of chamadas) {
      console.log(
        `    ${c.metodo.padEnd(5)} ${arquivoDe(c.nome).replace("?tss-serverfn-split", "")}`,
      );
    }

    // Arquivos que CONTÊM server functions públicos são descartados inteiros:
    // um público passar sem sessão não prova buraco nenhum, e o replay não sabe
    // qual das funções do arquivo ele está repetindo.
    //
    //   user-actions.ts ... login / me / logout
    //   sso-actions.ts .... estadoSsoPublico, que a TELA DE ENTRADA chama antes
    //                       de qualquer autenticação para saber se desenha o
    //                       botão do provedor. É `rotaPublica()` de propósito.
    //
    // Sobram `dashboard` e `preferences`, cujos handlers exigem sessão.
    const COM_PUBLICOS = ["/admin/user-actions", "/admin/sso-actions"];
    const alvo = chamadas.find((c) => !COM_PUBLICOS.some((f) => arquivoDe(c.nome).includes(f)));

    if (!alvo) {
      diga(false, "capturei alguma chamada PROTEGIDA", "só chamadas públicas foram observadas");
    } else {
      console.log(
        `\n  alvo: ${arquivoDe(alvo.nome).replace("?tss-serverfn-split", "")} (${alvo.metodo})\n`,
      );

      // Replay FIEL: mesmo método, mesmos headers, mesmo corpo. O cookie vem do
      // contexto — é a única diferença entre as duas execuções.
      const headers = { ...alvo.headers };
      delete headers.cookie;
      delete headers["content-length"];
      const replay = async (c: import("playwright").BrowserContext) => {
        const r = await c.request.fetch(alvo.url, {
          method: alvo.metodo,
          headers,
          ...(alvo.body ? { data: alvo.body } : {}),
        });
        const corpo = await r.text();
        return { status: r.status(), corpo };
      };
      // Recusa pode chegar como status HTTP ou como erro serializado no corpo —
      // o que importa é que o DADO não veio.
      const recusado = (r: { status: number; corpo: string }) =>
        r.status === 401 ||
        r.status === 403 ||
        /Sess[aã]o expirada|Sem permiss[aã]o/i.test(r.corpo);

      // 1) COM sessão: tem de passar.
      const comCookie = await replay(ctx);
      diga(
        comCookie.status < 400 && !recusado(comCookie),
        `com sessão a chamada passa (HTTP ${comCookie.status})`,
        comCookie.corpo.slice(0, 120),
      );

      // 2) SEM sessão, contexto limpo: tem de ser recusada.
      const limpo = await browser.newContext();
      const semCookie = await replay(limpo);
      diga(
        recusado(semCookie),
        `SEM sessão a chamada é recusada (HTTP ${semCookie.status})`,
        `corpo: ${semCookie.corpo.slice(0, 160)}`,
      );
      await limpo.close();

      // 3) Revogação: apagar a sessão no banco derruba o acesso na hora.
      await execute(
        `delete from sessions where user_id in (select id from managed_users where login = @p0)`,
        [LOGIN],
      );
      const depois = await replay(ctx);
      diga(
        recusado(depois),
        `revogar a sessão derruba o acesso na hora (HTTP ${depois.status})`,
        `corpo: ${depois.corpo.slice(0, 160)}`,
      );
    }
  } finally {
    await browser.close();
    await removerUsuario();
    await getPool().then((p) => p.close());
  }

  console.log(ok ? "\n✓ TUDO CERTO" : "\n✗ FALHOU");
  process.exit(ok ? 0 : 1);
}

main().catch(async (e) => {
  console.error(e);
  try {
    await removerUsuario();
  } catch {
    /* já fechado */
  }
  process.exit(1);
});
