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
import { execute, getPool, query, queryOne, sql } from "../src/db/client";
import { comTravaDoBanco } from "../src/db/trava-do-banco";
import { casoBackupEmParalelo, casoMigracoesEmParalelo } from "./verificar-backup-e2e";
import { ETAPAS_APLICACAO } from "../src/lib/conexos/etapas-importacao";
import {
  EVENTO_COLUNAS as EVENTO_COLUNAS_E2E,
  EVENTO_PERMISSOES as EVENTO_PERMISSOES_E2E,
  EVENTO_PRESENCA as EVENTO_PRESENCA_E2E,
} from "../src/lib/eventos/protocolo";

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
 * A saída (console) de cada servidor desde a última subida. Os casos contam
 * nela os eventos do log (`importacao.desfazer_automatico.inicio`, por
 * exemplo) para saber QUEM fez o quê.
 */
const saidas: Partial<Record<Lado, string[]>> = {};

/** Tudo o que o servidor de `lado` escreveu desde que subiu pela última vez. */
export function saidaDe(lado: Lado): string {
  return (saidas[lado] ?? []).join("");
}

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
  saidas[lado] = saida;
  let avisarPronto: (() => void) | null = null;
  const guardar = (pedaco: Buffer) => {
    saida.push(pedaco.toString());
    if (saida.length > 50_000) saida.shift();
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
 * Envia a planilha pela tela de A e espera a conferência ("Confirmar
 * importação"): a carga fica PRONTA, com a trava de A.
 */
async function enviarPlanilha(pagina: Page, arquivo: string, rotulo: string): Promise<void> {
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
    await enviarPlanilha(pagina, arquivo, rotulo);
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

// ─── Desfazer, cancelar e varredura (1.4.36) ─────────────────────────────────
//
// Para pegar uma máquina "no meio" de um desfazer ou de um cancelamento sem
// depender da sorte, o roteiro segura uma tabela com uma trava exclusiva
// (`travarTabela`): quem precisa dela fica parado ali, com a posse viva,
// pelo tempo que o caso quiser. A varredura de cada servidor roda no máximo
// uma vez por minuto; cutucando B a cada 3 s por mais de 60 s, ela com
// certeza passou pela carga enquanto A a segurava.

/** O id do maior erro em Administração › Erros: os casos olham só os de depois. */
async function marcaDeErros(): Promise<number> {
  return Number((await queryOne<{ n: number }>(`select max(id) as n from erros_sistema`))?.n ?? 0);
}

/** Os erros gravados depois de `marca` (origem e mensagem). */
const errosDesde = (marca: number) =>
  query<{ origem: string; mensagem: string }>(
    `select origem, mensagem from erros_sistema where id > @p0 order by id`,
    [marca],
  );

/**
 * Segura `tabela` com uma trava exclusiva numa transação própria, até
 * `soltar`. `spid` é a sessão do SQL Server que segura (para achar quem
 * ficou esperando por ela). `tabela` é texto deste roteiro.
 */
async function travarTabela(
  tabela: string,
): Promise<{ spid: number; soltar: () => Promise<void> }> {
  const transacao = new sql.Transaction(await getPool());
  await transacao.begin();
  const resultado = await new sql.Request(transacao).query<{ spid: number }>(
    `select top (1) 1 as x from ${tabela} with (tablockx, holdlock);
     select @@spid as spid`,
  );
  const conjuntos = resultado.recordsets as unknown as { spid: number }[][];
  let solta = false;
  return {
    spid: Number(conjuntos[1]?.[0]?.spid),
    async soltar() {
      if (solta) return;
      solta = true;
      await transacao.commit().catch(() => transacao.rollback().catch(() => {}));
    },
  };
}

/**
 * Uma requisição qualquer a `lado` (a rota de server function sem id, que
 * responde 404 na hora): toda requisição dispara a varredura daquele servidor.
 */
async function cutucar(lado: Lado): Promise<void> {
  await fetch(`${LADOS[lado].base}/_serverFn/`, { signal: AbortSignal.timeout(5000) })
    .then((resposta) => resposta.text())
    .catch(() => {});
}

/** Cutuca `lado` a cada 3 s por `ms`: a varredura dele roda ao menos uma vez. */
async function cutucarPor(lados: Lado[], ms: number): Promise<void> {
  const fim = Date.now() + ms;
  while (Date.now() < fim) {
    await Promise.all(lados.map(cutucar));
    await esperar(3000);
  }
}

/** Espera `condicao` ficar verdadeira, conferindo a cada 500 ms, até `ms`. */
async function esperarQue(condicao: () => Promise<boolean>, ms: number): Promise<boolean> {
  const fim = Date.now() + ms;
  while (Date.now() < fim) {
    if (await condicao()) return true;
    await esperar(500);
  }
  return false;
}

/** Quantas vezes `evento` aparece na saída de `lado` depois do caractere `desde`. */
const contarEvento = (lado: Lado, evento: string, desde = 0) =>
  saidaDe(lado).slice(desde).split(`"evento":"${evento}"`).length - 1;

/**
 * Chama em `lado` a server function `funcao` com `{ auditId }`, montando o
 * pedido a partir da chamada de andamento que a tela fez (`{ importId }`).
 */
function chamarDesfazer(lado: Lado, cookie: string, carga: Carga, auditId: string) {
  const trocar = (texto: string) =>
    texto.replaceAll("importId", "auditId").replaceAll(carga.importId, auditId);
  return chamarComo(
    lado,
    cookie,
    { ...carga.pedido, caminho: trocar(carga.pedido.caminho), corpo: trocar(carga.pedido.corpo) },
    "desfazerImportacao",
  );
}

/** Aplica uma carga pela tela de A, até APLICADA. Devolve também a linha da Auditoria. */
async function aplicarCarga(
  pagina: Page,
  cookie: string,
  rotulo: string,
): Promise<{ carga: Carga; auditId: string }> {
  const carga = await iniciarCarga(pagina, rotulo);
  const fim = await acompanhar("b", cookie, carga);
  if (fim.status !== "APLICADA") throw new Error(`a carga ${rotulo} terminou ${fim.status}`);
  const audit = await queryOne<{ id: string }>(
    `select id from conexos_audit where import_id = @p0`,
    [carga.importId],
  );
  if (!audit) throw new Error(`a carga ${rotulo} não tem linha na Auditoria`);
  return { carga, auditId: audit.id };
}

const lerAuditoria = (auditId: string) =>
  queryOne<{ desfeito_em: Date | null; desfeito_por: string | null }>(
    `select desfeito_em, desfeito_por from conexos_audit where id = @p0`,
    [auditId],
  );

const CASOS_DESFAZER: Caso[] = [
  {
    nome: "Desfazer clicado em A e em B ao mesmo tempo: um desfaz, o outro recebe a recusa de 'já está sendo desfeita'",
    async rodar({ cookie, pagina }) {
      const antes = await contarConexos();
      const { carga, auditId } = await aplicarCarga(pagina, cookie, "d1");
      await largarTela(pagina);
      const erros = await marcaDeErros();
      // `produtos` preso: quem ganhar fica parado no meio do desfazer (depois
      // de apagar os conexos), e o outro chega com ele ainda rodando.
      const trava = await travarTabela("produtos");
      let respostas: { status: number; corpo: string }[] = [];
      try {
        const pedidos = Promise.all([
          chamarDesfazer("a", cookie, carga, auditId),
          chamarDesfazer("b", cookie, carga, auditId),
        ]);
        await esperar(10_000);
        await trava.soltar();
        respostas = await pedidos;
      } finally {
        await trava.soltar();
      }
      const recusas = respostas.filter((resposta) => resposta.corpo.includes("sendo desfeita"));
      diga(
        recusas.length === 1,
        "um dos dois recebeu a recusa 'já está sendo desfeita'",
        respostas
          .map((resposta) => `${resposta.status} ${resposta.corpo.slice(0, 300)}`)
          .join(" | "),
      );
      const outra = respostas.find((resposta) => !resposta.corpo.includes("sendo desfeita"));
      diga(
        outra?.status === 200 && !outra.corpo.includes("recusa"),
        "o outro desfez",
        `${outra?.status} ${outra?.corpo.slice(0, 300)}`,
      );
      diga(!(await lerCarga(carga.importId)), "a carga sumiu (o desfazer terminou)");
      diga(!!(await lerAuditoria(auditId))?.desfeito_em, "a Auditoria marca a carga como desfeita");
      const depois = await contarConexos();
      diga(depois === antes, "a base voltou ao que era", `antes ${antes}, depois ${depois}`);
      const novos = await errosDesde(erros);
      diga(novos.length === 0, "nenhum erro em Administração › Erros", JSON.stringify(novos));
    },
  },
  {
    nome: "desfazer DESFAZENDO vivo em A: a varredura de B não o retoma; A morre e B retoma depois do prazo e termina",
    async rodar({ cookie, pagina }) {
      const antes = await contarConexos();
      const { carga, auditId } = await aplicarCarga(pagina, cookie, "d2");
      await largarTela(pagina);
      const erros = await marcaDeErros();
      const trava = await travarTabela("produtos");
      try {
        // O desfazer de A fica parado em `produtos`, com a posse viva.
        void chamarDesfazer("a", cookie, carga, auditId).catch(() => {});
        const tomou = await esperarQue(async () => {
          const estado = await lerCarga(carga.importId);
          return estado?.status === "DESFAZENDO" && !!estado.dono?.startsWith("no-a:");
        }, 60_000);
        diga(tomou, "A está desfazendo (DESFAZENDO, com A como dono)");
        const desdeB = saidaDe("b").length;
        await cutucarPor(["b"], 70_000);
        const durante = await lerCarga(carga.importId);
        diga(
          durante?.status === "DESFAZENDO" && !!durante.dono?.startsWith("no-a:"),
          "depois de mais de um minuto de varreduras, a carga continua de A",
          JSON.stringify(durante),
        );
        diga(
          contarEvento("b", "importacao.desfazer_retomado.inicio", desdeB) === 0,
          "B não retomou o desfazer de A",
        );

        // A morre no meio: B só retoma depois que a posse de A vence.
        const restante = Number((await lerCarga(carga.importId))?.restante_ms ?? 0);
        const morte = Date.now();
        await matar("a");
        await trava.soltar();
        const vistos: { t: number; dono: string | null }[] = [];
        const terminou = await esperarQue(async () => {
          await cutucar("b");
          const estado = await lerCarga(carga.importId);
          vistos.push({ t: Date.now() - morte, dono: estado?.dono ?? null });
          return !estado;
        }, 5 * 60_000);
        const cedo = vistos.filter(
          (visto) => visto.t < restante - 1500 && !!visto.dono?.startsWith("no-b:"),
        );
        diga(
          cedo.length === 0,
          "enquanto a posse de A valia, B não tomou a carga",
          `${JSON.stringify(cedo.slice(0, 3))} (posse valia mais ${restante} ms)`,
        );
        diga(terminou, "B retomou e terminou o desfazer (a carga sumiu)");
        diga(
          contarEvento("b", "importacao.desfazer_retomado.inicio", desdeB) === 1,
          "B retomou uma vez só",
        );
        const auditoria = await lerAuditoria(auditId);
        diga(
          !!auditoria?.desfeito_em && auditoria.desfeito_por === "sistema",
          "a Auditoria marca a carga como desfeita pelo sistema",
          JSON.stringify(auditoria),
        );
        const depois = await contarConexos();
        diga(depois === antes, "a base voltou ao que era", `antes ${antes}, depois ${depois}`);
        const novos = await errosDesde(erros);
        diga(novos.length === 0, "nenhum erro em Administração › Erros", JSON.stringify(novos));
      } finally {
        await trava.soltar();
        if (!processos.a) await subir("a");
      }
    },
  },
  {
    nome: "a aplicação de A cai: o desfazer automático de A e a varredura de B disputam a carga, e só um desfaz",
    async rodar({ cookie, pagina }) {
      const antes = await contarConexos();
      const carga = await iniciarCarga(pagina, "d3");
      await esperarMeio(carga.importId);
      await largarTela(pagina);
      const desde = { a: saidaDe("a").length, b: saidaDe("b").length };
      const erros = await marcaDeErros();
      // `conexos` preso: o próximo lote da aplicação fica esperando. Derrubar
      // a sessão dele faz a aplicação falhar de verdade (o `catch` marca
      // ERRO_APLICACAO e chama o desfazer automático), e o desfazer fica
      // parado na conferência de conflitos, que lê `conexos`.
      const trava = await travarTabela("conexos");
      try {
        const caiu = await esperarQue(async () => {
          const presos = await query<{ sessao: number }>(
            `select session_id as sessao from sys.dm_exec_requests
              where blocking_session_id = @p0 and command like '%INSERT%'`,
            [trava.spid],
          );
          for (const { sessao } of presos)
            if (Number.isInteger(Number(sessao)))
              await execute(`kill ${Number(sessao)}`).catch(() => {});
          return (await lerCarga(carga.importId))?.status === "ERRO_APLICACAO";
        }, 120_000);
        diga(caiu, "a aplicação de A caiu (ERRO_APLICACAO)");
        // As duas varreduras passam pela carga enquanto o desfazer de A está
        // parado (a de A também: ela não pode tomar o desfazer de si mesma).
        await cutucarPor(["a", "b"], 70_000);
        const durante = await lerCarga(carga.importId);
        diga(
          durante?.status === "ERRO_APLICACAO" && !!durante.dono,
          "a carga continua ERRO_APLICACAO na tela, com um dono desfazendo",
          JSON.stringify(durante),
        );
      } finally {
        await trava.soltar();
      }
      const terminou = await esperarQue(async () => {
        await cutucar("b");
        return !(await lerCarga(carga.importId));
      }, 10 * 60_000);
      diga(terminou, "o desfazer automático terminou (a carga sumiu)");
      const inicios =
        contarEvento("a", "importacao.desfazer_automatico.inicio", desde.a) +
        contarEvento("b", "importacao.desfazer_automatico.inicio", desde.b);
      diga(inicios === 1, "um desfazer só começou (A ou B)", `${inicios} começaram`);
      const depois = await contarConexos();
      diga(depois === antes, "a base voltou ao que era", `antes ${antes}, depois ${depois}`);
      const novos = (await errosDesde(erros)).filter(
        (erro) => !erro.origem.startsWith("Importação › aplicar"),
      );
      diga(
        novos.length === 0,
        "além da queda da aplicação, nenhum erro em Administração › Erros",
        JSON.stringify(novos),
      );
    },
  },
  {
    nome: "cancelamento em A preso no meio + varredura de B: B não o termina e nada é apagado duas vezes",
    async rodar({ cookie, pagina }) {
      void cookie;
      const arquivo = await gerarPlanilha("c1");
      try {
        await enviarPlanilha(pagina, arquivo, "c1");
      } finally {
        await unlink(arquivo).catch(() => {});
      }
      const pronta = await queryOne<{ id: string }>(
        `select top (1) id from conexos_import where usuario = @p0 and status = 'PRONTA'
          order by criado_em desc`,
        [LOGIN],
      );
      if (!pronta) throw new Error("a carga não ficou PRONTA");
      const importId = pronta.id;
      const erros = await marcaDeErros();
      // As linhas de trabalho presas: o cancelamento de A para ao apagá-las.
      const trava = await travarTabela("conexos_import_linhas");
      let desdeB = 0;
      try {
        // "Cancelar" na conferência cancela a carga (pela tela, em A).
        await pagina.getByRole("button", { name: "Cancelar", exact: true }).click();
        const tomou = await esperarQue(async () => {
          const estado = await lerCarga(importId);
          return estado?.status === "CANCELANDO" && !!estado.dono?.startsWith("no-a:");
        }, 60_000);
        diga(tomou, "A está cancelando (CANCELANDO, com A como dono)");
        desdeB = saidaDe("b").length;
        await cutucarPor(["b"], 70_000);
        const durante = await lerCarga(importId);
        diga(
          durante?.status === "CANCELANDO" && !!durante.dono?.startsWith("no-a:"),
          "depois de mais de um minuto de varreduras, o cancelamento continua de A",
          JSON.stringify(durante),
        );
      } finally {
        await trava.soltar();
      }
      diga(
        await esperarQue(async () => !(await lerCarga(importId)), 120_000),
        "solta a tabela, A terminou o cancelamento (a carga sumiu)",
      );
      // Um cancelamento que B tivesse começado junto, preso na mesma tabela,
      // terminaria agora: só depois de soltá-la dá para dizer que não houve.
      await cutucarPor(["b"], 5000);
      diga(
        contarEvento("b", "importacao.cancelamentos_terminados", desdeB) === 0,
        "B não terminou (nem apagou junto) o cancelamento de A",
      );
      const novos = await errosDesde(erros);
      diga(novos.length === 0, "nenhum erro em Administração › Erros", JSON.stringify(novos));
      await largarTela(pagina);
    },
  },
];

// ─── Conferência com o SharePoint (1.4.36) ───────────────────────────────────
//
// A conferência roda em segundo plano na máquina que recebeu a planilha. Até a
// 1.4.35 a outra máquina decidia pela própria memória: mostrava como ERRO a
// conferência viva de A, aceitava uma segunda ao mesmo tempo ("uma por vez"
// só contava as suas), apagava `conferencias_sp` de A na recuperação do
// início, e não achava a planilha (no disco de A) quando a resposta das
// colunas caía nela.

/** Prefixo das server functions no build. */
const PREFIXO_FUNCOES = "/_serverFn/";

/**
 * Chama uma server function em `lado` como a tela faria: corpo e resposta no
 * formato do framework (seroval). Devolve o valor já decodificado.
 */
async function chamarFuncao<T>(
  lado: Lado,
  cookie: string,
  nome: string,
  dados?: unknown,
  metodo: "GET" | "POST" = "POST",
  cabecalhos: Record<string, string> = {},
): Promise<{ status: number; valor: T | null; corpo: string }> {
  const { fromCrossJSON, toJSONAsync } = await import("seroval");
  const carga =
    dados === undefined ? undefined : JSON.stringify(await toJSONAsync({ data: dados }));
  let caminho = `${PREFIXO_FUNCOES}${idDaFuncao(nome)}`;
  const headers: Record<string, string> = {
    "x-tsr-serverFn": "true",
    accept: "application/json",
    ...cabecalhos,
  };
  const init: RequestInit = { method: metodo, headers };
  if (metodo === "GET") {
    if (carga) caminho += `?payload=${encodeURIComponent(carga)}`;
  } else if (carga) {
    headers["content-type"] = "application/json";
    init.body = carga;
  }
  const resposta = await chamar(LADOS[lado].base, cookie, caminho, init);
  let valor: T | null = null;
  try {
    const bruto = fromCrossJSON(JSON.parse(resposta.corpo), { refs: new Map() }) as
      | { result?: T }
      | T;
    valor =
      bruto && typeof bruto === "object" && "result" in bruto
        ? ((bruto as { result: T }).result ?? null)
        : (bruto as T);
  } catch {
    // Corpo que não é do framework (erro do servidor): fica `null`.
  }
  return { status: resposta.status, valor, corpo: resposta.corpo };
}

/**
 * Monta uma planilha NO LAYOUT DO SHAREPOINT com os conexos da base, sem
 * divergências plantadas (título no topo, SUBTOTAL na linha 4, cabeçalho na 5,
 * coluna A vazia, percentuais em fração — o de `lib-sharepoint-teste.ts`).
 *
 * Em fluxo, do banco direto para o arquivo: `montarPlanilhaSharepoint` junta
 * os 168 mil conexos e a planilha inteira na memória, e passava de 3 GB — ao
 * lado dos dois servidores e do navegador, a máquina não aguentava.
 */
export async function montarPlanilhaLeve(
  destino: string,
  renomear: Record<string, string> = {},
): Promise<void> {
  const { consultarEmFluxo } = await import("../src/db/client");
  const { computeCalculados } = await import("../src/lib/conexos/calculados");
  const { buildApplies } = await import("../src/lib/conexos/columns-sql");
  const { CALC_IDS, FROM_INSUMOS, SELECT_CALCULADAS, SELECT_INSUMOS, insumosDaLinha } =
    await import("../src/lib/conexos/insumos-rf007");
  const { COLUNAS_SP } = await import("../src/lib/conexos/conferencia/colunas");
  const wb = new ExcelJS.stream.xlsx.WorkbookWriter({ filename: destino });
  const ws = wb.addWorksheet("owssvr");
  ws.addRow(["Direitos Conexos"]).commit();
  ws.addRow([]).commit();
  ws.addRow([]).commit();
  ws.addRow([null, 1, "=SUBTOTAL(9;...)"]).commit();
  ws.addRow([
    null,
    ...COLUNAS_SP.map((coluna) => renomear[coluna.aceitos[0]] ?? coluna.aceitos[0]),
  ]).commit();
  for await (const lote of consultarEmFluxo<Record<string, unknown>>(
    `select c.id as [_id], fn.nome as [_funcao], ${SELECT_INSUMOS}, ${SELECT_CALCULADAS}
       ${FROM_INSUMOS}${buildApplies([...CALC_IDS, "contratante"])} order by len(c.id), c.id`,
    [],
    { lote: 2000 },
  ))
    for (const registro of lote) {
      const insumos = insumosDaLinha(registro);
      const valores: Record<string, unknown> = {
        ...insumos,
        ...(computeCalculados(insumos) as unknown as Record<string, unknown>),
        id: Number(registro._id),
        funcao: registro._funcao,
      };
      ws.addRow([
        null,
        ...COLUNAS_SP.map((coluna) => {
          const valor = valores[coluna.campo];
          if (valor === null || valor === undefined) return null;
          if (coluna.tipo === "pct") return Number(valor) / 100;
          if (coluna.tipo === "data") return valor ? new Date(`${valor}T00:00:00Z`) : null;
          return valor;
        }),
      ]).commit();
    }
  ws.commit();
  await wb.commit();
}

/** As duas planilhas do SharePoint do roteiro, montadas da base uma vez só. */
let planilhasConferencia: { normal: Buffer; renomeada: Buffer } | null = null;
async function planilhasSharepoint() {
  if (planilhasConferencia) return planilhasConferencia;
  const { mkdtemp, readFile, rm } = await import("node:fs/promises");
  const pasta = await mkdtemp(join(tmpdir(), "e2e-dois-servidores-conf-"));
  try {
    const normal = join(pasta, "sharepoint.xlsx");
    const renomeada = join(pasta, "sharepoint-renomeado.xlsx");
    await montarPlanilhaLeve(normal);
    // Como em `verificar-conferencia-e2e.ts`: o sistema não reconhece a
    // coluna e a conferência para em COLUNAS.
    await montarPlanilhaLeve(renomeada, { "D.C. Original": "Valor DC original" });
    planilhasConferencia = { normal: await readFile(normal), renomeada: await readFile(renomeada) };
    return planilhasConferencia;
  } finally {
    await rm(pasta, { recursive: true, force: true }).catch(() => {});
  }
}

/** Envia a planilha à rota da conferência em `lado`. */
async function enviarConferencia(
  lado: Lado,
  cookie: string,
  bytes: Buffer,
  nome = "sharepoint.xlsx",
): Promise<{ status: number; id: string | null; corpo: string }> {
  const resposta = await chamar(LADOS[lado].base, cookie, "/api/conferencia/enviar", {
    method: "POST",
    headers: { "x-arquivo-nome": encodeURIComponent(nome) },
    body: new Uint8Array(bytes),
  });
  let id: string | null = null;
  try {
    id = (JSON.parse(resposta.corpo) as { id?: string }).id ?? null;
  } catch {
    // recusa em texto
  }
  return { status: resposta.status, id, corpo: resposta.corpo };
}

interface EstadoConferencia {
  status: string;
  mensagem: string | null;
  dono: string | null;
  colunas: string | null;
  resumo: string | null;
  arquivo_tmp: string | null;
  idade_ms: number;
  sp: number;
  arquivo: number;
  motivos: number;
  linhas: number;
}

const lerConferencia = (id: string) =>
  queryOne<EstadoConferencia>(
    `select c.status, c.mensagem, c.dono, c.colunas, c.resumo, c.arquivo_tmp,
            datediff_big(millisecond, c.criado_em, sysdatetimeoffset()) as idade_ms,
            (select count(*) from conferencias_sp s where s.conferencia_id = c.id) as sp,
            (select count(*) from conferencias_arquivo f where f.conferencia_id = c.id) as arquivo,
            (select count(*) from conferencias_motivos m where m.conferencia_id = c.id) as motivos,
            (select count(*) from conferencias_linhas l where l.conferencia_id = c.id) as linhas
       from conferencias c where c.id = @p0`,
    [id],
  );

const EM_ANDAMENTO_CONF = new Set(["LENDO", "COMPARANDO"]);

/**
 * Espera a conferência sair de LENDO/COMPARANDO, chamando `aCada` (as leituras
 * em B) a cada 2 s enquanto ela roda. Devolve o estado final.
 */
async function esperarConferencia(
  id: string,
  aCada: (estado: EstadoConferencia) => Promise<void> = async () => {},
  limiteMs = 15 * 60_000,
): Promise<EstadoConferencia | null> {
  const limite = Date.now() + limiteMs;
  for (;;) {
    const estado = await lerConferencia(id);
    if (!estado || !EM_ANDAMENTO_CONF.has(estado.status) || Date.now() > limite) return estado;
    await aCada(estado);
    await esperar(2000);
  }
}

/** O resultado comparável de uma conferência (sem a comparação com a anterior). */
async function resultadoDe(id: string): Promise<string> {
  const estado = await lerConferencia(id);
  const resumo = estado?.resumo ? (JSON.parse(estado.resumo) as Record<string, unknown>) : {};
  delete resumo.anterior;
  return JSON.stringify({ resumo, motivos: estado?.motivos, linhas: estado?.linhas });
}

/** O resultado da conferência que rodou sem interferência (o caso 1). */
let resultadoDeUmaMaquina: string | null = null;

/** Apaga as conferências e as escolhas de coluna do roteiro. */
async function limparConferencias(): Promise<void> {
  // A conferência leva junto área temporária, motivos, linhas e planilha.
  await execute(`delete from conferencias where usuario = @p0`, [LOGIN]);
  await execute(`delete from conferencias_colunas where escolhido_por = @p0`, [LOGIN]);
}

/** Espera nenhuma conferência do roteiro estar rodando (para o caso seguinte). */
async function esperarConferenciasDoRoteiro(): Promise<void> {
  const limite = Date.now() + 15 * 60_000;
  while (Date.now() < limite) {
    const viva = await queryOne<{ n: number }>(
      `select count(*) as n from conferencias
        where usuario = @p0 and status in ('LENDO', 'COMPARANDO')
          and dono is not null and vivo_ate > sysdatetimeoffset()`,
      [LOGIN],
    ).catch(() => null);
    if (!Number(viva?.n)) return;
    await esperar(3000);
  }
}

const CASOS_CONFERENCIA: Caso[] = [
  {
    nome: "conferência rodando em A, lista/detalhe lidos em B: em andamento, nunca ERRO",
    async rodar({ cookie }) {
      const { normal } = await planilhasSharepoint();
      const envio = await enviarConferencia("a", cookie, normal);
      diga(envio.status === 200 && !!envio.id, "A aceitou a conferência", envio.corpo);
      if (!envio.id) return;
      let leituras = 0;
      const erradas: string[] = [];
      let donoDeA = true;
      const fim = await esperarConferencia(envio.id, async (estado) => {
        if (!estado.dono?.startsWith("no-a:")) donoDeA = false;
        const lista = await chamarFuncao<{ id: string; status: string }[]>(
          "b",
          cookie,
          "listarConferencias",
          undefined,
          "GET",
        );
        const detalhe = await chamarFuncao<{ status: string; mensagem: string | null }>(
          "b",
          cookie,
          "obterConferencia",
          { id: envio.id },
        );
        // Só vale o que B disse enquanto ela ainda rodava (lido depois).
        const depois = await lerConferencia(envio.id!);
        if (!depois || !EM_ANDAMENTO_CONF.has(depois.status)) return;
        leituras++;
        const naLista = lista.valor?.find((item) => item.id === envio.id)?.status;
        if (naLista !== estado.status && naLista !== depois.status)
          erradas.push(`lista: ${naLista ?? lista.corpo.slice(0, 200)}`);
        if (detalhe.valor?.status !== estado.status && detalhe.valor?.status !== depois.status)
          erradas.push(`detalhe: ${detalhe.valor?.status ?? detalhe.corpo.slice(0, 200)}`);
      });
      diga(
        leituras >= 3,
        "B leu lista e detalhe várias vezes durante a conferência",
        `${leituras}`,
      );
      diga(donoDeA, "a conferência ficou com dono de A o tempo todo");
      diga(
        erradas.length === 0,
        "B mostrou a conferência em andamento, nunca ERRO",
        erradas.slice(0, 5).join("; "),
      );
      diga(fim?.status === "PRONTA", "a conferência terminou PRONTA", JSON.stringify(fim));
      // A limpeza vem logo DEPOIS de gravar PRONTA (no `finally`): espera um pouco.
      diga(
        await esperarQue(async () => {
          const agora = await lerConferencia(envio.id!);
          return Number(agora?.sp) === 0 && Number(agora?.arquivo) === 0;
        }, 30_000),
        "e apagou a área temporária e a planilha guardada",
      );
      const naLista = await chamarFuncao<{ id: string; status: string }[]>(
        "b",
        cookie,
        "listarConferencias",
        undefined,
        "GET",
      );
      diga(
        naLista.valor?.find((item) => item.id === envio.id)?.status === "PRONTA",
        "B a mostra PRONTA no fim",
      );
      if (fim?.status === "PRONTA") resultadoDeUmaMaquina = await resultadoDe(envio.id);
    },
  },
  {
    nome: "segunda conferência pedida em B enquanto A roda: recusada pela regra uma por vez",
    async rodar({ cookie }) {
      const { normal } = await planilhasSharepoint();
      const envio = await enviarConferencia("a", cookie, normal);
      diga(envio.status === 200 && !!envio.id, "A aceitou a primeira", envio.corpo);
      if (!envio.id) return;
      const rodando = await lerConferencia(envio.id);
      diga(
        !!rodando && EM_ANDAMENTO_CONF.has(rodando.status),
        "a primeira está rodando em A",
        JSON.stringify(rodando?.status),
      );
      const segunda = await enviarConferencia("b", cookie, normal);
      diga(
        segunda.status === 409 && /Já há uma conferência em andamento/.test(segunda.corpo),
        "B recusou a segunda (409, já há uma em andamento)",
        `${segunda.status} ${segunda.corpo.slice(0, 200)}`,
      );
      const fim = await esperarConferencia(envio.id);
      diga(fim?.status === "PRONTA", "a primeira terminou PRONTA", JSON.stringify(fim?.status));
      await esperarConferenciasDoRoteiro();
      // Terminada a primeira, B aceita (a regra não ficou presa).
      const terceira = await enviarConferencia("b", cookie, normal);
      diga(terceira.status === 200, "terminada a de A, B aceita uma nova", terceira.corpo);
      if (terceira.id) await esperarConferencia(terceira.id);
      await limparConferencias();
    },
  },
  {
    nome: "B sobe durante conferência de A: conferencias_sp intacta e resultado igual ao de uma máquina",
    async rodar({ cookie, pagina }) {
      const { normal } = await planilhasSharepoint();
      // B sobe ANTES (leva segundos) e não recebe requisição nenhuma até a
      // hora: a primeira requisição é a que dispara a recuperação dele. A tela
      // aberta em B (desde a verificação da sessão) sai antes: ao ver B
      // voltar, ela reconectaria e dispararia a recuperação cedo demais.
      await largarTela(pagina);
      await resubir("b");
      const envio = await enviarConferencia("a", cookie, normal);
      diga(envio.status === 200 && !!envio.id, "A aceitou a conferência", envio.corpo);
      if (!envio.id) return;
      const id = envio.id;
      // Espera a área temporária começar a encher.
      for (let i = 0; i < 120; i++) {
        const estado = await lerConferencia(id);
        if (!estado || !EM_ANDAMENTO_CONF.has(estado.status) || estado.sp > 0) break;
        await esperar(500);
      }
      // A recuperação só olha o que tem mais de 1 minuto, e esta conferência
      // termina em menos que isso: o roteiro a envelhece (só `criado_em`; a
      // posse e o resto ficam como A gravou).
      await execute(
        `update conferencias set criado_em = dateadd(minute, -2, criado_em) where id = @p0`,
        [id],
      );
      const antes = await lerConferencia(id);
      diga(
        !!antes && EM_ANDAMENTO_CONF.has(antes.status) && antes.sp > 0,
        "envelhecida, a conferência ainda roda em A, com a área temporária enchendo",
        JSON.stringify({ status: antes?.status, sp: antes?.sp, idade: antes?.idade_ms }),
      );
      // Contraprova: uma conferência de dono MORTO (processo 0 de A, prazo
      // vencido há tempo, criada há 2 h), com área temporária. A mesma
      // passada da recuperação de B tem de recuperá-la — senão os "não
      // tocou" abaixo poderiam passar por B simplesmente não ter rodado.
      const morta = `conf-e2e-morta-${Date.now().toString(36)}`;
      await execute(
        `insert into conferencias (id, usuario, alcance, status, andamento, criado_em, dono, vivo_ate)
         values (@p0, @p1, 'BASE', 'COMPARANDO', '{"fase":"Comparando os valores"}',
                 dateadd(hour, -2, sysdatetimeoffset()), 'no-a:0:morto0',
                 dateadd(hour, -1, sysdatetimeoffset()));
         insert into conferencias_sp (conferencia_id, ordem, conexo_id, valores)
         values (@p0, 1, '1', '{}'), (@p0, 2, '2', '{}')`,
        [morta, LOGIN],
      );
      const desdeB = saidaDe("b").length;
      await chamarFuncao("b", cookie, "listarConferencias", undefined, "GET");
      // A recuperação roda em segundo plano em B (que acabou de subir e ainda
      // carrega os módulos): espera a passada dela chegar à de dono morto.
      await esperarQue(async () => (await lerConferencia(morta))?.status === "ERRO", 20_000);
      const depois = await lerConferencia(id);
      diga(
        !!depois && depois.status !== "ERRO",
        "depois da recuperação de B, não virou ERRO",
        JSON.stringify({ status: depois?.status, mensagem: depois?.mensagem }),
      );
      // Se ainda roda, a área temporária só pode ter crescido.
      diga(
        !!depois && !!antes && (!EM_ANDAMENTO_CONF.has(depois.status) || depois.sp >= antes.sp),
        "conferencias_sp intacta",
        `antes ${antes?.sp}, depois ${depois?.sp} (${depois?.status})`,
      );
      const controle = await lerConferencia(morta);
      diga(
        controle?.status === "ERRO" && Number(controle.sp) === 0,
        "a mesma passada de B recuperou a de dono morto (ERRO, área temporária apagada)",
        JSON.stringify({ status: controle?.status, sp: controle?.sp }),
      );
      const logB = saidaDe("b").slice(desdeB);
      diga(
        logB.includes("conferencia.interrompidas_recuperadas") && logB.includes(morta),
        "quem a recuperou foi B (está no log de B)",
      );
      diga(!logB.includes(id), "B não recuperou (nem tocou) a conferência de A");
      const fim = await esperarConferencia(id);
      diga(fim?.status === "PRONTA", "a conferência terminou PRONTA", JSON.stringify(fim?.status));
      const resultado = await resultadoDe(id);
      diga(
        resultadoDeUmaMaquina !== null && resultado === resultadoDeUmaMaquina,
        "resultado igual ao da conferência sem interferência",
        resultadoDeUmaMaquina === null
          ? "sem referência: rode junto com o caso 'rodando em A'"
          : `${resultado.slice(0, 300)} ≠ ${resultadoDeUmaMaquina.slice(0, 300)}`,
      );
      await limparConferencias();
    },
  },
  {
    nome: "conferência para em COLUNAS em A, colunas respondidas em B: conclui",
    async rodar({ cookie }) {
      const { renomeada } = await planilhasSharepoint();
      const envio = await enviarConferencia("a", cookie, renomeada, "sharepoint-renomeado.xlsx");
      diga(envio.status === 200 && !!envio.id, "A aceitou a conferência", envio.corpo);
      if (!envio.id) return;
      const id = envio.id;
      const parada = await esperarConferencia(id, async () => {}, 5 * 60_000);
      diga(parada?.status === "COLUNAS", "parou em COLUNAS", JSON.stringify(parada?.status));
      if (parada?.status !== "COLUNAS") return;
      diga(parada.arquivo === 1, "a planilha ficou guardada no banco");
      // B é outra máquina: o disco de A não existe para ela. Some com o que A
      // deixou no disco (até a 1.4.35, `arquivo_tmp`).
      if (parada.arquivo_tmp) await unlink(parada.arquivo_tmp).catch(() => {});
      const faltando =
        (JSON.parse(parada.colunas ?? "{}") as { faltando?: string[] }).faltando ?? [];
      diga(faltando.length === 1, "falta uma coluna", JSON.stringify(faltando));
      const resposta = await chamarFuncao<{ ok: boolean }>("b", cookie, "responderColunas", {
        id,
        escolhas: Object.fromEntries(faltando.map((campo) => [campo, "Valor DC original"])),
      });
      diga(resposta.valor?.ok === true, "B aceitou a resposta das colunas", resposta.corpo);
      const fim = await esperarConferencia(id);
      diga(
        fim?.status === "PRONTA",
        "a conferência concluiu (PRONTA)",
        JSON.stringify({ status: fim?.status, mensagem: fim?.mensagem }),
      );
      // A limpeza vem logo DEPOIS de gravar PRONTA (no `finally`): espera um pouco.
      diga(
        await esperarQue(async () => {
          const agora = await lerConferencia(envio.id!);
          return Number(agora?.sp) === 0 && Number(agora?.arquivo) === 0;
        }, 30_000),
        "e apagou a área temporária e a planilha guardada",
      );
      await limparConferencias();
    },
  },
];

// ─── Zerar carga e recálculo pendente (1.4.36) ───────────────────────────────
//
// Zerar a carga APAGA os dados: o roteiro não a executa de verdade. Planta a
// linha de `tarefas_avulsas` exatamente como A a deixaria (EXECUTANDO, com
// dono e prazo) e confere o que B faz com ela. A recuperação de B roda no
// máximo uma vez por minuto: o roteiro cutuca B por mais que isso.

const CHAVE_ZERAR = "zerar-dados-da-carga";

const lerZeragem = () =>
  queryOne<{ status: string; dono: string | null; restante_ms: number | null }>(
    `select status, dono, datediff_big(millisecond, sysdatetimeoffset(), vivo_ate) as restante_ms
       from tarefas_avulsas where chave = @p0`,
    [CHAVE_ZERAR],
  );

/** Planta uma zeragem EXECUTANDO de `dono` com a posse valendo `ms` a partir de agora. */
async function plantarZeragem(dono: string, ms: number): Promise<void> {
  await execute(`delete from tarefas_avulsas where chave = @p0`, [CHAVE_ZERAR]);
  await execute(
    `insert into tarefas_avulsas (chave, status, processo, usuario, usuario_nome, dono, vivo_ate)
     values (@p0, N'EXECUTANDO', N'e2e', @p1, N'E2E', @p2, dateadd(millisecond, @p3, sysdatetimeoffset()))`,
    [CHAVE_ZERAR, LOGIN, dono, ms],
  );
}

const CASOS_ZERAGEM: Caso[] = [
  {
    nome: "zeragem rodando em A, B sobe: continua EXECUTANDO com o dono de A (e a recuperação de B funciona de fato)",
    async rodar({ pagina }) {
      await largarTela(pagina);
      try {
        await plantarZeragem("no-a:1:xxxxxx", 30 * 60_000);
        await resubir("b");
        await cutucarPor(["b"], 15_000);
        const depois = await lerZeragem();
        diga(
          depois?.status === "EXECUTANDO" && depois.dono === "no-a:1:xxxxxx",
          "B subiu e a zeragem de A continua EXECUTANDO, com o dono de A",
          JSON.stringify(depois),
        );
        // A importação segue travada: a trava é ter uma zeragem EXECUTANDO.
        diga(depois?.status === "EXECUTANDO", "a importação segue travada pela zeragem");
        // Contraprova: com a posse vencida, a MESMA recuperação de B a marca
        // FALHOU (senão o "continua EXECUTANDO" acima poderia ser vazio).
        await execute(
          `update tarefas_avulsas set vivo_ate = dateadd(minute, -1, sysdatetimeoffset()) where chave = @p0`,
          [CHAVE_ZERAR],
        );
        const falhou = await esperarQue(async () => {
          await cutucar("b");
          return (await lerZeragem())?.status === "FALHOU";
        }, 150_000);
        diga(falhou, "vencida a posse, a recuperação de B a marca FALHOU");
      } finally {
        await execute(`delete from tarefas_avulsas where chave = @p0`, [CHAVE_ZERAR]);
      }
    },
  },
  {
    nome: "A morre no meio da zeragem: B só a marca FALHOU depois do prazo",
    async rodar() {
      try {
        // Posse de A valendo 15 s (o prazo do roteiro é 20 s).
        await plantarZeragem("no-a:1:xxxxxx", 15_000);
        const restante = Number((await lerZeragem())?.restante_ms ?? 0);
        const inicio = Date.now();
        const vistos: { t: number; status: string | null }[] = [];
        const falhou = await esperarQue(async () => {
          await cutucar("b");
          const estado = await lerZeragem();
          vistos.push({ t: Date.now() - inicio, status: estado?.status ?? null });
          return estado?.status === "FALHOU";
        }, 150_000);
        const cedo = vistos.filter(
          (visto) => visto.t < restante - 1500 && visto.status !== "EXECUTANDO",
        );
        diga(
          cedo.length === 0,
          "enquanto a posse valia, B deixou EXECUTANDO",
          JSON.stringify(cedo),
        );
        diga(falhou, "vencido o prazo, B marcou FALHOU", JSON.stringify(vistos.slice(-2)));
      } finally {
        await execute(`delete from tarefas_avulsas where chave = @p0`, [CHAVE_ZERAR]);
      }
    },
  },
  {
    nome: "recálculo pendente com as duas subindo juntas: atendido uma vez só",
    async rodar({ pagina }) {
      const motivo = "e2e dois servidores - recalculo";
      await largarTela(pagina);
      await Promise.all([matar("a"), matar("b")]);
      try {
        await execute(`delete from recalculos_pendentes where motivo = @p0`, [motivo]);
        await execute(`insert into recalculos_pendentes (motivo) values (@p0)`, [motivo]);
        await Promise.all([subir("a"), subir("b")]);
        // A primeira requisição de cada servidor dispara o atendimento, ao mesmo tempo.
        await Promise.all([cutucar("a"), cutucar("b")]);
        const atendido = await esperarQue(
          async () =>
            Number(
              (
                await queryOne<{ n: number }>(
                  `select count(*) as n from recalculos_pendentes where motivo = @p0`,
                  [motivo],
                )
              )?.n,
            ) === 0,
          10 * 60_000,
        );
        diga(atendido, "o pedido foi atendido e apagado");
        await esperar(3000);
        const inicios =
          contarEvento("a", "recalculo_pendente.inicio") +
          contarEvento("b", "recalculo_pendente.inicio");
        diga(inicios === 1, "um recálculo só começou (A ou B)", `${inicios} começaram`);
      } finally {
        await execute(`delete from recalculos_pendentes where motivo = @p0`, [motivo]);
      }
    },
  },
];

// ─── Exportação (1.4.36) ─────────────────────────────────────────────────────
//
// Até a 1.4.35 a exportação em segundo plano vivia num `Map` do processo e num
// arquivo da pasta temporária LOCAL: lista, download e cancelamento só
// funcionavam na máquina que a gerou, e "uma geração por vez" valia por
// processo. Agora a tarefa e o arquivo (em partes de 4 MB) ficam no banco.

/** Segunda pessoa do roteiro (a regra é uma exportação em andamento por pessoa). */
const LOGIN_2 = "e2e-dois-servidores-2";

/** Colunas pedidas, como a tela mandaria. */
const COLUNAS_EXPORTACAO = [
  { id: "id", header: "ID" },
  { id: "tipoObra", header: "Tipo de obra" },
  { id: "produto", header: "Obra" },
  { id: "participante", header: "Participante" },
  { id: "funcao", header: "Forma de Participação" },
  { id: "origemDespesa", header: "Origem da Despesa" },
  { id: "contratante", header: "Contratante" },
  { id: "numeroContrato", header: "Número do contrato" },
];

/** ID começando por 2 a 6: perto de 50 mil conexos na base de desenvolvimento. */
const FILTRO_50_MIL = {
  id: {
    kind: "compound",
    logic: "OR",
    exprs: ["2", "3", "4", "5", "6"].map((valor) => ({ kind: "text", op: "starts", value: valor })),
  },
};
const contarFiltro50Mil = async () =>
  Number(
    (
      await queryOne<{ n: number }>(
        `select count(*) as n from conexos where left(id, 1) in ('2', '3', '4', '5', '6')`,
      )
    )?.n ?? 0,
  );

interface Exportacao {
  id: string;
  situacao: string;
  linhas: number;
  total: number;
  bytes: number;
  erro: string;
  baixada: boolean;
}

async function pedirExportacao(
  lado: Lado,
  cookie: string,
  filtros: Record<string, unknown>,
): Promise<Exportacao> {
  const resposta = await chamarFuncao<Exportacao>(lado, cookie, "iniciarExportacaoConexos", {
    colunas: COLUNAS_EXPORTACAO,
    search: "",
    sort: null,
    filters: filtros,
    customColTypes: {},
  });
  if (!resposta.valor?.id)
    throw new Error(`exportação recusada em ${lado}: ${resposta.status} ${resposta.corpo}`);
  return resposta.valor;
}

async function listarExportacoes(lado: Lado, cookie: string): Promise<Exportacao[]> {
  const resposta = await chamarFuncao<Exportacao[]>(
    lado,
    cookie,
    "listarExportacoesConexos",
    undefined,
    "GET",
  );
  return resposta.valor ?? [];
}

/** Lista em `lado` a cada segundo até a exportação `id` cair numa de `situacoes`. */
async function esperarExportacao(
  lado: Lado,
  cookie: string,
  id: string,
  situacoes: string[],
  ms: number,
): Promise<Exportacao | null> {
  const fim = Date.now() + ms;
  while (Date.now() < fim) {
    const achada = (await listarExportacoes(lado, cookie)).find((uma) => uma.id === id);
    if (achada && situacoes.includes(achada.situacao)) return achada;
    await esperar(1000);
  }
  return null;
}

/** Baixa em `lado`, em fluxo para o disco. */
async function baixarExportacao(
  lado: Lado,
  cookie: string,
  id: string,
  destino: string,
): Promise<{ status: number; bytes: number; tamanhoDeclarado: number }> {
  const { createWriteStream } = await import("node:fs");
  const { stat } = await import("node:fs/promises");
  const { Readable } = await import("node:stream");
  const { pipeline } = await import("node:stream/promises");
  const resposta = await fetch(
    `${LADOS[lado].base}/api/conexos/exportacao?id=${encodeURIComponent(id)}`,
    { headers: { cookie, origin: LADOS[lado].base, "sec-fetch-site": "same-origin" } },
  );
  if (resposta.status !== 200 || !resposta.body)
    return { status: resposta.status, bytes: 0, tamanhoDeclarado: 0 };
  await pipeline(
    Readable.fromWeb(resposta.body as import("node:stream/web").ReadableStream),
    createWriteStream(destino),
  );
  return {
    status: resposta.status,
    bytes: (await stat(destino)).size,
    tamanhoDeclarado: Number(resposta.headers.get("content-length") ?? -1),
  };
}

/** Linhas da aba Conexos do arquivo baixado (as duas do cabeçalho inclusas). */
async function linhasDaPlanilha(caminho: string): Promise<number> {
  const leitor = new ExcelJS.stream.xlsx.WorkbookReader(caminho, {
    entries: "emit",
    sharedStrings: "cache",
    styles: "ignore",
    worksheets: "emit",
  });
  let contagem = 0;
  for await (const aba of leitor) {
    if ((aba as unknown as { name: string }).name !== "Conexos") continue;
    for await (const _linha of aba) contagem++;
  }
  return contagem;
}

/** A segunda pessoa, com uma sessão aberta direto no banco. */
async function segundaPessoa(): Promise<{ cookie: string }> {
  const bcrypt = await import("bcryptjs");
  const { nanoid } = await import("nanoid");
  const { createHash, randomBytes } = await import("node:crypto");
  await apagarSegundaPessoa();
  const id = nanoid();
  await execute(
    `insert into managed_users (id, name, email, login, password_hash, profile_id, active, ad_sync, must_change_password, created_at, updated_at)
     values (@p0, 'E2E dois servidores 2', '', @p1, @p2, 'system-admin', 1, 0, 0, @p3, @p3)`,
    [id, LOGIN_2, await bcrypt.hash(randomBytes(16).toString("hex"), 4), new Date()],
  );
  const token = randomBytes(48).toString("base64url");
  await execute(`insert into sessions (token, user_id, expira_em) values (@p0, @p1, @p2)`, [
    createHash("sha256").update(token, "utf8").digest("hex"),
    id,
    new Date(Date.now() + 2 * 60 * 60_000),
  ]);
  return { cookie: `sg_sessao=${token}` };
}

async function apagarSegundaPessoa(): Promise<void> {
  await execute(
    `delete from sessions where user_id in (select id from managed_users where login = @p0)`,
    [LOGIN_2],
  );
  await execute(`delete from managed_users where login = @p0`, [LOGIN_2]);
}

/** Espera o roteiro não ter exportação em andamento e apaga as dele. */
async function limparExportacoes(): Promise<void> {
  const fim = Date.now() + 10 * 60_000;
  while (Date.now() < fim) {
    const viva = await queryOne<{ n: number }>(
      `select count(*) as n from exportacoes
        where situacao in ('GERANDO', 'CANCELANDO') and dono is not null and vivo_ate > sysdatetimeoffset()`,
    ).catch(() => null);
    if (!Number(viva?.n)) break;
    await esperar(2000);
  }
  await execute(`delete from exportacoes where login in (@p0, @p1)`, [LOGIN, LOGIN_2]).catch(
    () => {},
  );
}

const CASOS_EXPORTACAO: Caso[] = [
  {
    nome: "exportação de 50 mil linhas pedida em A, listada e baixada em B: o arquivo tem as linhas",
    async rodar({ cookie, pagina }) {
      await largarTela(pagina);
      await limparExportacoes();
      const esperadas = await contarFiltro50Mil();
      diga(esperadas > 40_000, `o filtro pega ${esperadas} conexos (perto de 50 mil)`);
      const pedida = await pedirExportacao("a", cookie, FILTRO_50_MIL);
      const listada = await esperarExportacao(
        "b",
        cookie,
        pedida.id,
        ["GERANDO", "PRONTA"],
        30_000,
      );
      diga(!!listada, "B lista a exportação pedida em A", "não apareceu na lista de B");
      if (!listada) return;
      const pronta = await esperarExportacao(
        "b",
        cookie,
        pedida.id,
        ["PRONTA", "ERRO"],
        15 * 60_000,
      );
      diga(
        pronta?.situacao === "PRONTA" && pronta.linhas === esperadas,
        `B a vê PRONTA com ${pronta?.linhas} linhas`,
        JSON.stringify(pronta),
      );
      const destino = join(tmpdir(), `e2e-exportacao-${pedida.id}.xlsx`);
      try {
        const baixada = await baixarExportacao("b", cookie, pedida.id, destino);
        diga(
          baixada.status === 200 && baixada.bytes === pronta?.bytes,
          `B entrega o arquivo (${baixada.bytes} bytes, ${pronta?.bytes} no banco)`,
          JSON.stringify(baixada),
        );
        const linhas = await linhasDaPlanilha(destino);
        diga(
          linhas === esperadas + 2,
          `o arquivo abre e tem as ${esperadas} linhas`,
          `${linhas - 2}`,
        );
        const depois = (await listarExportacoes("a", cookie)).find((uma) => uma.id === pedida.id);
        diga(depois?.baixada === true, "A a vê baixada", JSON.stringify(depois));
        // Contraprova: outro id não sai, nem em B.
        const outro = await baixarExportacao("b", cookie, "nao-existe", `${destino}.x`);
        diga(outro.status === 404, "id que não existe: 404 em B", String(outro.status));
      } finally {
        await unlink(destino).catch(() => {});
      }
      await limparExportacoes();
    },
  },
  {
    nome: "cancelar em B a exportação gerando em A: CANCELADA em até 70 s, e A para",
    async rodar({ cookie, pagina }) {
      await largarTela(pagina);
      await limparExportacoes();
      const marca = await marcaDeErros();
      const pedida = await pedirExportacao("a", cookie, {});
      const gerando = await esperarQue(async () => {
        const linha = await queryOne<{ situacao: string; dono: string | null; linhas: number }>(
          `select situacao, dono, linhas from exportacoes where id = @p0`,
          [pedida.id],
        ).catch(() => null);
        return linha?.situacao === "GERANDO" && !!linha.dono?.startsWith(`${LADOS.a.nome}:`);
      }, 60_000);
      diga(gerando, "A está gerando (dono é A)");
      await esperar(5000);
      const inicio = Date.now();
      const cancelou = await chamarFuncao("b", cookie, "cancelarExportacaoConexos", {
        id: pedida.id,
      });
      diga(
        cancelou.status === 200,
        "B aceita o cancelamento",
        `${cancelou.status} ${cancelou.corpo}`,
      );
      const cancelada = await esperarExportacao(
        "b",
        cookie,
        pedida.id,
        ["CANCELADA", "PRONTA", "ERRO"],
        120_000,
      );
      const segundos = Math.round((Date.now() - inicio) / 1000);
      diga(
        cancelada?.situacao === "CANCELADA" && segundos <= 70,
        `CANCELADA em ${segundos} s`,
        JSON.stringify(cancelada),
      );
      const linha = await queryOne<{ dono: string | null; partes: number }>(
        `select e.dono, (select count(*) from exportacoes_arquivo a where a.exportacao_id = e.id) as partes
           from exportacoes e where e.id = @p0`,
        [pedida.id],
      ).catch(() => null);
      diga(
        !linha?.dono && Number(linha?.partes) === 0,
        "sem dono e sem arquivo guardado",
        JSON.stringify(linha),
      );
      const erros = (await errosDesde(marca)).filter((erro) => /xporta/.test(erro.origem));
      diga(erros.length === 0, "nada em Administração › Erros", JSON.stringify(erros));
      await limparExportacoes();
    },
  },
  {
    nome: "cancelar com o id de outra pessoa: a exportação continua e fica PRONTA",
    async rodar({ cookie, pagina }) {
      await largarTela(pagina);
      await limparExportacoes();
      const outra = await segundaPessoa();
      try {
        const pedida = await pedirExportacao("a", cookie, {});
        const gerando = await esperarQue(async () => {
          const linha = await queryOne<{ situacao: string; dono: string | null }>(
            `select situacao, dono from exportacoes where id = @p0`,
            [pedida.id],
          );
          return linha?.situacao === "GERANDO" && !!linha.dono?.startsWith(`${LADOS.a.nome}:`);
        }, 60_000);
        diga(gerando, "A está gerando");
        // Em A, a mesma máquina que gera: o atalho local também não pode parar.
        const [emA, emB] = await Promise.all([
          chamarFuncao("a", outra.cookie, "cancelarExportacaoConexos", { id: pedida.id }),
          chamarFuncao("b", outra.cookie, "cancelarExportacaoConexos", { id: pedida.id }),
        ]);
        diga(emA.status === 200 && emB.status === 200, "os pedidos de cancelar respondem");
        await esperar(15_000);
        const depois = await queryOne<{ situacao: string }>(
          `select situacao from exportacoes where id = @p0`,
          [pedida.id],
        );
        diga(
          depois?.situacao === "GERANDO" || depois?.situacao === "PRONTA",
          `15 s depois continua ${depois?.situacao}`,
        );
        const pronta = await esperarExportacao(
          "a",
          cookie,
          pedida.id,
          ["PRONTA", "ERRO", "CANCELADA"],
          15 * 60_000,
        );
        diga(pronta?.situacao === "PRONTA", "e termina PRONTA", JSON.stringify(pronta));
        // Contraprova: a dona cancela de verdade (a chamada funciona).
        const pedida2 = await pedirExportacao("a", cookie, {});
        await chamarFuncao("b", cookie, "cancelarExportacaoConexos", { id: pedida2.id });
        const cancelada = await esperarExportacao(
          "a",
          cookie,
          pedida2.id,
          ["CANCELADA", "PRONTA", "ERRO"],
          120_000,
        );
        diga(cancelada?.situacao === "CANCELADA", "a própria pessoa cancela: CANCELADA");
      } finally {
        await limparExportacoes();
        await apagarSegundaPessoa();
      }
    },
  },
  {
    nome: "duas exportações (pessoas diferentes) pedidas em A e B: geram uma depois da outra",
    async rodar({ cookie, pagina }) {
      await largarTela(pagina);
      await limparExportacoes();
      const outra = await segundaPessoa();
      try {
        const [primeira, segunda] = await Promise.all([
          pedirExportacao("a", cookie, FILTRO_50_MIL),
          pedirExportacao("b", outra.cookie, FILTRO_50_MIL),
        ]);
        const ids = [primeira.id, segunda.id];
        let juntas = 0;
        let umaEsperando = false;
        const viuGerando = new Set<string>();
        const fim = Date.now() + 20 * 60_000;
        let prontas = 0;
        while (Date.now() < fim) {
          const linhas = await query<{ id: string; situacao: string }>(
            `select id, situacao from exportacoes where id in (@p0, @p1)`,
            ids,
          );
          const gerando = linhas.filter((uma) => uma.situacao === "GERANDO");
          for (const uma of gerando) viuGerando.add(uma.id);
          if (gerando.length > 1) juntas++;
          if (gerando.length === 1 && linhas.some((uma) => uma.situacao === "NA_FILA"))
            umaEsperando = true;
          prontas = linhas.filter((uma) => uma.situacao === "PRONTA").length;
          if (linhas.every((uma) => ["PRONTA", "ERRO", "CANCELADA"].includes(uma.situacao))) break;
          // As telas das duas pessoas acompanham, cada uma num lado.
          await Promise.all([listarExportacoes("b", cookie), listarExportacoes("a", outra.cookie)]);
          await esperar(300);
        }
        diga(umaEsperando, "enquanto uma gerava, a outra esperava NA_FILA");
        diga(juntas === 0, "nunca duas gerando ao mesmo tempo", `${juntas} amostras com duas`);
        diga(
          viuGerando.size === 2 && prontas === 2,
          "as duas geraram e ficaram PRONTAS",
          `${prontas} prontas`,
        );
      } finally {
        await limparExportacoes();
        await apagarSegundaPessoa();
      }
    },
  },
  {
    nome: "exportação de 168 mil linhas baixada em B: a memória do processo não passa de +100 MB",
    async rodar({ cookie, pagina }) {
      await largarTela(pagina);
      await limparExportacoes();
      const total = Number(
        (await queryOne<{ n: number }>(`select count(*) as n from conexos`))?.n ?? 0,
      );
      const pedida = await pedirExportacao("a", cookie, {});
      const pronta = await esperarExportacao(
        "a",
        cookie,
        pedida.id,
        ["PRONTA", "ERRO"],
        30 * 60_000,
      );
      diga(
        pronta?.situacao === "PRONTA" && pronta.linhas === total,
        `PRONTA com ${pronta?.linhas} linhas (${Math.round((pronta?.bytes ?? 0) / 1048576)} MB)`,
        JSON.stringify(pronta),
      );
      // Contraprova de que a medida significa algo: o arquivo tem mais de uma
      // parte (na base de desenvolvimento, 168 mil linhas dão cerca de 8 MB).
      diga((pronta?.bytes ?? 0) > 4 * 1048576, "o arquivo passa de uma parte de 4 MB");
      if (pronta?.situacao !== "PRONTA") return;
      const destino = join(tmpdir(), `e2e-exportacao-${pedida.id}.xlsx`);
      const desde = saidaDe("b").length;
      try {
        const baixada = await baixarExportacao("b", cookie, pedida.id, destino);
        diga(
          baixada.status === 200 && baixada.bytes === pronta?.bytes,
          `B entregou ${baixada.bytes} bytes`,
        );
        await esperar(1000);
        const registro = saidaDe("b")
          .slice(desde)
          .split("\n")
          .find((linha) => linha.includes(`"evento":"exportacao.baixada"`));
        const dados = registro
          ? (JSON.parse(registro.slice(registro.indexOf("{"))) as Record<string, number>)
          : null;
        const subiu = dados ? dados.rssPicoMb - dados.rssInicioMb : Number.NaN;
        diga(
          !!dados && dados.partes === Math.ceil((pronta?.bytes ?? 0) / (4 * 1048576)),
          `saiu do banco em ${dados?.partes} partes de 4 MB`,
          registro ?? "",
        );
        diga(
          dados !== null && subiu <= 100,
          `memória de B durante o download: ${dados?.rssInicioMb} → pico ${dados?.rssPicoMb} MB (+${subiu} MB)`,
          registro ?? "sem o registro exportacao.baixada na saída de B",
        );
        // Com 8 MB, montar o arquivo inteiro na memória também caberia em
        // +100 MB: a prova que separa os dois é um arquivo de 100 MB plantado
        // no banco (25 partes), baixado em B.
        const plantada = `e2e-${Date.now().toString(36)}`;
        const parte = Buffer.alloc(4 * 1048576, 7);
        const dono = await queryOne<{ user_id: string }>(
          `select user_id from exportacoes where id = @p0`,
          [pedida.id],
        );
        await execute(
          `insert into exportacoes (id, user_id, login, situacao, bytes, consulta, colunas, terminada_em)
           values (@p0, @p1, @p2, N'PRONTA', @p3, N'{}', N'[]', sysdatetimeoffset())`,
          [plantada, dono?.user_id, LOGIN, 25 * parte.length],
        );
        for (let numero = 0; numero < 25; numero++)
          await execute(
            `insert into exportacoes_arquivo (exportacao_id, parte, conteudo) values (@p0, @p1, @p2)`,
            [plantada, numero, parte],
          );
        const desdeGrande = saidaDe("b").length;
        const grande = await baixarExportacao("b", cookie, plantada, `${destino}.grande`);
        await unlink(`${destino}.grande`).catch(() => {});
        await esperar(1000);
        const linhaGrande = saidaDe("b")
          .slice(desdeGrande)
          .split("\n")
          .find((linha) => linha.includes(`"evento":"exportacao.baixada"`));
        const medidaGrande = linhaGrande
          ? (JSON.parse(linhaGrande.slice(linhaGrande.indexOf("{"))) as Record<string, number>)
          : null;
        const subiuGrande = medidaGrande
          ? medidaGrande.rssPicoMb - medidaGrande.rssInicioMb
          : Number.NaN;
        diga(
          grande.bytes === 25 * parte.length && subiuGrande <= 100,
          `arquivo de 100 MB baixado em B: ${medidaGrande?.rssInicioMb} → pico ${medidaGrande?.rssPicoMb} MB (+${subiuGrande} MB)`,
          `${grande.bytes} bytes; ${linhaGrande ?? "sem registro"}`,
        );
      } finally {
        await unlink(destino).catch(() => {});
        await limparExportacoes();
      }
    },
  },
];

// ─── Presença e avisos em tempo real (1.4.36) ────────────────────────────────
// Até a 1.4.35 a presença (quem está em qual célula) e os avisos por SSE
// viviam na memória de cada processo: com duas máquinas, cada uma via metade
// das pessoas, dizia "livre" sobre célula ocupada na outra, e o aviso de
// coluna ou de permissão só chegava a quem estava conectado na mesma máquina.

/** Um evento recebido pelo canal SSE, com o instante da chegada. */
interface EventoRecebido {
  evento: string;
  dados: string;
  em: number;
}

/**
 * Abre o canal de eventos (`/api/eventos`) em `lado` com a sessão `cookie` e
 * guarda o que chega. `fechar` derruba a conexão.
 */
async function ouvirEventos(lado: Lado, cookie: string) {
  const controle = new AbortController();
  const recebidos: EventoRecebido[] = [];
  const resposta = await fetch(`${LADOS[lado].base}/api/eventos`, {
    headers: { cookie, accept: "text/event-stream" },
    signal: controle.signal,
  });
  if (resposta.status !== 200 || !resposta.body)
    throw new Error(`canal de eventos em ${lado} respondeu ${resposta.status}`);
  const leitor = resposta.body.getReader();
  const decodificador = new TextDecoder();
  void (async () => {
    let resto = "";
    try {
      for (;;) {
        const { value, done } = await leitor.read();
        if (done) break;
        resto += decodificador.decode(value, { stream: true });
        let fim: number;
        while ((fim = resto.indexOf("\n\n")) >= 0) {
          const bloco = resto.slice(0, fim);
          resto = resto.slice(fim + 2);
          let evento = "";
          const dados: string[] = [];
          for (const linha of bloco.split("\n")) {
            if (linha.startsWith("event: ")) evento = linha.slice(7);
            else if (linha.startsWith("data: ")) dados.push(linha.slice(6));
          }
          if (evento) recebidos.push({ evento, dados: dados.join("\n"), em: Date.now() });
        }
      }
    } catch {
      // Abortado por `fechar`.
    }
  })();
  return { recebidos, fechar: () => controle.abort() };
}

/** Espera chegar um evento `nome` (depois de `desde`) que satisfaça `filtro`. */
async function esperarEvento(
  recebidos: EventoRecebido[],
  nome: string,
  desde: number,
  ms: number,
  filtro: (dados: string) => boolean = () => true,
): Promise<EventoRecebido | null> {
  const fim = Date.now() + ms;
  for (;;) {
    const achado = recebidos.find((um) => um.evento === nome && um.em >= desde && filtro(um.dados));
    if (achado) return achado;
    if (Date.now() >= fim) return null;
    await esperar(100);
  }
}

const PERFIL_PONTE = "E2E dois servidores ponte";

const CASOS_PRESENCA_EVENTOS: Caso[] = [
  {
    nome: "presença: usuário 1 em A ocupa a célula, usuário 2 em B a vê ocupada em até 12 s",
    async rodar({ cookie, pagina }) {
      // A tela do roteiro está aberta em B como o usuário 1 e daria sinal de
      // vida "sem célula" a cada 10 s, soltando a célula que ele ocupa em A.
      await largarTela(pagina);
      const segunda = await segundaPessoa();
      const linha = await queryOne<{ id: string }>(`select top (1) id from conexos order by id`);
      if (!linha) throw new Error("sem conexo na base");
      const celula = { conexoId: linha.id, colId: "papel" };
      const usuario1 = await queryOne<{ id: string }>(
        `select id from managed_users where login = @p0`,
        [LOGIN],
      );
      const gravarEmB = () =>
        chamarFuncao<unknown>("b", segunda.cookie, "updateConexoFields", {
          id: celula.conexoId,
          patch: {},
          celula: celula.colId,
        });
      type Resposta = { estado: { celulas: { userId: string }[] }; recusada: boolean };
      const ouvinte = await ouvirEventos("b", segunda.cookie);
      try {
        // Contraprova: antes de A ocupar, a célula está livre para B.
        const livre = await chamarFuncao<Resposta>("b", segunda.cookie, "sincronizarPresenca", {
          celula,
        });
        diga(
          livre.valor?.recusada === false,
          "antes, a célula está livre para o usuário 2 em B",
          livre.corpo.slice(0, 300),
        );
        await chamarFuncao("b", segunda.cookie, "sincronizarPresenca", { celula: null });
        const gravacaoLivre = await gravarEmB();
        diga(
          gravacaoLivre.status === 200,
          "e a gravação dele nela não é recusada",
          `${gravacaoLivre.status} ${gravacaoLivre.corpo.slice(0, 300)}`,
        );

        const desde = Date.now();
        const ocupou = await chamarFuncao<Resposta>("a", cookie, "sincronizarPresenca", { celula });
        diga(ocupou.valor?.recusada === false, "o usuário 1 ocupou a célula em A", ocupou.corpo);
        const aviso = await esperarEvento(
          ouvinte.recebidos,
          EVENTO_PRESENCA_E2E,
          desde,
          12_000,
          // A célula nas mãos do USUÁRIO 1. Esperado ANTES de qualquer sinal
          // do usuário 2 em B: o estado que o próprio B monta e anuncia num
          // sinal também traria a célula, e não provaria nada sobre a ponte.
          (dados) =>
            (JSON.parse(dados) as { celulas: { conexoId: string; userId: string }[] }).celulas.some(
              (uma) => uma.conexoId === celula.conexoId && uma.userId === usuario1?.id,
            ),
        );
        diga(
          aviso !== null,
          `o canal do usuário 2 em B recebeu a presença de A em ${aviso ? aviso.em - desde : "—"} ms`,
        );

        let recusouEm = -1;
        while (Date.now() - desde <= 12_000) {
          const tentativa = await gravarEmB();
          if (tentativa.status === 409 && tentativa.corpo.includes("está editando")) {
            recusouEm = Date.now() - desde;
            break;
          }
          await esperar(500);
        }
        diga(
          recusouEm >= 0,
          `B recusa a gravação do usuário 2 na célula (donoDaCelula) em ${recusouEm} ms`,
          "não recusou em 12 s",
        );
        const pedido = await chamarFuncao<Resposta>("b", segunda.cookie, "sincronizarPresenca", {
          celula,
        });
        diga(
          pedido.valor?.recusada === true,
          "e não entrega a célula ao usuário 2 em B",
          pedido.corpo.slice(0, 300),
        );
        // A saída de A também chega: a célula volta a ficar livre em B.
        await chamarFuncao("a", cookie, "sairDaPresenca", {});
        const solta = await chamarFuncao<Resposta>("b", segunda.cookie, "sincronizarPresenca", {
          celula,
        });
        diga(
          solta.valor?.recusada === false,
          "o usuário 1 saiu em A: a célula volta a estar livre em B",
          solta.corpo.slice(0, 300),
        );
      } finally {
        ouvinte.fechar();
        await chamarFuncao("a", cookie, "sairDaPresenca", {}).catch(() => {});
        await chamarFuncao("b", segunda.cookie, "sairDaPresenca", {}).catch(() => {});
        await apagarSegundaPessoa();
      }
    },
  },
  {
    nome: "presença: a mesma célula pedida em A e em B ao mesmo tempo fica com um só",
    async rodar({ cookie, pagina }) {
      // O sinal "sem célula" da tela do roteiro (usuário 1, em B) não pode
      // cair no meio de uma rodada.
      await largarTela(pagina);
      const segunda = await segundaPessoa();
      const linha = await queryOne<{ id: string }>(`select top (1) id from conexos order by id`);
      if (!linha) throw new Error("sem conexo na base");
      type Resposta = { recusada: boolean };
      const RODADAS = 20;
      let certas = 0;
      let ganhouA = 0;
      const erradas: string[] = [];
      try {
        for (let rodada = 0; rodada < RODADAS; rodada++) {
          // Uma célula nova por rodada: ninguém a tem antes.
          const celula = { conexoId: linha.id, colId: `e2eCorrida${rodada}` };
          const [deA, deB] = await Promise.all([
            chamarFuncao<Resposta>("a", cookie, "sincronizarPresenca", { celula }),
            chamarFuncao<Resposta>("b", segunda.cookie, "sincronizarPresenca", { celula }),
          ]);
          const donos = await queryOne<{ n: number }>(
            `select count(*) as n from presenca where celula = @p0`,
            [JSON.stringify([celula.conexoId, celula.colId])],
          );
          const umSo =
            deA.valor !== null &&
            deB.valor !== null &&
            deA.valor.recusada !== deB.valor.recusada &&
            Number(donos?.n) === 1;
          if (umSo) certas++;
          else
            erradas.push(
              `rodada ${rodada}: A=${deA.status}/${deA.valor?.recusada} B=${deB.status}/${deB.valor?.recusada} linhas=${donos?.n}`,
            );
          if (deA.valor?.recusada === false) ganhouA++;
        }
        diga(
          certas === RODADAS,
          `${certas}/${RODADAS} rodadas com exatamente um dono e o outro recusado (A ganhou ${ganhouA})`,
          erradas.slice(0, 5).join("; "),
        );
      } finally {
        await chamarFuncao("a", cookie, "sairDaPresenca", {}).catch(() => {});
        await chamarFuncao("b", segunda.cookie, "sairDaPresenca", {}).catch(() => {});
        await apagarSegundaPessoa();
      }
    },
  },
  {
    nome: "aviso: coluna criada em A chega ao cliente conectado em B em até 5 s",
    async rodar({ cookie }) {
      const nomeTecnico = `e2e_ponte_${Date.now().toString(36)}`;
      const ouvinteB = await ouvirEventos("b", cookie);
      let colunaId: string | null = null;
      try {
        // Contraprova: nada de coluna chega a B enquanto ninguém mexe.
        const antes = Date.now();
        const espontaneo = await esperarEvento(ouvinteB.recebidos, EVENTO_COLUNAS_E2E, antes, 3000);
        diga(espontaneo === null, "sem mudança, B não recebe aviso de coluna");

        const desde = Date.now();
        const criada = await chamarFuncao<{ id: string }>("a", cookie, "criarColunaUsuario", {
          technicalName: nomeTecnico,
          label: "E2E ponte",
          type: "numero",
          entidade: "MANUTENCAO_CONEXOS",
        });
        colunaId = criada.valor?.id ?? null;
        diga(!!colunaId, "a coluna foi criada em A", criada.corpo.slice(0, 300));
        const aviso = await esperarEvento(ouvinteB.recebidos, EVENTO_COLUNAS_E2E, desde, 5000);
        diga(
          aviso !== null,
          `o cliente em B recebeu o aviso em ${aviso ? aviso.em - desde : "—"} ms`,
          "não chegou em 5 s",
        );
        // E veio pela tabela, gravado por A (B não publicou nada).
        const gravado = await queryOne<{ origem: string }>(
          `select top (1) origem from eventos where evento = @p0 order by id desc`,
          [EVENTO_COLUNAS_E2E],
        ).catch(() => null);
        diga(
          !!gravado?.origem.startsWith(`${LADOS.a.nome}:`),
          "o evento está em `eventos` com a origem de A",
          String(gravado?.origem),
        );
      } finally {
        ouvinteB.fechar();
        if (colunaId)
          await chamarFuncao("a", cookie, "removerColunaUsuario", { id: colunaId }).catch(() => {});
        await execute(`delete from conexos_colunas_usuario where nome_tecnico = @p0`, [
          nomeTecnico,
        ]).catch(() => {});
      }
    },
  },
  {
    nome: "aviso: permissão alterada em A avisa a sessão em B em até 5 s",
    async rodar({ cookie }) {
      const { nanoid } = await import("nanoid");
      const segunda = await segundaPessoa();
      await execute(`delete from access_profiles where name = @p0`, [PERFIL_PONTE]);
      const perfilId = nanoid();
      await execute(
        `insert into access_profiles (id, name, description, permissions, is_system, created_at, updated_at)
         values (@p0, @p1, N'roteiro de dois servidores', N'["conexos.visualizar"]', 0, @p2, @p2)`,
        [perfilId, PERFIL_PONTE, new Date()],
      );
      await execute(`update managed_users set profile_id = @p0 where login = @p1`, [
        perfilId,
        LOGIN_2,
      ]);
      const ouvinteB = await ouvirEventos("b", segunda.cookie);
      // Contraprova: o usuário 1 (outro perfil), também em B, NÃO deve receber.
      const ouvinteOutro = await ouvirEventos("b", cookie);
      try {
        const espontaneo = await esperarEvento(
          ouvinteB.recebidos,
          EVENTO_PERMISSOES_E2E,
          Date.now(),
          3000,
        );
        diga(espontaneo === null, "sem mudança, a sessão em B não recebe aviso de permissão");

        const desde = Date.now();
        const salvo = await chamarFuncao<{ id: string }>("a", cookie, "updateProfileAction", {
          id: perfilId,
          name: PERFIL_PONTE,
          description: "roteiro de dois servidores",
          permissions: ["conexos.visualizar", "conexos.editar"],
        });
        diga(salvo.valor?.id === perfilId, "o perfil foi alterado em A", salvo.corpo.slice(0, 300));
        const aviso = await esperarEvento(ouvinteB.recebidos, EVENTO_PERMISSOES_E2E, desde, 5000);
        diga(
          aviso !== null,
          `a sessão do usuário 2 em B foi avisada em ${aviso ? aviso.em - desde : "—"} ms`,
          "não chegou em 5 s",
        );
        await esperar(2500);
        diga(
          !ouvinteOutro.recebidos.some(
            (um) => um.evento === EVENTO_PERMISSOES_E2E && um.em >= desde,
          ),
          "e quem é de outro perfil, conectado em B, não recebeu",
        );
      } finally {
        ouvinteB.fechar();
        ouvinteOutro.fechar();
        await apagarSegundaPessoa();
        await execute(`delete from access_profiles where id = @p0`, [perfilId]).catch(() => {});
      }
    },
  },
];

// ─── Login (1.4.36) ──────────────────────────────────────────────────────────

/** Endereço de mentira (documentação, RFC 5737) que o roteiro faz passar por cliente. */
const IP_LOGIN_E2E = "203.0.113.77";
const IP_LOGIN_OUTRO_E2E = "203.0.113.78";

const CASOS_LOGIN: Caso[] = [
  {
    nome: "login: 20 senhas erradas alternando A e B com o mesmo IP, a 21ª é recusada nos dois",
    async rodar() {
      const tentar = async (lado: Lado, ip: string, indice: number) =>
        (
          await chamarFuncao<unknown>(
            lado,
            "",
            "loginAction",
            { username: `nao-existe-e2e-${indice}`, password: "errada" },
            "POST",
            { "x-forwarded-for": ip },
          )
        ).status;
      await execute(`delete from tentativas_login_ip where ip in (@p0, @p1)`, [
        IP_LOGIN_E2E,
        IP_LOGIN_OUTRO_E2E,
      ]);
      try {
        // Contraprova: enquanto não chega a 20, a recusa é "senha inválida" (403), não o limite.
        const antes: number[] = [];
        for (let i = 0; i < 20; i++) antes.push(await tentar(i % 2 ? "b" : "a", IP_LOGIN_E2E, i));
        diga(
          antes.every((status) => status === 403),
          "as 20 primeiras (alternando A e B) são recusadas como senha inválida (403)",
          antes.join(","),
        );
        const [contagem] = await query<{ falhas: number }>(
          `select falhas from tentativas_login_ip where ip = @p0`,
          [IP_LOGIN_E2E],
        );
        diga(
          contagem?.falhas === 20,
          "o banco contou 20 falhas, somando A e B",
          `${contagem?.falhas}`,
        );
        diga(
          (await tentar("a", IP_LOGIN_E2E, 21)) === 429,
          "a 21ª em A é recusada pelo limite (429)",
        );
        diga((await tentar("b", IP_LOGIN_E2E, 22)) === 429, "a 22ª em B também (429)");
        diga(
          (await tentar("b", IP_LOGIN_OUTRO_E2E, 23)) === 403,
          "outro IP não é afetado (403, e não 429)",
        );
        // Cabeçalho forjado: o servidor sobrescreve `x-sg-ip-direto`, então
        // vale a conexão real (loopback, que confia no XFF) e o balde contado
        // é o do XFF, não o "10.0.0.1" do cabeçalho.
        await execute(`delete from tentativas_login_ip where ip in (@p0, @p1)`, [
          IP_LOGIN_E2E,
          IP_LOGIN_OUTRO_E2E,
        ]);
        await chamarFuncao<unknown>(
          "a",
          "",
          "loginAction",
          { username: "nao-existe-e2e-forjado", password: "errada" },
          "POST",
          { "x-sg-ip-direto": "10.0.0.1", "x-forwarded-for": IP_LOGIN_E2E },
        );
        const baldes = (await query<{ ip: string }>(`select ip from tentativas_login_ip`)).map(
          (linha) => linha.ip,
        );
        diga(
          baldes.includes(IP_LOGIN_E2E) && !baldes.includes("10.0.0.1"),
          "x-sg-ip-direto forjado é sobrescrito: conta o balde do X-Forwarded-For",
          baldes.join(","),
        );
      } finally {
        await execute(`delete from tentativas_login_ip where ip in (@p0, @p1)`, [
          IP_LOGIN_E2E,
          IP_LOGIN_OUTRO_E2E,
        ]);
      }
    },
  },
];

// Backup diário e migrations (1.4.36): não passam pelos servidores, mas pelos
// scripts do instalador, chamados como as duas máquinas os chamariam. Os casos
// moram em verificar-backup-e2e.ts (`--duas-maquinas` roda só eles).
const CASOS_INSTALACAO: Caso[] = [
  {
    nome: "backup diário chamado nas duas máquinas ao mesmo tempo: um backup só, sem erro",
    rodar: () => casoBackupEmParalelo(diga),
  },
  {
    nome: "migrations pedidas pelas duas máquinas ao mesmo tempo: aplicadas uma vez",
    rodar: () => casoMigracoesEmParalelo(diga),
  },
];

// ─── Revisão final da 1.4.36 ─────────────────────────────────────────────────
//
// Estes casos chamam a rotina DESTE processo (como uma terceira máquina no
// mesmo banco): o que se confere é o SQL de verdade, no banco de verdade, sem
// depender de quando a recuperação de A ou B roda (no máximo a cada 5 min).

const CASOS_REVISAO_FINAL: Caso[] = [
  {
    nome: "conferência parada em COLUNAS há mais de 24 h expira (ERRO, planilha apagada); a recente fica",
    async rodar() {
      const { recuperar, MSG_COLUNAS_EXPIRADA } =
        await import("../src/lib/conexos/conferencia/recuperacao");
      const sufixo = Date.now().toString(36);
      const velha = `conf-e2e-colunas-velha-${sufixo}`;
      const nova = `conf-e2e-colunas-nova-${sufixo}`;
      // `dono` preenchido com `vivo_ate` nulo: sem dono vivo (sqlDonoVivo).
      const semPrazo = `conf-e2e-colunas-semprazo-${sufixo}`;
      try {
        for (const [id, horas, dono] of [
          [velha, 25, null],
          [nova, 2, null],
          [semPrazo, 25, "outro:1:semprz"],
        ] as const) {
          await execute(
            `insert into conferencias (id, usuario, alcance, status, criado_em, dono, vivo_ate)
             values (@p0, @p1, 'BASE', 'COLUNAS', dateadd(hour, -@p2, sysdatetimeoffset()), @p3, null);
             insert into conferencias_arquivo (conferencia_id, conteudo, nome)
             values (@p0, 0x504B0304, N'e2e.xlsx')`,
            [id, LOGIN, horas, dono],
          );
        }
        await recuperar();
        const [deVelha, deNova, deSemPrazo] = await Promise.all(
          [velha, nova, semPrazo].map(lerConferencia),
        );
        diga(
          deVelha?.status === "ERRO" &&
            deVelha.mensagem === MSG_COLUNAS_EXPIRADA &&
            Number(deVelha.arquivo) === 0,
          "a de 25 h virou ERRO, com a mensagem de expirada, e a planilha foi apagada",
          JSON.stringify({
            status: deVelha?.status,
            mensagem: deVelha?.mensagem,
            arquivo: deVelha?.arquivo,
          }),
        );
        diga(
          deNova?.status === "COLUNAS" && Number(deNova.arquivo) === 1,
          "a de 2 h continua em COLUNAS, com a planilha",
          JSON.stringify({ status: deNova?.status, arquivo: deNova?.arquivo }),
        );
        diga(
          deSemPrazo?.status === "ERRO" && Number(deSemPrazo.arquivo) === 0,
          "dono preenchido com vivo_ate nulo conta como sem dono vivo (também expirou)",
          JSON.stringify({ status: deSemPrazo?.status, arquivo: deSemPrazo?.arquivo }),
        );
      } finally {
        await execute(`delete from conferencias where id in (@p0, @p1, @p2)`, [
          velha,
          nova,
          semPrazo,
        ]);
      }
    },
  },
  {
    nome: "mesmo SG_NOME_INSTANCIA em dois processos vivos: avisado (log e um alerta por dia); o morto antes de subir não",
    async rodar() {
      const { procurarNomeDuplicado, reiniciarParaTestes } =
        await import("../src/lib/instancia-duplicada");
      const { nomeInstancia } = await import("../src/lib/instancia");
      const { prazoMs } = await import("../src/lib/trava-com-dono");
      const chave = `e2e-nome-duplicado-${Date.now().toString(36)}`;
      const outro = `${nomeInstancia()}:${process.pid + 1}:e2edup`;
      const plantar = (msAntes = 0) =>
        execute(
          `delete from tarefas_avulsas where chave = @p0;
           insert into tarefas_avulsas (chave, status, processo, usuario, usuario_nome, dono, vivo_ate)
           values (@p0, N'CONCLUIDA', N'e2e', @p1, N'E2E', @p2,
                   dateadd(millisecond, @p3, sysdatetimeoffset()))`,
          [chave, LOGIN, outro, prazoMs() - msAntes],
        );
      const alertas = () =>
        queryOne<{ n: number }>(
          `select count(*) as n from erros_sistema where origem = N'Instância' and detalhe like @p0`,
          [`%${outro}%`],
        ).then((linha) => Number(linha?.n ?? 0));
      try {
        // O processo antigo desta máquina pulsou e morreu ANTES de este subir.
        await plantar();
        await esperar(1500);
        reiniciarParaTestes();
        diga((await procurarNomeDuplicado()) === null, "a primeira passada só anota o relógio");
        diga(
          (await procurarNomeDuplicado()) === null,
          "o pulso de antes da primeira passada (processo morto) não é acusado",
        );
        // Renovado há 3 minutos: não é "vivo agora".
        await plantar(3 * 60_000);
        diga(
          (await procurarNomeDuplicado()) === null,
          "renovado há 3 min (antes da primeira passada) não é acusado",
        );
        // Agora um processo VIVO com o meu nome renova a posse.
        await plantar();
        const achado = await procurarNomeDuplicado();
        diga(achado === outro, "o vivo com o mesmo nome e outro pid é acusado", String(achado));
        diga((await alertas()) === 1, "um alerta em Administração › Erros");
        reiniciarParaTestes();
        await procurarNomeDuplicado();
        await plantar();
        await procurarNomeDuplicado();
        diga((await alertas()) === 1, "no mesmo dia, não grava um segundo alerta");
      } finally {
        await execute(`delete from tarefas_avulsas where chave = @p0`, [chave]);
        await execute(
          `delete from erros_sistema where origem = N'Instância' and detalhe like @p0`,
          [`%${outro}%`],
        );
      }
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
  ...CASOS_DESFAZER,
  ...CASOS_CONFERENCIA,
  ...CASOS_ZERAGEM,
  ...CASOS_EXPORTACAO,
  ...CASOS_PRESENCA_EVENTOS,
  ...CASOS_LOGIN,
  ...CASOS_INSTALACAO,
  ...CASOS_REVISAO_FINAL,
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
        await esperarConferenciasDoRoteiro();
        await limparConferencias().catch((falha) => console.log(`  · limpeza falhou: ${falha}`));
      }
    }
  } finally {
    await sessao?.navegador.close().catch(() => {});
    await Promise.all([matar("a"), matar("b")]);
    // Servidores fora: o que sobrou das cargas pode ser desfeito sem corrida.
    await limparCargas().catch((falha) => console.log(`  · limpeza falhou: ${falha}`));
    await limparConferencias().catch((falha) => console.log(`  · limpeza falhou: ${falha}`));
    await limparExportacoes().catch((falha) => console.log(`  · limpeza falhou: ${falha}`));
    await apagarSegundaPessoa().catch(() => {});
    await execute(`delete from access_profiles where name = @p0`, [PERFIL_PONTE]).catch(() => {});
    await execute(`delete from managed_users where login = @p0`, [LOGIN]).catch(() => {});
    await getPool().then((pool) => pool.close());
  }
  console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} falha(s).`);
  process.exit(falhas === 0 ? 0 : 1);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await principal();
