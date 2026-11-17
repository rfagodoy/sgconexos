/**
 * Cobra o gerenciador de colunas e as VISÕES da grade de Conexos, pela tela.
 *
 *   npx tsx --env-file=.env scripts/verificar-gerenciador-colunas-e2e.ts [baseUrl]
 *
 * Toda visão é de TODOS os usuários. O layout das colunas (quais aparecem,
 * ordem, fixação, largura) é da visão. O que se guarda:
 *
 *   • sem visão própria, QUALQUER alteração de coluna — nativa ou do usuário,
 *     visibilidade, fixar, largura — pede uma visão nova; cancelar não muda
 *     nada e devolve ao gerenciador; salvar cria a visão e fecha o gerenciador;
 *   • na visão que a pessoa CRIOU a alteração vale na hora, marca "(alterada)"
 *     e "Salvar alterações" grava; o interruptor de UMA coluna do usuário mexe
 *     só nela, e editar uma coluna e marcá-la visível mostra SÓ ela;
 *   • recarregar reabre na última visão aplicada;
 *   • a visão criada aparece AO VIVO no menu de outro usuário; quem NÃO criou
 *     (e não é administrador) não altera nem apaga: mexer pede visão nova;
 *     o administrador altera a de qualquer um;
 *   • renomear NÃO pede visão (o nome é de todos) e chega AO VIVO;
 *   • apagar tira a visão do menu de todos, ao vivo;
 *   • as visões pessoais antigas e a configuração antiga de colunas viram
 *     visões compartilhadas ("Minha visão").
 *
 * Monta o próprio cenário (perfil sem administração, 3 colunas do usuário, 4
 * usuários) e desmonta tudo no fim — não depende do que houver na base.
 */
import { chromium, type BrowserContext, type Page } from "playwright";
import { query, queryOne, execute, getPool } from "../src/db/client";

const BASE = process.argv[2] ?? "http://localhost:3100";
const COLUNA_RENOMEADA = "produto";
const PERFIL = "e2e-perfil-colunas";
// Mesmo perfil, MENOS `conexos.salvar_visao`: é quem prova que a permissão
// nova (migração 017) é o que separa quem publica visão de quem só ajusta a
// própria tela.
const PERFIL_SEM_VISAO = "e2e-perfil-sem-visao";
const COLUNAS_TESTE = ["e2e_col_1", "e2e_col_2", "e2e_col_3"];
const rotuloDe = (t: string) => `E2E Coluna ${t.slice(-1)}`;

// A, B e C: perfil COMUM, com gerenciar colunas. D: administrador.
const USUARIOS = [
  { login: "e2e-colunas-a", nome: "Ana Colunas", senha: "ColA!2026#e2e", admin: false },
  { login: "e2e-colunas-b", nome: "Bruno Colunas", senha: "ColB!2026#e2e", admin: false },
  // Chega com configuração ANTIGA (pessoal): tem de virar visão compartilhada.
  { login: "e2e-colunas-c", nome: "Carla Colunas", senha: "ColC!2026#e2e", admin: false },
  { login: "e2e-colunas-d", nome: "Davi Colunas", senha: "ColD!2026#e2e", admin: true },
  // E: gerencia colunas, mas NÃO pode salvar visão.
  {
    login: "e2e-colunas-e",
    nome: "Elena Colunas",
    senha: "ColE!2026#e2e",
    admin: false,
    semVisao: true,
  },
];

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

async function limparUsuario(login: string) {
  const u = await queryOne<{ id: string }>(`select id from managed_users where login = @p0`, [
    login,
  ]);
  await execute(`delete from user_preferences where user_id in (@p0, @p1)`, [u?.id ?? "", login]);
  await execute(`delete from sessions where user_id = @p0`, [u?.id ?? ""]);
  if (u) await execute(`delete from managed_users where id = @p0`, [u.id]);
}

/**
 * O teste parte de "as colunas de teste estão FORA da grade". Coluna ausente do
 * mapa da visão aparece (`visibleCols[id] !== false`), então numa base com a
 * visão Padrão da migração 013 elas nasciam NA grade e o teste quebrava — ele
 * tinha sido escrito numa base sem Padrão. Aqui as visões existentes recebem
 * `false` para as colunas de teste, e `desmontar` tira as chaves de novo: sem
 * guardar cópia, para funcionar mesmo depois de um teste interrompido.
 */
async function marcarColunasDeTesteNasVisoes(ocultar: boolean) {
  const visoes = await query<{ id: string; config: string }>(
    `select id, config from visoes_sistema`,
  );
  for (const v of visoes) {
    let cfg: { visibleCols?: Record<string, boolean> };
    try {
      cfg = JSON.parse(v.config);
    } catch {
      continue;
    }
    const mapa = cfg.visibleCols;
    if (!mapa) continue;
    const chaves = COLUNAS_TESTE.map((t) => `cf:${t}`);
    if (!ocultar && !chaves.some((k) => k in mapa)) continue;
    for (const k of chaves) {
      if (ocultar) mapa[k] = false;
      else delete mapa[k];
    }
    await execute(`update visoes_sistema set config = @p1 where id = @p0`, [
      v.id,
      JSON.stringify(cfg),
    ]);
  }
}

async function desmontar() {
  const logins = USUARIOS.map((u) => u.login);
  await execute(
    `delete from visoes_sistema where criado_por in (${logins.map((_, i) => `@p${i}`).join(",")})`,
    logins,
  );
  for (const u of USUARIOS) await limparUsuario(u.login);
  await execute(`delete from access_profiles where id = @p0`, [PERFIL]);
  await execute(`delete from access_profiles where id = @p0`, [PERFIL_SEM_VISAO]);
  for (const t of COLUNAS_TESTE)
    await execute(`delete from conexos_colunas_usuario where nome_tecnico = @p0`, [t]);
  await marcarColunasDeTesteNasVisoes(false);
}

async function montar() {
  await desmontar();
  await marcarColunasDeTesteNasVisoes(true);
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  const [admin] = await query<{ id: string }>(
    `select top (1) id from access_profiles order by len(permissions) desc`,
  );
  await execute(
    `insert into access_profiles (id, name, description, permissions, is_system, created_at, updated_at)
     values (@p0, @p1, 'e2e', @p2, 0, sysdatetimeoffset(), sysdatetimeoffset())`,
    [
      PERFIL,
      PERFIL,
      // `salvar_visao` saiu de dentro de `gerenciar_colunas` (migração 017) e
      // agora é uma permissão própria. Sem ela aqui, A e B não conseguiriam
      // criar a visão que metade deste teste exercita.
      JSON.stringify(["conexos.editar", "conexos.gerenciar_colunas", "conexos.salvar_visao"]),
    ],
  );
  await execute(
    `insert into access_profiles (id, name, description, permissions, is_system, created_at, updated_at)
     values (@p0, @p1, 'e2e', @p2, 0, sysdatetimeoffset(), sysdatetimeoffset())`,
    [
      PERFIL_SEM_VISAO,
      PERFIL_SEM_VISAO,
      JSON.stringify(["conexos.editar", "conexos.gerenciar_colunas"]),
    ],
  );
  for (const u of USUARIOS)
    await execute(
      `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
       values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, 0, @p6, @p6)`,
      [
        nanoid(),
        u.nome,
        `${u.login}@local`,
        u.login,
        await bcrypt.hash(u.senha, 12),
        u.admin ? admin.id : u.semVisao ? PERFIL_SEM_VISAO : PERFIL,
        new Date(),
      ],
    );
  for (const t of COLUNAS_TESTE)
    await execute(
      `insert into conexos_colunas_usuario (id, nome_tecnico, rotulo, tipo, entidade, criado_em, criado_por)
       values (@p0, @p0, @p1, 'texto', 'MANUTENCAO_CONEXOS', sysdatetimeoffset(), 'e2e')`,
      [t, rotuloDe(t)],
    );
  // Configuração ANTIGA da Carla: coluna escondida, uma fixada e uma visão pessoal.
  const c = USUARIOS[2].login;
  for (const [chave, valor] of [
    ["conexos:cols:v1", { tipoObra: false }],
    ["conexos:cols:pinned:v1", { numeroCapitulos: true }],
    [
      "conexos:views:v1",
      [{ id: "v-antiga", nome: "Visão antiga da Carla", filters: {}, visibleCols: { id: true } }],
    ],
  ] as const)
    await execute(
      `insert into user_preferences (id, user_id, [key], value, updated_at) values (@p0, @p1, @p2, @p3, sysdatetimeoffset())`,
      [`${c}:${chave}`, c, chave, JSON.stringify(valor)],
    );
}

/** Login de verdade — ver o comentário homônimo em `verificar-presenca-e2e.ts`. */
async function entrar(ctx: BrowserContext, login: string, senha: string): Promise<Page> {
  const page = await ctx.newPage();
  // O "apagar visão" confirma com `window.confirm`; sem isto o Playwright recusa.
  page.on("dialog", (d) => void d.accept());
  const temSessao = async () => (await ctx.cookies()).some((c) => c.name === "sg_sessao");
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    await page.goto(`${BASE}/login`, { waitUntil: "load", timeout: 120_000 });
    await page.locator("#username").waitFor({ state: "visible", timeout: 90_000 });
    await page.waitForTimeout(3000); // hidratação
    await page.fill("#username", login, { timeout: 60_000 });
    await page.fill("#password", senha);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    for (let i = 0; i < 20; i++) {
      if (await temSessao()) return page;
      await page.waitForTimeout(1000);
    }
  }
  throw new Error(`login de ${login} não abriu sessão`);
}

async function abrirConexos(page: Page) {
  await page.goto(`${BASE}/conexos`, { waitUntil: "load", timeout: 180_000 });
  await page.getByRole("button", { name: /Gerenciar colunas/ }).waitFor({ timeout: 180_000 });
  await page.locator("table thead th").first().waitFor({ timeout: 180_000 });
  await page.waitForTimeout(3500);
}

/** Cabeçalhos da GRADE (não do diálogo). */
async function cabecalhosDaGrade(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const tabelas = [...document.querySelectorAll("table")].filter(
      (t) => !t.closest('[role="dialog"]'),
    );
    return tabelas.flatMap((t) =>
      [...t.querySelectorAll("thead th")].map((th) => (th.textContent ?? "").trim()),
    );
  });
}

/** Fecha o que estiver aberto (diálogos, menus). */
async function fecharDialogos(page: Page) {
  for (
    let i = 0;
    i < 4 && (await page.locator('[role="dialog"], [role="menu"]').count()) > 0;
    i++
  ) {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
  }
}

/** Cada página ganha os seus atalhos. */
function atalhos(page: Page) {
  // O gerenciador são DUAS LISTAS: "Disponíveis" (fora da grade) à esquerda e
  // "Na grade" à direita, nesta ordem. Não há mais tabela, nem interruptor por
  // linha: mostrar uma coluna é o "+" da esquerda, esconder é o "−" da direita.
  // Os dois painéis têm `data-painel` e cada linha tem `data-col-key`, para o
  // teste não depender de posição nem de classe de estilo.
  const aba = page.getByRole("dialog").filter({ hasText: "Manutenção de colunas" });
  const disponiveis = aba.locator('[data-painel="disponiveis"]');
  const grade = aba.locator('[data-painel="grade"]');
  const dialogoNovaVisao = page.getByRole("dialog").filter({ hasText: "Salvar como nova visão" });
  const botaoVisoes = page.getByRole("button", { name: /^Visões/ });
  const menu = page.locator('[role="menu"]');

  const abrirGerenciador = async () => {
    if (!(await aba.isVisible()))
      await page.getByRole("button", { name: /Gerenciar colunas/ }).click();
    await grade.waitFor({ timeout: 60_000 });
  };

  // `span.truncate`, e não `.truncate`: o primeiro `.truncate` da linha é o DIV
  // que embrulha rótulo e etiqueta, e o texto dele sairia "E2E Coluna 1usuário".
  // O rótulo limpo está no `span` de dentro.
  const rotulosDe = (raiz: ReturnType<Page["locator"]>) =>
    raiz
      .locator("[data-col-key]")
      .evaluateAll((els) =>
        els.map((el) => (el.querySelector("span.truncate")?.textContent ?? "").trim()),
      );

  /** Rótulos que estão NA GRADE, na ordem em que aparecem. */
  const naGrade = () => rotulosDe(grade);

  /** Rótulos DISPONÍVEIS (fora da grade), na ordem em que aparecem. */
  const foraDaGrade = () => rotulosDe(disponiveis);

  /** Traz uma coluna para a grade pelo "+" da esquerda. */
  const trazer = async (rotulo: string) => {
    await disponiveis
      .locator("[data-col-key]")
      .filter({ hasText: rotulo })
      .first()
      .getByRole("button", { name: /^Trazer/ })
      .click();
  };

  /** Tira uma coluna da grade pelo "−" da direita. */
  const tirar = async (rotulo: string) => {
    await grade
      .locator("[data-col-key]")
      .filter({ hasText: rotulo })
      .first()
      .getByRole("button", { name: /^Tirar/ })
      .click();
  };

  /** Espera o diálogo de visão nova; devolve se apareceu. */
  const pediuVisaoNova = async (ms = 8_000) => {
    await dialogoNovaVisao.waitFor({ timeout: ms }).catch(() => {});
    return dialogoNovaVisao.isVisible();
  };

  const cancelarVisaoNova = async () => {
    await dialogoNovaVisao.getByRole("button", { name: "Cancelar" }).click();
    await page.waitForTimeout(500);
  };

  const salvarVisaoNova = async (nome: string) => {
    await dialogoNovaVisao.locator("input").fill(nome);
    await dialogoNovaVisao.getByRole("button", { name: "Salvar" }).click();
    await page.waitForTimeout(1500);
  };

  /** Nomes das visões no menu (abre e fecha o menu). */
  const visoesNoMenu = async () => {
    await fecharDialogos(page);
    await botaoVisoes.click();
    await menu.waitFor();
    const nomes = await menu
      .locator("button span.truncate")
      .evaluateAll((els) => els.map((e) => (e.textContent ?? "").trim()));
    await fecharDialogos(page);
    return nomes;
  };

  /** A linha de uma visão no menu tem lixeira? (menu fica aberto) */
  const temLixeira = async (nome: string) => {
    await fecharDialogos(page);
    await botaoVisoes.click();
    const linha = menu
      .locator("div")
      .filter({ has: page.getByText(nome, { exact: true }) })
      .last();
    const tem = (await linha.getByTitle(/Apagar/).count()) > 0;
    return tem;
  };

  const aplicarVisao = async (nome: string) => {
    await fecharDialogos(page);
    await botaoVisoes.click();
    await menu.locator("button").filter({ hasText: nome }).first().click();
    await page.waitForTimeout(1200);
  };

  return {
    aba,
    disponiveis,
    grade,
    dialogoNovaVisao,
    botaoVisoes,
    menu,
    abrirGerenciador,
    naGrade,
    foraDaGrade,
    trazer,
    tirar,
    pediuVisaoNova,
    cancelarVisaoNova,
    salvarVisaoNova,
    visoesNoMenu,
    temLixeira,
    aplicarVisao,
  };
}

async function main() {
  await montar();
  const rotuloOriginal = (
    await queryOne<{ rotulo: string }>(
      `select rotulo from conexos_colunas_rotulo where coluna_id = @p0`,
      [COLUNA_RENOMEADA],
    )
  )?.rotulo;
  const rotulosTeste = COLUNAS_TESTE.map(rotuloDe);
  const deTeste = (g: string[]) => rotulosTeste.filter((r) => g.includes(r)).length;
  const VISAO_A = `e2e visão da Ana ${Date.now() % 100000}`;

  const browser = await chromium.launch({ channel: "msedge" });
  const nova = async (i: number) => {
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
    const p = await entrar(ctx, USUARIOS[i].login, USUARIOS[i].senha);
    await abrirConexos(p);
    return p;
  };
  try {
    const a = await nova(0);
    const A = atalhos(a);
    // B abre ANTES de a Ana criar a visão: ela tem de chegar ao menu dele ao vivo.
    const b = await nova(1);
    const B = atalhos(b);
    await b.evaluate(() => ((window as unknown as { __semRecarga: boolean }).__semRecarga = true));

    // ── 1. Sem visão própria, TODA alteração de coluna pede visão nova ────────
    console.log("\nSem visão própria, qualquer alteração de coluna pede uma visão nova");
    const gradeInicial = await cabecalhosDaGrade(a);

    await A.abrirGerenciador();
    await A.trazer(rotulosTeste[0]);
    diga(await A.pediuVisaoNova(), "trazer uma coluna do usuário para a grade pede visão nova");
    await A.cancelarVisaoNova();
    diga(await A.aba.isVisible(), "cancelar devolve ao gerenciador, que continua aberto");

    // Uma NATIVA, pelo mesmo caminho: a primeira disponível que não é de teste.
    await A.abrirGerenciador();
    const nativaFora = (await A.foraDaGrade()).find((r) => !rotulosTeste.includes(r)) ?? "";
    await A.trazer(nativaFora);
    diga(await A.pediuVisaoNova(), `trazer a coluna nativa "${nativaFora}" pede visão nova`);
    await A.cancelarVisaoNova();
    await fecharDialogos(a);

    // FIXAR também pede visão nova — mas isso só dá para exercitar com alguma
    // coluna JÁ na grade, e aqui ela ainda só tem o ID. A conferência mudou-se
    // para a seção 4, onde o Bruno usa a visão da Ana e o alfinete existe.

    const alca = a.locator('[aria-label^="Ajustar largura da coluna"]').first();
    const caixa = await alca.boundingBox();
    if (caixa) {
      await a.mouse.move(caixa.x + caixa.width / 2, caixa.y + caixa.height / 2);
      await a.mouse.down();
      await a.mouse.move(caixa.x + 80, caixa.y + caixa.height / 2, { steps: 5 });
      await a.mouse.up();
    }
    diga(await A.pediuVisaoNova(), "mudar a largura de uma coluna pede visão nova");
    await A.cancelarVisaoNova();
    diga(
      JSON.stringify(await cabecalhosDaGrade(a)) === JSON.stringify(gradeInicial),
      "depois dos cancelamentos a grade segue igual",
    );

    // Aceitando: a PRIMEIRA coluna trazida é o que vira a visão da Ana — com a
    // visão do sistema travada, o "+" abre o diálogo em vez de aplicar.
    await A.abrirGerenciador();
    await A.trazer(rotulosTeste[0]);
    await A.pediuVisaoNova();
    await A.salvarVisaoNova(VISAO_A);
    // Espera a gravação e a animação de saída: contar no mesmo instante pega o
    // diálogo ainda aberto (no servidor de desenvolvimento, frio, passa de 5 s).
    const fechou = await a
      .locator('[role="dialog"]')
      .first()
      .waitFor({ state: "detached", timeout: 15_000 })
      .then(() => true)
      .catch(() => false);
    diga(fechou, "salvar a visão nova fecha o gerenciador");
    // Agora a visão é dela: as outras duas entram na hora, sem diálogo.
    await A.abrirGerenciador();
    await A.trazer(rotulosTeste[1]);
    await a.waitForTimeout(500);
    await A.trazer(rotulosTeste[2]);
    await a.waitForTimeout(900);
    await fecharDialogos(a);
    diga(
      (await A.botaoVisoes.innerText()).includes(VISAO_A) &&
        deTeste(await cabecalhosDaGrade(a)) === 3,
      "a visão nova passa a valer, com as 3 colunas do usuário",
      `${await A.botaoVisoes.innerText()} — ${deTeste(await cabecalhosDaGrade(a))}`,
    );
    const noBanco = await queryOne<{ criado_por: string }>(
      `select criado_por from visoes_sistema where nome = @p0`,
      [VISAO_A],
    );
    diga(
      noBanco?.criado_por === USUARIOS[0].login,
      "gravada na tabela compartilhada, com a autora",
    );

    // ── 2. A visão aparece AO VIVO para o outro usuário ─────────────────────
    console.log("\nA visão criada é de todos");
    let noMenuB: string[] = [];
    for (let i = 0; i < 10 && !noMenuB.includes(VISAO_A); i++) {
      await b.waitForTimeout(1000);
      noMenuB = await B.visoesNoMenu();
    }
    const semRecargaB = await b.evaluate(
      () => (window as unknown as { __semRecarga?: boolean }).__semRecarga === true,
    );
    diga(
      noMenuB.includes(VISAO_A) && semRecargaB,
      "aparece no menu de outro usuário, sem ele recarregar",
      JSON.stringify(noMenuB),
    );

    // ── 3. Na visão que CRIOU, a alteração vale na hora ─────────────────────
    console.log("\nNa visão que criou, a alteração vale na hora");
    await A.abrirGerenciador();
    for (const r of rotulosTeste) {
      await A.tirar(r);
      await a.waitForTimeout(350);
    }
    const alvo = rotulosTeste[0];
    await A.trazer(alvo);
    await a.waitForTimeout(900);
    let naG = (await A.naGrade()).filter((r) => rotulosTeste.includes(r));
    diga(
      !(await A.dialogoNovaVisao.isVisible()) && naG.join() === alvo,
      `sem pedir visão nova, o "+" traz SÓ "${alvo}"`,
      JSON.stringify(naG),
    );
    // Uma segunda, pela EDIÇÃO — o caminho que mostrava todas. O lápis da lista
    // de disponíveis só aparece com o ponteiro em cima, daí o `hover`.
    const linhaEdicao = A.disponiveis
      .locator("[data-col-key]")
      .filter({ hasText: rotulosTeste[1] })
      .first();
    await linhaEdicao.hover();
    await linhaEdicao
      .locator("button")
      .filter({ has: a.locator("svg.lucide-pencil") })
      .click();
    const editor = a.getByRole("dialog").filter({ hasText: "Editar coluna" });
    await editor.getByRole("switch").click();
    await editor.getByRole("button", { name: "Salvar" }).click();
    await editor.waitFor({ state: "detached", timeout: 30_000 });
    await a.waitForTimeout(1500);
    naG = (await A.naGrade()).filter((r) => rotulosTeste.includes(r));
    diga(
      naG.length === 2 && deTeste(await cabecalhosDaGrade(a)) === 2,
      "editar uma coluna e marcá-la visível traz SÓ ela (não todas)",
      JSON.stringify(naG),
    );
    await fecharDialogos(a);
    diga(
      (await A.botaoVisoes.innerText()).includes("(alterada)"),
      'as alterações marcam a visão "(alterada)"',
    );
    await A.botaoVisoes.click();
    await a.getByRole("button", { name: /Salvar alterações em/ }).click();
    await a.waitForTimeout(1500);
    diga(
      !(await A.botaoVisoes.innerText()).includes("(alterada)"),
      '"Salvar alterações" grava e tira o "(alterada)"',
    );

    await abrirConexos(a);
    diga(
      (await A.botaoVisoes.innerText()).includes(VISAO_A) &&
        deTeste(await cabecalhosDaGrade(a)) === 2,
      "recarregar reabre na visão, como foi salva",
      `${await A.botaoVisoes.innerText()} — ${deTeste(await cabecalhosDaGrade(a))}`,
    );

    // ── 3b. O TOTALIZADOR é da visão, não de quem olha ──────────────────────
    //
    // Antes ele morava na preferência de grade de cada usuário: quem aplicasse
    // "Conferência do mês" via a grade certa com o rodapé errado, e "Descartar
    // alterações" não o devolvia. A conferência decisiva é a última: o valor
    // tem de estar na CONFIG DA VISÃO, no banco — é isso que prova que saiu do
    // canto pessoal.
    console.log("\nO totalizador do rodapé entra na visão");
    await fecharDialogos(a);
    const cabecalhoAlvo = a.locator("table thead th").filter({ hasText: rotulosTeste[0] }).first();
    await cabecalhoAlvo.getByRole("button", { name: "Filtrar" }).click();
    const popover = a.locator('[role="dialog"], [data-radix-popper-content-wrapper]').last();
    await popover.getByText("Totalizar no rodapé").waitFor({ timeout: 30_000 });
    // Desde a 1.1.7 o bloco começa RECOLHIDO (aberto, empurrava as condições
    // do filtro para fora da tela): abre antes de escolher.
    await popover.getByText("Totalizar no rodapé").click();
    // Sem âncoras no padrão: cada opção é um <button> com uma caixa de seleção
    // ao lado do texto, então o conteúdo não é exatamente o rótulo.
    const opcao = popover.getByRole("button", { name: /Registros preenchidos/ }).first();
    const nomeAgregado = (await opcao.innerText()).trim();
    await opcao.click();
    await a.waitForTimeout(900);
    await a.keyboard.press("Escape");
    await a.waitForTimeout(600);
    diga(
      (await A.botaoVisoes.innerText()).includes("(alterada)"),
      `mudar o totalizador ("${nomeAgregado}") marca a visão como alterada`,
      await A.botaoVisoes.innerText(),
    );
    await A.botaoVisoes.click();
    await a.getByRole("button", { name: /Salvar alterações em/ }).click();
    await a.waitForTimeout(1600);
    const cfgVisao = await queryOne<{ config: string }>(
      `select config from visoes_sistema where nome = @p0`,
      [VISAO_A],
    );
    const totaisGravados = JSON.parse(cfgVisao?.config ?? "{}").totalizadores ?? {};
    diga(
      Object.keys(totaisGravados).length > 0,
      "e ele foi GRAVADO na config da visão (não na preferência do usuário)",
      JSON.stringify(totaisGravados),
    );

    // ── 4. Quem NÃO criou usa, mas não altera nem apaga ─────────────────────
    console.log("\nQuem não criou usa a visão, mas não a altera");
    await B.aplicarVisao(VISAO_A);
    diga(
      deTeste(await cabecalhosDaGrade(b)) === 2,
      "o outro usuário vê a visão exatamente como a autora salvou",
      String(deTeste(await cabecalhosDaGrade(b))),
    );
    diga(!(await B.temLixeira(VISAO_A)), "no menu dele a visão da Ana NÃO tem lixeira");
    await fecharDialogos(b);
    await B.abrirGerenciador();
    await B.grade
      .locator("[data-col-key]")
      .first()
      .getByRole("button", { name: /^(Fixar|Desafixar)/ })
      .click();
    const bPediu = await B.pediuVisaoNova();
    const textoB = bPediu ? await B.dialogoNovaVisao.innerText() : "";
    diga(
      bPediu && textoB.includes("Só quem criou"),
      "mexer numa coluna da visão da Ana pede visão nova (e diz por quê)",
      textoB.replace(/\s+/g, " ").slice(0, 160),
    );
    await B.cancelarVisaoNova();
    await fecharDialogos(b);

    // ── 4b. Sem `conexos.salvar_visao`: ajusta a tela, mas não publica ──────
    //
    // É o beco sem saída que a migração 017 desfez pela metade: a Elena pode
    // mexer nas colunas — isso é dela —, mas não pode publicar uma visão para a
    // equipe. O que mudou é que a tela agora DIZ isso, em vez de só esconder o
    // botão e deixá-la procurando.
    console.log("\nQuem não pode salvar visão é avisado, e não fica procurando botão");
    const e = await nova(4);
    const E = atalhos(e);
    await E.aplicarVisao(VISAO_A);
    await E.abrirGerenciador();
    await E.grade
      .locator("[data-col-key]")
      .first()
      .getByRole("button", { name: /^(Fixar|Desafixar)/ })
      .click();
    await e.waitForTimeout(1200);
    diga(
      !(await E.dialogoNovaVisao.isVisible()),
      "não abre o diálogo de salvar visão (ela não poderia salvar)",
    );
    await fecharDialogos(e);
    await E.botaoVisoes.click();
    await E.menu.waitFor();
    const textoMenuE = await E.menu.innerText();
    diga(
      !/Salvar como nova visão/.test(textoMenuE),
      'o menu dela NÃO oferece "Salvar como nova visão"',
      textoMenuE.replace(/\s+/g, " ").slice(0, 160),
    );
    diga(
      /valem só nesta tela/.test(textoMenuE),
      "e AVISA que o ajuste é temporário, em vez de calar",
      textoMenuE.replace(/\s+/g, " ").slice(0, 200),
    );
    diga(
      /Descartar alterações/.test(textoMenuE),
      "mas ela pode descartar o que mexeu",
      textoMenuE.replace(/\s+/g, " ").slice(0, 160),
    );
    await fecharDialogos(e);

    // ── 5. O administrador altera a de qualquer um ──────────────────────────
    console.log("\nO administrador altera a visão de qualquer um");
    const d = await nova(3);
    const D = atalhos(d);
    await D.aplicarVisao(VISAO_A);
    diga(await D.temLixeira(VISAO_A), "no menu do administrador a visão da Ana tem lixeira");
    await fecharDialogos(d);
    await D.abrirGerenciador();
    await D.grade
      .locator("[data-col-key]")
      .first()
      .getByRole("button", { name: /^(Fixar|Desafixar)/ })
      .click();
    const dPediu = await D.pediuVisaoNova(3_000);
    await fecharDialogos(d);
    diga(
      !dPediu && (await D.botaoVisoes.innerText()).includes("(alterada)"),
      'para ele, mexer não pede visão nova: marca "(alterada)"',
      `pediu=${dPediu} botão=${await D.botaoVisoes.innerText()}`,
    );

    // ── 6. Renomear não é layout: não pede visão, chega ao vivo ─────────────
    console.log("\nRenomear vale para todos, AO VIVO, e não pede visão nova");
    await a.evaluate(() => ((window as unknown as { __semRecarga: boolean }).__semRecarga = true));
    const novoRotulo = `Obra e2e ${Date.now() % 100000}`;
    await B.abrirGerenciador();
    // Pela chave, em qualquer das duas listas: se a coluna está na grade ou
    // fora depende da visão em uso, e renomear vale igual nos dois lados.
    const linhaRenomear = B.aba.locator(`[data-col-key="${COLUNA_RENOMEADA}"]`).first();
    await linhaRenomear.hover();
    await linhaRenomear
      .locator("button")
      .filter({ has: b.locator("svg.lucide-pencil") })
      .click();
    const editorNativo = b.getByRole("dialog").filter({ hasText: "Editar coluna nativa" });
    await editorNativo.locator("input").first().fill(novoRotulo);
    await editorNativo.getByRole("button", { name: "Salvar" }).click();
    await editorNativo.waitFor({ state: "detached", timeout: 30_000 });
    diga(!(await B.pediuVisaoNova(3_000)), "renomear NÃO pede visão nova");
    await fecharDialogos(b);
    // A Ana só vê a coluna se ela estiver na visão; confere pelo gerenciador.
    let viu = false;
    for (let i = 0; i < 15 && !viu; i++) {
      await a.waitForTimeout(1000);
      viu = await a.evaluate((r) => document.body.innerText.includes(r), novoRotulo);
      if (!viu) {
        await A.abrirGerenciador();
        viu = (await A.aba.innerText()).includes(novoRotulo);
        await fecharDialogos(a);
      }
    }
    diga(viu, `a outra usuária vê "${novoRotulo}" sem recarregar`);

    // ── 7. Apagar tira a visão de todos, ao vivo ────────────────────────────
    console.log("\nApagar tira a visão de todos");
    diga(await A.temLixeira(VISAO_A), "a autora tem lixeira na própria visão");
    await A.menu
      .locator("div")
      .filter({ has: a.getByText(VISAO_A, { exact: true }) })
      .last()
      .getByTitle(/Apagar/)
      .click();
    await a.waitForTimeout(1500);
    diga(
      !(await queryOne(`select id from visoes_sistema where nome = @p0`, [VISAO_A])),
      "a visão saiu da tabela",
    );
    let sumiu = false;
    for (let i = 0; i < 10 && !sumiu; i++) {
      await b.waitForTimeout(1000);
      sumiu = !(await B.visoesNoMenu()).includes(VISAO_A);
    }
    diga(sumiu, "e do menu do outro usuário, sem ele recarregar");

    // ── 8. Configuração antiga vira visão compartilhada ─────────────────────
    console.log("\nAs visões pessoais antigas viram compartilhadas");
    const c = await nova(2);
    const C = atalhos(c);
    // A conversão roda na tela, DEPOIS de as preferências e as visões
    // chegarem — consultar logo ao abrir pega o banco antes dela.
    let nomesCarla: string[] = [];
    for (let i = 0; i < 30 && nomesCarla.length < 2; i++) {
      nomesCarla = (
        await query<{ nome: string }>(
          `select nome from visoes_sistema where criado_por = @p0 order by nome`,
          [USUARIOS[2].login],
        )
      ).map((v) => v.nome);
      if (nomesCarla.length < 2) await c.waitForTimeout(1000);
    }
    diga(
      nomesCarla.some((n) => n.startsWith("Minha visão")) &&
        nomesCarla.includes("Visão antiga da Carla"),
      'a "Minha visão" e a visão pessoal antiga foram publicadas',
      JSON.stringify(nomesCarla),
    );
    await C.botaoVisoes
      .filter({ hasText: "Minha visão" })
      .waitFor({ timeout: 20_000 })
      .catch(() => {});
    diga(
      (await C.botaoVisoes.innerText()).includes("Minha visão") &&
        !(await cabecalhosDaGrade(c)).includes("Tipo de obra"),
      'ela abre na "Minha visão", com a coluna que escondia ainda escondida',
      await C.botaoVisoes.innerText(),
    );
    await abrirConexos(c);
    const qtd = (
      await query<{ n: number }>(`select count(*) n from visoes_sistema where criado_por = @p0`, [
        USUARIOS[2].login,
      ])
    )[0].n;
    diga(qtd === 2, "recarregar não publica de novo", `há ${qtd}`);
    const noMenuA = await A.visoesNoMenu();
    diga(
      noMenuA.includes("Visão antiga da Carla"),
      "e a visão antiga dela aparece para os outros",
      JSON.stringify(noMenuA),
    );
  } finally {
    await browser.close();
    if (rotuloOriginal)
      await execute(`update conexos_colunas_rotulo set rotulo = @p1 where coluna_id = @p0`, [
        COLUNA_RENOMEADA,
        rotuloOriginal,
      ]);
    else
      await execute(`delete from conexos_colunas_rotulo where coluna_id = @p0`, [COLUNA_RENOMEADA]);
    await desmontar();
    await (await getPool()).close();
  }

  console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} falha(s).`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch(async (e) => {
  console.error(e);
  process.exit(1);
});
