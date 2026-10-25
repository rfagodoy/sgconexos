/**
 * Editar na grade de Conexos um insumo do RF007 recalcula as colunas
 * calculadas — e só das linhas que o insumo alcança.
 *
 *   npx tsx --env-file=.env scripts/verificar-recalculo-contrato-e2e.ts [baseUrl]
 *
 * Nasceu na 1.2.2: até a 1.2.1 a Taxa de conversão, então do CONTRATO, gravava
 * e aparecia na própria coluna, mas o Valor bruto em R$ seguia com o valor
 * antigo, porque `updateContratoFields` não recalculava os conexos.
 *
 * Desde a 1.3.0 (migração 036) Taxa de conversão e Deduções são de cada
 * CONEXO, e a Venda bruta continua do contrato. Com dois conexos do mesmo
 * contrato de venda na tela:
 *
 *   1. Taxa de conversão num conexo → o Valor bruto em R$ DELE vira Venda
 *      bruta × taxa; o do vizinho não muda;
 *   2. Deduções num conexo → o Valor líquido DELE muda; o do vizinho não;
 *   3. Venda bruta (do contrato) → o Valor bruto em R$ dos DOIS muda.
 *
 * O padrão é a porta do `npm start`; em desenvolvimento passe
 * `http://localhost:5173`.
 *
 * ⚠️ Mexe em DADO REAL (um contrato de venda e dois conexos dele) e devolve
 * tudo no `finally`, com o recálculo dos conexos do contrato.
 */
import { chromium } from "playwright";
import { query, execute, getPool } from "../src/db/client";
import { CONEXO_COLUMNS } from "../src/lib/conexos/columns-sql";
import { recalcularConexos } from "../src/lib/conexos/recalculo";

const BASE = process.argv[2] ?? "http://localhost:3100";
const LOGIN = "e2e-recalculo-contrato";
const SENHA = "Recalculo!2026#e2e";
const VISAO = "vs-e2e-recalculo-contrato";
const MARCA = "E2E-RECALCULO-CONTRATO";
const VISIVEIS = [
  "id",
  "papel",
  "contratoVendaVendaBruta",
  "contratoVendaTaxaConversao",
  "contratoVendaDeducoes",
  "valorBrutoReais",
  "valorLiquidoRepasse",
];

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};
const reais = (n: number) =>
  n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Dois conexos de venda do MESMO contrato (pelo licenciamento), com venda bruta.
const conexos = await query<{ id: string; cid: string }>(
  `select top (2) c.id, l.contrato_id as cid
     from conexos c
     join licenciamentos l on l.id = c.licenciamento_id
    where c.origem = 'VENDA'
      and l.contrato_id = (
        select top (1) l2.contrato_id
          from conexos c2
          join licenciamentos l2 on l2.id = c2.licenciamento_id
          join contratos k on k.id = l2.contrato_id
         where c2.origem = 'VENDA' and k.venda_bruta > 0
         group by l2.contrato_id
        having count(*) >= 2
         order by l2.contrato_id)
    order by c.id_ordem`,
);
if (conexos.length < 2)
  throw new Error("a base precisa de um contrato de venda com venda bruta e dois conexos");
const cid = conexos[0].cid;
const ids = conexos.map((c) => c.id);

// Em TEXTO: as colunas são DECIMAL(28,10) e o número do driver perderia casas.
const [guardadoContrato] = await query<Record<string, string | null>>(
  `select convert(varchar(50), venda_bruta) as venda_bruta,
          convert(varchar(50), valor_bruto_contrato) as valor_bruto_contrato,
          convert(varchar(40), atualizado_em, 127) as atualizado_em
     from contratos where id = @p0`,
  [cid],
);
const guardadoConexos = await query<Record<string, string | null>>(
  `select id, papel, convert(varchar(50), taxa_conversao) as taxa_conversao,
          convert(varchar(50), deducoes) as deducoes,
          convert(varchar(40), atualizado_em, 127) as atualizado_em
     from conexos where id in (@p0, @p1)`,
  ids,
);

async function limpar() {
  await execute(`delete from managed_users where login = @p0`, [LOGIN]).catch(() => {});
  await execute(`delete from user_preferences where user_id = @p0`, [LOGIN]).catch(() => {});
  await execute(`delete from visoes_sistema where id = @p0`, [VISAO]).catch(() => {});
}

async function main() {
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  const [perfil] = await query<{ id: string }>(
    `select top (1) id from access_profiles order by len(permissions) desc`,
  );
  await limpar();
  await execute(
    `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, 'E2E Recálculo', @p1, @p2, @p3, @p4, 1, 0, 0, @p5, @p5)`,
    [nanoid(), `${LOGIN}@local`, LOGIN, await bcrypt.hash(SENHA, 12), perfil.id, new Date()],
  );
  await execute(
    `insert into visoes_sistema (id, grid_id, nome, config, padrao, ordem, criado_por)
     values (@p0, 'conexos', 'e2e recálculo (temporária)', @p1, 0, 9999, @p2)`,
    [
      VISAO,
      JSON.stringify({
        filters: { papel: { kind: "text", op: "equals", value: MARCA } },
        visibleCols: Object.fromEntries(
          Object.keys(CONEXO_COLUMNS).map((k) => [k, VISIVEIS.includes(k)]),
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
  // Ponto de partida conhecido nos dois: taxa 1, sem deduções.
  await execute(
    `update conexos set papel = @p2, taxa_conversao = 1, deducoes = 0 where id in (@p0, @p1)`,
    [...ids, MARCA],
  );
  await recalcularConexos({ tipo: "conexos", ids });

  const browser = await chromium.launch();
  try {
    const page = await (
      await browser.newContext({ viewport: { width: 1400, height: 700 } })
    ).newPage();
    // Clicar antes da hidratação volta ao /login: tenta de novo.
    for (let t = 1; t <= 3; t++) {
      await page.goto(`${BASE}/login`, { waitUntil: "load", timeout: 120_000 });
      await page.waitForTimeout(t === 1 ? 8000 : 4000);
      await page.fill("#username", LOGIN, { timeout: 60_000 });
      await page.fill("#password", SENHA);
      await page.getByRole("button", { name: "Entrar", exact: true }).click();
      await page.waitForTimeout(8000);
      if ((await page.context().cookies()).some((c) => c.name === "sg_sessao")) break;
      if (t === 3) throw new Error("login falhou");
    }
    await page.goto(`${BASE}/conexos`, { waitUntil: "load", timeout: 120_000 });
    const cel = (linha: number, c: string) =>
      page.locator(`td[data-cel-linha="${linha}"][data-cel-col="${c}"]`);
    await cel(0, "contratoVendaTaxaConversao").waitFor({ timeout: 90_000 });
    for (let i = 0; i < 30 && (await page.locator('td[data-cel-col="id"]').count()) !== 2; i++)
      await page.waitForTimeout(1000);
    const texto = async (linha: number, c: string) => (await cel(linha, c).innerText()).trim();

    /** Edita a célula da linha 0 e espera `ver` (linha 0) chegar em `esperado`. */
    const editar = async (col: string, valor: string, ver: string, esperado: string) => {
      await cel(0, col).dblclick();
      const inp = cel(0, col).locator("input");
      await inp.waitFor({ timeout: 10_000 });
      await inp.fill(valor);
      await page.keyboard.press("Enter");
      let txt = "";
      for (let i = 0; i < 60; i++) {
        await page.waitForTimeout(500);
        txt = await texto(0, ver);
        if (txt === esperado) break;
      }
      return txt;
    };

    const venda = Number(guardadoContrato.venda_bruta);
    console.log(
      `\nContrato ${cid}; conexo editado ${await texto(0, "id")}, vizinho ${await texto(1, "id")}`,
    );
    const brutoVizinhoAntes = await texto(1, "valorBrutoReais");
    const liquidoVizinhoAntes = await texto(1, "valorLiquidoRepasse");

    console.log("\n1. Taxa de conversão (do conexo)");
    let esperado = reais(venda * 2.5);
    let visto = await editar("contratoVendaTaxaConversao", "2,5", "valorBrutoReais", esperado);
    diga(
      visto === esperado,
      `o Valor bruto em R$ dele vira Venda bruta × 2,5 (${esperado})`,
      visto,
    );
    diga(
      (await texto(1, "valorBrutoReais")) === brutoVizinhoAntes,
      "o do vizinho não muda",
      await texto(1, "valorBrutoReais"),
    );
    diga(
      (await texto(1, "contratoVendaTaxaConversao")) !==
        (await texto(0, "contratoVendaTaxaConversao")),
      "e a taxa do vizinho continua a dele",
      await texto(1, "contratoVendaTaxaConversao"),
    );

    console.log("\n2. Deduções (do conexo)");
    esperado = reais(venda * 2.5 - 1234);
    visto = await editar("contratoVendaDeducoes", "1234", "valorLiquidoRepasse", esperado);
    diga(visto === esperado, `o Valor líquido dele vira bruto − 1.234 (${esperado})`, visto);
    diga(
      (await texto(1, "valorLiquidoRepasse")) === liquidoVizinhoAntes,
      "o do vizinho não muda",
      await texto(1, "valorLiquidoRepasse"),
    );

    console.log("\n3. Venda bruta (do contrato, vale para os dois)");
    esperado = reais(10000 * 2.5);
    visto = await editar("contratoVendaVendaBruta", "10000", "valorBrutoReais", esperado);
    diga(visto === esperado, `o Valor bruto em R$ dele vira 10.000 × 2,5 (${esperado})`, visto);
    const esperadoVizinho = reais(10000 * 1);
    let vizinho = "";
    for (let i = 0; i < 30; i++) {
      vizinho = await texto(1, "valorBrutoReais");
      if (vizinho === esperadoVizinho) break;
      await page.waitForTimeout(500);
    }
    diga(
      vizinho === esperadoVizinho,
      `o do vizinho também, com a taxa dele (${esperadoVizinho})`,
      vizinho,
    );
  } finally {
    await browser.close();
  }
}

try {
  await main();
} catch (e) {
  diga(false, "o teste quebrou", e instanceof Error ? (e.stack ?? e.message) : String(e));
} finally {
  for (const g of guardadoConexos)
    await execute(
      `update conexos set papel = @p1, taxa_conversao = @p2, deducoes = @p3,
              atualizado_em = convert(datetimeoffset(3), @p4, 127)
        where id = @p0`,
      [g.id, g.papel, g.taxa_conversao, g.deducoes, g.atualizado_em],
    );
  await execute(
    `update contratos set venda_bruta = @p1, valor_bruto_contrato = @p2,
            atualizado_em = convert(datetimeoffset, @p3, 127)
      where id = @p0`,
    [
      cid,
      guardadoContrato.venda_bruta,
      guardadoContrato.valor_bruto_contrato,
      guardadoContrato.atualizado_em,
    ],
  );
  await recalcularConexos({ tipo: "contrato", contratoId: cid });
  await limpar();
  await (await getPool()).close();
}
console.log(
  falhas === 0 ? "\n=== Recálculo pela grade OK ===\n" : `\n=== ${falhas} FALHA(S) ===\n`,
);
process.exit(falhas === 0 ? 0 : 1);
