import http from "http";
import {
  readFileSync,
  existsSync,
  statSync,
  createReadStream,
  appendFileSync,
  mkdirSync,
  renameSync,
  readdirSync,
  unlinkSync,
} from "fs";
import { join, extname, resolve, sep } from "path";
import { fileURLToPath } from "url";
import { gzip } from "zlib";
import { Readable } from "stream";
import { promisify } from "util";
import { spawnSync } from "child_process";

// Heap suficiente para operações em massa (ex.: "Todos"/exportar/importar com
// 200k+ registros). O heap padrão do Node (~2 GB) estoura nesse volume, então
// re-executamos o processo com --max-old-space-size na primeira invocação.
// Ajuste via env HEAP_MB (padrão 8192 MB).
if (!process.env.__SG_HEAP_RAISED) {
  const heapMb = process.env.HEAP_MB || "8192";
  const res = spawnSync(
    process.execPath,
    [`--max-old-space-size=${heapMb}`, fileURLToPath(import.meta.url), ...process.argv.slice(2)],
    { stdio: "inherit", env: { ...process.env, __SG_HEAP_RAISED: "1" } },
  );
  process.exit(res.status ?? 0);
}

const gzipAsync = promisify(gzip);

const __dirname = fileURLToPath(new URL(".", import.meta.url));

// Carrega variáveis do .env
try {
  const env = readFileSync(join(__dirname, ".env"), "utf8");
  for (const line of env.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf("=");
    if (idx === -1) continue;
    const key = trimmed.slice(0, idx).trim();
    const val = trimmed.slice(idx + 1).trim();
    if (!(key in process.env)) process.env[key] = val;
  }
} catch {}

// ─── Log em arquivo com rotação ──────────────────────────────────────────────
// Sem isto, um erro de produção no cliente vive só no console e some quando a
// janela fecha — indiagnosticável no dia seguinte. Espelha console.log/warn/error em
// arquivos diários sob logs/, com rotação por tamanho. O stdout continua
// intacto (o serviço/NSSM ainda o vê).
const LOG_DIR = join(__dirname, "logs");
const MAX_LOG_BYTES = 10 * 1024 * 1024;
try {
  mkdirSync(LOG_DIR, { recursive: true });
} catch {}
function caminhoLogDoDia() {
  const agora = new Date();
  const dia = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, "0")}-${String(
    agora.getDate(),
  ).padStart(2, "0")}`;
  return join(LOG_DIR, `sgconexos-${dia}.log`);
}
function escreverLog(nivel, args) {
  try {
    const caminho = caminhoLogDoDia();
    try {
      if (statSync(caminho).size > MAX_LOG_BYTES)
        renameSync(caminho, caminho.replace(/\.log$/, `-${Date.now()}.log`));
    } catch {}
    const texto = args
      .map((parte) =>
        typeof parte === "string"
          ? parte
          : parte instanceof Error
            ? (parte.stack ?? parte.message)
            : JSON.stringify(parte),
      )
      .join(" ");
    appendFileSync(caminho, `${new Date().toISOString()} [${nivel}] ${texto}\n`);
  } catch {}
}
const _log = console.log.bind(console);
const _err = console.error.bind(console);
const _warn = console.warn.bind(console);
console.log = (...partes) => {
  _log(...partes);
  escreverLog("INFO", partes);
};
console.error = (...partes) => {
  _err(...partes);
  escreverLog("ERRO", partes);
};
// Os avisos ficavam só no console do serviço (1.4.34): o que `registrar("aviso")`
// e a reconexão do banco escrevem costuma anteceder o erro, e não ia para o
// arquivo.
console.warn = (...partes) => {
  _warn(...partes);
  escreverLog("AVISO", partes);
};
// ─── Retenção dos logs (1.4.22) ──────────────────────────────────────────────
// Os arquivos diários só cresciam: um por dia, mais os que a rotação por
// tamanho abre. Na subida e uma vez por dia saem os que passaram de
// SG_LOG_DIAS dias (padrão 90; 0 = não apagar). Só os arquivos DATADOS deste
// servidor e da rotina de backup: `instalacao-banco.log`, o da redefinição de
// senha e os do serviço (`servico-*.log`) não têm data no nome e ficam.
const LOG_DATADO = /^(sgconexos-\d{4}-\d{2}-\d{2}(-\d+)?|backup-\d{4}-\d{2})\.log$/;
function diasDeLog() {
  const bruto = (process.env.SG_LOG_DIAS ?? "").trim();
  const dias = bruto === "" ? 90 : Number(bruto);
  return Number.isInteger(dias) && dias >= 0 ? dias : 90;
}
function apagarLogsVencidos() {
  const dias = diasDeLog();
  if (dias === 0) return;
  const limite = Date.now() - dias * 24 * 3600 * 1000;
  let apagados = 0;
  try {
    for (const nome of readdirSync(LOG_DIR)) {
      if (!LOG_DATADO.test(nome)) continue;
      const caminho = join(LOG_DIR, nome);
      try {
        if (statSync(caminho).mtimeMs < limite) {
          unlinkSync(caminho);
          apagados++;
        }
      } catch {}
    }
  } catch {}
  if (apagados) console.log(`[logs] ${apagados} arquivo(s) com mais de ${dias} dias apagado(s)`);
}
apagarLogsVencidos();
setInterval(apagarLogsVencidos, 24 * 3600 * 1000).unref();

process.on("uncaughtException", (erro) => console.error("[uncaughtException]", erro));
process.on("unhandledRejection", (erro) => console.error("[unhandledRejection]", erro));

// ─── Validação de configuração na subida ─────────────────────────────────────
// Falha CEDO e com mensagem clara se o .env estiver incompleto, em vez de subir
// "verde" e quebrar só no primeiro acesso ao banco.
const CONFIG_OBRIGATORIA = ["SQLSERVER_DATABASE", "SQLSERVER_USER", "SQLSERVER_PASSWORD"];
const configFaltando = CONFIG_OBRIGATORIA.filter((nome) => !process.env[nome]);
if (configFaltando.length) {
  console.error(
    `[boot] Configuração incompleta: falta(m) ${configFaltando.join(", ")} no .env. ` +
      `Consulte .env.example.`,
  );
  process.exit(1);
}

let APP_VERSION = "";
try {
  APP_VERSION = JSON.parse(readFileSync(join(__dirname, "package.json"), "utf8")).version ?? "";
} catch {}

// A pasta do sistema, para o que precisa achar arquivos do pacote (ver
// src/db/versao-do-banco.ts): o serviço do Windows não garante que a pasta de
// trabalho seja esta.
process.env.__SG_APP_DIR = __dirname;

const { default: server } = await import("./dist/server/server.js");

const STATIC_DIR = resolve(__dirname, "dist/client");

// Sinal de desistência de cada requisição em atendimento, pelo número dela
// (ver o comentário onde a `Request` é montada). A aplicação o lê de
// `globalThis`, porque é outro módulo.
const SINAIS_DE_DESISTENCIA = (globalThis.__sgSinaisDeDesistencia ??= new Map());
let requisicoes = 0;

// Maior corpo de requisição aceito: 200 MB (a maior planilha conhecida tem
// 48 MB). O mesmo número de `LIMITE_ENVIO_BYTES`, em
// src/lib/conexos/protocolo-planilha.ts.
const LIMITE_CORPO_BYTES = 200 * 1024 * 1024;
/**
 * Limites menores para o resto (1.4.28). O corpo é lido para a memória ANTES
 * de a aplicação conferir a sessão, e com 200 MB para qualquer rota algumas
 * dezenas de envios anônimos em paralelo esgotavam a memória do servidor.
 *   - sem sessão válida: 1 MB (o login, o retorno do SSO);
 *   - com sessão, fora do envio de planilha: 64 MB (cadastros em lote, edição
 *     em lote da grade — os maiores corpos medidos ficam em poucos MB).
 * Os 200 MB só valem para as duas rotas de envio de planilha, com sessão.
 *
 * "Com sessão" é sessão VÁLIDA no banco (1.4.31), conferida antes de ler o
 * corpo (`server.sessaoValida`, em src/server.ts). Até a 1.4.30 bastava o
 * cookie existir: `sg_sessao=x` liberava os 200 MB para qualquer anônimo
 * (teste de invasão de 27/11/2026). A consulta só é feita quando o corpo pode
 * passar de 1 MB; sem banco, fica o limite de 1 MB.
 */
const LIMITE_CORPO_ANONIMO = 1024 * 1024;
const LIMITE_CORPO_COMUM = 64 * 1024 * 1024;
const ROTAS_DE_ENVIO = new Set(["/api/importacao/enviar", "/api/conferencia/enviar"]);
const COOKIE_SESSAO_RE = /(?:^|;\s*)sg_sessao=[^;]+/;

const MIME = {
  ".js": "application/javascript",
  ".mjs": "application/javascript",
  ".css": "text/css",
  ".html": "text/html",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".json": "application/json",
};

const PORT = process.env.PORT || 3000;
// Interface em que o servidor escuta. Vazio = todas (instalação direta, em que o
// próprio Node atende a rede). Atrás de um proxy reverso (nginx), defina
// HOST=127.0.0.1: sem isso a porta do Node continua alcançável pela rede e dá
// para contornar o proxy — e com ele o HTTPS, as regras de acesso e os logs.
const HOST = process.env.HOST || "";

// ─── Cabeçalhos de segurança (1.2, issue #26) ────────────────────────────────
//
// Valem para TODA resposta: página, arquivo estático, server function, /health.
//
// A CSP permite `'unsafe-inline'` em script e estilo porque o TanStack Start
// injeta os scripts de hidratação inline, e o tema (claro/escuro) também é um
// script inline no <head> (`__root.tsx`), para a página não piscar. Trocar por
// nonce exigiria mexer no SSR do framework. O ganho que importa aqui é o resto:
// nada de fora entra (script, estilo, fonte, conexão), a página não abre dentro
// de outra (clickjacking) e formulário só envia para o próprio sistema.
//
// Dentro de outra página, só do PRÓPRIO sistema (1.4.19): as abas de trabalho
// são o sistema aberto num <iframe> dele mesmo. Até a 1.4.18 era 'none'/DENY.
// Um site de fora continua sem conseguir enquadrar o sistema.
//
// HSTS só quando a requisição chegou por HTTPS (o nginx avisa em
// X-Forwarded-Proto). Em HTTP puro o navegador ignora o cabeçalho, e mandá-lo
// por engano a quem ainda não tem certificado seria inofensivo, mas enganoso.
const CSP = [
  "default-src 'self'",
  // Sem 'unsafe-inline' (1.4.32): as páginas saem de src/server.ts com a CSP
  // do nonce da requisição, que substitui esta. Esta vale para o resto.
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join("; ");

function cabecalhosDeSeguranca(req, res) {
  res.setHeader("Content-Security-Policy", CSP);
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  // Nenhum outro site carrega os arquivos do sistema (1.4.32, alerta do ZAP).
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  const proto = String(req.headers["x-forwarded-proto"] || "")
    .split(",")[0]
    .trim();
  if (proto === "https" || req.socket.encrypted)
    res.setHeader("Strict-Transport-Security", "max-age=31536000");
}

const METODOS_ACEITOS = new Set(["GET", "HEAD", "POST", "OPTIONS"]);

const servidorHttp = http
  .createServer(async (req, res) => {
    cabecalhosDeSeguranca(req, res);
    const urlPath = req.url.split("?")[0];

    // Só os métodos que o sistema usa (1.4.32, varredura de 27/11/2026). Um
    // TRACE derrubava a requisição dentro do framework sem resposta, e a
    // conexão ficava presa até o cliente desistir; PUT e PROPFIND devolviam a
    // página com 200. O resto recebe 405 na hora, sem ler o corpo.
    if (!METODOS_ACEITOS.has(req.method ?? "")) {
      res.statusCode = 405;
      res.setHeader("Allow", [...METODOS_ACEITOS].join(", "));
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.setHeader("Connection", "close");
      res.end("Método não aceito.");
      req.resume();
      return;
    }

    // Health check: liveness sem autenticação e sem dado sensível, para a TI do
    // cliente monitorar "está no ar". Responde antes de qualquer outra coisa.
    if (urlPath === "/health") {
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Cache-Control", "no-store");
      // A versão só para quem chama do PRÓPRIO servidor, sem proxy no meio
      // (1.4.28): é o que `verificar-instalacao.ps1` usa. Para a rede, dizer a
      // versão exata só ajuda quem procura uma falha conhecida dela.
      const local =
        ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress ?? "") &&
        !req.headers["x-forwarded-for"];
      res.end(
        JSON.stringify({
          status: "ok",
          ...(local ? { version: APP_VERSION } : {}),
          uptimeSeg: Math.round(process.uptime()),
          hora: new Date().toISOString(),
        }),
      );
      return;
    }

    // Serve arquivos estáticos de dist/client/ — e SÓ de lá (1.4.21). O caminho
    // vem do navegador: com "/../../" (ou "\..\" no Windows) o `join` subia
    // para a pasta da instalação e entregava arquivos que não são da tela.
    // `resolve` desfaz os ".." e a comparação recusa o que sair da pasta; o
    // que é recusado segue para a aplicação, que responde 404.
    const filePath = resolve(STATIC_DIR, "." + urlPath);
    const dentroDaPasta = filePath.startsWith(STATIC_DIR + sep);
    if (dentroDaPasta && existsSync(filePath) && statSync(filePath).isFile()) {
      const ext = extname(filePath);
      res.setHeader("Content-Type", MIME[ext] || "application/octet-stream");
      // Só os arquivos de /assets/ têm hash no nome (gerados pelo Vite): esses
      // podem ser guardados para sempre, porque uma nova versão vira um nome
      // novo. Os demais (logo.png, favicons…) mantêm o MESMO nome entre
      // versões — marcá-los como "immutable" prenderia o usuário a um logo
      // antigo por um ano.
      res.setHeader(
        "Cache-Control",
        urlPath.startsWith("/assets/")
          ? "public, max-age=31536000, immutable"
          : "public, max-age=300",
      );
      createReadStream(filePath).pipe(res);
      return;
    }

    // Tudo o resto vai para o servidor SSR
    const host = req.headers.host || `localhost:${PORT}`;
    const url = `http://${host}${req.url}`;
    const headers = new Headers();
    for (const [nome, valor] of Object.entries(req.headers)) {
      if (Array.isArray(valor)) valor.forEach((val) => headers.append(nome, val));
      else if (valor != null) headers.set(nome, valor);
    }
    // O corpo é lido inteiro para a memória antes de chegar à aplicação — e
    // antes de qualquer conferência de sessão. Sem teto (1.4.21), um envio
    // anônimo de vários gigabytes derrubava o serviço. O que declara mais que
    // o limite é recusado sem ler; o que mente no cabeçalho, ao passar dele.
    //
    // O resto do corpo é DESCARTADO, sem guardar: cortar a conexão na hora
    // faria o navegador mostrar "falha de rede" em vez desta mensagem, porque
    // ele só lê a resposta depois de terminar de enviar. Quem continuar
    // enviando por mais de 30 s é cortado.
    const temCorpo = req.method !== "GET" && req.method !== "HEAD";
    const declarado = Number(req.headers["content-length"]);
    // Sem content-length (envio em pedaços) o tamanho só se sabe lendo: confere.
    const podePassarDoPequeno =
      temCorpo && !(Number.isFinite(declarado) && declarado <= LIMITE_CORPO_ANONIMO);
    const temCookie = COOKIE_SESSAO_RE.test(req.headers.cookie ?? "");
    const comSessao =
      podePassarDoPequeno &&
      temCookie &&
      typeof server.sessaoValida === "function" &&
      (await server.sessaoValida(req.headers.cookie).catch(() => false));
    const limiteCorpo = !comSessao
      ? LIMITE_CORPO_ANONIMO
      : ROTAS_DE_ENVIO.has(urlPath)
        ? LIMITE_CORPO_BYTES
        : LIMITE_CORPO_COMUM;
    const recusarCorpo = () => {
      // Cookie de uma sessão que não vale mais (vencida, encerrada): quem
      // enviava uma planilha com a sessão expirada lê o motivo de verdade, e
      // não "passa de 1 MB" (1.4.31).
      const sessaoVencida = temCookie && !comSessao;
      res.statusCode = sessaoVencida ? 401 : 413;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.setHeader("Connection", "close");
      res.end(
        sessaoVencida
          ? "Sessão expirada ou inexistente. Entre novamente."
          : `O envio passa de ${Math.round(limiteCorpo / 1024 / 1024)} MB, o maior que o sistema recebe aqui.`,
      );
      req.resume();
      setTimeout(() => req.destroy(), 30_000).unref();
    };
    if (Number(req.headers["content-length"]) > limiteCorpo) {
      recusarCorpo();
      return;
    }
    const chunks = [];
    let lidos = 0;
    let grandeDemais = false;
    for await (const chunk of req) {
      lidos += chunk.length;
      if (lidos > limiteCorpo) {
        grandeDemais = true;
        break;
      }
      chunks.push(chunk);
    }
    if (grandeDemais) {
      chunks.length = 0;
      recusarCorpo();
      return;
    }
    const body = chunks.length > 0 ? Buffer.concat(chunks) : null;

    // Quando o navegador desiste da requisição (a tela pediu outra coisa, a
    // pessoa saiu da página), a conexão fecha antes da resposta: o sinal
    // aborta, e a aplicação cancela no banco a consulta que estava rodando
    // para ninguém (1.4.24, ver `queryDeTela` em src/db/client.ts).
    //
    // O sinal NÃO vai dentro da `Request` (1.4.26). Na 1.4.24 e na 1.4.25 ia,
    // e aí o framework inteiro passava a reagir à desistência: cada troca de
    // tela ou aba fechada virava um `AbortError` impresso no log e uma linha
    // em Administração › Erros. Agora ele fica numa tabela à parte, pelo
    // número da requisição, que só quem quer cancelar consulta lê
    // (`sinalDaRequisicao`, em src/lib/requisicao.ts). O cabeçalho é sempre
    // sobrescrito aqui: o que o navegador mandar com esse nome não vale.
    const desistencia = new AbortController();
    const numeroDaRequisicao = String(++requisicoes);
    SINAIS_DE_DESISTENCIA.set(numeroDaRequisicao, desistencia.signal);
    headers.set("x-sg-requisicao", numeroDaRequisicao);
    // O endereço da CONEXÃO (1.4.36). Este servidor entrega a aplicação uma
    // `Request` crua, sem o socket: `getRequestIP()` volta vazio, e o limite de
    // login por IP via todo mundo como um endereço só. Sempre sobrescrito aqui:
    // o que o navegador mandar com esse nome não vale. (Só aqui: no `vite dev`
    // este arquivo não roda e o cabeçalho NÃO é sobrescrito — vale só em dev.)
    headers.set("x-sg-ip-direto", req.socket.remoteAddress ?? "");
    res.on("close", () => {
      if (!res.writableEnded) desistencia.abort();
      // Fica mais um pouco: a aplicação ainda pode perguntar por ele entre uma
      // consulta e outra do mesmo atendimento.
      setTimeout(() => SINAIS_DE_DESISTENCIA.delete(numeroDaRequisicao), 120_000).unref();
    });

    const request = new Request(url, {
      method: req.method,
      headers,
      body: req.method === "GET" || req.method === "HEAD" ? null : body,
      duplex: "half",
    });

    try {
      const response = await server.fetch(request, {}, {});
      res.statusCode = response.status;
      let temCacheControl = false;
      // O entrypoint SSR (src/server.ts) já comprime em fluxo o que vale a pena.
      // Guardamos a codificação que ele definiu para repassá-la intacta lá
      // embaixo — comprimir por cima produziria um corpo gzipado DUAS vezes sob
      // um cabeçalho que declara uma camada só, e o navegador, que descomprime
      // uma vez, renderiza binário na tela.
      const encodingDoSsr = response.headers.get("content-encoding");
      for (const [key, value] of response.headers.entries()) {
        // content-encoding/length são recalculados após a compressão.
        const nomeCabecalho = key.toLowerCase();
        if (nomeCabecalho === "cache-control") temCacheControl = true;
        if (nomeCabecalho !== "content-encoding" && nomeCabecalho !== "content-length")
          res.setHeader(key, value);
      }
      // O HTML do SSR referencia os assets pelo nome COM HASH. Sem instrução de
      // cache, navegador e proxy podem guardá-lo por heurística — e aí, depois
      // de uma atualização do sistema, a página velha pede um chunk que não
      // existe mais e o app quebra com "Failed to fetch dynamically imported
      // module".
      //
      // `no-store` (1.4.29), e não mais `no-cache`: estas respostas — a página
      // montada no servidor e os server functions — levam dados do usuário
      // (conexos, pessoas, contratos). `no-cache` deixava o navegador guardá-las
      // no disco, só revalidando antes de usar; `no-store` não grava nada. Os
      // assets com hash continuam em cache, pelo caminho dos estáticos acima.
      if (!temCacheControl) res.setHeader("Cache-Control", "no-store");

      // ⚠️ Resposta que NUNCA termina tem de ser encaminhada em fluxo.
      //
      // Logo abaixo, `await response.arrayBuffer()` junta o corpo inteiro antes
      // de escrever o primeiro byte. Para uma página ou um JSON isso é apenas
      // uma escolha; para o canal de eventos (`/api/eventos`, SSE), que fica
      // aberto por horas mandando um aviso de vez em quando, a promessa
      // simplesmente nunca resolve — a requisição pendura e o navegador não
      // recebe nada. E como o servidor de desenvolvimento (Vite) encaminha em
      // fluxo por conta própria, o canal funcionaria perfeitamente em dev e
      // estaria MORTO na instalação do cliente, que é quem passa por aqui.
      //
      // O `Request` montado acima também não tem `signal` ligado ao socket do
      // Node, então o `abort` que a rota escuta não dispara aqui. Por isso o
      // cancelamento do stream é feito no fechamento da resposta: é ele que faz
      // a rota desinscrever a conexão e parar o ping. Sem isso, cada aba fechada
      // deixaria um temporizador vivo para sempre.
      if (/^text\/event-stream/i.test(response.headers.get("content-type") || "")) {
        if (!response.body) return res.end();
        const fluxo = Readable.fromWeb(response.body);
        res.on("close", () => fluxo.destroy());
        fluxo.on("error", () => res.destroy());
        fluxo.pipe(res);
        return;
      }

      // Arquivo para baixar (as planilhas geradas no servidor) também vai em
      // fluxo (1.4.36). Antes caía no `arrayBuffer()` abaixo, que juntava o
      // arquivo inteiro na memória — a exportação de Conexos, que desde a
      // 1.4.36 sai do banco em partes de 4 MB justamente para não fazer isso,
      // subia +140 MB de memória num arquivo de 100 MB. O `pipe` respeita o
      // ritmo de quem baixa: a próxima parte só é lida quando a anterior saiu.
      if (/^attachment/i.test(response.headers.get("content-disposition") || "") && response.body) {
        // Quem pediu já desistiu: nada de ler o arquivo do banco para ninguém.
        if (res.destroyed) {
          await response.body.cancel().catch(() => {});
          return;
        }
        const tamanho = response.headers.get("content-length");
        if (tamanho) res.setHeader("Content-Length", tamanho);
        if (encodingDoSsr) res.setHeader("Content-Encoding", encodingDoSsr);
        const fluxo = Readable.fromWeb(response.body);
        res.on("close", () => fluxo.destroy());
        fluxo.on("error", () => res.destroy());
        fluxo.pipe(res);
        return;
      }

      let body = Buffer.from(await response.arrayBuffer());
      // Comprime respostas grandes (ex.: "Todos" com centenas de milhares de
      // linhas) quando o cliente aceita gzip — corta o tráfego ~10x.
      const acceptsGzip = (req.headers["accept-encoding"] || "").includes("gzip");
      if (encodingDoSsr) {
        // Já comprimido pelo SSR: repassa como veio, sem uma segunda camada.
        res.setHeader("Content-Encoding", encodingDoSsr);
      } else if (acceptsGzip && body.length > 1024) {
        body = await gzipAsync(body);
        res.setHeader("Content-Encoding", "gzip");
      }
      res.setHeader("Content-Length", body.length);
      res.end(body);
    } catch (err) {
      console.error("[server] erro:", err);
      res.statusCode = 500;
      res.end("Internal Server Error");
    }
  })
  .listen(...(HOST ? [PORT, HOST] : [PORT]), () => {
    console.log(
      `✓ Servidor rodando em http://localhost:${PORT}` +
        (HOST ? ` (escutando somente em ${HOST})` : ""),
    );
  });

// Encerramento gracioso: parar o serviço (NSSM/Windows) não deve cortar uma
// resposta no meio. Drena as conexões abertas e sai; o teto evita travar.
for (const sinal of ["SIGTERM", "SIGINT"]) {
  process.on(sinal, () => {
    console.log(`[server] ${sinal} recebido — encerrando.`);
    servidorHttp.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 10_000).unref();
  });
}
