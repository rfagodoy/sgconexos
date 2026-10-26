/**
 * O que está DE FATO rodando em segundo plano neste processo (1.4.1). Só do
 * servidor.
 *
 * A conferência e a carga corrigida rodam dentro do serviço, fora da
 * requisição, e só o banco diz o estado delas. Quando o trabalho morre sem
 * conseguir gravar o fim — o serviço reiniciou, ou o banco recusou até a
 * gravação do erro (log de transações cheio, base do cliente em 26/10/2026) —,
 * o registro fica "em andamento" para sempre: a tela congela no último
 * número e a trava de "uma por vez" segura as próximas.
 *
 * O serviço é um processo só, então a lista em memória é a verdade: um
 * registro "em andamento" que não está aqui está parado. A tela o mostra como
 * interrompido e a trava o ignora, sem depender de o banco aceitar gravação.
 */
import { mensagemDoErro } from "@/db/erros-banco";

const rodando = new Set<string>();
/** Por que parou, quando nem o ERRO foi gravado. */
const paradas = new Map<string, string>();

export const MSG_REINICIO =
  "Interrompida: o serviço do SGConexos reiniciou enquanto ela rodava. Comece de novo.";

export function comecou(id: string): void {
  rodando.add(id);
  paradas.delete(id);
}

export function terminou(id: string): void {
  rodando.delete(id);
}

export function estaRodando(id: string): boolean {
  return rodando.has(id);
}

/** O banco não aceitou gravar o ERRO: guarda o motivo para a tela. */
export function registrarParada(id: string, erro: unknown, prefixo: string): void {
  paradas.set(id, `${prefixo}${mensagemDoErro(erro)}`.slice(0, 1000));
}

/**
 * O estado para a tela: um registro "em andamento" que não roda neste processo
 * aparece como ERRO, com o motivo guardado ou o do reinício.
 */
export function estadoReal<S extends string>(
  id: string,
  status: S,
  mensagem: string | null,
  emAndamento: readonly S[],
): { status: S | "ERRO"; mensagem: string | null; parada: boolean } {
  if (!emAndamento.includes(status) || estaRodando(id)) return { status, mensagem, parada: false };
  return { status: "ERRO", mensagem: paradas.get(id) ?? MSG_REINICIO, parada: true };
}
