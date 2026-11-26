/**
 * Cobra a edição colaborativa da grade: quem está em qual célula, e a trava.
 *
 *   npx tsx --env-file=.env scripts/verificar-presenca-e2e.ts [baseUrl]
 *
 * O padrão é a porta do `npm start`; em desenvolvimento (`npm run dev`) passe
 * o endereço: `... scripts/verificar-presenca-e2e.ts http://localhost:5173`.
 *
 * Sobe DUAS sessões de verdade, em contextos separados do navegador, porque é
 * a única forma honesta de testar isto: com uma sessão só, o registro de
 * presença sempre responderia "a célula é sua" e todo o mecanismo passaria
 * verde sem nunca ter sido exercitado.
 *
 * O que se guarda:
 *   • a célula reservada por A aparece para B (pelo canal SSE, sem recarregar);
 *   • o servidor RECUSA a gravação de B naquela célula;
 *   • sair libera;
 *   • a trava tem PRAZO — quem fecha o navegador não deixa célula morta.
 *
 * Cria e remove os próprios usuários e o próprio conexo.
 */
import { chromium, type BrowserContext, type Page } from "playwright";
import { query, queryOne, execute, getPool } from "../src/db/client";
import { lerConflito } from "../src/lib/conexos/conflito";

const BASE = process.argv[2] ?? "http://localhost:3100";
const CONEXO_TESTE = "999000002";
const COLUNA = "papel";

const USUARIOS = [
  { login: "e2e-presenca-a", nome: "Ana Presença", senha: "PresA!2026#e2e" },
  { login: "e2e-presenca-b", nome: "Bruno Presença", senha: "PresB!2026#e2e" },
];

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

async function semear() {
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  const [perfil] = await query<{ id: string }>(
    `select top (1) id from access_profiles order by len(permissions) desc`,
  );
  if (!perfil) throw new Error("nenhum access_profile na base");
  for (const usuario of USUARIOS) {
    const hash = await bcrypt.hash(usuario.senha, 12);
    await execute(`delete from managed_users where login = @p0`, [usuario.login]);
    await execute(
      `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
       values (@p0, @p1, @p2, @p3, @p4, @p5, 1, 0, 0, @p6, @p6)`,
      [
        nanoid(),
        usuario.nome,
        `${usuario.login}@local`,
        usuario.login,
        hash,
        perfil.id,
        new Date(),
      ],
    );
  }
  const produto = await queryOne<{ id: string }>(`select top (1) id from produtos order by id`);
  if (!produto) throw new Error("não há produto na base — rode `npm run db:seed`");
  await execute(`delete from conexos where id = @p0`, [CONEXO_TESTE]);
  await execute(
    `insert into conexos (id, produto_id, origem, papel, criado_em, atualizado_em)
     values (@p0, @p1, 'VENDA', 'inicial', sysdatetimeoffset(), sysdatetimeoffset())`,
    [CONEXO_TESTE, produto.id],
  );
}

/**
 * Faz login de verdade.
 *
 * ⚠️ NÃO basta esperar o campo aparecer. A tela é renderizada no SERVIDOR, então
 * `#username` já está no HTML antes de o React hidratar — clicar nessa janela
 * dispara o submit NATIVO do formulário, a página navega para `/login?` e não
 * acontece login nenhum. O sintoma é o teste inteiro falhar com "Sessão
 * expirada", que parece defeito do produto e é só pressa do script.
 *
 * Daí a segunda tentativa: se a URL ganhou `?`, foi submit nativo — a essa
 * altura o React já hidratou, e a segunda vale.
 */
async function entrar(ctx: BrowserContext, login: string, senha: string): Promise<Page> {
  const page = await ctx.newPage();
  const temSessao = async () => (await ctx.cookies()).some((cookie) => cookie.name === "sg_sessao");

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
    console.log(`    (login de ${login}: tentativa ${tentativa} sem sessão, url=${page.url()})`);
  }
  const corpo = (await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 200);
  console.log(`    [diag ${login}] ${corpo}`);
  return page;
}

/** Chama um server function pela aba. Caminho como VARIÁVEL (URL do navegador). */
function chamador(page: Page) {
  return <T>(mod: string, fn: string, data: unknown): Promise<T> =>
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
    ) as Promise<T>;
}

type Resp<T> = { ok: boolean; valor?: T; mensagem?: string };
type EstadoResp = {
  estado: {
    celulas: { conexoId: string; colId: string; nome: string; userId: string }[];
    pessoas: { nome: string }[];
  };
  recusada: boolean;
  intervaloSinalMs: number;
};

const PRES = "/src/lib/conexos/presenca-actions.ts";
const ACT = "/src/lib/conexos/actions.ts";

const browser = await chromium.launch({ channel: "msedge" });
try {
  await semear();

  // Contextos SEPARADOS: cookies de sessão não podem se misturar, senão as
  // duas abas seriam a mesma pessoa e o teste não testaria nada.
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const pageA = await entrar(ctxA, USUARIOS[0].login, USUARIOS[0].senha);
  const pageB = await entrar(ctxB, USUARIOS[1].login, USUARIOS[1].senha);
  console.log("");
  diga(
    (await ctxA.cookies()).some((cookie) => cookie.name === "sg_sessao"),
    "login de Ana",
  );
  diga(
    (await ctxB.cookies()).some((cookie) => cookie.name === "sg_sessao"),
    "login de Bruno",
  );

  const chamarA = chamador(pageA);
  const chamarB = chamador(pageB);

  // ── 1. Os dois chegam na grade ─────────────────────────────────────────────
  await chamarA<Resp<EstadoResp>>(PRES, "sincronizarPresenca", { celula: null });
  const chegadaB = await chamarB<Resp<EstadoResp>>(PRES, "sincronizarPresenca", { celula: null });
  // Confere os DOIS pelo nome, e não "exatamente 2": quem estiver com a grade
  // aberta de verdade no mesmo servidor (o desenvolvedor, por exemplo) também
  // aparece na lista, e o teste não pode depender de ninguém mais estar lá.
  const presentes = (chegadaB.valor?.estado.pessoas ?? []) as {
    nome: string;
    cor?: number;
  }[];
  const ana = presentes.find((presente) => presente.nome === USUARIOS[0].nome);
  const bruno = presentes.find((presente) => presente.nome === USUARIOS[1].nome);
  diga(!!ana && !!bruno, "os dois aparecem como presentes", JSON.stringify(presentes));
  // A cor sai do servidor pela ordem de chegada — a primeira livre. Antes era um
  // hash do id sobre 6 cores, e duas pessoas caíam na mesma com frequência.
  const cores = presentes.map((presente) => presente.cor);
  diga(
    presentes.length <= 6 && new Set(cores).size === cores.length,
    "cada presente tem uma cor diferente",
    JSON.stringify(cores),
  );

  // ── 2. Ana entra numa célula ───────────────────────────────────────────────
  const entrouA = await chamarA<Resp<EstadoResp>>(PRES, "sincronizarPresenca", {
    celula: { conexoId: CONEXO_TESTE, colId: COLUNA },
  });
  diga(entrouA.valor?.recusada === false, "Ana entra na célula", JSON.stringify(entrouA.valor));

  // ── 3. Bruno VÊ a célula de Ana ────────────────────────────────────────────
  const visaoB = await chamarB<Resp<EstadoResp>>(PRES, "sincronizarPresenca", { celula: null });
  const vista = visaoB.valor?.estado.celulas.find(
    (celula) => celula.conexoId === CONEXO_TESTE && celula.colId === COLUNA,
  );
  diga(!!vista, "Bruno enxerga a célula ocupada", JSON.stringify(visaoB.valor?.estado.celulas));
  diga(vista?.nome === "Ana Presença", "…e com o nome de quem está lá", String(vista?.nome));

  // ── 4. Bruno NÃO consegue entrar na mesma célula ───────────────────────────
  const tentaB = await chamarB<Resp<EstadoResp>>(PRES, "sincronizarPresenca", {
    celula: { conexoId: CONEXO_TESTE, colId: COLUNA },
  });
  diga(
    tentaB.valor?.recusada === true,
    "Bruno é recusado na célula de Ana",
    JSON.stringify(tentaB.valor),
  );

  // ── 5. O SERVIDOR recusa a GRAVAÇÃO de Bruno ───────────────────────────────
  //
  // Este é o ponto que separa "aviso na tela" de "trava". Bruno chama o
  // `updateConexoFields` direto, como faria um cliente que ignorasse a borda.
  const versao = await queryOne<{ v: string }>(
    `select convert(varchar(33), atualizado_em, 127) as v from conexos where id = @p0`,
    [CONEXO_TESTE],
  );
  const gravaB = await chamarB<Resp<unknown>>(ACT, "updateConexoFields", {
    id: CONEXO_TESTE,
    patch: { papel: "bruno passou" },
    versao: versao?.v,
    celula: COLUNA,
  });
  diga(gravaB.ok === false, "a gravação de Bruno é RECUSADA pelo servidor", JSON.stringify(gravaB));
  const frase = lerConflito({ message: gravaB.mensagem });
  diga((frase ?? "").includes("Ana Presença"), "a recusa diz QUEM está na célula", String(frase));
  const papel1 = await queryOne<{ p: string }>(`select papel as p from conexos where id = @p0`, [
    CONEXO_TESTE,
  ]);
  diga(papel1?.p === "inicial", "nada foi gravado", `ficou "${papel1?.p}"`);

  // ── 6. Ana grava normalmente na própria célula ─────────────────────────────
  const gravaA = await chamarA<Resp<unknown>>(ACT, "updateConexoFields", {
    id: CONEXO_TESTE,
    patch: { papel: "ana gravou" },
    versao: versao?.v,
    celula: COLUNA,
  });
  diga(gravaA.ok === true, "Ana grava na própria célula", JSON.stringify(gravaA));

  // ── 7. Ana sai, e Bruno consegue ───────────────────────────────────────────
  await chamarA<Resp<EstadoResp>>(PRES, "sincronizarPresenca", { celula: null });
  const depois = await chamarB<Resp<EstadoResp>>(PRES, "sincronizarPresenca", {
    celula: { conexoId: CONEXO_TESTE, colId: COLUNA },
  });
  diga(depois.valor?.recusada === false, "com Ana fora, Bruno entra", JSON.stringify(depois.valor));

  // ── 8. Uma pessoa ocupa UMA célula ─────────────────────────────────────────
  //
  // Sem esta regra, atravessar a grade clicando deixaria um rastro de células
  // travadas atrás de quem passou.
  const outra = await chamarB<Resp<EstadoResp>>(PRES, "sincronizarPresenca", {
    celula: { conexoId: CONEXO_TESTE, colId: "numeroCapitulos" },
  });
  const minhas =
    outra.valor?.estado.celulas.filter((celula) => celula.nome === "Bruno Presença") ?? [];
  diga(minhas.length === 1, "entrar numa célula nova solta a anterior", JSON.stringify(minhas));

  // ── 9. Fechar o navegador não deixa célula morta ───────────────────────────
  //
  // O caminho limpo (`pagehide`) pode não rodar — aba fechada na marra, queda
  // de energia. Quem cobre é o PRAZO. Aqui a aba é fechada sem cerimônia e o
  // teste espera a trava cair sozinha.
  console.log("\n  (esperando o prazo da trava vencer — ~35 s)");
  await ctxB.close();
  const inicio = Date.now();
  let liberou = false;
  while (Date.now() - inicio < 45_000) {
    await pageA.waitForTimeout(3000);
    const resposta = await chamarA<Resp<EstadoResp>>(PRES, "sincronizarPresenca", {
      celula: { conexoId: CONEXO_TESTE, colId: "numeroCapitulos" },
    });
    if (resposta.valor?.recusada === false) {
      liberou = true;
      break;
    }
  }
  diga(
    liberou,
    `a trava de quem sumiu cai sozinha (${Math.round((Date.now() - inicio) / 1000)}s)`,
    "passou de 45 s e a célula continuava travada",
  );
} finally {
  await browser.close();
  await execute(`delete from conexos where id = @p0`, [CONEXO_TESTE]).catch(() => {});
  for (const usuario of USUARIOS) {
    await execute(`delete from managed_users where login = @p0`, [usuario.login]).catch(() => {});
  }
  await getPool().then((pool) => pool.close());
}

console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);
