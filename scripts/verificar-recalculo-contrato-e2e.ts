/**
 * Editar um campo do CONTRATO na grade de Conexos recalcula as colunas
 * calculadas (1.2.2).
 *
 *   npx tsx --env-file=.env scripts/verificar-recalculo-contrato-e2e.ts [baseUrl]
 *
 * Até a 1.2.1 a Taxa de conversão (e a Venda bruta, as Deduções, os
 * percentuais do contrato) gravava e aparecia na própria coluna, mas o Valor
 * bruto em R$ e tudo o que vem dele seguiam calculados com o valor antigo:
 * `updateContratoFields` não recalculava os conexos. Aqui:
 *
 *   1. Taxa de conversão → o Valor bruto em R$ da tela vira Venda bruta × taxa;
 *   2. Venda bruta → o Valor bruto em R$ vira a venda nova × taxa;
 *   3. Deduções → o Valor líquido do repasse muda.
 *
 * O padrão é a porta do `npm start`; em desenvolvimento passe
 * `http://localhost:5173`.
 *
 * ⚠️ Mexe em DADO REAL (um contrato de venda e o papel de um conexo) e devolve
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

// Contrato de venda em moeda estrangeira (a taxa vale) com um conexo de venda.
const [alvo] = await query<{ id: string; papel: string | null; cid: string }>(
  `select top (1) c.id, c.papel, l.contrato_id as cid
     from conexos c
     join licenciamentos l on l.id = c.licenciamento_id
     join contratos k on k.id = l.contrato_id
     join moedas m on m.id = k.moeda_id
    where c.origem = 'VENDA' and m.codigo <> 'BRL' and k.venda_bruta > 0
    order by c.id_ordem`,
);
if (!alvo)
  throw new Error("a base precisa de um conexo de venda com contrato em moeda estrangeira");
// Em TEXTO: as colunas são DECIMAL(28,10) e o número do driver perderia casas.
const [guardado] = await query<Record<string, string | null>>(
  `select convert(varchar(50), venda_bruta) as venda_bruta,
          convert(varchar(50), taxa_conversao) as taxa_conversao,
          convert(varchar(50), deducoes) as deducoes,
          convert(varchar(50), valor_bruto_contrato) as valor_bruto_contrato,
          convert(varchar(50), valor_liquido_repasse) as valor_liquido_repasse,
          convert(varchar(40), atualizado_em, 127) as atualizado_em
     from contratos where id = @p0`,
  [alvo.cid],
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
  await execute(`update conexos set papel = @p1 where id = @p0`, [alvo.id, MARCA]);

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
    const cel = (c: string) => page.locator(`td[data-cel-linha="0"][data-cel-col="${c}"]`);
    await cel("contratoVendaTaxaConversao").waitFor({ timeout: 90_000 });
    for (let i = 0; i < 30 && (await page.locator('td[data-cel-col="id"]').count()) !== 1; i++)
      await page.waitForTimeout(1000);

    /** Edita a célula e espera a coluna calculada `ver` chegar em `esperado`. */
    const editar = async (col: string, valor: string, ver: string, esperado: string) => {
      await cel(col).dblclick();
      const inp = cel(col).locator("input");
      await inp.waitFor({ timeout: 10_000 });
      await inp.fill(valor);
      await page.keyboard.press("Enter");
      let txt = "";
      for (let i = 0; i < 60; i++) {
        await page.waitForTimeout(500);
        txt = (await cel(ver).innerText()).trim();
        if (txt === esperado) break;
      }
      return txt;
    };

    const venda = Number(guardado.venda_bruta);
    console.log(`\nConexo ${alvo.id}, contrato ${alvo.cid}`);

    console.log("\n1. Taxa de conversão");
    let esperado = reais(venda * 2.5);
    let visto = await editar("contratoVendaTaxaConversao", "2,5", "valorBrutoReais", esperado);
    diga(visto === esperado, `o Valor bruto em R$ vira Venda bruta × 2,5 (${esperado})`, visto);

    console.log("\n2. Venda bruta");
    esperado = reais(10000 * 2.5);
    visto = await editar("contratoVendaVendaBruta", "10000", "valorBrutoReais", esperado);
    diga(visto === esperado, `o Valor bruto em R$ vira 10.000 × 2,5 (${esperado})`, visto);

    console.log("\n3. Deduções");
    const liquidoAntes = (await cel("valorLiquidoRepasse").innerText()).trim();
    await cel("contratoVendaDeducoes").dblclick();
    const inp = cel("contratoVendaDeducoes").locator("input");
    await inp.waitFor({ timeout: 10_000 });
    await inp.fill("1234");
    await page.keyboard.press("Enter");
    let liquido = liquidoAntes;
    for (let i = 0; i < 60 && liquido === liquidoAntes; i++) {
      await page.waitForTimeout(500);
      liquido = (await cel("valorLiquidoRepasse").innerText()).trim();
    }
    diga(liquido !== liquidoAntes, "o Valor líquido do repasse acompanha", liquido);
  } finally {
    await browser.close();
  }
}

try {
  await main();
} catch (e) {
  diga(false, "o teste quebrou", e instanceof Error ? (e.stack ?? e.message) : String(e));
} finally {
  await execute(`update conexos set papel = @p1 where id = @p0`, [alvo.id, alvo.papel]);
  await execute(
    `update contratos set venda_bruta = @p1, taxa_conversao = @p2, deducoes = @p3,
            valor_bruto_contrato = @p4, valor_liquido_repasse = @p5, atualizado_em = @p6
      where id = @p0`,
    [
      alvo.cid,
      guardado.venda_bruta,
      guardado.taxa_conversao,
      guardado.deducoes,
      guardado.valor_bruto_contrato,
      guardado.valor_liquido_repasse,
      guardado.atualizado_em,
    ],
  );
  await recalcularConexos({ tipo: "contrato", contratoId: alvo.cid });
  await limpar();
  await (await getPool()).close();
}
console.log(
  falhas === 0 ? "\n=== Recálculo pela grade OK ===\n" : `\n=== ${falhas} FALHA(S) ===\n`,
);
process.exit(falhas === 0 ? 0 : 1);
