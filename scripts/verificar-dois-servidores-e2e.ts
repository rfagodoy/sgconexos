/**
 * Dois servidores no mesmo banco (1.4.36).
 *
 *   npm run build
 *   npx tsx --env-file=.env scripts/verificar-dois-servidores-e2e.ts
 *
 * O PRD roda em duas máquinas atrás de um balanceador, sem afinidade, com o
 * MESMO banco. Este roteiro sobe dois `start-server.mjs` (o build de verdade)
 * nas portas 3101 ("no-a") e 3102 ("no-b"), com o prazo da posse reduzido
 * (`SG_PRAZO_DONO_MS`) para o caso "a máquina morreu" não esperar 35 min, e
 * confere que as duas não pisam uma na outra.
 *
 * Os casos ficam na lista `CASOS`, no fim; cada versão acrescenta os seus. Os
 * ajudantes (`entrar`, `chamar`, `matar`, `subir`) são exportados para isso.
 *
 * Cria e apaga o próprio usuário administrador.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { execute, getPool } from "../src/db/client";
import { comTravaDoBanco } from "../src/db/trava-do-banco";

export type Lado = "a" | "b";

export const LADOS: Record<Lado, { porta: number; nome: string; base: string }> = {
  a: { porta: 3101, nome: "no-a", base: "http://127.0.0.1:3101" },
  b: { porta: 3102, nome: "no-b", base: "http://127.0.0.1:3102" },
};

/** Prazo da posse nos dois servidores: curto, para o roteiro não esperar 35 min. */
export const PRAZO_E2E_MS = 20_000;

const LOGIN = "e2e-dois-servidores";
const SENHA = "DoisServidores!2026#e2e";

let falhas = 0;
export const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok || !det ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

export const esperar = (ms: number) => new Promise<void>((resolver) => setTimeout(resolver, ms));

// ─── Servidores ──────────────────────────────────────────────────────────────

const processos: Partial<Record<Lado, ChildProcess>> = {};

/**
 * Sobe o servidor de um lado. `envExtra` troca variáveis só desta subida (um
 * caso pode subir de novo com outro prazo, por exemplo).
 *
 * `__SG_HEAP_RAISED=1` impede o `start-server.mjs` de se relançar num processo
 * filho para aumentar a memória: assim o processo que este roteiro guarda é o
 * próprio servidor, e `matar` o derruba de verdade.
 */
export async function subir(lado: Lado, envExtra: Record<string, string> = {}): Promise<void> {
  if (processos[lado]) throw new Error(`o lado ${lado} já está de pé`);
  const { porta, nome } = LADOS[lado];
  const filho = spawn(process.execPath, ["--max-old-space-size=4096", "start-server.mjs"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      __SG_HEAP_RAISED: "1",
      PORT: String(porta),
      HOST: "127.0.0.1",
      SG_NOME_INSTANCIA: nome,
      SG_PRAZO_DONO_MS: String(PRAZO_E2E_MS),
      ...envExtra,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  // A saída fica guardada para o diagnóstico, sem poluir a do roteiro.
  const saida: string[] = [];
  let avisarPronto: (() => void) | null = null;
  const guardar = (pedaco: Buffer) => {
    saida.push(pedaco.toString());
    if (saida.length > 200) saida.shift();
    // Pronto é quando ESTE processo diz que escuta, e não quando a porta
    // responde: outro programa da máquina pode estar na mesma porta em
    // 0.0.0.0 e responder no lugar dele.
    if (pedaco.toString().includes("Servidor rodando")) avisarPronto?.();
  };
  filho.stdout?.on("data", guardar);
  filho.stderr?.on("data", guardar);
  processos[lado] = filho;
  await new Promise<void>((resolver, rejeitar) => {
    const limite = setTimeout(
      () => rejeitar(new Error(`servidor ${lado} não subiu em 120 s`)),
      120_000,
    );
    avisarPronto = () => {
      clearTimeout(limite);
      resolver();
    };
    filho.on("exit", (codigo) => {
      clearTimeout(limite);
      rejeitar(new Error(`servidor ${lado} saiu ao subir (código ${codigo})`));
      if (processos[lado] === filho) {
        delete processos[lado];
        console.log(`  · servidor ${lado} saiu (código ${codigo})`);
        if (codigo) console.log(saida.join("").slice(-2000));
      }
    });
  });
}

/** Derruba o servidor de um lado na hora, como uma máquina que morre. */
export async function matar(lado: Lado): Promise<void> {
  const filho = processos[lado];
  if (!filho) return;
  delete processos[lado];
  const saiu = new Promise<void>((resolver) => filho.once("exit", () => resolver()));
  filho.kill("SIGKILL");
  await saiu;
}

// ─── Sessão e chamadas ───────────────────────────────────────────────────────

/** Cria (de novo) o administrador do roteiro. */
async function criarUsuario(): Promise<void> {
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  await execute(`delete from managed_users where login = @p0`, [LOGIN]);
  await execute(
    `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, 'E2E dois servidores', '', @p1, @p2, 'system-admin', 1, 0, 0, @p3, @p3)`,
    [nanoid(), LOGIN, await bcrypt.hash(SENHA, 12), new Date()],
  );
}

/**
 * Faz login pela tela de `base`, num navegador de verdade, e devolve o cookie
 * (`sg_sessao=…`) e a página aberta. A sessão está no banco: o mesmo cookie
 * vale nos dois servidores.
 */
export async function entrar(base: string) {
  const { chromium } = await import("playwright");
  const navegador = await chromium.launch({ channel: "msedge" });
  const contexto = await navegador.newContext();
  const pagina = await contexto.newPage();
  await pagina.goto(`${base}/login`, { waitUntil: "networkidle", timeout: 120_000 });
  await pagina.fill("#username", LOGIN, { timeout: 60_000 });
  await pagina.fill("#password", SENHA);
  await pagina.getByRole("button", { name: "Entrar", exact: true }).click();
  await pagina.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 60_000 });
  const sessao = (await contexto.cookies()).find((cookie) => cookie.name === "sg_sessao");
  if (!sessao) throw new Error("o login não deixou o cookie sg_sessao");
  return { cookie: `sg_sessao=${sessao.value}`, navegador, contexto, pagina };
}

/**
 * Requisição a um servidor com a sessão `cookie`, como se viesse da própria
 * tela (mesma origem). Devolve status e corpo em texto.
 */
export async function chamar(
  base: string,
  cookie: string,
  caminho: string,
  init: RequestInit = {},
): Promise<{ status: number; corpo: string }> {
  const headers = new Headers(init.headers);
  headers.set("cookie", cookie);
  headers.set("origin", base);
  headers.set("sec-fetch-site", "same-origin");
  const resposta = await fetch(`${base}${caminho}`, { ...init, headers, redirect: "manual" });
  return { status: resposta.status, corpo: await resposta.text() };
}

// ─── Casos ───────────────────────────────────────────────────────────────────

export interface Caso {
  nome: string;
  rodar: (ctx: { cookie: string }) => Promise<void>;
}

export const CASOS: Caso[] = [
  {
    nome: "trava do banco: pedida pelos dois lados ao mesmo tempo, só um executa",
    async rodar() {
      // Cada pedido abre a própria conexão (sessão do SQL Server), como fariam
      // as duas máquinas: o que vale aqui é o `sp_getapplock` no banco.
      let executou = 0;
      const lado = (quem: Lado) =>
        comTravaDoBanco("e2e-teste", async () => {
          executou++;
          await esperar(2000);
          return quem;
        });
      const [deA, deB] = await Promise.all([lado("a"), lado("b")]);
      diga(executou === 1, "só um dos lados executou", `executou ${executou} vez(es)`);
      diga(
        (deA === undefined) !== (deB === undefined),
        "o outro recebeu undefined (pulou)",
        `a=${deA} b=${deB}`,
      );
      const depois = await comTravaDoBanco("e2e-teste", async () => "livre");
      diga(depois === "livre", "terminada a rotina, a trava fica livre de novo");
    },
  },
];

async function principal(): Promise<void> {
  if (!existsSync(join(process.cwd(), "dist", "server"))) {
    console.error("✗ build não encontrado: rode `npm run build` antes.");
    process.exit(2);
  }
  await criarUsuario();
  let sessao: Awaited<ReturnType<typeof entrar>> | null = null;
  try {
    await Promise.all([subir("a"), subir("b")]);
    diga(true, "os dois servidores responderam (3101 e 3102)");

    sessao = await entrar(LADOS.a.base);
    // Cookie não separa por porta: o mesmo navegador abre B já com a sessão de
    // A. A tela só fica (não volta ao login) se B reconhecer a sessão no banco.
    await sessao.pagina.goto(`${LADOS.b.base}/conexos`, { waitUntil: "load", timeout: 120_000 });
    await esperar(5000);
    const urlB = new URL(sessao.pagina.url());
    diga(
      urlB.port === String(LADOS.b.porta) && !urlB.pathname.startsWith("/login"),
      "a sessão criada em A vale em B",
      urlB.href,
    );
    // Contraprova: sem o cookie, a mesma tela em B volta ao login.
    const anonima = await (await sessao.navegador.newContext()).newPage();
    await anonima.goto(`${LADOS.b.base}/conexos`, { waitUntil: "load", timeout: 120_000 });
    await esperar(5000);
    diga(
      new URL(anonima.url()).pathname.startsWith("/login"),
      "e sem sessão B manda para o login (a verificação acima não é vazia)",
      anonima.url(),
    );

    for (const caso of CASOS) {
      console.log(`\n${caso.nome}`);
      try {
        await caso.rodar({ cookie: sessao.cookie });
      } catch (erro) {
        diga(false, "o caso terminou sem lançar", String((erro as Error).stack ?? erro));
      }
    }
  } finally {
    await sessao?.navegador.close().catch(() => {});
    await Promise.all([matar("a"), matar("b")]);
    await execute(`delete from managed_users where login = @p0`, [LOGIN]).catch(() => {});
    await getPool().then((pool) => pool.close());
  }
  console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} falha(s).`);
  process.exit(falhas === 0 ? 0 : 1);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await principal();
