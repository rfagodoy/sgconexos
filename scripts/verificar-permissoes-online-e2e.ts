/**
 * Alteração de perfil aplicada NA HORA em quem já está logado.
 *
 *   npx tsx --env-file=.env scripts/verificar-permissoes-online-e2e.ts [baseUrl]
 *
 * Sobe UM navegador com DOIS contextos — o administrador e a vítima — porque é
 * disso que o recurso trata: uma pessoa mexe no perfil e a tela de OUTRA tem de
 * se ajustar sozinha, sem F5 e sem relogar. Um contexto só não provaria nada:
 * quem salva já recebe a resposta do servidor.
 *
 * O padrão é a porta do `npm start`; em desenvolvimento (`npm run dev`) passe
 * o endereço: `... scripts/verificar-permissoes-online-e2e.ts http://localhost:5173`.
 *
 * Cria e remove os próprios usuários — não depende de credencial de ninguém.
 */
import { chromium, type Page } from "playwright";
import { query, execute, getPool } from "../src/db/client";

const BASE = process.argv[2] ?? "http://localhost:3100";
const SENHA = "Online!2026#e2e";
const ADM = "e2e-online-adm";
const VITIMA = "e2e-online-vitima";
const PERFIL_ADM = "E2E Online Adm";
const PERFIL_VITIMA = "E2E Online Vitima";

/**
 * Quanto se espera pelo canal de eventos.
 *
 * O caminho instantâneo é o SSE; o poll do cliente só entra a cada 60 s. Uma
 * espera de 15 s portanto NÃO é frouxa — ela falha se o SSE não funcionar, que
 * é exatamente o que este teste existe para pegar. Subir para mais de 60 s faria
 * o teste passar pelo poll e deixar de enxergar o canal quebrado.
 */
const ESPERA_MS = 15_000;

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

async function criarPerfilEUsuario(
  perfil: string,
  login: string,
  permissoes: string[],
): Promise<string> {
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  const hash = await bcrypt.hash(SENHA, 12);

  const antigos = await query<{ id: string }>(`select id from managed_users where login = @p0`, [
    login,
  ]);
  for (const { id } of antigos) await execute(`delete from sessions where user_id = @p0`, [id]);
  await execute(`delete from managed_users where login = @p0`, [login]);
  await execute(`delete from access_profiles where name = @p0`, [perfil]);

  const perfilId = nanoid();
  await execute(
    `insert into access_profiles (id, name, description, permissions, is_system, created_at, updated_at)
     values (@p0, @p1, 'perfil de teste automatizado', @p2, 0, @p3, @p3)`,
    [perfilId, perfil, JSON.stringify(permissoes), new Date()],
  );
  await execute(
    `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, 0, @p6, @p6)`,
    [nanoid(), "E2E " + login, `${login}@exemplo.com`, login, hash, perfilId, new Date()],
  );
  return perfilId;
}

async function entrar(page: Page, login: string) {
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle", timeout: 120_000 });
  // Com o SSO ligado os campos locais ficam atrás da saída de emergência.
  const linkLocal = page.getByRole("button", {
    name: "Entrar com a conta de administração do sistema",
  });
  if (await linkLocal.isVisible().catch(() => false)) await linkLocal.click();
  await page.fill("#username", login, { timeout: 60_000 });
  await page.fill("#password", SENHA);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 60_000 });
  // O login ainda dispara um redirecionamento para "/" DEPOIS que a URL muda.
  // Navegar em cima dele faz o Playwright abortar com "interrupted by another
  // navigation" — e de forma intermitente, porque o tempo muda entre o servidor
  // de desenvolvimento e o de produção. Esperar o assentamento é o que torna
  // este teste igual nos dois.
  await page.waitForLoadState("load");
  await page.waitForTimeout(3_000);
}

/**
 * Abre o perfil da vítima, inverte a caixa "Incluir" de Pessoas e salva.
 *
 * Os seletores saem da estrutura real das duas telas: a lista de perfis e a
 * matriz de permissões são ambas `<table>` de verdade, então a linha é achada
 * pelo texto e o controle pela posição na linha. As caixas não têm rótulo
 * acessível próprio (`profile-sheet.tsx` as põe em `<td>` sem `aria-label`), e é
 * por isso que aqui se conta a posição em vez de procurar pelo nome — a ordem
 * vem de `CRUD_COLS`: [0] marca a linha inteira, depois Visualizar, Incluir,
 * Alterar, Excluir.
 */
const COLUNA_INCLUIR = 2;

async function alternarIncluirESalvar(pagina: Page) {
  await pagina.locator("tr", { hasText: PERFIL_VITIMA }).getByRole("button").first().click();
  const caixa = pagina
    .locator("tr", { hasText: "Pessoas / Clientes / Fornecedores" })
    .getByRole("checkbox")
    .nth(COLUNA_INCLUIR);
  await caixa.waitFor({ state: "visible", timeout: 30_000 });
  await caixa.click();
  await pagina.getByRole("button", { name: "Salvar alterações" }).click();
  // A folha fecha sozinha ao salvar (`handleSave` chama `onOpenChange(false)`):
  // esperar por isso é o sinal de que o servidor respondeu.
  await pagina
    .getByRole("button", { name: "Salvar alterações" })
    .waitFor({ state: "hidden", timeout: 30_000 });
}

/** Marca o carregamento da página, para provar depois que NÃO houve recarga. */
async function marcar(page: Page) {
  await page.evaluate(() => {
    (window as unknown as { __marca?: number }).__marca = Date.now();
  });
}
async function marcaSobreviveu(page: Page): Promise<boolean> {
  return page.evaluate(() => (window as unknown as { __marca?: number }).__marca !== undefined);
}

async function limpar() {
  for (const login of [ADM, VITIMA]) {
    const ids = await query<{ id: string }>(`select id from managed_users where login = @p0`, [
      login,
    ]);
    for (const { id } of ids) await execute(`delete from sessions where user_id = @p0`, [id]);
    await execute(`delete from managed_users where login = @p0`, [login]);
  }
  for (const perfil of [PERFIL_ADM, PERFIL_VITIMA]) {
    await execute(`delete from access_profiles where name = @p0`, [perfil]);
  }
}

const browser = await chromium.launch({ channel: "msedge" });
try {
  // `cadastros.pessoas.incluir` no administrador (1.4.31): é a permissão que
  // ele liga e desliga no perfil da vítima, e desde a 1.4.31 ninguém concede
  // o que não tem (era uma escalada de privilégio — achado do pentest).
  await criarPerfilEUsuario(PERFIL_ADM, ADM, [
    "administracao.acessar",
    "cadastros.pessoas.visualizar",
    "cadastros.pessoas.incluir",
  ]);
  await criarPerfilEUsuario(PERFIL_VITIMA, VITIMA, ["cadastros.pessoas.visualizar"]);

  const paginaAdm = await (await browser.newContext()).newPage();
  const paginaVitima = await (await browser.newContext()).newPage();

  await entrar(paginaAdm, ADM);
  await entrar(paginaVitima, VITIMA);

  // ── A vítima começa sem poder incluir ──────────────────────────────────────
  // `load`, e não `networkidle`: o canal de eventos fica aberto de propósito,
  // e `networkidle` esperaria por uma requisição que nunca termina. Este teste
  // foi o primeiro a tropeçar nisso — os outros `verificar-*-e2e` foram
  // ajustados junto, pelo mesmo motivo.
  await paginaVitima.goto(`${BASE}/cadastros/pessoas`, { waitUntil: "load" });
  // "Nova pessoa" desde a 1.2.1 (antes, "Novo").
  const botaoNovo = paginaVitima.getByRole("button", { name: /^Nov[oa]( |$)/ });
  await paginaVitima.waitForTimeout(2_000);
  diga(
    !(await botaoNovo.isVisible().catch(() => false)),
    'sem "incluir", o botão "Novo" não aparece',
  );
  await marcar(paginaVitima);

  // ── O administrador concede "incluir" pela tela de verdade ────────────────
  await paginaAdm.goto(`${BASE}/administracao`, { waitUntil: "load" });
  await paginaAdm.getByRole("tab", { name: "Perfis" }).click();
  await alternarIncluirESalvar(paginaAdm);

  // ── A tela da vítima tem de se ajustar SOZINHA ─────────────────────────────
  let apareceu = false;
  try {
    await botaoNovo.waitFor({ state: "visible", timeout: ESPERA_MS });
    apareceu = true;
  } catch {
    apareceu = false;
  }
  diga(apareceu, `o botão "Novo" aparece sozinho em até ${ESPERA_MS / 1000}s`);
  diga(
    await marcaSobreviveu(paginaVitima),
    "a página NÃO recarregou (a marca do início sobreviveu)",
  );

  // ── E o caminho de volta: revogar também vale na hora ─────────────────────
  await marcar(paginaVitima);
  await alternarIncluirESalvar(paginaAdm);

  let sumiu = false;
  try {
    await botaoNovo.waitFor({ state: "hidden", timeout: ESPERA_MS });
    sumiu = true;
  } catch {
    sumiu = false;
  }
  diga(sumiu, `revogar esconde o botão sozinho em até ${ESPERA_MS / 1000}s`);
  diga(await marcaSobreviveu(paginaVitima), "a revogação também não recarregou a página");
} finally {
  await browser.close();
  await limpar();
  await (await getPool()).close();
}

console.log(falhas === 0 ? "\n=== Permissões ao vivo OK ===\n" : `\n=== ${falhas} FALHA(S) ===\n`);
process.exit(falhas === 0 ? 0 : 1);
