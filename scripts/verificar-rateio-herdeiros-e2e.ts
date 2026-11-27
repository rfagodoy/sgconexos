/**
 * Cobra as regras da 1.4.13: rateio entre herdeiros, lista do Participante,
 * Código SAP repetido e exportação das listas. Telas e banco de verdade.
 *
 *   npx tsx --env-file=.env scripts/verificar-rateio-herdeiros-e2e.ts http://localhost:5173
 *
 * O que se guarda:
 *   • o rateio mantém o Participante e põe o herdeiro nas colunas do Contratado,
 *     SEM mexer no contrato nem nos outros conexos dele;
 *   • trocar o Contratado na linha do rateio vale só para a linha;
 *   • a migração 044 converte rateio antigo e aponta o que ficou sem origem;
 *   • a tela de incluir herdeiro: só PF, SAP/E-mail opcionais, SAP repetido recusado;
 *   • a célula Participante só oferece pessoa física;
 *   • o aviso de excluir o conexo de origem aparece;
 *   • a exportação respeita a busca da tela e leva todas as páginas.
 *
 * Cria e remove os próprios usuário, pessoas e conexos. Mexe só no banco do .env:
 * não rode apontando para um ambiente de cliente.
 */
import { readFileSync } from "node:fs";
import ExcelJS from "exceljs";
import { chromium, type Page } from "playwright";
import { execute, getPool, query, queryOne } from "../src/db/client";
import { decodificarLinha, type PaginaConexos } from "../src/lib/conexos/pagina";

const BASE = process.argv[2] ?? "http://localhost:3100";
const USUARIO = { login: "e2e-rateio", nome: "Rateio E2E", senha: "Rat!2026#e2e" };
const ORIGEM = "999000130";
const ANTIGO = "999000131";
const ANTIGO_SEM_ORIGEM = "999000132";
const PREFIXO_PESSOA = "p-e2e-rateio-";
const CPF_A = "52998224725";
const CPF_B = "11144477735";
const CPF_C = "39053344705";
const SAP_EXISTENTE = "9991301";

let falhas = 0;
const diga = (ok: boolean, txt: string, det: unknown = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + JSON.stringify(det)}`);
  if (!ok) falhas++;
};

const pessoaId = (sufixo: string) => `${PREFIXO_PESSOA}${sufixo}`;

// O PRÓXIMO número que a sequence entregaria, para devolvê-la no fim (1.4.31).
// O teste grava conexos com ids 9990001xx direto no banco, e a numeração
// alinha a sequence pelo maior id que existe (sequencia-ids.ts): sem devolver,
// a base de desenvolvimento ficava numerando a partir de 999000131.
const [seq] = await query<{ v: number | string | null }>(
  `select case when last_used_value is null then convert(bigint, current_value)
          else convert(bigint, current_value) + convert(bigint, increment) end as v
     from sys.sequences where name = 'conexos_id_seq'`,
);
const proximoNumero = Number(seq?.v ?? NaN);

async function limpar() {
  await execute(
    `delete from conexos where id in (@p0, @p1, @p2)
        or complemento_de_id in (@p0, @p1, @p2)
        or favorecido_pessoa_id like @p3`,
    [ORIGEM, ANTIGO, ANTIGO_SEM_ORIGEM, `${PREFIXO_PESSOA}%`],
  );
  await execute(`delete from pessoas where id like @p0 or nome like 'E2E Rateio%'`, [
    `${PREFIXO_PESSOA}%`,
  ]);
  await execute(`delete from managed_users where login = @p0`, [USUARIO.login]);
  await execute(`delete from user_preferences where user_id = @p0`, [USUARIO.login]);
}

async function inserirPessoa(sufixo: string, tipo: string, doc: string, sap: string) {
  const agora = new Date();
  await execute(
    `insert into pessoas (id, tipo_cadastro, nome, cpf, cnpj, codigo_sap, email, telefones_celular, telefones_fixo, status, criado_em, atualizado_em)
     values (@p0, @p1, @p2, @p3, @p4, @p5, @p6, '[]', '[]', 'ATIVO', @p7, @p7)`,
    [
      pessoaId(sufixo),
      tipo,
      `E2E Rateio ${sufixo}`,
      tipo === "PF_BRASILEIRA" ? doc : null,
      tipo === "PJ_BRASILEIRA" ? doc : null,
      sap,
      `${sufixo}@e2e.local`,
      agora,
    ],
  );
}

/** Um conexo copiado de um real, para herdar produto, contrato e licenciamento. */
async function semear() {
  await limpar();
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  const [perfil] = await query<{ id: string }>(
    `select top (1) id from access_profiles order by len(permissions) desc`,
  );
  await execute(
    `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, 0, @p6, @p6)`,
    [
      nanoid(),
      USUARIO.nome,
      `${USUARIO.login}@local`,
      USUARIO.login,
      await bcrypt.hash(USUARIO.senha, 12),
      perfil.id,
      new Date(),
    ],
  );

  // Sem visão padrão na base, um usuário novo só vê a coluna ID.
  await execute(
    `insert into user_preferences (id, user_id, [key], value, updated_at) values (@p0, @p1, @p2, @p3, sysdatetimeoffset())`,
    [
      `${USUARIO.login}:conexos:cols:v1`,
      USUARIO.login,
      "conexos:cols:v1",
      JSON.stringify({ id: true, participante: true, contratada: true, observacoes: true }),
    ],
  );

  await inserirPessoa("falecido", "PF_BRASILEIRA", CPF_A, "9991300");
  await inserirPessoa("h1", "PF_BRASILEIRA", CPF_B, SAP_EXISTENTE);
  await inserirPessoa("h2", "PF_BRASILEIRA", CPF_C, "9991302");
  await inserirPessoa("pj", "PJ_BRASILEIRA", "11222333000181", "9991303");

  const modelo = await queryOne<{ id: string; contratoId: string }>(
    `select top (1) c.id, lic.contrato_id as contratoId
       from conexos c
       join licenciamentos lic on lic.id = c.licenciamento_id
      where exists (select 1 from contrato_partes cp
                     where cp.contrato_id = lic.contrato_id and cp.papel = 'CONTRATADA')
      order by c.id`,
  );
  if (!modelo) throw new Error("não há conexo com contrato de venda e contratada na base");
  const inserir = (id: string, pessoa: string, complemento: string | null, motivo: string | null) =>
    execute(
      `insert into conexos (id, produto_id, contrato_id, licenciamento_id, reexibicao_id, origem, papel,
                            pessoa_id, complemento_de_id, motivo_complemento, total_media_aplicacao_periodo, criado_em, atualizado_em)
       select @p0, produto_id, contrato_id, licenciamento_id, reexibicao_id, origem, papel,
              @p1, @p2, @p3, 1000, sysdatetimeoffset(), sysdatetimeoffset()
         from conexos where id = @p4`,
      [id, pessoa, complemento, motivo, modelo.id],
    );
  await inserir(ORIGEM, pessoaId("falecido"), null, null);
  return { contratoId: modelo.contratoId, inserir };
}

const partesDoContrato = (contratoId: string) =>
  query<{ id: string; pessoa_id: string; papel: string }>(
    `select id, pessoa_id, papel from contrato_partes where contrato_id = @p0 order by id`,
    [contratoId],
  );

async function entrar(page: Page) {
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    await page.goto(`${BASE}/login`, { waitUntil: "load", timeout: 120_000 });
    await page.locator("#username").waitFor({ state: "visible", timeout: 90_000 });
    await page.waitForTimeout(3000); // hidratação; ver verificar-presenca-e2e.ts
    await page.fill("#username", USUARIO.login);
    await page.fill("#password", USUARIO.senha);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    for (let i = 0; i < 20; i++) {
      if ((await page.context().cookies()).some((cookie) => cookie.name === "sg_sessao")) return;
      await page.waitForTimeout(1000);
    }
  }
  throw new Error("login não concluído");
}

/** Chama um server function pela aba. */
function chamador(page: Page) {
  return <T>(mod: string, fn: string, data: unknown) =>
    page.evaluate(
      async ([modulo, funcao, dados]) => {
        const mm = (await import(/* @vite-ignore */ modulo as string)) as Record<
          string,
          (arg: { data: unknown }) => Promise<unknown>
        >;
        try {
          const resultado = await mm[funcao as string]({ data: dados });
          return { ok: true, valor: JSON.parse(JSON.stringify(resultado ?? null)) };
        } catch (erro) {
          return { ok: false, mensagem: String((erro as Error)?.message ?? erro) };
        }
      },
      [mod, fn, data] as const,
    ) as Promise<{ ok: boolean; valor?: T; mensagem?: string }>;
}

const ACT_CONEXOS = "/src/lib/conexos/actions.ts";
const ACT_EDICAO = "/src/lib/conexos/edicao-cadastros-actions.ts";
const ACT_TROCA = "/src/lib/conexos/troca-participante-actions.ts";
const ACT_PESSOAS = "/src/lib/pessoas/actions.ts";

/** Os valores das colunas da grade para um conexo, pelo mesmo SQL da tela. */
async function colunasDaGrade(chamar: ReturnType<typeof chamador>, id: string) {
  const cols = [
    "id",
    "participante",
    "participanteCpf",
    "participanteEmail",
    "participanteFalecido",
    "contratada",
    "contratadaCpf",
    "contratadaCodigoSap",
  ];
  const resposta = await chamar<PaginaConexos>(ACT_CONEXOS, "listConexosPage", {
    page: 0,
    pageSize: 5,
    withMeta: false,
    cols,
    search: "",
    sort: null,
    filters: { id: { kind: "text", op: "equals", value: id } },
    customColTypes: {},
    totalizadores: {},
  });
  if (!resposta.ok) throw new Error(`listConexosPage: ${resposta.mensagem}`);
  const pagina = resposta.valor!;
  return decodificarLinha(pagina.rows[0], pagina.cols) as unknown as Record<string, string>;
}

async function aplicarMigracao044() {
  const texto = readFileSync("src/db/migrations/044-favorecido-do-rateio.sql", "utf8");
  const pool = await getPool();
  const avisos: string[] = [];
  for (const lote of texto
    .split(/^\s*GO\s*$/gim)
    .map((trecho) => trecho.trim())
    .filter(Boolean)) {
    const req = pool.request();
    req.on("info", (i: { message: string }) => avisos.push(i.message));
    await req.batch(lote);
  }
  return avisos;
}

async function lerPlanilha(page: Page, clicar: () => Promise<void>) {
  const [download] = await Promise.all([page.waitForEvent("download"), clicar()]);
  const caminho = await download.path();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(caminho);
  return { ws: wb.worksheets[0], nome: download.suggestedFilename() };
}

const contagemDaTela = async (page: Page) => {
  const texto = await page
    .getByText(/\d[\d.]*\s+registros?/)
    .first()
    .innerText();
  return Number(texto.replace(/\D/g, ""));
};

// O Edge que vem no Windows: dispensa baixar o navegador do Playwright.
const browser = await chromium.launch({ channel: "msedge" });
try {
  const { contratoId, inserir } = await semear();
  const ctx = await browser.newContext({
    acceptDownloads: true,
    viewport: { width: 1600, height: 900 },
  });
  const page = await ctx.newPage();
  await entrar(page);
  await page.goto(`${BASE}/conexos`, { waitUntil: "load", timeout: 120_000 });
  await page.waitForTimeout(3000);
  const chamar = chamador(page);

  console.log("\nitem 4: colunas do rateio");
  const partesAntes = await partesDoContrato(contratoId);
  const gerar = await chamar<{ ids: string[] }>(ACT_CONEXOS, "gerarRateioHerdeirosServidor", {
    conexoId: ORIGEM,
    herdeiros: [
      { pessoaId: pessoaId("h1"), percentual: 60 },
      { pessoaId: pessoaId("h2"), percentual: 40 },
    ],
  });
  diga(gerar.ok, "rateio gerado", gerar);
  const [idH1, idH2] = gerar.valor!.ids;
  const linhaH1 = await colunasDaGrade(chamar, idH1);
  const linhaOrigem = await colunasDaGrade(chamar, ORIGEM);
  diga(linhaH1.participante === "E2E Rateio falecido", "Participante mantido", linhaH1);
  diga(linhaH1.participanteCpf === CPF_A, "CPF do participante mantido", linhaH1);
  diga(
    linhaH1.participanteEmail === "falecido@e2e.local",
    "E-mail do participante mantido",
    linhaH1,
  );
  diga(!linhaH1.participanteFalecido, "Participante falecido em branco", linhaH1);
  diga(linhaH1.contratada === "E2E Rateio h1", "Contratado = herdeiro", linhaH1);
  diga(linhaH1.contratadaCpf === CPF_B, "CPF do Contratado = herdeiro", linhaH1);
  diga(linhaH1.contratadaCodigoSap === SAP_EXISTENTE, "Fornecedor SAP = herdeiro", linhaH1);
  diga(
    linhaOrigem.contratada !== "E2E Rateio h1",
    "linha de origem segue com a contratada do contrato",
    linhaOrigem,
  );
  diga(
    JSON.stringify(await partesDoContrato(contratoId)) === JSON.stringify(partesAntes),
    "partes do contrato intactas",
  );
  const pct = await queryOne<{ v: number }>(
    `select total_media_aplicacao_periodo as v from conexos where id = @p0`,
    [idH2],
  );
  diga(Number(pct?.v) === 400, "valores divididos pelo percentual", pct);

  const recusaPj = await chamar(ACT_CONEXOS, "gerarRateioHerdeirosServidor", {
    conexoId: ORIGEM,
    herdeiros: [{ pessoaId: pessoaId("pj"), percentual: 100 }],
  });
  diga(
    !recusaPj.ok && /pessoa física/.test(recusaPj.mensagem ?? ""),
    "servidor recusa herdeiro PJ",
    recusaPj,
  );

  // Pentest de 27/11 (1.4.31): pessoa INATIVA não vira vínculo novo — nem
  // herdeiro do rateio, nem participante/contratado pela troca.
  await execute(`update pessoas set status = 'INATIVO' where id = @p0`, [pessoaId("h2")]);
  const recusaInativo = await chamar(ACT_CONEXOS, "gerarRateioHerdeirosServidor", {
    conexoId: ORIGEM,
    herdeiros: [{ pessoaId: pessoaId("h2"), percentual: 100 }],
  });
  diga(
    !recusaInativo.ok && /inativa/.test(recusaInativo.mensagem ?? ""),
    "servidor recusa herdeiro inativo",
    recusaInativo,
  );
  const trocaInativo = await chamar(ACT_TROCA, "trocarParticipanteDosConexos", {
    conexoIds: [idH1],
    alvo: "CONTRATADO",
    pessoaId: pessoaId("h2"),
    motivo: "CESSAO",
    incluirPagos: true,
    conexosFuturos: false,
  });
  diga(
    !trocaInativo.ok && /inativa/.test(trocaInativo.mensagem ?? ""),
    "troca recusa pessoa inativa como contratado",
    trocaInativo,
  );
  await execute(`update pessoas set status = 'ATIVO' where id = @p0`, [pessoaId("h2")]);

  console.log("\nitem 4: troca do Contratado na linha do rateio");
  const troca = await chamar<{ trocados: number }>(ACT_TROCA, "trocarParticipanteDosConexos", {
    conexoIds: [idH1],
    alvo: "CONTRATADO",
    pessoaId: pessoaId("h2"),
    motivo: "CESSAO",
    incluirPagos: false,
    conexosFuturos: false,
  });
  diga(troca.ok && troca.valor?.trocados === 1, "vale para 1 conexo", troca);
  diga(
    (await colunasDaGrade(chamar, idH1)).contratada === "E2E Rateio h2",
    "a linha mostra o novo favorecido",
  );
  diga(
    JSON.stringify(await partesDoContrato(contratoId)) === JSON.stringify(partesAntes),
    "partes do contrato continuam intactas",
  );
  await execute(`update conexos set favorecido_pessoa_id = @p1 where id = @p0`, [
    idH1,
    pessoaId("h1"),
  ]);

  console.log("\nmigração 044: conversão dos rateios antigos");
  await execute(`update conexos set calc_busca = @p1 where id = @p0`, [
    ORIGEM,
    "e2e rateio falecido",
  ]);
  const MOTIVO = "Rateio para herdeiro: E2E Rateio h2 (50%)";
  await inserir(ANTIGO, pessoaId("h2"), ORIGEM, MOTIVO);
  await execute(`update conexos set calc_busca = @p1 where id = @p0`, [
    ANTIGO,
    "obra e2e rateio h2 x",
  ]);
  await inserir(ANTIGO_SEM_ORIGEM, pessoaId("h2"), "999999999", MOTIVO);
  const avisos = await aplicarMigracao044();
  const conv = await queryOne<{ p: string; f: string; b: string }>(
    `select pessoa_id p, favorecido_pessoa_id f, calc_busca b from conexos where id = @p0`,
    [ANTIGO],
  );
  diga(
    conv?.p === pessoaId("falecido") && conv?.f === pessoaId("h2"),
    "linha antiga convertida",
    conv,
  );
  diga(conv?.b === "obra e2e rateio falecido x", "busca da linha atualizada", conv);
  const sem = await queryOne<{ p: string; f: string | null }>(
    `select pessoa_id p, favorecido_pessoa_id f from conexos where id = @p0`,
    [ANTIGO_SEM_ORIGEM],
  );
  diga(sem?.p === pessoaId("h2") && !sem?.f, "linha sem origem fica como está", sem);
  diga(
    avisos.some((linhaLog) => linhaLog.includes(ANTIGO_SEM_ORIGEM)),
    "linha sem origem sai no log",
    avisos,
  );
  const repetiu = await aplicarMigracao044();
  diga(
    repetiu.some((linhaLog) => linhaLog.endsWith(": 0")),
    "migração é idempotente",
    repetiu,
  );
  await execute(`delete from conexos where id in (@p0, @p1)`, [ANTIGO, ANTIGO_SEM_ORIGEM]);

  console.log("\nitem 3c: Código SAP repetido, no servidor");
  const agora = new Date().toISOString();
  const novaPessoa = (sufixo: string, sap: string) => ({
    id: pessoaId(sufixo),
    tipoCadastro: "PF_ESTRANGEIRA",
    nome: `E2E Rateio ${sufixo}`,
    numeroIdentificacao: sufixo,
    codigoSap: sap,
    email: "",
    telefonesCelular: [],
    telefonesFixo: [],
    status: "ATIVO",
    criadoEm: agora,
    atualizadoEm: agora,
  });
  const dup = await chamar(ACT_PESSOAS, "upsertPessoa", { ...novaPessoa("dup", SAP_EXISTENTE) });
  diga(
    !dup.ok && !!dup.mensagem?.includes(SAP_EXISTENTE) && !!dup.mensagem?.includes("E2E Rateio h1"),
    "inclusão recusada, com o nome de quem usa o código",
    dup,
  );
  diga(
    !(await queryOne(`select 1 x from pessoas where id = @p0`, [pessoaId("dup")])),
    "nada gravado",
  );
  const v1 = await chamar(ACT_PESSOAS, "upsertPessoa", novaPessoa("v1", ""));
  const v2 = await chamar(ACT_PESSOAS, "upsertPessoa", novaPessoa("v2", ""));
  diga(v1.ok && v2.ok, "SAP vazio não conta como repetido", { v1, v2 });
  const edita = await chamar(ACT_PESSOAS, "upsertPessoa", novaPessoa("v1", SAP_EXISTENTE));
  diga(edita.ok, "edição não é bloqueada", edita);

  console.log("\nbusca de herdeiro");
  const busca = await chamar<{ value: string }[]>(ACT_PESSOAS, "searchPessoas", {
    term: "E2E Rateio",
    limit: 50,
    tipos: ["PF_BRASILEIRA", "PF_ESTRANGEIRA"],
  });
  const achados = busca.valor?.map((opcao) => opcao.value) ?? [];
  diga(
    achados.includes(pessoaId("h1")) && !achados.includes(pessoaId("pj")),
    "só pessoa física",
    busca,
  );

  console.log("\nitens 1, 3, 5 e 6: tela");
  // Espera a grade mostrar o conexo buscado na 1ª linha (1.4.31). Com os 1,5 s fixos
  // de antes, numa base grande a busca às vezes ainda não tinha voltado, e o
  // teste selecionava a primeira linha da grade inteira — um conexo "Pago",
  // que bloqueia o rateio — e falhava procurando um botão que não aparece.
  const filtrarId = async (id: string) => {
    await page.getByPlaceholder(/Busca global/).fill(id);
    await page
      .waitForFunction(
        (procurado) => {
          const linhas = [...document.querySelectorAll("tr")].filter((tr) =>
            tr.querySelector("td"),
          );
          return (linhas[0]?.textContent ?? "").includes(procurado);
        },
        id,
        { timeout: 60_000 },
      )
      .catch(async (erro) => {
        const linhas = page.locator("tr:has(td)");
        console.log(
          `  (a busca por ${id} mostra ${await linhas.count()} linha(s); a 1ª: ${(
            await linhas
              .first()
              .innerText()
              .catch(() => "")
          )
            .replace(/\s+/g, " ")
            .slice(0, 80)})`,
        );
        throw erro;
      });
  };
  await execute(`update conexos set calc_busca = @p1 where id = @p0`, [ORIGEM, ORIGEM]);
  await filtrarId(ORIGEM);
  await page.locator('tr:has(td) [aria-label="Selecionar linha"]').first().click();
  await page.getByRole("button", { name: "Rateio herdeiros" }).click();
  await page.getByRole("heading", { name: "Rateio para herdeiros" }).waitFor({ timeout: 20_000 });

  await page.getByTitle("Cadastrar herdeiro").first().click();
  await page.getByRole("heading", { name: "Incluir nova pessoa" }).waitFor();
  const cards = await page.getByRole("radio").count();
  diga(cards === 2, "item 3a: só dois cards de tipo", cards);
  diga(
    (await page.getByText("Pessoa Jurídica", { exact: false }).count()) === 0,
    "item 3a: nenhum card de pessoa jurídica",
  );
  const form = page.locator("form").filter({ hasText: "Tipo de cadastro" });
  const falecido = form.getByPlaceholder("Ex.: Falecido em 12/03/2020");
  diga(
    (await falecido.inputValue()) === "",
    "item 5: Participante falecido vazio",
    await falecido.inputValue(),
  );

  await form.getByPlaceholder("Ex.: José da Silva").fill("E2E Rateio tela");
  await form.getByPlaceholder("000.000.000-00").fill("86288366757");
  await form.getByPlaceholder("Somente números").fill(SAP_EXISTENTE);
  await form.getByRole("button", { name: "Cadastrar", exact: true }).click();
  await page
    .getByText(/Já existe um cadastro com o Código SAP/)
    .first()
    .waitFor({ timeout: 20_000 });
  diga(true, "item 3c: SAP repetido avisado na tela");
  diga(
    !(await queryOne(`select 1 x from pessoas where nome = 'E2E Rateio tela'`)),
    "item 3c: não gravou",
  );
  await form.getByPlaceholder("Somente números").fill("");
  await form.getByRole("button", { name: "Cadastrar", exact: true }).click();
  await page
    .getByRole("heading", { name: "Incluir nova pessoa" })
    .waitFor({ state: "hidden", timeout: 20_000 });
  const criada = await queryOne<{ sap: string; email: string; fal: string | null }>(
    `select codigo_sap sap, email, participante_falecido fal from pessoas where nome = 'E2E Rateio tela'`,
  );
  diga(criada?.sap === "" && criada?.email === "", "item 3b: gravou sem SAP e sem e-mail", criada);
  diga(!criada?.fal, "item 5: cadastro sem o nome do falecido", criada);

  // A linha 1 já está com a pessoa recém-criada; a 2 usa um herdeiro do cadastro.
  const dialogo = page.getByRole("dialog");
  await dialogo.getByRole("button", { name: "Buscar no cadastro" }).first().click();
  await page.getByPlaceholder("Buscar...").last().fill("E2E Rateio h2");
  await page.waitForTimeout(1200);
  await page
    .locator("[data-radix-popper-content-wrapper]")
    .getByText("E2E Rateio h2", { exact: true })
    .click();
  await dialogo.getByRole("button", { name: "Gerar rateio" }).click();
  const aviso = page.getByRole("alertdialog");
  await aviso.waitFor({ timeout: 30_000 });
  const textoAviso = await aviso.innerText();
  diga(
    textoAviso.includes(ORIGEM) && /excluir/.test(textoAviso),
    "item 6: aviso de excluir a origem",
    textoAviso,
  );
  if (process.env.E2E_FOTO) await page.screenshot({ path: process.env.E2E_FOTO });
  await aviso.getByRole("button", { name: "Entendi" }).click();

  // Célula Participante: só pessoa física.
  await page.keyboard.press("Escape");
  await filtrarId(ORIGEM);
  const opcoes = await chamar<{ nome: string; tipoCadastro: string }[]>(
    ACT_EDICAO,
    "listarPessoasParaEscolha",
    {},
  );
  diga(
    !!opcoes.valor?.some((pessoa) => pessoa.tipoCadastro === "PJ_BRASILEIRA"),
    "a lista-base continua com PJ (para Cliente/Contratada)",
  );
  // A célula não tem marca própria: acha pela posição do cabeçalho, porque a grade
  // só desenha as colunas que estão na área visível.
  const th = page.locator('th[data-col-id="participante"]');
  await th.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  const caixaTh = await th.boundingBox();
  const caixaLinha = await page
    .locator('tr:has([aria-label="Selecionar linha"])')
    .first()
    .boundingBox();
  await page.mouse.dblclick(caixaTh!.x + 30, caixaLinha!.y + caixaLinha!.height / 2);
  await page.waitForTimeout(800);
  // A lista longa mostra só as primeiras sugestões: digita para achar as de teste.
  await page.locator('input[role="combobox"]').last().fill("E2E Rateio");
  await page.waitForTimeout(800);
  const sugestoes = await page.locator("body").innerText();
  diga(sugestoes.includes("E2E Rateio h2"), "item 1: célula oferece PF");
  diga(!sugestoes.includes("E2E Rateio pj"), "item 1: célula NÃO oferece PJ");
  await page.keyboard.press("Escape");

  // ── 1.4.13, itens pedidos depois da primeira rodada ────────────────────────
  // A posição do cabeçalho acha a célula: a grade não marca as células.
  const celulaDe = async (colId: string) => {
    const th = page.locator(`th[data-col-id="${colId}"]`);
    await th.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    const caixaTh = (await th.boundingBox())!;
    const linha = (await page
      .locator('tr:has([aria-label="Selecionar linha"])')
      .first()
      .boundingBox())!;
    return { x: caixaTh.x + 30, y: linha.y + linha.height / 2 };
  };

  console.log("\nObservações são do conexo");
  await page.goto(`${BASE}/conexos`, { waitUntil: "load", timeout: 120_000 });
  await page.waitForTimeout(3000);
  const IRMAO = "999000133";
  await inserir(IRMAO, pessoaId("h2"), null, null);
  await execute(`update conexos set calc_busca = @p1 where id = @p0`, [ORIGEM, ORIGEM]);
  await filtrarId(ORIGEM);
  const obs = await celulaDe("observacoes");
  await page.mouse.dblclick(obs.x, obs.y);
  await page.waitForTimeout(600);
  await page.keyboard.press("Control+A");
  await page.keyboard.type("OBS-E2E-CONEXO");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(2500);
  const lerObs = (id: string) =>
    queryOne<{ o: string | null; l: string | null }>(
      `select c.observacoes o, lic.observacoes l from conexos c
         left join licenciamentos lic on lic.id = c.licenciamento_id where c.id = @p0`,
      [id],
    );
  const obsOrigem = await lerObs(ORIGEM);
  const obsIrmao = await lerObs(IRMAO);
  diga(obsOrigem?.o === "OBS-E2E-CONEXO", "a edição grava no conexo", obsOrigem);
  diga(obsIrmao?.o !== "OBS-E2E-CONEXO", "o conexo do mesmo licenciamento não muda", obsIrmao);
  diga(obsOrigem?.l !== "OBS-E2E-CONEXO", "o licenciamento não muda", obsOrigem);
  await execute(`delete from conexos where id = @p0`, [IRMAO]);

  console.log("\nCtrl+Z limpa o que foi copiado");
  const botaoColar = page.getByRole("button", { name: /^Colar/ });
  await page.locator('tr:has(td) [aria-label="Selecionar linha"]').first().click();
  await page.getByRole("button", { name: "Copiar", exact: true }).click();
  await page.waitForTimeout(500);
  diga(
    (await botaoColar.innerText()).includes("(1)"),
    "depois de copiar, o botão mostra a quantidade",
  );
  await botaoColar.click();
  await page.waitForTimeout(3500);
  await page.locator("[data-desfazer]").click();
  await page.waitForTimeout(3500);
  await page.locator('tr:has(td) [aria-label="Selecionar linha"]').first().click();
  await page.waitForTimeout(400);
  const textoColar = await botaoColar.innerText();
  diga(
    !textoColar.includes("("),
    "depois de desfazer, o botão não mostra mais a quantidade",
    textoColar,
  );
  diga(await botaoColar.isDisabled(), "e fica desabilitado");
  await page.locator('tr:has(td) [aria-label="Selecionar linha"]').first().click();

  console.log("\nContratado e/ou favorecido na tela");
  const partesAntesTela = await partesDoContrato(contratoId);
  const cc = await celulaDe("contratada");
  await page.mouse.dblclick(cc.x, cc.y);
  await page.waitForTimeout(600);
  await page.locator('input[role="combobox"]').last().fill("E2E Rateio p");
  await page.waitForTimeout(700);
  await page.getByText("E2E Rateio pj", { exact: true }).first().click();
  await page.waitForTimeout(600);
  const tituloTroca = page.getByRole("heading", { name: "Trocar contratado e/ou favorecido" });
  await tituloTroca.waitFor({ timeout: 15_000 });
  const dialogoTroca = page.getByRole("dialog").filter({ has: tituloTroca });
  diga(true, "a célula oferece PJ e abre a troca com motivo");
  diga(
    (await dialogoTroca.innerText()).includes("O contrato e o cadastro das pessoas não mudam"),
    "o diálogo diz o alcance",
  );
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Trocar 1 conexo/ })
    .click();
  await tituloTroca.waitFor({ state: "hidden", timeout: 20_000 });
  const favTela = await queryOne<{ f: string }>(
    `select favorecido_pessoa_id f from conexos where id = @p0`,
    [ORIGEM],
  );
  diga(favTela?.f === pessoaId("pj"), "gravou só no conexo", favTela);
  diga(
    JSON.stringify(await partesDoContrato(contratoId)) === JSON.stringify(partesAntesTela),
    "o contrato não mudou",
  );
  await page.waitForTimeout(2000);
  diga(
    (await page.locator("tbody tr", { hasText: "E2E Rateio pj" }).first().innerText()).includes(
      "trocado",
    ),
    'a célula mostra o selo "trocado"',
  );
  console.log("\nCorrigir o nome pela coluna do Contratado");
  const ccNome = await celulaDe("contratada");
  await page.mouse.dblclick(ccNome.x, ccNome.y);
  await page.waitForTimeout(600);
  await page.getByRole("button", { name: "Corrigir o nome", exact: true }).click();
  const tituloCorrecao = page.getByRole("heading", { name: "Corrigir o nome no cadastro" });
  await tituloCorrecao.waitFor({ timeout: 15_000 });
  const dialogoCorrecao = page.getByRole("dialog").filter({ has: tituloCorrecao });
  for (let i = 0; i < 20 && (await dialogoCorrecao.getByText("Contando onde").count()); i++)
    await page.waitForTimeout(500);
  const textoCorrecao = await dialogoCorrecao.innerText();
  diga(textoCorrecao.includes("E2E Rateio pj"), "abre com o nome do contratado", textoCorrecao);
  diga(
    textoCorrecao.includes("O contratado do conexo continua o mesmo"),
    "o texto fala do contratado",
    textoCorrecao,
  );
  diga(
    /Vale para [1-9]\d* conexos? em [1-9]\d* obras?/.test(textoCorrecao),
    "o impacto conta os conexos em que ele é o contratado",
    textoCorrecao,
  );
  // Nome que já é de outro cadastro: o caminho é trocar, não corrigir.
  await dialogoCorrecao.locator("#nome-correto").fill("E2E Rateio h2");
  await dialogoCorrecao.getByRole("button", { name: "Corrigir o nome", exact: true }).click();
  await page
    .getByText(/Trocar contratado.*em vez de corrigir/)
    .first()
    .waitFor({ timeout: 15_000 });
  diga(true, "nome de outro cadastro é recusado, indicando a troca do contratado");
  await dialogoCorrecao.locator("#nome-correto").fill("E2E Rateio pj corrigido");
  await dialogoCorrecao.getByRole("button", { name: "Corrigir o nome", exact: true }).click();
  await tituloCorrecao.waitFor({ state: "hidden", timeout: 20_000 });
  const corrigido = await queryOne<{ nome: string; f: string }>(
    `select p.nome, c.favorecido_pessoa_id f from conexos c
       join pessoas p on p.id = c.favorecido_pessoa_id where c.id = @p0`,
    [ORIGEM],
  );
  diga(
    corrigido?.nome === "E2E Rateio pj corrigido",
    "o cadastro ficou com o nome novo",
    corrigido,
  );
  diga(corrigido?.f === pessoaId("pj"), "o contratado do conexo continua o mesmo", corrigido);
  diga(
    JSON.stringify(await partesDoContrato(contratoId)) === JSON.stringify(partesAntesTela),
    "o contrato continua sem mudar",
  );
  await page.waitForTimeout(2000);
  diga(
    (await page.locator("tbody tr", { hasText: "E2E Rateio pj corrigido" }).count()) > 0,
    "a grade mostra o nome novo",
  );

  const cc2 = await celulaDe("contratada");
  await page.mouse.dblclick(cc2.x, cc2.y);
  await page.waitForTimeout(600);
  await page.getByText("Incluir nova pessoa").first().click();
  await page.getByRole("heading", { name: "Incluir nova pessoa" }).waitFor({ timeout: 10_000 });
  diga((await page.getByRole("radio").count()) === 4, "o cadastro aberto daqui mostra os 4 cards");
  await page.getByRole("button", { name: "Cancelar" }).last().click();
  await execute(
    `delete from conexos_trocas_participante where conexo_id in (select id from conexos where id = @p0 or complemento_de_id = @p0)`,
    [ORIGEM],
  );

  // 1.4.15: a busca da janela de troca do Participante só traz pessoa física, por
  // qualquer caminho que abra a janela. A do Contratado continua com todos.
  console.log("\nBusca da janela de troca");
  await page.goto(`${BASE}/conexos`, { waitUntil: "load", timeout: 120_000 });
  await page.waitForTimeout(3000);
  await filtrarId(ORIGEM);
  const buscarNaJanela = async (titulo: string) => {
    const cabecalho = page.getByRole("heading", { name: titulo, exact: true });
    await cabecalho.waitFor({ timeout: 15_000 });
    await page.locator("#troca-pessoa").click();
    await page.getByPlaceholder("Buscar...").last().fill("E2E Rateio");
    await page.waitForTimeout(1500);
    const lista = await page.locator("[data-radix-popper-content-wrapper]").last().innerText();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    const janela = page.getByRole("dialog").filter({ has: cabecalho });
    await janela.getByRole("button", { name: "Cancelar" }).click();
    await cabecalho.waitFor({ state: "hidden", timeout: 10_000 });
    return lista;
  };

  // O caminho do relato: célula › Corrigir o nome › link Trocar participante.
  const cp = await celulaDe("participante");
  await page.mouse.dblclick(cp.x, cp.y);
  await page.waitForTimeout(600);
  await page.getByRole("button", { name: "Corrigir o nome", exact: true }).click();
  const tituloNome = page.getByRole("heading", { name: "Corrigir o nome no cadastro" });
  await tituloNome.waitFor({ timeout: 15_000 });
  await page
    .getByRole("dialog")
    .filter({ has: tituloNome })
    .getByRole("button", { name: "Trocar participante" })
    .click();
  const peloLink = await buscarNaJanela("Trocar participante");
  diga(peloLink.includes("E2E Rateio h2"), "pelo link de Corrigir o nome: traz PF", peloLink);
  diga(!peloLink.includes("E2E Rateio pj"), "pelo link de Corrigir o nome: não traz PJ", peloLink);

  await page.locator('tr:has(td) [aria-label="Selecionar linha"]').first().click();
  await page.getByRole("button", { name: "Trocar participante…" }).click();
  const peloBotao = await buscarNaJanela("Trocar participante");
  diga(peloBotao.includes("E2E Rateio h2"), "pelo botão da barra: traz PF", peloBotao);
  diga(!peloBotao.includes("E2E Rateio pj"), "pelo botão da barra: não traz PJ", peloBotao);

  await page.getByRole("button", { name: "Trocar contratado…" }).click();
  const doContratado = await buscarNaJanela("Trocar contratado e/ou favorecido");
  diga(doContratado.includes("E2E Rateio pj"), "na troca do Contratado, PJ continua", doContratado);
  await page.locator('tr:has(td) [aria-label="Selecionar linha"]').first().click();

  const recusa = await chamar(ACT_TROCA, "trocarParticipanteDosConexos", {
    conexoIds: [ORIGEM],
    alvo: "PARTICIPANTE",
    pessoaId: pessoaId("pj"),
    motivo: "CESSAO",
    incluirPagos: false,
    conexosFuturos: false,
  });
  diga(
    !recusa.ok && /pessoa física/.test(recusa.mensagem ?? ""),
    "o servidor recusa PJ como participante",
    recusa,
  );

  // 1.4.14: o aviso do conexo pago diz o que a troca faz, nas duas colunas.
  console.log("\nTexto da troca de conexo pago");
  const situacaoPago = await queryOne<{ id: string }>(
    `select top (1) id from situacoes_pagamento where upper(nome) = upper(N'Pago')`,
  );
  if (!situacaoPago) throw new Error('a base não tem a situação "Pago"');
  await execute(`update conexos set situacao_pagamento_id = @p1 where id = @p0`, [
    ORIGEM,
    situacaoPago.id,
  ]);
  await page.goto(`${BASE}/conexos`, { waitUntil: "load", timeout: 120_000 });
  await page.waitForTimeout(3000);
  await filtrarId(ORIGEM);
  await page.locator('tr:has(td) [aria-label="Selecionar linha"]').first().click();
  for (const [botao, titulo] of [
    ["Trocar participante…", "Trocar participante"],
    ["Trocar contratado…", "Trocar contratado e/ou favorecido"],
  ] as const) {
    await page.getByRole("button", { name: botao }).click();
    const cabecalho = page.getByRole("heading", { name: titulo, exact: true });
    await cabecalho.waitFor({ timeout: 15_000 });
    const janela = page.getByRole("dialog").filter({ has: cabecalho });
    await janela.getByText("Trocar também").waitFor({ timeout: 15_000 });
    const texto = (await janela.innerText()).replace(/\s+/g, " ");
    diga(
      texto.includes(
        "O conexo pago passa a mostrar a pessoa nova, com os dados do pagamento antigo. " +
          "Quem era antes fica no histórico. Use para corrigir um lançamento na pessoa errada.",
      ),
      `${titulo}: o texto novo aparece`,
      texto.slice(0, 300),
    );
    diga(!texto.includes("continua registrado"), `${titulo}: o texto antigo saiu`);
    await janela.getByRole("button", { name: "Cancelar" }).click();
    await cabecalho.waitFor({ state: "hidden", timeout: 10_000 });
  }
  await execute(`update conexos set situacao_pagamento_id = null where id = @p0`, [ORIGEM]);

  console.log("\nitem 2: exportação");
  const exportar = (aba: Page) => aba.locator('[data-acao="exportar"]').click();
  for (const [rota, nome, busca2] of [
    ["/cadastros/pessoas", "pessoas", "E2E Rateio"],
    ["/contratos", "contratos", ""],
    ["/produtos", "produtos", ""],
    ["/cadastros/moedas", "moedas", ""],
  ] as const) {
    await page.goto(`${BASE}${rota}`, { waitUntil: "load", timeout: 120_000 });
    await page.locator('[data-acao="exportar"]').waitFor({ timeout: 60_000 });
    await page.waitForTimeout(2500);
    const total = await contagemDaTela(page);
    const tudo = await lerPlanilha(page, () => exportar(page));
    diga(
      tudo.ws.rowCount - 1 === total && tudo.nome.startsWith(nome),
      `${rota}: exporta os ${total} registros, de todas as páginas`,
      { linhas: tudo.ws.rowCount - 1, nome: tudo.nome },
    );
    const cabecalhos = (tudo.ws.getRow(1).values as unknown[]).filter(Boolean);
    const naTela = await page
      .locator("th[data-col-id]")
      .evaluateAll((ths) =>
        ths
          .filter((cabecalho) => !cabecalho.getAttribute("data-col-id")?.startsWith("_"))
          .map((cabecalho) => (cabecalho as HTMLElement).innerText.trim()),
      );
    diga(
      JSON.stringify(cabecalhos) ===
        JSON.stringify(naTela.filter((rotulo) => rotulo && rotulo !== "#")),
      `${rota}: colunas da tela, na ordem da tela`,
      { cabecalhos, naTela },
    );
    if (busca2) {
      await page.getByPlaceholder(/Buscar|Busca global/).fill(busca2);
      await page.waitForTimeout(2000);
      const filtrado = await contagemDaTela(page);
      const parcial = await lerPlanilha(page, () => exportar(page));
      diga(
        filtrado > 0 && filtrado < total && parcial.ws.rowCount - 1 === filtrado,
        `${rota}: com busca, exporta só os ${filtrado} encontrados`,
        { linhas: parcial.ws.rowCount - 1, filtrado, total },
      );
    }
  }
} finally {
  await browser.close();
  await limpar().catch((erro) => console.error("limpeza:", erro));
  if (Number.isSafeInteger(proximoNumero) && proximoNumero > 0)
    await execute(`alter sequence conexos_id_seq restart with ${proximoNumero}`).catch((erro) =>
      console.error("limpeza (sequence):", erro),
    );
}

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nOK");
process.exit(falhas ? 1 : 0);
