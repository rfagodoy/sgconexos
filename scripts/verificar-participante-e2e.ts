/**
 * A célula Participante e o "Incluir nova pessoa" (1.4.0), no navegador.
 *
 *   npx tsx --env-file=.env scripts/verificar-participante-e2e.ts [baseUrl]
 *
 *   1. a lista da célula é a do sistema (não o `datalist` do navegador) e
 *      filtra sem diferenciar acentos;
 *   2. seta + Enter escolhem uma pessoa e abrem a troca;
 *   3. um nome que não existe mostra "Incluir nova pessoa", que abre o
 *      cadastro com o nome digitado; ao salvar, a troca abre já com a pessoa;
 *   4. a janela da troca tem o mesmo "Incluir nova pessoa".
 *
 * Nenhuma troca é gravada (as janelas são canceladas). A pessoa criada no
 * passo 3 é apagada no fim.
 */
import { chromium, type Page } from "playwright";
import { query, execute, getPool } from "../src/db/client";
import { CONEXO_COLUMNS } from "../src/lib/conexos/columns-sql";

const BASE = process.argv[2] ?? "http://localhost:3100";
const LOGIN = "e2e-participante";
const SENHA = "Particip!2026#e2e";
const NOME_NOVO = "Zuleica E2E Cessão";
const VISAO = "vs-e2e-participante";
const PASTA = process.env.SG_E2E_FOTOS;

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

/** Um CPF válido (os dois dígitos verificadores calculados). */
function cpfValido(): string {
  const digitos = Array.from({ length: 9 }, (_, i) => (i * 7 + 3) % 10);
  for (const tamanho of [9, 10]) {
    const soma = digitos.reduce(
      (acumulado, digito, i) => acumulado + digito * (tamanho + 1 - i),
      0,
    );
    digitos.push(((soma * 10) % 11) % 10);
  }
  const cpf = digitos.join("");
  return `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;
}

async function limpar() {
  await execute(`delete from managed_users where login = @p0`, [LOGIN]).catch(() => {});
  await execute(`delete from user_preferences where user_id = @p0`, [LOGIN]).catch(() => {});
  await execute(`delete from pessoas where nome = @p0`, [NOME_NOVO]).catch(() => {});
  await execute(`delete from visoes_sistema where id = @p0`, [VISAO]).catch(() => {});
}

const foto = (page: Page, nome: string) =>
  PASTA ? page.screenshot({ path: `${PASTA}/${nome}.png` }) : Promise.resolve();

async function main() {
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  const [perfil] = await query<{ id: string }>(
    `select top (1) id from access_profiles order by len(permissions) desc`,
  );
  await limpar();
  await execute(
    `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, 'E2E Participante', @p1, @p2, @p3, @p4, 1, 0, 0, @p5, @p5)`,
    [nanoid(), `${LOGIN}@local`, LOGIN, await bcrypt.hash(SENHA, 12), perfil.id, new Date()],
  );
  // Uma visão só com ID e Participante, para a célula estar à vista.
  await execute(
    `insert into visoes_sistema (id, grid_id, nome, config, padrao, ordem, criado_por)
     values (@p0, 'conexos', 'e2e participante (temporária)', @p1, 0, 9999, @p2)`,
    [
      VISAO,
      JSON.stringify({
        filters: {},
        visibleCols: Object.fromEntries(
          Object.keys(CONEXO_COLUMNS).map((coluna) => [
            coluna,
            coluna === "id" || coluna === "participante",
          ]),
        ),
      }),
      LOGIN,
    ],
  );
  await execute(
    `insert into user_preferences (id, user_id, [key], value, updated_at)
     values (@p0, @p1, 'conexos:visao-atual:v1', @p2, sysdatetimeoffset())`,
    [`${LOGIN}:conexos:visao-atual:v1`, LOGIN, JSON.stringify(VISAO)],
  );
  // Uma pessoa com acento no nome, para a busca sem acento. Pessoa FÍSICA: a
  // lista do Participante só oferece pessoa física desde a 1.4.15.
  const [comAcento] = await query<{ nome: string }>(
    `select top 1 nome from pessoas
      where nome like N'%[áéíóúãõç]%' and tipo_cadastro like 'PF[_]%' order by nome`,
  );
  if (!comAcento) throw new Error("Base sem pessoa física com acento no nome.");

  const browser = await chromium.launch({ channel: "msedge" });
  const page = await (
    await browser.newContext({ viewport: { width: 1500, height: 850 } })
  ).newPage();
  try {
    page.on("pageerror", (erro) => console.log("  [erro na página]", erro.message));
    for (let tentativa = 1; tentativa <= 3; tentativa++) {
      await page.goto(`${BASE}/login`, { waitUntil: "load", timeout: 120_000 });
      await page.waitForTimeout(tentativa === 1 ? 8000 : 4000);
      await page.fill("#username", LOGIN, { timeout: 60_000 });
      await page.fill("#password", SENHA);
      await page.getByRole("button", { name: "Entrar", exact: true }).click();
      await page.waitForTimeout(8000);
      if ((await page.context().cookies()).some((cookie) => cookie.name === "sg_sessao")) break;
      if (tentativa === 3) throw new Error("login falhou");
    }
    await page.goto(`${BASE}/conexos`, { waitUntil: "load", timeout: 120_000 });
    const cel = page.locator('td[data-cel-linha="0"][data-cel-col="participante"]');
    await cel.waitFor({ timeout: 240_000 }).catch(async (erro) => {
      await foto(page, "participante-sem-grade");
      throw erro;
    });
    await page.waitForTimeout(3000);

    const abrirEditor = async () => {
      await cel.dblclick();
      const input = cel.locator('input[role="combobox"]');
      await input.waitFor({ timeout: 15_000 });
      return input;
    };

    console.log("\n1. A lista da célula é a do sistema e ignora acentos");
    let input = await abrirEditor();
    diga((await cel.locator("datalist").count()) === 0, "sem o datalist do navegador");
    const busca = comAcento.nome.normalize("NFD").replace(/[̀-ͯ]/g, "").slice(0, 8);
    await input.fill(busca);
    const lista = page.getByRole("listbox");
    await lista.waitFor({ timeout: 10_000 });
    const opcoes = await lista.getByRole("option").allInnerTexts();
    diga(
      opcoes.some((opcao) => opcao === comAcento.nome),
      `"${busca}" acha "${comAcento.nome}"`,
      opcoes.slice(0, 5).join(" | "),
    );
    await foto(page, "participante-lista");

    console.log("\n2. Seta + Enter escolhem e abrem a troca");
    await input.press("ArrowDown");
    await input.press("Enter");
    // A janela da troca foi refeita na 1.4.13 (vale para o Participante e para
    // o Contratado) e perdeu o rótulo "Para (Cadastro de Pessoas)", pelo qual
    // este roteiro a procurava: agora é pelo título.
    const troca = page.getByRole("dialog").filter({ hasText: "Trocar participante" });
    await troca.waitFor({ timeout: 15_000 });
    diga(await troca.isVisible(), "a janela da troca abriu");
    diga(
      (await troca.getByRole("button", { name: /Incluir nova pessoa/ }).count()) === 1,
      "a troca oferece Incluir nova pessoa",
    );
    await foto(page, "participante-troca");
    await troca.getByRole("button", { name: "Cancelar" }).click();
    await troca.waitFor({ state: "hidden" });

    console.log("\n3. Nome que não existe: Incluir nova pessoa");
    input = await abrirEditor();
    await input.fill(NOME_NOVO);
    await page.getByText("Nenhum cadastro com esse nome.").waitFor({ timeout: 10_000 });
    diga(true, "a lista diz que não há cadastro com esse nome");
    await foto(page, "participante-nao-existe");
    await page.getByRole("button", { name: "Incluir nova pessoa" }).click();
    const cadastro = page.getByRole("dialog").filter({ hasText: "Incluir nova pessoa" });
    await cadastro.waitFor({ timeout: 15_000 });
    const nome = cadastro.locator('input[placeholder^="Ex.: José"]');
    diga(
      (await nome.inputValue()) === NOME_NOVO,
      "o cadastro abre com o nome digitado",
      await nome.inputValue(),
    );
    await cadastro.locator('input[placeholder="000.000.000-00"]').fill(cpfValido());
    await cadastro.locator('input[placeholder="Somente números"]').fill("990001");
    await cadastro.locator('input[type="email"]').fill("e2e.cessao@local.test");
    await foto(page, "participante-cadastro");
    await cadastro.getByRole("button", { name: "Cadastrar" }).click();
    await troca.waitFor({ timeout: 20_000 });
    const [criada] = await query<{ id: string }>(`select id from pessoas where nome = @p0`, [
      NOME_NOVO,
    ]);
    diga(!!criada, "a pessoa foi gravada no banco");
    diga((await troca.getByText(NOME_NOVO).count()) > 0, "a troca abriu já com a pessoa nova");
    await foto(page, "participante-troca-nova");
    await troca.getByRole("button", { name: "Cancelar" }).click();
  } finally {
    await browser.close();
    await limpar();
    await (await getPool()).close();
  }
  console.log(
    falhas ? `\n✗ ${falhas} falha(s)` : "\n✓ célula Participante e inclusão de pessoa em dia.",
  );
  process.exit(falhas ? 1 : 0);
}

main().catch((erro) => {
  console.error(erro);
  process.exit(1);
});
