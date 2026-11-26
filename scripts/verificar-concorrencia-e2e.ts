/**
 * Cobra que duas pessoas editando o MESMO conexo não se apaguem em silêncio.
 *
 *   npx tsx --env-file=.env scripts/verificar-concorrencia-e2e.ts [baseUrl]
 *
 * O padrão é a porta do `npm start`; em desenvolvimento (`npm run dev`) passe
 * o endereço: `... scripts/verificar-concorrencia-e2e.ts http://localhost:5173`.
 *
 * O que se guarda aqui é a migração 014 e a gravação condicional do
 * `updateConexoFields`. Antes delas, o caminho era:
 *
 *     Ana lê "100" · Bruno lê "100" · Ana grava "210" · Bruno grava "150"
 *
 * e o valor da Ana sumia sem aviso nenhum — nem para ela, nem para o Bruno. O
 * `conexos_audit` registrava as duas edições, mas ele é histórico: não impede
 * nada e ninguém o consulta antes de confiar no número da tela.
 *
 * Chama o SERVER FUNCTION de verdade pelo navegador (mesmo padrão dos outros
 * `verificar-*-e2e`), porque é a rota inteira que importa: sessão, permissão,
 * validação e SQL. Um teste em cima do SQL puro passaria mesmo se o handler
 * parasse de mandar a versão.
 *
 * Cria e remove o próprio usuário E o próprio conexo — não depende de dado de
 * ninguém e não deixa rastro.
 */
import { chromium, type Page } from "playwright";
import { query, queryOne, execute, getPool } from "../src/db/client";
import { lerConflito } from "../src/lib/conexos/conflito";

const BASE = process.argv[2] ?? "http://localhost:3100";
const LOGIN = "e2e-concorrencia";
const SENHA = "Concorre!2026#e2e";
/**
 * Id na faixa reservada a teste (ver `import-id-informado`): fora do alcance da
 * sequence, então nunca colide com conexo de verdade.
 */
const CONEXO_TESTE = "999000001";

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

async function semearUsuario() {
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
    [nanoid(), "E2E Concorrência", "conc@local", LOGIN, hash, perfil.id, new Date()],
  );
}

/** Um conexo mínimo, preso a um produto que já exista na base. */
async function semearConexo() {
  const produto = await queryOne<{ id: string }>(`select top (1) id from produtos order by id`);
  if (!produto) {
    throw new Error("não há nenhum produto na base — rode `npm run db:seed` antes deste script");
  }
  await execute(`delete from conexos where id = @p0`, [CONEXO_TESTE]);
  await execute(
    `insert into conexos (id, produto_id, origem, papel, criado_em, atualizado_em)
     values (@p0, @p1, 'VENDA', @p2, sysdatetimeoffset(), sysdatetimeoffset())`,
    [CONEXO_TESTE, produto.id, "antes"],
  );
}

/**
 * A versão como a APLICAÇÃO a vê: texto ISO do estilo 127, não o `Date` do
 * driver. Ler diferente daqui daria um falso negativo — o teste compararia
 * "Fri Sep 18 2026 …" com "2026-09-18T23:23:34.432Z" e acusaria defeito onde
 * não há.
 */
const versaoNoBanco = () =>
  queryOne<{ v: string }>(
    `select convert(varchar(33), atualizado_em, 127) as v from conexos where id = @p0`,
    [CONEXO_TESTE],
  ).then((linha) => linha?.v ?? null);

const papelNoBanco = () =>
  queryOne<{ p: string }>(`select papel as p from conexos where id = @p0`, [CONEXO_TESTE]).then(
    (linha) => linha?.p ?? null,
  );

const browser = await chromium.launch({ channel: "msedge" });
try {
  await semearUsuario();
  await semearConexo();

  const ctx = await browser.newContext();
  const page: Page = await ctx.newPage();
  /**
   * ⚠️ NÃO basta esperar o campo aparecer para clicar em "Entrar".
   *
   * A tela é renderizada no SERVIDOR, então `#username` já está no HTML antes
   * de o React hidratar. Clicar nessa janela dispara o submit NATIVO do
   * formulário: a página navega para `/login?` e não acontece login nenhum. O
   * sintoma é o teste INTEIRO falhar com "Sessão expirada ou inexistente", que
   * parece defeito do produto e é só pressa do script.
   *
   * Por isso a segunda tentativa: se a sessão não veio, o React já hidratou a
   * essa altura e a próxima vale.
   */
  const temSessao = async () => (await ctx.cookies()).some((cookie) => cookie.name === "sg_sessao");
  for (let tentativa = 1; tentativa <= 3 && !(await temSessao()); tentativa++) {
    await page.goto(`${BASE}/login`, { waitUntil: "load", timeout: 120_000 });
    await page.locator("#username").waitFor({ state: "visible", timeout: 90_000 });
    await page.waitForTimeout(3000); // hidratação
    await page.fill("#username", LOGIN, { timeout: 60_000 });
    await page.fill("#password", SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    for (let i = 0; i < 20 && !(await temSessao()); i++) await page.waitForTimeout(1000);
  }
  console.log("");
  diga(!!(await ctx.cookies()).find((cookie) => cookie.name === "sg_sessao"), "login");
  // O login ainda navega sozinho depois de o cookie chegar: um `evaluate`
  // nesse meio-tempo morre com "Execution context was destroyed". As chamadas
  // abaixo precisam de uma página parada.
  await page.goto(`${BASE}/`, { waitUntil: "load", timeout: 120_000 });
  await page.waitForTimeout(3000);

  /**
   * Chama um server function de verdade pela aba aberta. O caminho do módulo vai
   * como VARIÁVEL: é URL do navegador, e como literal o `tsc` tentaria resolvê-lo
   * como módulo do projeto e falharia.
   */
  const gravar = (patch: Record<string, unknown>, versao: string | null) =>
    page.evaluate(
      async ([mod, id, alteracoes, versaoEsperada]) => {
        const modulo = (await import(/* @vite-ignore */ mod as string)) as Record<
          string,
          (arg: { data: unknown }) => Promise<unknown>
        >;
        try {
          const resultado = await modulo.updateConexoFields({
            data: {
              id,
              patch: alteracoes,
              versao: versaoEsperada === null ? undefined : versaoEsperada,
            },
          });
          return { ok: true, resposta: JSON.parse(JSON.stringify(resultado ?? null)) };
        } catch (erro) {
          const err = erro as { message?: string };
          return { ok: false, mensagem: String(err?.message ?? erro) };
        }
      },
      ["/src/lib/conexos/actions.ts", CONEXO_TESTE, patch, versao] as const,
    );

  // ── 1. A linha nasce com versão ────────────────────────────────────────────
  const v0 = await versaoNoBanco();
  diga(!!v0, "o conexo tem versão (`atualizado_em`)", `veio ${v0}`);

  // ── 2. Gravar com a versão certa passa, e a versão AVANÇA ─────────────────
  const r1 = await gravar({ papel: "primeiro" }, v0);
  diga(r1.ok === true, "gravação com a versão em dia é aceita", JSON.stringify(r1));
  diga((await papelNoBanco()) === "primeiro", "o valor foi gravado");

  const v1 = await versaoNoBanco();
  diga(!!v1 && v1 !== v0, "a versão avançou depois da gravação", `antes ${v0} · depois ${v1}`);
  diga(
    (r1 as { resposta?: { versao?: string } }).resposta?.versao === v1,
    "o handler devolve a versão nova (a tela grava de novo sem recarregar)",
    `devolveu ${JSON.stringify((r1 as { resposta?: unknown }).resposta)} · banco ${v1}`,
  );

  // ── 3. O CASO QUE ORIGINOU TUDO ────────────────────────────────────────────
  //
  // O segundo editor ainda tem `v0` na tela: ele abriu a célula antes da
  // gravação acima. Até a migração 014, esta chamada passava por cima.
  const r2 = await gravar({ papel: "segundo" }, v0);
  diga(r2.ok === false, "gravação com versão velha é RECUSADA", JSON.stringify(r2));

  // ⚠️ Cobra-se `lerConflito`, e NÃO o `statusCode`: ele não sobrevive à volta
  // do server function (o cliente recebe um `Error` cru, só com a mensagem).
  // É `lerConflito` que a tela usa para distinguir conflito de defeito — se
  // alguém quebrar a marca, é aqui que aparece, e não num toast genérico em
  // produção.
  const frase2 = lerConflito({ message: (r2 as { mensagem?: string }).mensagem });
  diga(
    frase2 !== null,
    "a tela reconhece como CONFLITO, não como erro genérico",
    (r2 as { mensagem?: string }).mensagem ?? "",
  );
  diga(
    /alterou este conexo/i.test(frase2 ?? ""),
    "a frase mostrada diz o que houve",
    String(frase2),
  );
  diga(
    !(frase2 ?? "").includes("CONFLITO_EDICAO"),
    "a marca interna não vaza para o usuário",
    String(frase2),
  );

  // O ponto todo: a recusa não pode ter escrito NADA.
  diga(
    (await papelNoBanco()) === "primeiro",
    "o valor de quem chegou primeiro continua lá",
    `ficou "${await papelNoBanco()}"`,
  );
  diga(
    (await versaoNoBanco()) === v1,
    "a versão não se mexeu na tentativa recusada",
    `${v1} → ${await versaoNoBanco()}`,
  );

  // ── 4. Com a versão em dia, o segundo consegue ─────────────────────────────
  const r3 = await gravar({ papel: "segundo" }, v1);
  diga(r3.ok === true, "com a versão atual, a segunda pessoa grava", JSON.stringify(r3));
  diga((await papelNoBanco()) === "segundo", "e o valor dela entra");

  // ── 5. Sem versão, o comportamento antigo continua disponível ──────────────
  //
  // A duplicação, o rateio e o estorno montam a linha a partir do que acabaram
  // de ler no mesmo passo; para eles a arbitragem não faz sentido. Quem não
  // manda versão não é barrado.
  const r4 = await gravar({ papel: "sem versao" }, null);
  diga(r4.ok === true, "quem não manda versão não é barrado", JSON.stringify(r4));
  diga((await papelNoBanco()) === "sem versao", "e grava normalmente");

  // ── 6. Conexo que não existe mais ──────────────────────────────────────────
  const vAtual = await versaoNoBanco();
  await execute(`delete from conexos where id = @p0`, [CONEXO_TESTE]);
  const r5 = await gravar({ papel: "fantasma" }, vAtual);
  const frase5 = lerConflito({ message: (r5 as { mensagem?: string }).mensagem });
  diga(
    r5.ok === false && frase5 !== null,
    "conexo apagado no meio do caminho também é recusado",
    JSON.stringify(r5),
  );
  diga(
    /não existe mais/i.test(frase5 ?? ""),
    "e a mensagem distingue 'sumiu' de 'mudou'",
    String(frase5),
  );

  // ── 7. Erro que NÃO é conflito não pode ser confundido com um ──────────────
  diga(lerConflito(new Error("Falha de rede")) === null, "erro comum não é lido como conflito");
} finally {
  await browser.close();
  await execute(`delete from conexos where id = @p0`, [CONEXO_TESTE]).catch(() => {});
  await execute(`delete from managed_users where login = @p0`, [LOGIN]).catch(() => {});
  await getPool().then((pool) => pool.close());
}

console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);
