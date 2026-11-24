/**
 * Server functions da troca do participante de um conexo (1.3.0). Só a guarda
 * de permissão e a validação; a lógica está em `troca-participante.ts`.
 *
 * Separados pelo mesmo motivo de `edicao-cadastros-actions.ts`: este arquivo
 * vai também para o navegador, e os esquemas do `.validator` moram em
 * `troca-participante-entradas.ts`, que é puro.
 *
 * Permissão: basta editar conexos (decisão do Rafael, 25/10/2026). A troca
 * muda só o conexo — o cadastro das pessoas não é tocado.
 */
import { createServerFn } from "@tanstack/react-start";
import { exigirPermissao } from "@/lib/auth/sessao";
import {
  encerrarRegraSchema,
  historicoTrocaSchema,
  previaTrocaSchema,
  trocarParticipanteSchema,
} from "./troca-participante-entradas";
import {
  encerrarRegra,
  historicoTroca,
  previaTroca,
  trocarParticipante,
} from "./troca-participante";

/** As linhas que a troca alcançaria (obra, participante de hoje, se está paga). */
export const previaTrocaParticipante = createServerFn({ method: "POST" })
  .validator(previaTrocaSchema)
  .handler(async ({ data }) => {
    await exigirPermissao("conexos.visualizar");
    return previaTroca(data.conexoIds, data.alvo);
  });

/** Troca o participante dos conexos, com o motivo, e registra o histórico. */
export const trocarParticipanteDosConexos = createServerFn({ method: "POST" })
  .validator(trocarParticipanteSchema)
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("conexos.editar");
    return trocarParticipante(data, sessao);
  });

/** O histórico de trocas de um conexo e as regras de conexos futuros da obra. */
export const historicoTrocaParticipante = createServerFn({ method: "GET" })
  .validator(historicoTrocaSchema)
  .handler(async ({ data }) => {
    await exigirPermissao("conexos.visualizar");
    return historicoTroca(data.conexoId, data.alvo);
  });

/** Encerra uma regra de conexos futuros. As trocas já feitas continuam. */
export const encerrarRegraTroca = createServerFn({ method: "POST" })
  .validator(encerrarRegraSchema)
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("conexos.editar");
    return { encerrada: await encerrarRegra(data.regraId, sessao) };
  });
