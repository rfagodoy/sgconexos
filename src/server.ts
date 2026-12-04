import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import {
  RESPOSTA_CORPO_ILEGIVEL,
  ehCorpoIlegivel,
  ehServerFnSemId,
  resumirErroDoFramework,
} from "./lib/borda-servidor";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import { CHAVE_NONCE, cspComNonce } from "./lib/csp-nonce";

// Nonce da CSP por requisição (1.4.32): ver `src/lib/csp-nonce.ts`.
const armazemDoNonce = new AsyncLocalStorage<string>();
(globalThis as Record<symbol, unknown>)[CHAVE_NONCE] = armazemDoNonce;

/**
 * Página HTML do build: troca a CSP padrão do `start-server.mjs` (sem script
 * inline nenhum) pela que libera só os scripts com o nonce desta requisição.
 * No servidor de desenvolvimento não: o Vite injeta scripts inline próprios.
 */
function comCspDaPagina(response: Response, nonce: string): Response {
  if (!import.meta.env.PROD) return response;
  if (!(response.headers.get("content-type") ?? "").includes("text/html")) return response;
  const headers = new Headers(response.headers);
  headers.set("Content-Security-Policy", cspComNonce(nonce));
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
import { renderErrorPage } from "./lib/error-page";
import { lerCookie, responderEventos } from "./lib/eventos/rota";
import { responderPlanilhaInconsistencias } from "./lib/conexos/rota-inconsistencias";
import { responderExportacaoConexos } from "./lib/conexos/rota-exportacao";
import { responderPlanilha } from "./lib/conexos/rota-planilha";
import { responderConferencia } from "./lib/conexos/conferencia/rota";
import { avisar } from "@/lib/aviso";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (modulo) =>
        (modulo as { default?: ServerEntry }).default ?? (modulo as unknown as ServerEntry),
    );
  }
  return serverEntryPromise;
}

function brandedErrorResponse(): Response {
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isCatastrophicSsrErrorBody(body: string, responseStatus: number): boolean {
  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return false;
  }

  if (!payload || Array.isArray(payload) || typeof payload !== "object") {
    return false;
  }

  const fields = payload as Record<string, unknown>;
  const expectedKeys = new Set(["message", "status", "unhandled"]);
  if (!Object.keys(fields).every((key) => expectedKeys.has(key))) {
    return false;
  }

  return (
    fields.unhandled === true &&
    fields.message === "HTTPError" &&
    (fields.status === undefined || fields.status === responseStatus)
  );
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(
  response: Response,
  request: Request,
): Promise<Response> {
  if (response.status < 500) return response;
  // Requisição abandonada pelo navegador (1.4.26): o 500 é só o eco da
  // desistência, e ninguém vai ler a resposta. Não é defeito.
  if (request.signal?.aborted) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isCatastrophicSsrErrorBody(body, response.status)) {
    return response;
  }

  const { registrarErro } = await import("./lib/log");
  await registrarErro(
    "Página (SSR)",
    consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`),
  );
  return brandedErrorResponse();
}

/**
 * Tipos que NUNCA se comprime, mesmo casando com `COMPRIMIVEL`.
 *
 * `text/event-stream` casa com o `text/` de `COMPRIMIVEL`, e comprimi-lo mata o
 * canal de avisos: `CompressionStream` junta bytes antes de emitir, então o
 * evento só sairia quando o buffer enchesse — num canal que manda ~20 bytes por
 * vez, isso é "nunca". Hoje a rota de eventos é atendida antes desta função e
 * não passaria por aqui; a exceção fica pelo dia em que alguém servir um stream
 * pelo caminho normal e for depurar por que o navegador não recebe nada.
 */
const NUNCA_COMPRIMIR = /^text\/event-stream/i;

/**
 * Tipos que valem comprimir. Imagem, PDF e zip já vêm comprimidos — passar
 * gzip por cima só gasta CPU e costuma AUMENTAR o tamanho.
 */
const COMPRIMIVEL = /^(?:text\/|application\/(?:json|javascript|xml|xhtml\+xml))/i;

/**
 * Abaixo disto o cabeçalho de gzip custa mais que o que ele economiza. Só vale
 * quando o tamanho é conhecido de antemão; resposta em streaming (sem
 * content-length) é comprimida sempre — é justamente onde estão as grandes.
 */
const MINIMO_PARA_COMPRIMIR = 1024;

/**
 * Comprime a resposta quando o cliente aceita.
 *
 * A grade de Conexos manda array de objetos: os 107 NOMES de coluna se repetem
 * em cada uma das 200 mil linhas. Medido sobre o payload real: 668 MB crus
 * contra 28 MB em gzip — 24x. Como é texto altamente repetitivo, a compressão
 * é de longe a maior relação ganho/esforço do caminho de dados.
 *
 * `CompressionStream` comprime o corpo EM FLUXO (`pipeThrough`), então o SSR em
 * streaming continua streaming — nada é acumulado em memória no servidor.
 */
function comprimir(request: Request, response: Response): Response {
  if (!response.body) return response;
  if (response.headers.get("content-encoding")) return response; // já veio comprimido
  if (!/\bgzip\b/i.test(request.headers.get("accept-encoding") ?? "")) return response;
  const tipo = response.headers.get("content-type") ?? "";
  if (NUNCA_COMPRIMIR.test(tipo)) return response;
  if (!COMPRIMIVEL.test(tipo)) return response;

  const tamanho = Number(response.headers.get("content-length") ?? NaN);
  if (Number.isFinite(tamanho) && tamanho < MINIMO_PARA_COMPRIMIR) return response;

  const headers = new Headers(response.headers);
  headers.set("content-encoding", "gzip");
  // O tamanho muda com a compressão; mantê-lo faria o cliente cortar o corpo.
  headers.delete("content-length");
  headers.append("vary", "accept-encoding");

  return new Response(response.body.pipeThrough(new CompressionStream("gzip")), {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/**
 * Gravação vinda de outro site é recusada antes de QUALQUER rota (1.4.30;
 * aqui desde a 1.4.31). Ver `src/lib/origem.ts`. Na 1.4.30 a conferência
 * era um middleware do roteador (`src/start.ts`), e as rotas de envio de
 * planilha — atendidas abaixo, antes do roteador — escapavam dela (teste de
 * invasão de 27/11/2026).
 */
async function recusaDeOrigem(request: Request): Promise<Response | null> {
  const { motivoDeRecusaDeOrigem, RECUSA_DE_ORIGEM } = await import("./lib/origem");
  const motivo = motivoDeRecusaDeOrigem(request.method, request.headers);
  if (!motivo) return null;
  const { registrarAviso } = await import("./lib/log");
  registrarAviso("Requisição de outra origem recusada", undefined, {
    motivo,
    caminho: new URL(request.url).pathname,
  });
  return new Response(RECUSA_DE_ORIGEM, {
    status: 403,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

/**
 * O cookie traz uma sessão válida? (1.4.31) Para o `start-server.mjs`, que lê
 * o corpo da requisição para a memória ANTES de a aplicação rodar: só com
 * sessão válida ele aceita um corpo grande. Até a 1.4.30 bastava o cookie
 * EXISTIR (`sg_sessao=x` liberava 64 MB, ou 200 MB nas rotas de envio), e os
 * envios anônimos voltavam a poder esgotar a memória (teste de invasão de
 * 27/11/2026). Banco fora do ar ou qualquer falha: `false` — fica o limite
 * pequeno, e a própria requisição recebe a recusa da aplicação.
 */
async function sessaoValida(cabecalhoCookie: string | null | undefined): Promise<boolean> {
  try {
    const { COOKIE_SESSAO, sessaoPorToken } = await import("./lib/auth/sessao");
    const token = lerCookie(cabecalhoCookie ?? null, COOKIE_SESSAO);
    if (!token) return false;
    return (await sessaoPorToken(token)) !== null;
  } catch {
    return false;
  }
}

// O TanStack escreve a pilha inteira a cada erro de server function (1.4.32):
// vira uma linha curta. O erro inesperado de verdade continua com a pilha em
// Administração › Erros, gravado pelo `registroDeErros` de `src/start.ts`.
const consoleErrorOriginal = console.error.bind(console);
console.error = (...argumentos: unknown[]) => {
  const resumo = resumirErroDoFramework(argumentos);
  if (resumo)
    process.stderr.write(`${resumo}
`);
  else consoleErrorOriginal(...argumentos);
};

/**
 * Corpo de server function ilegível (1.4.32): o framework responde 500 antes
 * do código da aplicação. É entrada inválida, 400. Só lê o corpo de um 500 de
 * `/_serverFn/`, que é raro.
 */
async function normalizarCorpoIlegivel(request: Request, response: Response): Promise<Response> {
  if (response.status !== 500) return response;
  if (!new URL(request.url).pathname.startsWith("/_serverFn/")) return response;
  if (!ehCorpoIlegivel(response.status, await response.clone().text())) return response;
  return new Response(RESPOSTA_CORPO_ILEGIVEL, {
    status: 400,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

export default {
  sessaoValida,
  async fetch(request: Request, env: unknown, ctx: unknown) {
    // Recálculo deixado por migração (fórmula do RF007 mudou). Roda uma vez por
    // processo, em segundo plano; esta requisição não espera por ele.
    void import("./lib/conexos/recalculo-pendente")
      .then((modulo) => modulo.atenderRecalculoPendente())
      .catch((erro) => avisar("recalculo_pendente.falhou", erro));
    // Conferência ou carga corrigida que ficou "em andamento" sem dono vivo
    // (1.4.1): grava como interrompida. Desde a 1.4.36 roda a cada 5 min no
    // máximo, e só numa máquina por vez (o prazo da outra pode vencer).
    void import("./lib/conexos/conferencia/recuperacao")
      .then((modulo) => modulo.recuperarInterrompidas())
      .catch((erro) => avisar("conferencia.recuperacao_falhou", erro));
    // Zerar os dados da carga que um processo anterior deixou "executando"
    // (1.4.7): vira FALHOU, para a importação destravar. Desde a 1.4.36 sem
    // dono vivo, e no máximo uma vez por minuto (o prazo da outra pode vencer).
    void import("./lib/admin/zerar-carga")
      .then((modulo) => modulo.recuperarZeragem())
      .catch((erro) => avisar("zerar_carga.recuperacao_falhou", erro));
    // Outro processo vivo com o mesmo SG_NOME_INSTANCIA (1.4.36): avisa no log
    // e em Administração › Erros. A primeira passada só anota o relógio; depois,
    // no máximo uma consulta por minuto, até avisar.
    void import("./lib/instancia-duplicada")
      .then((modulo) => modulo.conferirNomeDuplicado())
      .catch((erro) => avisar("instancia.conferencia_falhou", erro));
    // Banco numa versão mais nova que o sistema instalado (1.4.22): avisa no
    // log e em Administração › Erros. Uma vez por processo.
    void import("./db/versao-do-banco")
      .then((modulo) => modulo.avisarSeBancoMaisNovo())
      .catch((erro) => avisar("banco.versao_nao_conferida", erro));
    // Segredos de SSO e de e-mail ainda em texto puro no banco (1.4.23): cifra,
    // uma vez por processo, quando há chave no .env.
    void import("./lib/segredos")
      .then((modulo) => modulo.cifrarSegredosGravados())
      .catch((erro) => avisar("segredos.cifragem_falhou", erro));
    // Carga que caiu no meio e ainda segura a trava (1.4.3): o sistema a
    // desfaz e libera a importação. No máximo uma varredura por minuto.
    void import("./lib/conexos/import-recuperacao")
      .then((modulo) => modulo.varrerCargasPresas())
      .catch((erro) => avisar("importacao.recuperacao_falhou", erro));
    // Ponte dos avisos entre as máquinas (1.4.36): lê a tabela `eventos` a
    // cada 2 s e entrega aos conectados daqui o que a outra máquina publicou.
    // Uma vez por processo (as chamadas seguintes não fazem nada).
    void import("./lib/eventos/ponte-banco")
      .then((modulo) => modulo.iniciarPonte())
      .catch((erro) => avisar("eventos.ponte_nao_iniciou", erro));
    try {
      const origemRecusada = await recusaDeOrigem(request);
      if (origemRecusada) return origemRecusada;

      // `/_serverFn/` sem id (1.4.32): 404, sem passar pelo roteador das
      // páginas, que o transformava num 500 gravado em Administração › Erros.
      if (ehServerFnSemId(new URL(request.url).pathname))
        return new Response("Não encontrado.", {
          status: 404,
          headers: { "content-type": "text/plain; charset=utf-8" },
        });

      // O canal de eventos é atendido ANTES do roteador: a resposta fica aberta
      // por horas e não pode passar pela compressão abaixo. Devolve `null`
      // quando a requisição é qualquer outra coisa, que é o caso normal.
      const eventos = await responderEventos(request);
      if (eventos) return eventos;

      // A planilha de inconsistências (1.1.13) sai do disco, em fluxo, e já
      // vem zipada: passar pelo roteador a faria um valor serializado inteiro.
      const planilha = await responderPlanilhaInconsistencias(request);
      if (planilha) return planilha;

      // A planilha de Conexos gerada no servidor (1.4.27): idem.
      const exportacao = await responderExportacaoConexos(request);
      if (exportacao) return exportacao;

      // Envio da planilha da importação e download da planilha guardada na
      // Auditoria (1.1.15): o arquivo cru nos dois sentidos, sem passar por
      // um valor serializado.
      const arquivo = await responderPlanilha(request);
      if (arquivo) return arquivo;

      // Conferência com o SharePoint (1.1.15): envio da planilha e downloads.
      const conferencia = await responderConferencia(request);
      if (conferencia) return conferencia;

      const handler = await getServerEntry();
      const nonce = randomBytes(16).toString("base64");
      const response = await normalizarCorpoIlegivel(
        request,
        await armazemDoNonce.run(nonce, () => handler.fetch(request, env, ctx)),
      );
      return comprimir(
        request,
        comCspDaPagina(await normalizeCatastrophicSsrResponse(response, request), nonce),
      );
    } catch (error) {
      const { ehDesistencia, respostaDeDesistencia } = await import("./lib/requisicao");
      if (ehDesistencia(error, request)) return respostaDeDesistencia();
      const { registrarErro } = await import("./lib/log");
      await registrarErro("Servidor", error);
      return brandedErrorResponse();
    }
  },
};
