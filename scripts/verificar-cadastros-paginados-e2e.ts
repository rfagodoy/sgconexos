/**
 * As listas de cadastro paginadas no servidor (1.1.13), no navegador:
 *
 *   SQLSERVER_DATABASE=sgconexos_teste \
 *     npx tsx --env-file=.env scripts/verificar-cadastros-paginados-e2e.ts [baseUrl]
 *
 *   1. varredura pelas funções do servidor (as mesmas que a tela chama): toda
 *      coluna de Pessoas, Produtos e Contratos ordenada nos dois sentidos,
 *      filtrada pelo tipo dela e com o totalizador "preenchidos" — o SQL de
 *      cada uma é montado à parte, e um erro só apareceria quando alguém
 *      clicasse naquela coluna;
 *   2. pela TELA, em cada lista: a busca acha o registro de teste, e o menu da
 *      linha inativa, ativa e exclui — conferido no banco. Era o que não tinha
 *      sido testado: na lista paginada a linha não está no cache do navegador,
 *      e os mutadores antigos dependiam dele.
 *
 * Cria um usuário e três cadastros de teste (copiados de registros que já
 * existem, com id e nome próprios) e apaga tudo no fim.
 */
import { readFileSync } from "node:fs";
import { chromium, type Page } from "playwright";
import { execute, getPool, queryOne } from "../src/db/client";

const BASE = process.argv[2] ?? "http://localhost:3100";
const LOGIN = "e2e-cad-1-1-13";
const SENHA = "Cadastros1113!2026#e2e";
const NOME = "ZZCAD E2E 1113";

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${det ? `  — ${det}` : ""}`);
  if (!ok) falhas++;
};

/** As listas: tabela, coluna do nome, rota, função da página e de onde ler as colunas. */
const LISTAS = [
  {
    nome: "Pessoas",
    tabela: "pessoas",
    colNome: "nome",
    id: "zzcad-pessoa",
    rota: "/cadastros/pessoas",
    modulo: "/src/lib/pessoas/actions.ts",
    funcao: "listPessoasPagina",
    fonte: "src/lib/pessoas/actions.ts",
    bloco: "LISTA_PESSOAS",
  },
  {
    nome: "Produtos",
    tabela: "produtos",
    colNome: "titulo",
    id: "zzcad-produto",
    rota: "/produtos",
    modulo: "/src/lib/produtos/actions.ts",
    funcao: "listProdutosPagina",
    fonte: "src/lib/produtos/actions.ts",
    bloco: "LISTA_PRODUTOS",
  },
  {
    nome: "Contratos",
    tabela: "contratos",
    colNome: "numero_contrato",
    id: "zzcad-contrato",
    rota: "/contratos",
    modulo: "/src/lib/contratos/actions.ts",
    funcao: "listContratosPagina",
    fonte: "src/lib/contratos/actions.ts",
    bloco: "LISTA_CONTRATOS",
  },
] as const;

/** Ids e tipos das colunas de uma lista, lidos da definição no código. */
function colunasDe(fonte: string, bloco: string): Array<{ id: string; tipo: string }> {
  const src = readFileSync(fonte, "utf8");
  const i = src.indexOf(`const ${bloco}`);
  const j = src.indexOf("busca:", i);
  const trecho = src.slice(i, j);
  return [...trecho.matchAll(/^\s+(\w+): \{\s*sql:[\s\S]*?tipo: "(\w+)"/gm)].map((ocorrencia) => ({
    id: ocorrencia[1],
    tipo: ocorrencia[2],
  }));
}

async function semear() {
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  const perfil = await queryOne<{ id: string }>(
    `select top (1) id from access_profiles order by len(permissions) desc`,
  );
  await execute(
    `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, 0, @p6, @p6)`,
    [
      nanoid(),
      "E2E cadastros",
      "cad1113@local",
      LOGIN,
      await bcrypt.hash(SENHA, 12),
      perfil!.id,
      new Date(),
    ],
  );
  // Cópias de um registro existente: o teste não precisa saber quais colunas
  // são obrigatórias. Sem filhos (elenco, partes), então podem ser excluídas.
  for (const lista of LISTAS) {
    await execute(
      `select top (1) * into #copia from ${lista.tabela} where status = 'ATIVO' order by id;
       update #copia set id = @p0, ${lista.colNome} = @p1, status = 'ATIVO';
       insert into ${lista.tabela} select * from #copia;
       drop table #copia;`,
      [lista.id, `${NOME} ${lista.nome}`],
    );
  }
}

async function limpar() {
  for (const lista of LISTAS)
    await execute(`delete from ${lista.tabela} where id = @p0`, [lista.id]);
  await execute(
    `delete from sessions where user_id in (select id from managed_users where login = @p0)`,
    [LOGIN],
  );
  await execute(`delete from managed_users where login = @p0`, [LOGIN]);
}

async function entrar(page: Page) {
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    await page.goto(`${BASE}/login`, { waitUntil: "load", timeout: 120_000 });
    await page.waitForTimeout(tentativa === 1 ? 8000 : 4000);
    await page.fill("#username", LOGIN, { timeout: 60_000 });
    await page.fill("#password", SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.waitForTimeout(10_000);
    if ((await page.context().cookies()).some((cookie) => cookie.name === "sg_sessao")) return;
  }
  throw new Error("login falhou");
}

const filtroDe = (tipo: string) =>
  tipo === "number" || tipo === "money" || tipo === "percent"
    ? { kind: "number", op: "between", a: "0", b: "999999999" }
    : tipo === "date"
      ? { kind: "date", op: "between", a: "1900-01-01", b: "2100-12-31" }
      : tipo === "enum"
        ? { kind: "enum", selected: ["Ativo", "ATIVO"] }
        : { kind: "text", op: "contains", value: "a" };

const statusNoBanco = async (tabela: string, id: string) =>
  (await queryOne<{ status: string }>(`select status from ${tabela} where id = @p0`, [id]))
    ?.status ?? "(excluído)";

async function esperarStatus(tabela: string, id: string, esperado: string) {
  let situacao = "";
  for (let i = 0; i < 30; i++) {
    situacao = await statusNoBanco(tabela, id);
    if (situacao === esperado) break;
    await new Promise((resolver) => setTimeout(resolver, 500));
  }
  return situacao;
}

async function main() {
  await limpar();
  await semear();
  const browser = await chromium.launch({ channel: "msedge" });
  const page = await (
    await browser.newContext({ viewport: { width: 1366, height: 800 } })
  ).newPage();
  const erros: string[] = [];
  page.on("pageerror", (erro) => erros.push(erro.message));
  try {
    await entrar(page);
    await page.goto(`${BASE}/cadastros/pessoas`, { waitUntil: "load", timeout: 120_000 });

    console.log("\n1. Varredura das colunas pelo servidor");
    // Importar `/src/...` pelo navegador só funciona no servidor de
    // desenvolvimento (Vite); no build de produção a parte 1 é pulada.
    const emDev = await page.evaluate(async (caminho) => {
      try {
        await import(/* @vite-ignore */ caminho);
        return true;
      } catch {
        return false;
      }
    }, LISTAS[0].modulo);
    if (!emDev) console.log("  · pulada: só roda no servidor de desenvolvimento");
    for (const lista of emDev ? LISTAS : []) {
      const cols = colunasDe(lista.fonte, lista.bloco);
      const consultas = cols.flatMap((coluna) => [
        { page: 0, pageSize: 25, sort: { id: coluna.id, dir: "asc" } },
        { page: 1, pageSize: 25, sort: { id: coluna.id, dir: "desc" } },
        { page: 0, pageSize: 25, filters: { [coluna.id]: filtroDe(coluna.tipo) } },
        { page: 0, pageSize: 25, totalizadores: { [coluna.id]: "preenchidos" } },
      ]);
      consultas.push({ page: 0, pageSize: 25, search: "a" } as never);
      const resultado = await page.evaluate(
        async ([caminho, nomeFuncao, qs]) => {
          const mod = await import(/* @vite-ignore */ caminho);
          const falhou: string[] = [];
          let total = -1;
          for (const consulta of qs) {
            try {
              const pagina = await mod[nomeFuncao]({ data: consulta });
              if (total < 0) total = pagina.total;
            } catch (erro) {
              falhou.push(`${JSON.stringify(consulta)}: ${(erro as Error).message}`);
            }
          }
          return { falhou, total };
        },
        [lista.modulo, lista.funcao, consultas] as const,
      );
      diga(
        resultado.falhou.length === 0,
        `${lista.nome}: ${cols.length} colunas × ordenar/filtrar/totalizar`,
        resultado.falhou.length
          ? resultado.falhou.slice(0, 3).join(" | ")
          : `${resultado.total} registro(s)`,
      );
    }

    console.log("\n2. Pela tela: buscar, inativar, ativar, excluir");
    for (const lista of LISTAS) {
      await page.goto(`${BASE}${lista.rota}`, { waitUntil: "load", timeout: 120_000 });
      const busca = page.getByPlaceholder(/busca/i).first();
      await busca.waitFor({ timeout: 60_000 });
      await busca.fill(NOME);
      const linha = page.locator("tr", { hasText: `${NOME} ${lista.nome}` });
      await linha.first().waitFor({ timeout: 30_000 });
      diga((await linha.count()) === 1, `${lista.nome}: a busca acha o registro de teste`);

      for (const [acao, esperado] of [
        ["Inativar", "INATIVO"],
        ["Ativar", "ATIVO"],
      ] as const) {
        await linha.getByRole("button", { name: "Ações" }).click();
        await page.getByRole("menuitem", { name: acao }).click();
        diga(
          (await esperarStatus(lista.tabela, lista.id, esperado)) === esperado,
          `${lista.nome}: ${acao.toLowerCase()} grava no banco`,
        );
        await page.waitForTimeout(1500);
      }

      await linha.getByRole("button", { name: "Ações" }).click();
      await page.getByRole("menuitem", { name: "Excluir" }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Excluir" }).click();
      diga(
        (await esperarStatus(lista.tabela, lista.id, "(excluído)")) === "(excluído)",
        `${lista.nome}: excluir apaga no banco`,
      );
      await page.waitForTimeout(2000);
      diga((await linha.count()) === 0, `${lista.nome}: e a linha sai da lista`);
    }
    diga(erros.length === 0, "nenhum erro de JavaScript na página", erros.slice(0, 3).join(" | "));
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
