/**
 * O sinal de desistência da requisição em curso (1.4.24), ou `undefined` fora
 * de uma requisição. Aborta quando o navegador desiste dela — a tela pediu
 * outra coisa, a pessoa saiu da página, a conexão caiu. Quem o usa é
 * `queryDeTela`, em `db/client.ts`, para cancelar a consulta no banco.
 *
 * Só servidor.
 */
import { getRequest } from "@tanstack/react-start/server";

/**
 * O erro é só a requisição que o navegador abandonou? (1.4.26)
 *
 * Desde a 1.4.24 o servidor de produção avisa a aplicação quando a conexão
 * fecha antes da resposta, para cancelar a consulta que rodava para ninguém.
 * O efeito colateral: quem estava no meio de responder passa a receber um
 * `AbortError`, e ele era registrado como defeito — uma linha em
 * Administração › Erros a cada troca de tela, aba fechada ou filtro trocado.
 * Desistir de uma requisição é uso normal, não erro.
 */
export function ehDesistencia(erro: unknown, requisicao?: Request): boolean {
  if (requisicao?.signal?.aborted) return true;
  if (erro == null || typeof erro !== "object") return false;
  const objeto = erro as { name?: unknown; code?: unknown; cause?: unknown };
  if (objeto.name === "AbortError" || objeto.code === "ABORT_ERR" || objeto.code === 20)
    return true;
  // O roteador embrulha o erro original em `cause`.
  return objeto.cause != null && objeto.cause !== erro && ehDesistencia(objeto.cause);
}

/** A resposta a uma requisição abandonada: ninguém vai ler. 499 = o cliente fechou. */
export function respostaDeDesistencia(): Response {
  return new Response(null, { status: 499 });
}

export function sinalDaRequisicao(): AbortSignal | undefined {
  try {
    const requisicao = getRequest();
    // Servidor de produção (1.4.26): o `start-server.mjs` guarda o sinal numa
    // tabela à parte, pelo número que ele põe neste cabeçalho, em vez de
    // entregá-lo dentro da requisição.
    const tabela = (globalThis as { __sgSinaisDeDesistencia?: Map<string, AbortSignal> })
      .__sgSinaisDeDesistencia;
    if (tabela) return tabela.get(requisicao.headers.get("x-sg-requisicao") ?? "");
    // Servidor de desenvolvimento: o sinal já vem na requisição.
    return requisicao.signal;
  } catch {
    return undefined;
  }
}
