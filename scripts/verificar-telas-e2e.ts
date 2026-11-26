/**
 * Passa por todas as telas autenticadas e cobra que cada uma renderize.
 *
 *   npx tsx --env-file=.env scripts/verificar-telas-e2e.ts [baseUrl]
 *
 * Sobe um navegador, faz login de verdade e chama os MESMOS server functions
 * que a aplicação chama — é o que prova a rota inteira, e não só o SQL.
 *
 * O padrão é a porta do `npm start`; em desenvolvimento (`npm run dev`) passe
 * o endereço: `... scripts/verificar-telas-e2e.ts http://localhost:5173`.
 *
 * Cria e remove os próprios usuários — não depende de credencial de ninguém.
 */
import { chromium } from "playwright";
import { query, execute, getPool } from "../src/db/client";

const BASE = process.argv[2] ?? "http://localhost:3100";
const LOGIN = "e2e-telas";
const SENHA = "Telas!2026#e2e";

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

const TELAS: Array<[string, string]> = [
  ["/", "Início"],
  ["/conexos", "Conexos"],
  ["/produtos", "Produtos"],
  ["/produtos/novo", "Produto · novo"],
  ["/contratos", "Contratos"],
  ["/contratos/novo", "Contrato · novo"],
  ["/cadastros/pessoas", "Pessoas"],
  ["/cadastros/pessoas/novo", "Pessoa · nova"],
  ["/cadastros/funcoes", "Funções"],
  ["/cadastros/moedas", "Moedas"],
  ["/cadastros/paises", "Países"],
  ["/cadastros/indices", "Índices de reajuste"],
  ["/cadastros/orcamento", "Orçamento"],
  ["/cadastros/tipos-obra", "Tipos de obra"],
  ["/cadastros/tipos-solicitacao", "Tipos de solicitação"],
  ["/cadastros/situacoes-pagamento", "Situações de pagamento"],
  ["/cadastros/origem-despesa", "Origem da despesa"],
  ["/administracao", "Administração"],
];

async function semear() {
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  const hash = await bcrypt.hash(SENHA, 12);
  const [perfil] = await query<{ id: string }>(
    `select top (1) id from access_profiles order by len(permissions) desc`,
  );
  if (!perfil) throw new Error("nenhum access_profile na base");
  await execute(`delete from managed_users where login = @p0`, [LOGIN]);
  await execute(
    `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, 0, @p6, @p6)`,
    [nanoid(), "E2E Telas", "telas@local", LOGIN, hash, perfil.id, new Date()],
  );
}

const browser = await chromium.launch({ channel: "msedge" });
try {
  await semear();
  const ctx = await browser.newContext();
  const page = await ctx.newPage();

  const erros: string[] = [];
  page.on("pageerror", (erroPagina) => erros.push(String(erroPagina.message)));

  /**
   * ⚠️ O clique em "Entrar" pode chegar ANTES de o React hidratar.
   *
   * A tela vem renderizada do servidor, então `#username` já existe no HTML
   * enquanto o JavaScript ainda está sendo avaliado. Clicar nessa janela
   * dispara o submit NATIVO do formulário: a página navega para `/login?` e
   * não acontece login nenhum — e como todas as verificações abaixo dependem
   * da sessão, o script inteiro fica vermelho por uma corrida do próprio
   * teste, não por defeito do sistema.
   *
   * Por isso a segunda tentativa: na próxima o React já hidratou. Esperar o
   * COOKIE, em vez de um tempo fixo, tira o script da dependência da
   * velocidade da máquina.
   */
  const temSessao = async () => (await ctx.cookies()).some((cookie) => cookie.name === "sg_sessao");
  for (let tentativa = 1; tentativa <= 3 && !(await temSessao()); tentativa++) {
    await page.goto(`${BASE}/login`, { waitUntil: "networkidle", timeout: 120_000 });
    await page.waitForTimeout(2000); // hidratação
    await page.fill("#username", LOGIN, { timeout: 60_000 });
    await page.fill("#password", SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    for (let i = 0; i < 20 && !(await temSessao()); i++) await page.waitForTimeout(1000);
  }
  diga(await temSessao(), "login");

  console.log("");
  for (const [rota, nome] of TELAS) {
    erros.length = 0;
    try {
      // `load`, e não `networkidle`: depois do login a página mantém o canal de
      // eventos (`/api/eventos`, SSE) aberto de propósito, e uma requisição que
      // nunca termina faz `networkidle` esperar para sempre. Quem dá o tempo de
      // assentar aqui é o `waitForTimeout` logo abaixo, como sempre foi.
      await page.goto(`${BASE}${rota}`, { waitUntil: "load", timeout: 90_000 });
      await page.waitForTimeout(2500);
      const corpo = await page.locator("body").innerText();
      const titulo = await page.title();
      const quebrou =
        /Unexpected Application Error|Internal Server Error|Cannot read propert|is not a function/i.test(
          corpo,
        );
      const vazio = corpo.trim().length < 40;
      diga(
        !quebrou && !vazio && erros.length === 0,
        `${nome.padEnd(24)} ${rota.padEnd(34)} [${titulo.slice(0, 34)}]`,
        quebrou ? corpo.slice(0, 160) : vazio ? "tela em branco" : erros.slice(0, 2).join(" | "),
      );
    } catch (erro) {
      diga(
        false,
        `${nome.padEnd(24)} ${rota}`,
        erro instanceof Error ? erro.message : String(erro),
      );
    }
  }
} finally {
  await browser.close();
  await execute(`delete from managed_users where login = @p0`, [LOGIN]);
  await getPool().then((pool) => pool.close());
}

console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);
