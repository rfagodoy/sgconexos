/**
 * A troca do participante na tela de Conexos (1.3.0), no navegador.
 *
 *   npx tsx --env-file=.env scripts/verificar-troca-participante-e2e.ts [baseUrl]
 *
 * Com dois conexos da mesma obra na tela:
 *   1. pela CÉLULA: escolher outra pessoa em "Participante" abre o diálogo do
 *      motivo; confirmado, só aquela linha muda, com a marca "trocado" e o
 *      "Participante original";
 *   2. em LOTE: os dois selecionados, "Trocar participante…", escolher a pessoa
 *      no diálogo — as duas linhas mudam;
 *   3. o HISTÓRICO do primeiro conexo mostra as duas trocas;
 *   4. o diálogo segue a DENSIDADE da grade (1.4.1): uma foto em cada uma
 *      (Compacta, Média, Alta), em `%TEMP%/troca-densidade-<d>.png`;
 *   5. CORRIGIR O NOME (1.4.1), pelo rodapé da lista da célula: a confirmação
 *      mostra o impacto, grava no cadastro (a grade mostra o nome novo) e recusa
 *      o nome que já é de outro cadastro. O nome original volta no fim.
 *
 * O padrão é a porta do `npm start`; em desenvolvimento passe
 * `http://localhost:5173`.
 *
 * ⚠️ Mexe em DADO REAL (dois conexos) e devolve tudo no `finally`.
 */
import { chromium } from "playwright";
import { query, execute, getPool } from "../src/db/client";
import { CONEXO_COLUMNS } from "../src/lib/conexos/columns-sql";
import { recalcularConexos } from "../src/lib/conexos/recalculo";

const BASE = process.argv[2] ?? "http://localhost:3100";
const LOGIN = "e2e-troca-participante";
const SENHA = "Troca!2026#e2e";
const VISAO = "vs-e2e-troca-participante";
const MARCA = "E2E-TROCA-PARTICIPANTE";
const VISIVEIS = ["id", "papel", "participante", "participanteOriginal", "participanteCpf"];

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

// Dois conexos em aberto da mesma obra, nunca trocados.
const conexos = await query<{
  id: string;
  papel: string | null;
  pessoa_id: string;
  participante: string;
  atualizado_em: string;
}>(
  `with abertos as (
     select c.*, pe.nome as participante from conexos c
       join pessoas pe on pe.id = c.pessoa_id
       left join situacoes_pagamento sp on sp.id = c.situacao_pagamento_id
      where upper(isnull(sp.nome, N'')) <> upper(N'Pago')
        and not exists (select 1 from conexos_trocas_participante t where t.conexo_id = c.id))
   select top 2 c.id, c.papel, c.pessoa_id, c.participante,
          convert(varchar(40), c.atualizado_em, 127) as atualizado_em
     from abertos c
    where c.produto_id = (select top 1 produto_id from abertos group by produto_id
                           having count(distinct pessoa_id) >= 2 order by produto_id)
      and c.pessoa_id in (select top 2 pessoa_id from abertos a2
                           where a2.produto_id = c.produto_id group by pessoa_id order by pessoa_id)
    order by c.id_ordem`,
);
if (conexos.length < 2) throw new Error("a base precisa de uma obra com dois conexos em aberto");
const ids = conexos.map((conexo) => conexo.id);
// Duas pessoas FÍSICAS (a célula só oferece PF desde a 1.4.13) de nome ÚNICO (a
// célula escolhe pelo nome), que não são as atuais.
const destinos = await query<{ id: string; nome: string }>(
  `select top 2 min(id) as id, nome from pessoas
    where id not in (@p0, @p1) and len(nome) > 3 and tipo_cadastro like 'PF_%'
    group by nome having count(*) = 1 order by nome`,
  [conexos[0].pessoa_id, conexos[1].pessoa_id],
);
const [pessoaCelula, pessoaLote] = destinos;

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
     values (@p0, 'E2E Troca', @p1, @p2, @p3, @p4, 1, 0, 0, @p5, @p5)`,
    [nanoid(), `${LOGIN}@local`, LOGIN, await bcrypt.hash(SENHA, 12), perfil.id, new Date()],
  );
  await execute(
    `insert into visoes_sistema (id, grid_id, nome, config, padrao, ordem, criado_por)
     values (@p0, 'conexos', 'e2e troca (temporária)', @p1, 0, 9999, @p2)`,
    [
      VISAO,
      JSON.stringify({
        filters: { papel: { kind: "text", op: "equals", value: MARCA } },
        visibleCols: Object.fromEntries(
          Object.keys(CONEXO_COLUMNS).map((coluna) => [coluna, VISIVEIS.includes(coluna)]),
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
  await execute(`update conexos set papel = @p2 where id in (@p0, @p1)`, [...ids, MARCA]);

  const browser = await chromium.launch({ channel: "msedge" });
  try {
    const page = await (
      await browser.newContext({ viewport: { width: 1500, height: 800 } })
    ).newPage();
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
    const cel = (linha: number, coluna: string) =>
      page.locator(`td[data-cel-linha="${linha}"][data-cel-col="${coluna}"]`);
    await cel(0, "participante")
      .waitFor({ timeout: 90_000 })
      .catch(async (erro) => {
        const arq = `${process.env.TEMP ?? "."}/e2e-troca-participante.png`;
        await page.screenshot({ path: arq, fullPage: true });
        console.log(`  (tela no momento da falha: ${arq})`);
        throw erro;
      });
    for (let i = 0; i < 30 && (await page.locator('td[data-cel-col="id"]').count()) !== 2; i++)
      await page.waitForTimeout(1000);
    const texto = async (linha: number, coluna: string) =>
      (await cel(linha, coluna).innerText()).trim();
    const esperar = async (linha: number, coluna: string, cond: (t: string) => boolean) => {
      let atual = "";
      for (let i = 0; i < 40; i++) {
        atual = await texto(linha, coluna);
        if (cond(atual)) break;
        await page.waitForTimeout(500);
      }
      return atual;
    };
    const linhaDe = async (id: string) => ((await texto(0, "id")) === id ? 0 : 1);
    const l0 = await linhaDe(conexos[0].id);
    const l1 = 1 - l0;
    const originalVizinho = await texto(l1, "participante");

    console.log(`\n1. Pela célula — conexo ${conexos[0].id} → ${pessoaCelula.nome}`);
    await cel(l0, "participante").dblclick();
    const inp = cel(l0, "participante").locator("input");
    await inp.waitFor({ timeout: 10_000 });
    await inp.fill(pessoaCelula.nome);
    await page.keyboard.press("Enter");
    const dialogo = page.getByRole("dialog");
    await dialogo.waitFor({ timeout: 15_000 });
    diga(
      (await dialogo.innerText()).includes(`Conexo ${conexos[0].id}`),
      "a célula abriu o diálogo do motivo",
    );
    await dialogo.getByRole("radio", { name: "Cessão de direitos" }).waitFor();
    for (let i = 0; i < 20 && (await dialogo.getByText("Lendo os conexos").count()); i++)
      await page.waitForTimeout(500);
    await dialogo.getByRole("button", { name: "Trocar 1 conexo", exact: true }).click();
    const depois = await esperar(l0, "participante", (valor) => valor.includes(pessoaCelula.nome));
    diga(depois.includes(pessoaCelula.nome), "a linha mostra a pessoa nova", depois);
    diga(depois.includes("trocado"), 'com a marca "trocado"', depois);
    diga(
      (await texto(l0, "participanteOriginal")) === conexos[0].participante,
      "e o Participante original",
      await texto(l0, "participanteOriginal"),
    );
    diga(
      (await texto(l1, "participante")) === originalVizinho,
      "o vizinho não mudou",
      await texto(l1, "participante"),
    );

    console.log(`\n2. Em lote — os dois → ${pessoaLote.nome}`);
    await page.locator("thead [role=checkbox]").first().click();
    await page.getByRole("button", { name: /Trocar participante/ }).click();
    const lote = page.getByRole("dialog");
    await lote.waitFor({ timeout: 15_000 });
    for (let i = 0; i < 20 && (await lote.getByText("Lendo os conexos").count()); i++)
      await page.waitForTimeout(500);
    diga((await lote.innerText()).includes("2 conexos ·"), "o diálogo é dos 2 conexos");
    await lote.locator("#troca-pessoa").click();
    await page.getByPlaceholder("Buscar...").fill(pessoaLote.nome);
    await page.getByRole("button", { name: pessoaLote.nome, exact: true }).first().click();
    await lote.getByRole("radio", { name: "Herança / espólio" }).click();
    for (let i = 0; i < 20 && (await lote.getByText("Lendo os conexos").count()); i++)
      await page.waitForTimeout(500);
    await lote.getByRole("button", { name: "Trocar 2 conexos", exact: true }).click();
    const primeiraLinha = await esperar(l0, "participante", (valor) =>
      valor.includes(pessoaLote.nome),
    );
    const segundaLinha = await esperar(l1, "participante", (valor) =>
      valor.includes(pessoaLote.nome),
    );
    diga(
      primeiraLinha.includes(pessoaLote.nome) && segundaLinha.includes(pessoaLote.nome),
      "as duas linhas mudaram",
      `${primeiraLinha} | ${segundaLinha}`,
    );
    diga(
      (await texto(l0, "participanteOriginal")) === conexos[0].participante,
      "o original da primeira continua o do elenco",
      await texto(l0, "participanteOriginal"),
    );

    console.log("\n3. Histórico do primeiro conexo");
    await page.locator("thead [role=checkbox]").first().click(); // tira a seleção
    await page.locator(`tbody tr`).nth(l0).locator("[role=checkbox]").first().click();
    await page.getByRole("button", { name: /Histórico do participante/ }).click();
    const hist = page.getByRole("dialog");
    await hist.waitFor({ timeout: 15_000 });
    let conteudo = "";
    for (let i = 0; i < 20; i++) {
      conteudo = await hist.innerText();
      if (conteudo.includes("Herança")) break;
      await page.waitForTimeout(500);
    }
    diga(conteudo.includes("Herança / espólio"), "a troca em lote, com o motivo", conteudo);
    diga(conteudo.includes("Cessão de direitos"), "e a troca pela célula", conteudo);
    diga(conteudo.includes("E2E Troca"), "com quem fez", conteudo);
    await page.keyboard.press("Escape");

    console.log("\n4. Densidade do diálogo — a mesma da grade");
    const alturas: Record<string, number> = {};
    for (const densidade of ["compacta", "media", "alta"] as const) {
      await execute(
        `merge user_preferences as t
         using (select @p0 as id) as s on t.id = s.id
         when matched then update set value = @p1, updated_at = sysdatetimeoffset()
         when not matched then insert (id, user_id, [key], value, updated_at)
           values (@p0, @p2, 'grid:conexos:v1', @p1, sysdatetimeoffset());`,
        [`${LOGIN}:grid:conexos:v1`, JSON.stringify({ densidade: densidade }), LOGIN],
      );
      await page.goto(`${BASE}/conexos`, { waitUntil: "load", timeout: 120_000 });
      await cel(0, "participante").waitFor({ timeout: 90_000 });
      await page.waitForTimeout(1500);
      await page.locator("thead [role=checkbox]").first().click();
      await page.getByRole("button", { name: /Trocar participante/ }).click();
      const dlg = page.getByRole("dialog");
      await dlg.waitFor({ timeout: 15_000 });
      await dlg.locator("#troca-pessoa").click();
      await page.getByPlaceholder("Buscar...").fill(pessoaCelula.nome);
      await page.getByRole("button", { name: pessoaCelula.nome, exact: true }).first().click();
      for (let i = 0; i < 20 && (await dlg.getByText("Lendo os conexos").count()); i++)
        await page.waitForTimeout(500);
      await page.waitForTimeout(400);
      const dens = await dlg.getAttribute("data-densidade");
      diga(dens === densidade, `o diálogo abre em "${densidade}"`, String(dens));
      diga(
        (await dlg.innerText()).includes("2 conexos passam"),
        "o rodapé diz o que vai acontecer",
        await dlg.innerText(),
      );
      alturas[densidade] = (await dlg.boundingBox())?.height ?? 0;
      await dlg.screenshot({ path: `${process.env.TEMP ?? "."}/troca-densidade-${densidade}.png` });
      await page.keyboard.press("Escape");
    }
    diga(
      alturas.compacta < alturas.media && alturas.media < alturas.alta,
      "Compacta < Média < Alta na altura do diálogo",
      JSON.stringify(alturas),
    );

    console.log(`\n5. Corrigir o nome — ${pessoaLote.nome}`);
    await execute(`update user_preferences set value = @p1 where id = @p0`, [
      `${LOGIN}:grid:conexos:v1`,
      JSON.stringify({ densidade: "compacta" }),
    ]);
    await page.goto(`${BASE}/conexos`, { waitUntil: "load", timeout: 120_000 });
    await cel(0, "participante").waitFor({ timeout: 90_000 });
    await page.waitForTimeout(1500);
    const abrirCorrecao = async () => {
      await cel(l0, "participante").dblclick();
      await cel(l0, "participante").locator("input").waitFor({ timeout: 10_000 });
      await page.getByRole("button", { name: "Corrigir o nome", exact: true }).click();
      const janela = page.getByRole("dialog");
      await janela.waitFor({ timeout: 15_000 });
      for (let i = 0; i < 20 && (await janela.getByText("Contando onde").count()); i++)
        await page.waitForTimeout(500);
      return janela;
    };
    const corr = await abrirCorrecao();
    const txt = await corr.innerText();
    diga(txt.includes("Corrigir o nome no cadastro"), "o rodapé da célula abre a correção");
    diga(txt.includes(pessoaLote.nome), "com o nome atual", txt);
    diga(/Vale para \d+ conexos? em \d+ obras?/.test(txt), "e o impacto (conexos e obras)", txt);
    await corr.screenshot({ path: `${process.env.TEMP ?? "."}/corrigir-nome.png` });
    const NOVO_NOME = `${pessoaLote.nome} E2E`;
    await corr.locator("#nome-correto").fill(NOVO_NOME);
    await corr.getByRole("button", { name: "Corrigir o nome", exact: true }).click();
    await corr.waitFor({ state: "hidden", timeout: 15_000 });
    const [noBanco] = await query<{ nome: string }>(`select nome from pessoas where id = @p0`, [
      pessoaLote.id,
    ]);
    diga(noBanco?.nome === NOVO_NOME, "o cadastro de Pessoas tem o nome novo", noBanco?.nome);
    const naGrade = await esperar(l0, "participante", (valor) => valor.includes(NOVO_NOME));
    diga(naGrade.includes(NOVO_NOME), "a grade mostra o nome novo", naGrade);
    const [mesmoParticipante] = await query<{ pessoa_id: string }>(
      `select pessoa_id from conexos where id = @p0`,
      [conexos[0].id],
    );
    diga(
      mesmoParticipante?.pessoa_id === pessoaLote.id,
      "o participante do conexo continua o mesmo",
      mesmoParticipante?.pessoa_id,
    );

    const dup = await abrirCorrecao();
    await dup.locator("#nome-correto").fill(pessoaCelula.nome);
    await dup.getByRole("button", { name: "Corrigir o nome", exact: true }).click();
    await page.waitForTimeout(1500);
    const [aposDup] = await query<{ nome: string }>(`select nome from pessoas where id = @p0`, [
      pessoaLote.id,
    ]);
    diga(aposDup?.nome === NOVO_NOME, "o nome de OUTRO cadastro é recusado", aposDup?.nome);
    diga(
      (await page.getByText("Já existe outro cadastro").count()) > 0,
      "com a explicação na tela",
    );
    await page.keyboard.press("Escape");
  } finally {
    await browser.close();
  }
}

try {
  await main();
} catch (erro) {
  diga(
    false,
    "o teste quebrou",
    erro instanceof Error ? (erro.stack ?? erro.message) : String(erro),
  );
} finally {
  for (const conexo of conexos)
    await execute(
      `update conexos set papel = @p1, pessoa_id = @p2,
              atualizado_em = convert(datetimeoffset(3), @p3, 127)
        where id = @p0`,
      [conexo.id, conexo.papel, conexo.pessoa_id, conexo.atualizado_em],
    );
  await execute(`delete from conexos_trocas_participante where conexo_id in (@p0, @p1)`, ids);
  // A etapa 5 corrige o nome de `pessoaLote`: volta o original e a busca.
  await execute(`update pessoas set nome = @p1 where id = @p0`, [pessoaLote.id, pessoaLote.nome]);
  await recalcularConexos({ tipo: "pessoa", pessoaId: pessoaLote.id });
  await execute(`delete from conexos_audit where usuario = @p0`, [LOGIN]);
  await recalcularConexos({ tipo: "conexos", ids });
  await limpar();
  await (await getPool()).close();
}
console.log(
  falhas === 0 ? "\n=== Troca de participante OK ===\n" : `\n=== ${falhas} FALHA(S) ===\n`,
);
process.exit(falhas === 0 ? 0 : 1);
