/**
 * Mede a consulta da grade de Conexos com filtros e ordenações pesadas (1.4.26).
 *
 *   npx tsx --env-file=.env scripts/medir-grade-e2e.ts [baseUrl]
 *
 * Chama os server functions da grade como a tela chama (login de verdade,
 * módulos pelo Vite — por isso só no servidor de desenvolvimento) e cronometra
 * cada cenário três vezes. Serve para saber, numa base grande, quanto falta
 * para o tempo máximo da consulta de tela (60 s, `SG_CONSULTA_TELA_SEG`).
 *
 * Só lê. Cria e remove o próprio usuário.
 */
import { chromium } from "playwright";
import { query, execute, getPool } from "../src/db/client";

const BASE = process.argv[2] ?? "http://localhost:5173";
const LOGIN = "e2e-medir-grade";
const SENHA = "Medir!2026#e2e";
const LIMITE_S = 60;

const bcrypt = await import("bcryptjs");
const { nanoid } = await import("nanoid");
const [perfil] = await query<{ id: string }>(
  `select top (1) id from access_profiles order by len(permissions) desc`,
);
await execute(`delete from managed_users where login = @p0`, [LOGIN]);
await execute(
  `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
   values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, 0, @p6, @p6)`,
  [
    nanoid(),
    "E2E Medir Grade",
    "medir@local",
    LOGIN,
    await bcrypt.hash(SENHA, 12),
    perfil.id,
    new Date(),
  ],
);
const [{ total }] = await query<{ total: number }>(`select count(*) as total from conexos`);
const [nome] = await query<{ pedaco: string }>(
  `select top 1 left(nome, 4) as pedaco from pessoas where len(nome) > 6 order by nome`,
);

const base = { search: "", sort: null, filters: {}, customColTypes: {}, totalizadores: {} };
const num = (op: string, valor: string) => ({ kind: "number", op, a: valor, b: "" });
const CENARIOS: Array<{ nome: string; fn: string; data: Record<string, unknown> }> = [
  {
    nome: "1ª página, sem filtro, todas as colunas",
    fn: "listConexosPage",
    data: { ...base, page: 0, pageSize: 50, cols: [], withMeta: true },
  },
  {
    nome: "ordenar por coluna calculada (Valor a pagar venda)",
    fn: "listConexosPage",
    data: {
      ...base,
      page: 0,
      pageSize: 50,
      cols: [],
      withMeta: true,
      sort: { id: "valorPagarVendaElenco", dir: "desc" },
    },
  },
  {
    nome: "filtro de texto: participante contém",
    fn: "listConexosPage",
    data: {
      ...base,
      page: 0,
      pageSize: 50,
      cols: [],
      withMeta: true,
      filters: { participante: { kind: "text", op: "contains", value: nome?.pedaco ?? "a" } },
    },
  },
  {
    nome: "filtro em calculada (D.C. original > 100) + ordem por outra calculada",
    fn: "listConexosPage",
    data: {
      ...base,
      page: 0,
      pageSize: 50,
      cols: [],
      withMeta: true,
      filters: { dcOriginal: num("gt", "100") },
      sort: { id: "totalPagarReexibicao", dir: "desc" },
    },
  },
  {
    nome: "busca global",
    fn: "listConexosPage",
    data: { ...base, page: 0, pageSize: 50, cols: [], withMeta: true, search: nome?.pedaco ?? "a" },
  },
  {
    nome: "totais do rodapé (soma de 4 colunas) com filtro",
    fn: "listConexosPage",
    data: {
      ...base,
      page: 0,
      pageSize: 50,
      cols: [],
      withMeta: true,
      filters: { dcOriginal: num("gte", "0") },
      totalizadores: {
        dcOriginal: "soma",
        dcEmAberto: "soma",
        totalPagarVenda: "soma",
        totalPagarReexibicao: "soma",
      },
    },
  },
  {
    nome: 'modo "Todos": bloco do fim, ordem por calculada, com filtro',
    fn: "listConexosPage",
    data: {
      ...base,
      page: Math.max(0, Math.floor(total / 500) - 2),
      pageSize: 500,
      cols: [],
      withMeta: false,
      filters: { dcOriginal: num("gte", "0") },
      sort: { id: "valorPagarVendaElenco", dir: "asc" },
    },
  },
  {
    nome: "exportação: bloco de 20 mil linhas, todas as colunas",
    fn: "listConexosPage",
    data: { ...base, page: 3, pageSize: 20000, cols: [], withMeta: false },
  },
  {
    nome: "lista de valores do filtro (Participante)",
    fn: "listarValoresColuna",
    data: { ...base, colId: "participante" },
  },
  {
    nome: "lista de valores do filtro (D.C. original)",
    fn: "listarValoresColuna",
    data: { ...base, colId: "dcOriginal" },
  },
];

const browser = await chromium.launch({ channel: "msedge" });
let pior = 0;
try {
  const page = await (await browser.newContext()).newPage();
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle", timeout: 120_000 });
  await page.fill("#username", LOGIN, { timeout: 60_000 });
  await page.fill("#password", SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForTimeout(10_000);

  console.log(
    `base: ${Number(total).toLocaleString("pt-BR")} conexos — 3 execuções por cenário (s)\n`,
  );
  for (const cenario of CENARIOS) {
    const tempos: string[] = [];
    let linhas = "";
    for (let i = 0; i < 3; i++) {
      const resultado = await page.evaluate(
        async ([fn, data, mod]) => {
          const modulo = (await import(/* @vite-ignore */ mod as string)) as Record<
            string,
            (a: {
              data: unknown;
            }) => Promise<{ rows?: unknown[]; total?: number; valores?: unknown[] }>
          >;
          const inicio = performance.now();
          try {
            const res = await modulo[fn as string]({ data });
            return {
              s: (performance.now() - inicio) / 1000,
              info: `${res.rows?.length ?? res.valores?.length ?? "?"} linha(s)${res.total != null ? `, total ${res.total}` : ""}`,
            };
          } catch (erro) {
            return {
              s: (performance.now() - inicio) / 1000,
              info: "ERRO: " + (erro as Error).message.slice(0, 90),
            };
          }
        },
        [cenario.fn, cenario.data, "/src/lib/conexos/actions.ts"] as const,
      );
      tempos.push(resultado.s.toFixed(1));
      linhas = resultado.info;
      pior = Math.max(pior, resultado.s);
    }
    console.log(`  ${tempos.join(" / ").padEnd(20)} ${cenario.nome}  [${linhas}]`);
  }
} finally {
  await execute(`delete from managed_users where login = @p0`, [LOGIN]).catch(() => {});
  await browser.close();
  await getPool().then((pool) => pool.close());
}
console.log(
  `\npior caso: ${pior.toFixed(1)} s — ${((pior / LIMITE_S) * 100).toFixed(0)}% do tempo máximo de ${LIMITE_S} s`,
);
