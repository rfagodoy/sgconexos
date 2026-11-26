/**
 * Exercita as mutações da grade pelo caminho real (server functions com sessão).
 *
 *   npx tsx --env-file=.env scripts/verificar-grade-e2e.ts [baseUrl]
 *
 * Sobe um navegador, faz login de verdade e chama os MESMOS server functions
 * que a aplicação chama — é o que prova a rota inteira, e não só o SQL.
 *
 * O padrão é a porta do `npm start`; em desenvolvimento (`npm run dev`) passe
 * o endereço: `... scripts/verificar-grade-e2e.ts http://localhost:5173`.
 *
 * Cria e remove os próprios usuários — não depende de credencial de ninguém.
 */
import { chromium } from "playwright";
import { query, execute, getPool } from "../src/db/client";

const BASE = process.argv[2] ?? "http://localhost:3100";
const LOGIN = "e2e-grade";
const SENHA = "Grade!2026#e2e";

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

async function semear() {
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  const hash = await bcrypt.hash(SENHA, 12);
  const [perfil] = await query<{ id: string }>(
    `select top (1) id from access_profiles order by len(permissions) desc`,
  );
  await execute(`delete from managed_users where login = @p0`, [LOGIN]);
  await execute(
    `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, 0, @p6, @p6)`,
    [nanoid(), "E2E Grade", "grade@local", LOGIN, hash, perfil.id, new Date()],
  );
}

const [{ NA_BASE }] = await query<{ NA_BASE: number }>(`select count(*) as NA_BASE from conexos`);
if (NA_BASE < 30) {
  console.error(
    `Esta verificação precisa de conexos na base (há ${NA_BASE}).
` + `Rode \`npm run db:seed\` — ou aponte para um ambiente com dados — e tente de novo.`,
  );
  await getPool().then((pool) => pool.close());
  process.exit(2);
}

// A ordenação e o filtro de texto usam o Papel. Bases recentes (as cargas do
// cliente) não têm Papel em nenhum conexo, e o teste quebrava por falta de
// dado, não por defeito: sem nenhum, dois conexos recebem Papéis temporários,
// devolvidos no fim. Dois e diferentes, porque a grade põe os vazios por último
// nos dois sentidos — com um só, asc e desc começam pela mesma linha.
const [comPapel] = await query<{ n: number }>(
  `select count(*) as n from conexos where papel is not null and papel <> ''`,
);
const cobaiasPapel =
  Number(comPapel.n) > 0
    ? []
    : await query<{ id: string; papel: string | null }>(
        `select top 2 id, papel from conexos order by len(id) desc, id desc`,
      );
for (const [i, cobaia] of cobaiasPapel.entries())
  await execute(`update conexos set papel = @p1 where id = @p0`, [
    cobaia.id,
    `ZZTEST papel ${"AB"[i]}`,
  ]);

const browser = await chromium.launch({ channel: "msedge" });
try {
  await semear();
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle", timeout: 120_000 });
  await page.fill("#username", LOGIN, { timeout: 60_000 });
  await page.fill("#password", SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForTimeout(15_000);
  // `load`, e não `networkidle`: depois do login a página mantém o canal de
  // eventos (`/api/eventos`, SSE) aberto de propósito, e uma requisição que
  // nunca termina faz `networkidle` esperar para sempre. Quem dá o tempo de
  // assentar aqui é o `waitForTimeout` logo abaixo, como sempre foi.
  await page.goto(`${BASE}/conexos`, { waitUntil: "load", timeout: 120_000 });
  await page.waitForTimeout(8_000);

  /** Chama um server function do MESMO jeito que a aplicação chama. */
  /** Resposta de `listConexosPage`, ver `PaginaConexos` em pagina.ts. */
  interface Pagina {
    cols: string[];
    rows: (string | number | boolean | null)[][];
    total: number;
    totals: Record<string, number | string>;
    erro?: string;
  }

  const chamar = <T>(mod: string, fn: string, data?: unknown): Promise<T> =>
    page.evaluate(
      async ([modulo, funcao, dados]) => {
        const mm = (await import(/* @vite-ignore */ modulo as string)) as Record<
          string,
          (arg?: { data: unknown }) => Promise<unknown>
        >;
        const resultado = await mm[funcao as string](dados === null ? undefined : { data: dados });
        return JSON.parse(JSON.stringify(resultado ?? null));
      },
      [mod, fn, data ?? null] as const,
    ) as Promise<T>;

  const ACT = "/src/lib/conexos/actions.ts";

  // ── 1. Paginação, ordenação, filtro, busca e totalizadores ────────────────
  const pagina = (extra: Record<string, unknown> = {}): Promise<Pagina> =>
    chamar<Pagina>(ACT, "listConexosPage", {
      page: 0,
      pageSize: 25,
      cols: ["id", "papel", "origemUnificada", "valorPagarVendaElenco"],
      totalizadores: {},
      ...extra,
    }).catch((erro) => ({ erro: String(erro) }) as unknown as Pagina);

  const p1 = await pagina();
  diga(!p1?.erro, "listConexosPage respondeu", p1?.erro);
  diga(
    p1?.rows?.length === Math.min(25, NA_BASE),
    `1ª página traz ${Math.min(25, NA_BASE)} linha(s)`,
    String(p1?.rows?.length),
  );
  diga(
    Number(p1?.total) === NA_BASE,
    "total confere com a base",
    `tela=${p1?.total} banco=${NA_BASE}`,
  );

  const p2 = await pagina({ page: 1 });
  const iguais = JSON.stringify(p1?.rows?.[0]) === JSON.stringify(p2?.rows?.[0]);
  diga(!iguais && (p2?.rows?.length ?? 0) > 0, "2ª página traz linhas diferentes");

  const ord = await pagina({ sort: { id: "papel", dir: "desc" } });
  const ordAsc = await pagina({ sort: { id: "papel", dir: "asc" } });
  diga(
    JSON.stringify(ord?.rows?.[0]) !== JSON.stringify(ordAsc?.rows?.[0]),
    "ordenação asc e desc diferem",
  );

  const busca = await pagina({ search: "zzz-nao-existe" });
  diga(Number(busca?.total) === 0, "busca sem resultado zera o total", String(busca?.total));

  // Filtro enum: `origemUnificada` é uma FRASE montada ("Venda de <obra> para
  // <contratante>, Ctr. <nº>"), não um rótulo curto — então o valor do filtro
  // sai da própria grade, e a conferência é de coerência: tudo o que voltou tem
  // exatamente o valor pedido, e o total encolheu.
  // A linha vai como ARRAY na ordem de `ordemDaLinha(cols)` — que prefixa os
  // campos "lean". Usa-se a FUNÇÃO da aplicação para achar o índice, e não uma
  // cópia da regra aqui, que sairia de sincronia sem ninguém notar.
  // O caminho vai como VARIÁVEL: é uma URL do navegador, e como literal o `tsc`
  // tentaria resolvê-la como módulo do projeto e falharia.
  const iOrigem: number = await page.evaluate(
    async ([cols, mod]) => {
      const modulo = (await import(/* @vite-ignore */ mod as string)) as {
        ordemDaLinha: (cols: readonly string[]) => string[];
      };
      return modulo.ordemDaLinha(cols as string[]).indexOf("origemUnificada");
    },
    [p1.cols, "/src/lib/conexos/pagina.ts"] as const,
  );
  const valorOrigem = String(p1.rows[0][iOrigem] ?? "");
  const filtro = await pagina({
    filters: { origemUnificada: { kind: "enum", selected: [valorOrigem] } },
  });
  const soDoValor =
    Array.isArray(filtro?.rows) &&
    filtro.rows.length > 0 &&
    filtro.rows.every((linha) => String(linha[iOrigem] ?? "") === valorOrigem);
  diga(
    soDoValor && Number(filtro?.total) < NA_BASE,
    "filtro de coluna (enum) devolve só o valor pedido",
    `total=${filtro?.total} valor=${valorOrigem.slice(0, 50)}`,
  );

  const [amostra] = await query<{ papel: string }>(
    `select top 1 papel from conexos where papel is not null and papel <> ''`,
  );
  const fTexto = await pagina({
    filters: { papel: { kind: "text", op: "contains", value: amostra.papel.slice(0, 6) } },
  });
  const [{ nt }] = await query<{ nt: number }>(
    `select count(*) as nt from conexos where papel like @p0`,
    [`%${amostra.papel.slice(0, 6)}%`],
  );
  diga(
    Number(fTexto?.total) === Number(nt),
    "filtro de coluna (texto contém) confere com o banco",
    `tela=${fTexto?.total} banco=${nt}`,
  );

  const tot = await pagina({ totalizadores: { valorPagarVendaElenco: "soma" } });
  const [{ soma }] = await query<{ soma: number }>(
    // O valor exibido é o RF007 MATERIALIZADO (`calc_*`), não a coluna crua de
    // mesmo nome — que fica vazia. Ver CONEXO_COLUMNS em columns-sql.ts.
    `select sum(calc_venda_elenco) as soma from conexos`,
  );
  const daTela = Number(Object.values(tot?.totals ?? {})[0] ?? NaN);
  diga(
    Math.abs(daTela - Number(soma)) < 0.01,
    "totalizador SOMA confere com o banco",
    `tela=${daTela} banco=${soma}`,
  );

  // Coluna que é SUBCONSULTA (Participante original, 1.3.0): a lista de
  // valores do filtro e o totalizador quebravam no SQL Server — "Cannot use an
  // aggregate or a subquery in an expression used for the group by list" (base
  // do cliente, 21/10/2026). Corrigido na 1.4.1.
  const valores = await chamar<{ itens: { v: string | null; n: number }[] }>(
    ACT,
    "listarValoresColuna",
    { colId: "participanteOriginal", busca: "", search: "", sort: null, filters: {} },
  ).catch((erro) => ({ erro: String(erro), itens: [] }) as { erro: string; itens: [] });
  const somaValores = valores.itens.reduce((acumulado, i) => acumulado + Number(i.n), 0);
  diga(
    !("erro" in valores) && somaValores === NA_BASE,
    "lista de valores do filtro numa coluna que é subconsulta",
    "erro" in valores ? String(valores.erro) : `soma=${somaValores} base=${NA_BASE}`,
  );
  const totSub = await pagina({
    cols: ["id", "participanteOriginal"],
    totalizadores: { participanteOriginal: "vazios" },
  });
  diga(
    !totSub?.erro && Number(totSub?.totals?.participanteOriginal) > 0,
    "totalizador numa coluna que é subconsulta",
    totSub?.erro ?? JSON.stringify(totSub?.totals),
  );

  // ── 2. Edição de célula + rastro de auditoria ──────────────────────────────
  const [antes] = await query<{ id: string; papel: string }>(
    `select top 1 id, papel from conexos order by len(id), id`,
  );
  const NOVO = "PAPEL E2E " + Date.now();
  await chamar<void>(ACT, "updateConexoFields", { id: antes.id, patch: { papel: NOVO } });
  const [depois] = await query<{ papel: string }>(`select papel from conexos where id = @p0`, [
    antes.id,
  ]);
  diga(depois?.papel === NOVO, "edição de célula gravou no banco", String(depois?.papel));

  // O formato é o de `auditSchema`. Até a 1.2 ia `{ entry: … }`, que o
  // validador recusava, e o `.catch` engolia; a recusa só apareceu quando os
  // erros passaram a ser registrados (Administração › Erros).
  const idAudit = "e2e-audit-" + Date.now();
  await chamar<void>(ACT, "upsertConexoAudit", {
    id: idAudit,
    produtoId: "e2e-grade",
    origem: "ADMINISTRACAO",
    quantidade: 1,
    detalhes: "verificar-grade-e2e",
    criadoEm: new Date().toISOString(),
  });
  await execute(`delete from conexos_audit where id = @p0`, [idAudit]);
  const aud = await chamar<unknown[]>(ACT, "listConexosAudit", { limit: 5 }).catch((erro) => [
    { erro: String(erro) },
  ]);
  diga(Array.isArray(aud), "aba Auditoria lista os registros", JSON.stringify(aud)?.slice(0, 120));

  // desfaz a edição
  await chamar<void>(ACT, "updateConexoFields", { id: antes.id, patch: { papel: antes.papel } });
  const [volta] = await query<{ papel: string }>(`select papel from conexos where id = @p0`, [
    antes.id,
  ]);
  diga(volta?.papel === antes.papel, "valor original restaurado", String(volta?.papel));

  // ── 3. Exclusão ────────────────────────────────────────────────────────────
  const [modelo] = await query<{ produto_id: string; origem: string }>(
    `select top 1 produto_id, origem from conexos where produto_id is not null`,
  );
  await execute(
    `insert into conexos (id, produto_id, origem, papel) values ('e2e-del-1', @p0, @p1, 'a excluir')`,
    [modelo.produto_id, modelo.origem],
  );
  await chamar<void>(ACT, "deleteConexosByIds", { ids: ["e2e-del-1"] });
  const [{ n }] = await query<{ n: number }>(
    `select count(*) as n from conexos where id = 'e2e-del-1'`,
  );
  diga(n === 0, "exclusão removeu o registro", String(n));

  // ── 4. Insumos do cálculo (RF007 na tela) ──────────────────────────────────
  const ins = await chamar<{ erro?: string }>(ACT, "getInsumosCalculo", {
    id: antes.id,
  }).catch((erro) => ({ erro: String(erro) }));
  diga(!ins?.erro, "insumos do cálculo respondem para a tela", ins?.erro);
} finally {
  await browser.close();
  await execute(`delete from conexos where id = 'e2e-del-1'`).catch(() => {});
  for (const cobaia of cobaiasPapel)
    await execute(`update conexos set papel = @p1 where id = @p0`, [cobaia.id, cobaia.papel]);
  await execute(`delete from managed_users where login = @p0`, [LOGIN]);
  await getPool().then((pool) => pool.close());
}

console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);
