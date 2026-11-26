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

  const browser = await chromium.launch({ channel: "msedge" });
  try {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();

    // Captura as chamadas de server function que a aplicação realmente faz.
    //
    // O id na URL é base64 de um JSON com o arquivo e o nome exportado — dá para
    // saber QUAL função é cada chamada, e é assim que se descarta as públicas
    // (login/me/logout), que não provariam nada.
    //
    // 1.4.8: o TanStack 1.168.61 passou a usar um id OPACO na URL (um hash), e
    // o nome da função deixou de ser legível. O teste não depende mais dele:
    // vale toda chamada feita COM a sessão (cookie `sg_sessao`), e as públicas
    // se reconhecem pela própria resposta — ver o passo 2.
    const chamadas: Array<{
      url: string;
      metodo: string;
      headers: Record<string, string>;
      body: string | null;
      corpo: string;
    }> = [];
    page.on("response", async (resp) => {
      const requisicao = resp.request();
      const url = requisicao.url();
      if (!url.includes("_serverFn")) return;
      if (chamadas.some((chamada) => chamada.url === url && chamada.body === requisicao.postData()))
        return;
      // Os headers importam: sem os que o cliente do TanStack envia, a
      // requisição nem chega ao handler de server function — cai no roteador da
      // aplicação e devolve 500, o que passaria por "recusado" sem ter sido.
      const headers = await requisicao.allHeaders();
      if (!(headers.cookie ?? "").includes("sg_sessao=")) return;
      chamadas.push({
        url: url,
        metodo: requisicao.method(),
        headers,
        body: requisicao.postData(),
        corpo: await resp.text().catch(() => ""),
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
    const sessao = cookies.find((cookie) => cookie.name === "sg_sessao");
    diga(!!sessao, "login criou o cookie de sessão");
    diga(sessao?.httpOnly === true, "cookie é HttpOnly (script da página não lê)");
    diga(sessao?.sameSite === "Lax", `cookie é SameSite=Lax`, String(sessao?.sameSite));

    const [naBase] = await query<{ n: number }>(
      `select count(*) as n from sessions s join managed_users u on u.id = s.user_id where u.login = @p0`,
      [LOGIN],
    );
    diga(naBase.n === 1, "sessão gravada no banco", `${naBase.n} linhas`);

    console.log(`\n  chamadas feitas com a sessão: ${chamadas.length}`);

    // Replay FIEL: mesmo método, mesmos headers, mesmo corpo. O cookie vem do
    // contexto — é a única diferença entre as execuções.
    //
    // A chamada de LOGIN (usuário e senha no corpo) fica de fora: repeti-la
    // num contexto limpo FARIA login de novo, e o cookie novo contaminaria
    // todas as repetições seguintes — foi o que fez este teste acusar um falso
    // vazamento na 1.4.8.
    const repetiveis = chamadas.filter((chamada) => !(chamada.body ?? "").includes(SENHA));
    const replay = async (
      contexto: import("playwright").BrowserContext,
      ch: (typeof chamadas)[number],
    ) => {
      const headers = { ...ch.headers };
      delete headers.cookie;
      delete headers["content-length"];
      const resposta = await contexto.request.fetch(ch.url, {
        method: ch.metodo,
        headers,
        ...(ch.body ? { data: ch.body } : {}),
      });
      return { status: resposta.status(), corpo: await resposta.text() };
    };
    // Recusa pode chegar como status HTTP ou como erro serializado no corpo —
    // o que importa é que o DADO não veio.
    const recusado = (resposta: { status: number; corpo: string }) =>
      resposta.status === 401 ||
      resposta.status === 403 ||
      /Sess[aã]o expirada|Sem permiss[aã]o/i.test(resposta.corpo);

    // Uma chamada que, sem sessão, não é recusada só pode ser PÚBLICA (o "quem
    // sou eu" responde "ninguém", o SSO da tela de entrada responde a todos).
    // A pública nunca devolve o mesmo que devolveu ao logado; uma protegida
    // que vazasse, sim. É essa a régua, chamada por chamada.
    const vazou = (resposta: { status: number; corpo: string }, logado: string) =>
      !recusado(resposta) && resposta.corpo === logado && /"(id|login|nome|username)"/.test(logado);

    // 1) SEM sessão, contexto limpo: nenhuma devolve o dado do logado.
    const limpo = await browser.newContext();
    let recusadas = 0;
    const vazamentos: string[] = [];
    for (const ch of repetiveis) {
      const resposta = await replay(limpo, ch);
      if (recusado(resposta)) recusadas++;
      else if (vazou(resposta, ch.corpo)) vazamentos.push(`${ch.metodo} ${ch.url.slice(-40)}`);
    }
    await limpo.close();
    diga(
      recusadas > 0,
      `SEM sessão: ${recusadas} de ${repetiveis.length} chamadas recusadas`,
      "nenhuma chamada protegida foi observada",
    );
    diga(
      vazamentos.length === 0,
      "SEM sessão: nenhuma devolve o dado do logado",
      vazamentos.join("; "),
    );

    // 2) Revogação: apagar a sessão no banco derruba o acesso na hora.
    await execute(
      `delete from sessions where user_id in (select id from managed_users where login = @p0)`,
      [LOGIN],
    );
    let aindaPassam = 0;
    for (const ch of repetiveis) {
      const resposta = await replay(ctx, ch);
      if (vazou(resposta, ch.corpo)) aindaPassam++;
    }
    diga(
      aindaPassam === 0,
      "revogar a sessão derruba o acesso na hora",
      `${aindaPassam} ainda passam`,
    );
  } finally {
    await browser.close();
    await removerUsuario();
    await getPool().then((pool) => pool.close());
  }

  console.log(ok ? "\n✓ TUDO CERTO" : "\n✗ FALHOU");
  process.exit(ok ? 0 : 1);
}

main().catch(async (erro) => {
  console.error(erro);
  try {
    await removerUsuario();
  } catch {
    /* já fechado */
  }
  process.exit(1);
});
