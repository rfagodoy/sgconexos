/**
 * Dois servidores no mesmo banco (1.4.36).
 *
 *   npm run build
 *   npx tsx --env-file=.env scripts/verificar-dois-servidores-e2e.ts
 *
 * O PRD roda em duas máquinas atrás de um balanceador, sem afinidade, com o
 * MESMO banco. Este roteiro sobe dois `start-server.mjs` (o build de verdade)
 * nas portas 3201 ("no-a") e 3202 ("no-b"), com o prazo da posse reduzido
 * (`SG_PRAZO_DONO_MS`) para o caso "a máquina morreu" não esperar 35 min, e
 * confere que as duas não pisam uma na outra.
 *
 * Os casos ficam na lista `CASOS`, no fim; cada versão acrescenta os seus. Os
 * ajudantes (`entrar`, `chamar`, `matar`, `subir`) são exportados para isso.
 *
 * Cria e apaga o próprio usuário administrador.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import ExcelJS from "exceljs";
import type { Page, Request } from "playwright";
import { execute, getPool, query, queryOne } from "../src/db/client";
import { comTravaDoBanco } from "../src/db/trava-do-banco";
import { ETAPAS_APLICACAO } from "../src/lib/conexos/etapas-importacao";

export type Lado = "a" | "b";

export const LADOS: Record<Lado, { porta: number; nome: string; base: string }> = {
  // 3201/3202 e não 3101/3102 (1.4.36): nesta máquina de desenvolvimento outro
  // programa escuta 0.0.0.0:3101, e depois de derrubar e subir A a tela às
  // vezes caía nele ("Cannot GET /conexos").
  a: { porta: 3201, nome: "no-a", base: "http://127.0.0.1:3201" },
  b: { porta: 3202, nome: "no-b", base: "http://127.0.0.1:3202" },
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
  /** `pagina` é a do navegador que entrou em A (a sessão vale nos dois lados). */
  rodar: (ctx: { cookie: string; pagina: Page }) => Promise<void>;
}

// ─── Importação (1.4.36) ─────────────────────────────────────────────────────
//
// A carga é enviada e aplicada pela TELA, em A, como faria uma pessoa. O
// andamento é lido em B repetindo a chamada que a própria tela fez (mesmo
// corpo, mesmos cabeçalhos), porque é ao ler o andamento — e na varredura de
// cada requisição — que um servidor decide se a carga APLICANDO foi
// abandonada. Até a 1.4.35, B decidia pela própria memória e desfazia a carga
// viva de A.

/** Linhas de cada carga: o bastante para a aplicação durar dezenas de segundos. */
const LINHAS_CARGA = Number(process.env.E2E_LINHAS_CARGA) || 30_000;
/** Prefixo dos cadastros que as cargas do roteiro criam (obras e pessoas). */
const PREFIXO_CARGA = "ZZDS";

/** Monta a planilha de uma carga só de inclusões, com nomes que não colidem. */
async function gerarPlanilha(rotulo: string): Promise<string> {
  const { escreverWorkbook } = await import("../src/lib/conexos/export-xlsx");
  const sufixo = `${rotulo}-${Date.now().toString(36)}`;
  const colunas: [string, string][] = [
    ["id", "ID"],
    ["tipoObra", "Tipo de obra"],
    ["produto", "Obra"],
    ["participante", "Participante"],
    ["funcao", "Forma de Participação"],
    ["origemDespesa", "Origem da Despesa"],
    ["situacao", "Situação"],
    ["dataReexibicao", "Data da Reexibição"],
  ];
  const wb = new ExcelJS.Workbook();
  const aba = wb.addWorksheet("Conexos");
  aba.addRow(colunas.map(([id]) => id));
  aba.addRow(colunas.map(([, rotuloColuna]) => rotuloColuna));
  // 20 participantes por obra: cada par (obra, participante) aparece uma vez.
  for (let i = 0; i < LINHAS_CARGA; i++)
    aba.addRow([
      null,
      "Novela",
      `${PREFIXO_CARGA} ${sufixo} Obra ${Math.floor(i / 20)}`,
      `${PREFIXO_CARGA} ${sufixo} Ator ${i % 20}`,
      "Ator",
      "Reexibição",
      "Em aberto",
      "07/03/2025",
    ]);
  const arquivo = join(tmpdir(), `carga-dois-servidores-${sufixo}.xlsx`);
  await writeFile(arquivo, Buffer.from(await escreverWorkbook(wb)));
  return arquivo;
}

/**
 * O id de uma server function no build (um hash). Sai do mapa que o próprio
 * build grava em `dist/server/assets/server-*.js`.
 */
function idDaFuncao(nome: string): string {
  const pasta = join(process.cwd(), "dist", "server", "assets");
  const padrao = new RegExp(
    `"([0-9a-f]{64})":\\s*\\{\\s*functionName:\\s*"${nome}_createServerFn_handler"`,
  );
  for (const arquivo of readdirSync(pasta)) {
    if (!/^server-.*\.js$/.test(arquivo)) continue;
    const achado = padrao.exec(readFileSync(join(pasta, arquivo), "utf8"));
    if (achado) return achado[1];
  }
  throw new Error(`server function ${nome} não encontrada no build`);
}

/** A chamada de andamento que a tela fez, para repetir em qualquer lado. */
interface PedidoAndamento {
  caminho: string;
  headers: Record<string, string>;
  corpo: string;
}

interface Carga {
  importId: string;
  pedido: PedidoAndamento;
}

/**
 * Envia a planilha pela tela de A e clica em Importar. Devolve a carga quando
 * ela já está APLICANDO e a tela já pediu o andamento uma vez.
 */
async function iniciarCarga(pagina: Page, rotulo: string): Promise<Carga> {
  const arquivo = await gerarPlanilha(rotulo);
  const idAndamento = idDaFuncao("andamentoImportacao");
  let pedido: PedidoAndamento | null = null;
  const ouvir = (requisicao: Request) => {
    if (pedido || !requisicao.url().includes(idAndamento)) return;
    const url = new URL(requisicao.url());
    pedido = {
      caminho: url.pathname + url.search,
      headers: requisicao.headers(),
      corpo: requisicao.postData() ?? "",
    };
  };
  pagina.on("request", ouvir);
  try {
    // "load", não "networkidle": a tela mantém aberta a conexão dos avisos.
    // Logo depois de A ser derrubado e subir de novo, a navegação às vezes
    // cai em OUTRO programa desta máquina que escuta 0.0.0.0 na mesma porta
    // (visto em 03/12: "Cannot GET /conexos"). Tenta de novo até ser a tela.
    for (let tentativa = 1; ; tentativa++) {
      await pagina.goto(`${LADOS.a.base}/conexos`, { waitUntil: "load", timeout: 120_000 });
      if (!/Cannot GET/.test(await pagina.content()) || tentativa === 10) break;
      await esperar(3000);
    }
    // Os eventos da tela só existem depois da hidratação.
    await esperar(3000);
    // Logo depois de um servidor subir (ou de um desfazer, que recalcula a
    // base inteira) a tela pode levar mais que os 30 s padrão.
    await pagina
      .locator('input[type="file"][accept=".xlsx"]')
      .setInputFiles(arquivo, { timeout: 180_000 })
      .catch(async (erro) => {
        const foto = join(tmpdir(), `e2e-dois-servidores-${rotulo}.png`);
        await pagina.screenshot({ path: foto }).catch(() => {});
        throw new Error(`${(erro as Error).message}\n  tela em ${foto}`);
      });
    await pagina.getByText("Confirmar importação").waitFor({ timeout: 600_000 });
    await pagina.getByRole("button", { name: /^Importar .* conexos?$/ }).click();
    const limite = Date.now() + 120_000;
    let importId = "";
    while (!pedido || !importId) {
      if (Date.now() > limite) throw new Error("a carga não começou a ser aplicada em 120 s");
      await esperar(500);
      const carga = await queryOne<{ id: string; status: string }>(
        `select top (1) id, status from conexos_import where usuario = @p0 order by criado_em desc`,
        [LOGIN],
      );
      if (carga && carga.status !== "LENDO" && carga.status !== "PRONTA") importId = carga.id;
    }
    return { importId, pedido };
  } finally {
    pagina.off("request", ouvir);
    await unlink(arquivo).catch(() => {});
  }
}

/** Repete em `lado` a chamada de andamento (ou, com `funcao`, outra com o mesmo corpo). */
async function chamarComo(lado: Lado, cookie: string, pedido: PedidoAndamento, funcao?: string) {
  const headers = { ...pedido.headers };
  for (const nome of ["cookie", "host", "origin", "referer", "content-length"])
    delete headers[nome];
  const caminho = funcao
    ? pedido.caminho.replace(idDaFuncao("andamentoImportacao"), idDaFuncao(funcao))
    : pedido.caminho;
  return chamar(LADOS[lado].base, cookie, caminho, {
    method: "POST",
    headers,
    body: pedido.corpo,
  });
}

interface EstadoCarga {
  status: string;
  dono: string | null;
  andamento: string | null;
  /** Quanto falta para a posse vencer, pelo relógio do banco. */
  restante_ms: number | null;
}

const lerCarga = (importId: string) =>
  queryOne<EstadoCarga>(
    `select status, dono, andamento,
            datediff_big(millisecond, sysdatetimeoffset(), vivo_ate) as restante_ms
       from conexos_import where id = @p0`,
    [importId],
  );

const contarConexos = async () =>
  Number((await queryOne<{ n: number }>(`select count(*) as n from conexos`))?.n ?? 0);

/** Espera a aplicação chegar à criação dos conexos com o primeiro lote gravado. */
async function esperarMeio(importId: string): Promise<void> {
  const limite = Date.now() + 15 * 60_000;
  for (;;) {
    const carga = await lerCarga(importId);
    if (carga?.status !== "APLICANDO")
      throw new Error(`a carga saiu de APLICANDO antes do meio (${carga?.status})`);
    const andamento = carga.andamento
      ? (JSON.parse(carga.andamento) as { fase: string; feitas?: number })
      : null;
    if (andamento?.fase === ETAPAS_APLICACAO.criandoConexos && (andamento.feitas ?? 0) > 0) return;
    if (Date.now() > limite) throw new Error("a aplicação não chegou ao meio em 15 min");
    await esperar(500);
  }
}

/**
 * Lê o andamento em `lado` a cada 3 s até o status sair de APLICANDO.
 * Devolve o status final e quando ele mudou.
 */
async function acompanhar(
  lado: Lado,
  cookie: string,
  carga: Carga,
  limiteMs = 30 * 60_000,
): Promise<{
  status: string | null;
  quando: number;
  vistos: { t: number; status: string | null }[];
}> {
  const vistos: { t: number; status: string | null }[] = [];
  const limite = Date.now() + limiteMs;
  for (;;) {
    await chamarComo(lado, cookie, carga.pedido).catch(() => {});
    const status = (await lerCarga(carga.importId))?.status ?? null;
    vistos.push({ t: Date.now(), status });
    if (status !== "APLICANDO" || Date.now() > limite)
      return { status, quando: Date.now(), vistos };
    await esperar(3000);
  }
}

/**
 * Espera o desfazer automático terminar (o cabeçalho da carga some), lendo o
 * andamento em `lado`: cada requisição dispara a varredura daquele servidor.
 */
async function esperarDesfeita(lado: Lado, cookie: string, carga: Carga): Promise<boolean> {
  const limite = Date.now() + 10 * 60_000;
  while (Date.now() < limite) {
    if (!(await lerCarga(carga.importId))) return true;
    await chamarComo(lado, cookie, carga.pedido).catch(() => {});
    await esperar(3000);
  }
  return false;
}

/**
 * Desfaz pelo próprio roteiro o que as cargas do roteiro deixaram, e apaga os
 * cabeçalhos e a Auditoria delas. Só com nenhuma aplicação em curso.
 */
async function limparCargas(): Promise<void> {
  const { desfazerImportacaoCompleta } = await import("../src/lib/conexos/import-desfazer");
  const cargas = await query<{ id: string }>(`select id from conexos_import where usuario = @p0`, [
    LOGIN,
  ]);
  for (const { id } of cargas) {
    await desfazerImportacaoCompleta(id);
    for (const tabela of [
      "conexos_import_linhas",
      "conexos_import_mapa",
      "conexos_import_pendencias",
      "conexos_import_alteracoes",
      "conexos_import_arquivo",
    ])
      await execute(`delete from ${tabela} where import_id = @p0`, [id]);
    await execute(
      `delete from conexos_audit_arquivo
        where audit_id in (select id from conexos_audit where import_id = @p0)`,
      [id],
    );
    await execute(`delete from conexos_audit where import_id = @p0`, [id]);
    await execute(`delete from conexos_import where id = @p0`, [id]);
  }
}

/**
 * Tira a tela de A antes de derrubá-lo. Com A fora, a tela aberta tenta
 * reconectar (avisos, andamento) e o navegador acaba guardando conexões com
 * OUTRO programa desta máquina que escuta 0.0.0.0 na mesma porta; depois,
 * mesmo com A de volta, a navegação seguia nelas ("Cannot GET /conexos").
 */
async function largarTela(pagina: Page): Promise<void> {
  await pagina.goto("about:blank").catch(() => {});
}

/** Sobe de novo um lado, com outras variáveis (ou as de sempre). */
async function resubir(lado: Lado, envExtra: Record<string, string> = {}): Promise<void> {
  await matar(lado);
  await subir(lado, envExtra);
}

/** `docker pause`/`unpause` do banco LOCAL de desenvolvimento. */
const CONTAINER_BANCO = "sgconexos-sql";
function docker(acao: "pause" | "unpause"): void {
  const saida = spawnSync("docker", [acao, CONTAINER_BANCO], { encoding: "utf8" });
  if (saida.status !== 0) throw new Error(`docker ${acao} falhou: ${saida.stderr}`);
}

const CASOS_IMPORTACAO: Caso[] = [
  {
    nome: "importação aplicada em A, andamento lido em B a cada 3 s: termina APLICADA e nada é desfeito",
    async rodar({ cookie, pagina }) {
      const antes = await contarConexos();
      const carga = await iniciarCarga(pagina, "a1");
      const fim = await acompanhar("b", cookie, carga);
      diga(fim.status === "APLICADA", "a carga terminou APLICADA", String(fim.status));
      const depois = await contarConexos();
      diga(
        depois === antes + LINHAS_CARGA,
        "todos os conexos ficaram (B não desfez nada)",
        `antes ${antes}, depois ${depois}`,
      );
      await limparCargas();
    },
  },
  {
    nome: "A morre no meio da aplicação: B só a marca interrompida depois do prazo, e o desfazer deixa a base como antes",
    async rodar({ cookie, pagina }) {
      const antes = await contarConexos();
      const carga = await iniciarCarga(pagina, "a2");
      await esperarMeio(carga.importId);
      const restante = Number((await lerCarga(carga.importId))?.restante_ms ?? 0);
      const morte = Date.now();
      await largarTela(pagina);
      await matar("a");
      const fim = await acompanhar("b", cookie, carga);
      const viuCedo = fim.vistos.filter(
        (visto) => visto.t - morte < restante - 1500 && visto.status !== "APLICANDO",
      );
      diga(
        viuCedo.length === 0,
        "enquanto a posse de A valia, B deixou a carga APLICANDO",
        JSON.stringify(viuCedo),
      );
      diga(
        fim.status === "ERRO_APLICACAO",
        "vencido o prazo, B marcou a carga como interrompida",
        `${fim.status} em ${fim.quando - morte} ms (posse valia mais ${restante} ms)`,
      );
      diga(
        await esperarDesfeita("b", cookie, carga),
        "o desfazer automático terminou (a carga sumiu)",
      );
      const depois = await contarConexos();
      diga(depois === antes, "a base voltou ao que era", `antes ${antes}, depois ${depois}`);
      await subir("a");
    },
  },
  {
    nome: "A reinicia no meio (mesmo nome): o novo A recupera em menos de 70 s, sem esperar o prazo",
    async rodar({ cookie, pagina }) {
      // Prazo de 10 min: se a recuperação vier antes, foi pela regra "mesma
      // máquina, outro processo", não pelo prazo.
      const longo = { SG_PRAZO_DONO_MS: String(10 * 60_000) };
      await largarTela(pagina);
      await resubir("a", longo);
      const antes = await contarConexos();
      const carga = await iniciarCarga(pagina, "a3");
      await esperarMeio(carga.importId);
      await largarTela(pagina);
      await matar("a");
      // B, de outra máquina, respeita a posse ainda válida.
      for (let i = 0; i < 2; i++) {
        await chamarComo("b", cookie, carga.pedido).catch(() => {});
        await esperar(3000);
      }
      diga(
        (await lerCarga(carga.importId))?.status === "APLICANDO",
        "com A fora do ar, B não toma a carga (a posse vale 10 min)",
      );
      await subir("a", longo);
      const volta = Date.now();
      const fim = await acompanhar("a", cookie, carga, 70_000);
      diga(
        fim.status === "ERRO_APLICACAO" && fim.quando - volta < 70_000,
        "o novo A marcou a carga como interrompida em menos de 70 s",
        `${fim.status} em ${fim.quando - volta} ms`,
      );
      diga(
        await esperarDesfeita("a", cookie, carga),
        "o desfazer automático terminou (a carga sumiu)",
      );
      const depois = await contarConexos();
      diga(depois === antes, "a base voltou ao que era", `antes ${antes}, depois ${depois}`);
      await largarTela(pagina);
      await resubir("a");
    },
  },
  {
    nome: "a Administração libera a trava durante a aplicação: B não a toma por órfã e ela termina APLICADA",
    async rodar({ cookie, pagina }) {
      const antes = await contarConexos();
      const carga = await iniciarCarga(pagina, "a4");
      const liberou = await chamarComo("b", cookie, carga.pedido, "liberarImportacao");
      diga(liberou.status === 200, "a liberação foi aceita (em B)", `${liberou.status}`);
      const solta = await lerCarga(carga.importId);
      // Liberar solta só a trava, como até a 1.4.35: a posse de A continua.
      diga(!!solta?.dono, "a liberação não tirou o dono da carga", String(solta?.dono));
      const fim = await acompanhar("b", cookie, carga);
      diga(
        fim.vistos.every((visto) => visto.status === "APLICANDO" || visto.status === "APLICADA"),
        "com a posse de A viva, B nunca a marcou como interrompida",
        JSON.stringify(fim.vistos.filter((visto) => visto.status !== "APLICANDO")),
      );
      diga(fim.status === "APLICADA", "a carga terminou APLICADA", String(fim.status));
      const depois = await contarConexos();
      diga(
        depois === antes + LINHAS_CARGA,
        "todos os conexos ficaram",
        `antes ${antes}, depois ${depois}`,
      );
      await limparCargas();
    },
  },
  {
    nome: "outro processo toma a posse durante a aplicação: A para, a carga não vira APLICADA e B não a toca",
    async rodar({ cookie, pagina }) {
      const carga = await iniciarCarga(pagina, "a6");
      // Um dono de outra máquina, vivo por 30 min: é o que A veria se o banco
      // tivesse ficado fora além do prazo e a outra máquina tivesse assumido.
      await execute(
        `update conexos_import
            set dono = N'outro:1:xxxxxx', vivo_ate = dateadd(minute, 30, sysdatetimeoffset())
          where id = @p0 and status = 'APLICANDO'`,
        [carga.importId],
      );
      // A percebe no próximo pulso (prazo de 20 s → pulso a cada ~7 s) e para
      // no próximo ponto de checagem. Parou = o número de conexos não muda
      // por 20 s seguidos. Enquanto isso B lê o andamento, como a varredura.
      const vistos: (string | null)[] = [];
      let ultimo = -1;
      let parado = 0;
      const limite = Date.now() + 10 * 60_000;
      while (parado < 4 && Date.now() < limite) {
        await esperar(5000);
        await chamarComo("b", cookie, carga.pedido).catch(() => {});
        vistos.push((await lerCarga(carga.importId))?.status ?? null);
        const agora = Number(
          (await queryOne<{ n: number }>(`select count(*) as n from conexos with (nolock)`))?.n,
        );
        parado = agora === ultimo ? parado + 1 : 0;
        ultimo = agora;
      }
      diga(parado >= 4, "A parou de gravar");
      const final = await lerCarga(carga.importId);
      diga(
        vistos.every((status) => status === "APLICANDO") && final?.status === "APLICANDO",
        "a carga não ficou APLICADA e B não a marcou nem desfez (o dono novo está vivo)",
        `${vistos.join(", ")} → ${final?.status}`,
      );
      diga(
        final?.dono === "outro:1:xxxxxx",
        "a posse continua com quem a tomou",
        String(final?.dono),
      );
      await limparCargas();
    },
  },
  {
    nome: "banco fora do ar 30 s no meio (prazo de 2 min): a aplicação termina APLICADA e B não interfere",
    async rodar({ cookie, pagina }) {
      await largarTela(pagina);
      await resubir("a", { SG_PRAZO_DONO_MS: "120000" });
      const antes = await contarConexos();
      const carga = await iniciarCarga(pagina, "a5");
      await esperarMeio(carga.importId);
      docker("pause");
      try {
        await esperar(30_000);
      } finally {
        docker("unpause");
      }
      const fim = await acompanhar("b", cookie, carga);
      diga(fim.status === "APLICADA", "a carga terminou APLICADA", String(fim.status));
      const depois = await contarConexos();
      diga(
        depois === antes + LINHAS_CARGA,
        "todos os conexos ficaram",
        `antes ${antes}, depois ${depois}`,
      );
      await limparCargas();
      await largarTela(pagina);
      await resubir("a");
    },
  },
];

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
  ...CASOS_IMPORTACAO,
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
    diga(true, "os dois servidores responderam (3201 e 3202)");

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

    // `E2E_CASOS=trecho|outro` roda só os casos cujo nome contém um dos trechos.
    const filtros = (process.env.E2E_CASOS ?? "")
      .split("|")
      .map((trecho) => trecho.trim())
      .filter(Boolean);
    const escolhidos = CASOS.filter(
      (um) => !filtros.length || filtros.some((trecho) => um.nome.includes(trecho)),
    );
    for (const caso of escolhidos) {
      console.log(`\n${caso.nome}`);
      try {
        await caso.rodar({ cookie: sessao.cookie, pagina: sessao.pagina });
      } catch (erro) {
        diga(false, "o caso terminou sem lançar", String((erro as Error).stack ?? erro));
        // O caso pode ter deixado A fora do ar, com outro prazo, ou uma carga
        // pela metade que barraria os seguintes: A volta como sempre (o que
        // ele aplicava para junto) e o roteiro desfaz o que sobrou.
        await largarTela(sessao.pagina);
        await resubir("a").catch((falha) => console.log(`  · A não voltou: ${falha}`));
        await limparCargas().catch((falha) => console.log(`  · limpeza falhou: ${falha}`));
      }
    }
  } finally {
    await sessao?.navegador.close().catch(() => {});
    await Promise.all([matar("a"), matar("b")]);
    // Servidores fora: o que sobrou das cargas pode ser desfeito sem corrida.
    await limparCargas().catch((falha) => console.log(`  · limpeza falhou: ${falha}`));
    await execute(`delete from managed_users where login = @p0`, [LOGIN]).catch(() => {});
    await getPool().then((pool) => pool.close());
  }
  console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} falha(s).`);
  process.exit(falhas === 0 ? 0 : 1);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await principal();
