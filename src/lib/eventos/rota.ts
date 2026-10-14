/**
 * O canal SSE (`text/event-stream`) por onde o servidor avisa o navegador.
 *
 * Fica FORA do roteador do framework, atendido em `src/server.ts` antes de
 * `handler.fetch`. Duas razões:
 *
 *  1. um server function devolve um valor e encerra; aqui a resposta fica aberta
 *     por horas, o que é outro tipo de coisa;
 *  2. `comprimir()` em `src/server.ts` passaria gzip por cima de qualquer
 *     `text/*` — e `CompressionStream` acumula antes de emitir, então o evento
 *     só chegaria ao navegador quando o buffer enchesse. Um canal de tempo real
 *     comprimido deixa de ser de tempo real. Interceptar antes evita isso; a
 *     exceção explícita em `comprimir()` cobre quem vier depois de mim.
 *
 * No nginx do kit manual já existe o que isto precisa: `proxy_buffering off` e
 * `proxy_read_timeout 3600s` (`installer/manual/nginx/sgconexos-comum.conf`).
 * Sem o primeiro o nginx segura os eventos; sem o segundo ele derruba a conexão
 * parada — que, num canal de avisos, é o estado normal.
 */
import { COOKIE_SESSAO, sessaoPorToken } from "@/lib/auth/sessao";
import { inscrever } from "./hub";
import { CAMINHO_EVENTOS } from "./protocolo";

/**
 * De quanto em quanto tempo o servidor manda um comentário SSE (`: ping`).
 *
 * Não é o navegador que precisa disso — é a infraestrutura no meio. Proxy,
 * balanceador e firewall corporativo cortam conexão ociosa, e um canal de avisos
 * passa quase todo o tempo ocioso. O comentário é ignorado pelo `EventSource` e
 * serve só para o caminho não parecer morto. 25 s fica confortavelmente abaixo
 * do ocioso de 60 s que costuma ser o padrão nesses equipamentos.
 */
const PING_MS = 25_000;

/** Lê um cookie do cabeçalho cru. Aqui não existe o `getCookie` do framework. */
export function lerCookie(cabecalho: string | null, nome: string): string | undefined {
  if (!cabecalho) return undefined;
  for (const parte of cabecalho.split(";")) {
    const sep = parte.indexOf("=");
    if (sep === -1) continue;
    if (parte.slice(0, sep).trim() !== nome) continue;
    return decodeURIComponent(parte.slice(sep + 1).trim());
  }
  return undefined;
}

/**
 * Atende o canal de eventos, ou devolve `null` se a requisição não é para ele —
 * o que deixa `src/server.ts` seguir para o roteador normal.
 */
export async function responderEventos(request: Request): Promise<Response | null> {
  if (new URL(request.url).pathname !== CAMINHO_EVENTOS) return null;

  // Mesma porta de entrada de todo o resto: o token opaco do cookie, conferido
  // contra o banco. Sem sessão válida não há canal.
  const sessao = await sessaoPorToken(lerCookie(request.headers.get("cookie"), COOKIE_SESSAO));
  if (!sessao) return new Response("nao autenticado", { status: 401 });

  const codificador = new TextEncoder();
  let encerrar: () => void = () => {};

  const corpo = new ReadableStream<Uint8Array>({
    start(controlador) {
      let vivo = true;

      const escrever = (texto: string): boolean => {
        if (!vivo) return false;
        try {
          controlador.enqueue(codificador.encode(texto));
          return true;
        } catch {
          // Navegador fechou no meio: a conexão morreu, e quem publicou não tem
          // nada a fazer a respeito. Devolver `false` faz o hub removê-la.
          vivo = false;
          return false;
        }
      };

      const desinscrever = inscrever(sessao.userId, (evento, dados) =>
        // Uma linha `data:` por linha do texto. O SSE separa campos por `\n`:
        // um JSON com quebra dentro viraria dois eventos truncados. Quem
        // publica manda JSON sem formatação, mas a defesa fica aqui, que é
        // onde o formato do protocolo é responsabilidade.
        //
        // Sem `dados` continua saindo `data: 1`, que é o aviso vazio de
        // `EVENTO_PERMISSOES` — ele não carrega nada de propósito.
        escrever(
          `event: ${evento}\n` +
            (dados ?? "1")
              .split("\n")
              .map((linha) => `data: ${linha}`)
              .join("\n") +
            `\n\n`,
        ),
      );
      const ping = setInterval(() => {
        if (!escrever(`: ping\n\n`)) encerrar();
      }, PING_MS);

      encerrar = () => {
        if (!vivo) return;
        vivo = false;
        clearInterval(ping);
        desinscrever();
        try {
          controlador.close();
        } catch {
          // Já fechado pelo outro lado — nada a fazer.
        }
      };

      // Um comentário inicial destrava proxies que só liberam a resposta depois
      // do primeiro byte, e faz o `EventSource` disparar `onopen` na hora.
      escrever(`: conectado\n\n`);

      // Os dois caminhos por onde um navegador some: abortar a requisição
      // (fechar a aba, perder a rede) e cancelar o stream. Precisa dos dois —
      // faltando um, a conexão fica registrada para sempre no hub.
      request.signal.addEventListener("abort", () => encerrar());
    },
    cancel() {
      encerrar();
    },
  });

  return new Response(corpo, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      // Redundante com o `proxy_buffering off` do kit, mas vale para um nginx
      // que o cliente tenha configurado por conta própria: este cabeçalho
      // desliga o buffer só para esta resposta.
      "x-accel-buffering": "no",
    },
  });
}
