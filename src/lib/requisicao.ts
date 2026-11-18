/**
 * O sinal de cancelamento da requisição em curso (1.4.24), ou `undefined` fora
 * de uma requisição. Aborta quando o navegador desiste dela — a tela pediu
 * outra coisa, a pessoa saiu da página, a conexão caiu. Quem o usa é
 * `queryDeTela`, em `db/client.ts`, para cancelar a consulta no banco.
 *
 * Só servidor.
 */
import { getRequest } from "@tanstack/react-start/server";

export function sinalDaRequisicao(): AbortSignal | undefined {
  try {
    return getRequest().signal;
  } catch {
    return undefined;
  }
}
