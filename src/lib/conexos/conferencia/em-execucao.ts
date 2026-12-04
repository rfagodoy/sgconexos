/**
 * O que está DE FATO rodando em segundo plano (1.4.1; dono no banco, 1.4.36).
 * Só do servidor.
 *
 * A conferência e a carga corrigida rodam dentro do serviço, fora da
 * requisição, e só o banco diz o estado delas. Quando o trabalho morre sem
 * conseguir gravar o fim — o serviço reiniciou, ou o banco recusou até a
 * gravação do erro (log de transações cheio, base do cliente em 26/10/2026) —,
 * o registro fica "em andamento" para sempre: a tela congela no último
 * número e a trava de "uma por vez" segura as próximas.
 *
 * Até a 1.4.35 a verdade era um `Set` deste processo: "em andamento" que não
 * estava nele estava parado. Com duas máquinas no mesmo banco (1.4.36), a
 * conferência viva de A aparecia como ERRO em B. Agora quem diz se ela roda é
 * a posse no banco (`dono`/`vivo_ate`, ver `trava-com-dono.ts`): as consultas
 * leem `vivo` com `sqlDonoVivo`, e um registro "em andamento" sem dono vivo
 * está parado. O processo antigo desta máquina não conta como vivo: depois de
 * um reinício a tela mostra a interrompida na hora, como antes.
 */
import { mensagemDoErro } from "@/db/erros-banco";

/**
 * Por que parou, quando nem o ERRO foi gravado. Só deste processo: na outra
 * máquina a tela mostra o motivo do reinício.
 */
const paradas = new Map<string, string>();

export const MSG_REINICIO =
  "Interrompida: o serviço do SGConexos reiniciou enquanto ela rodava. Comece de novo.";

/** Começou (de novo): esquece a parada antiga. */
export function comecou(id: string): void {
  paradas.delete(id);
}

/** O banco não aceitou gravar o ERRO: guarda o motivo para a tela. */
export function registrarParada(id: string, erro: unknown, prefixo: string): void {
  paradas.set(id, `${prefixo}${mensagemDoErro(erro)}`.slice(0, 1000));
}

/** O motivo guardado por este processo, se houver (a recuperação o grava). */
export function motivoDaParada(id: string): string | undefined {
  return paradas.get(id);
}

/**
 * O estado para a tela: um registro "em andamento" sem dono vivo (`vivo`, lido
 * da própria linha com `sqlDonoVivo`) aparece como ERRO, com o motivo guardado
 * ou o do reinício.
 */
export function estadoReal<S extends string>(
  linha: { id?: string; status: S; mensagem: string | null; vivo: boolean },
  emAndamento: readonly S[],
): { status: S | "ERRO"; mensagem: string | null; parada: boolean } {
  const { status, mensagem } = linha;
  if (!emAndamento.includes(status) || linha.vivo) return { status, mensagem, parada: false };
  return {
    status: "ERRO",
    mensagem: (linha.id && paradas.get(linha.id)) || MSG_REINICIO,
    parada: true,
  };
}
