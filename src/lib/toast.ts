/**
 * `toast` do sistema — o do Sonner, com duas regras a mais. Importe SEMPRE
 * daqui, nunca de "sonner" (o ESLint recusa):
 *
 *   1. Erro fica até a pessoa fechar. Um "a carga pode ter sido aplicada
 *      PARCIALMENTE" que some sozinho em 15 s é pior que não avisar. Quem
 *      quiser que um erro suma passa `duration` explícito.
 *   2. Todo aviso com prazo leva o prazo para o CSS (`--aviso-duracao`), que
 *      desenha a faixa de tempo restante embaixo do cartão. Sem este repasse o
 *      Sonner não expõe a duração no DOM, e a faixa não teria como saber.
 *
 * `loading` passa direto: não tem prazo nem botão de fechar (fechar não
 * cancelaria o envio, só esconderia o progresso).
 */
// eslint-disable-next-line no-restricted-imports -- este é o único lugar que pode
import { toast as sonner, type ExternalToast } from "sonner";

/** Mesma duração padrão do Sonner — precisa ser explícita para virar faixa. */
export const DURACAO_PADRAO_AVISO = 4000;

type Mensagem = Parameters<typeof sonner.success>[0];

function comPrazo(data: ExternalToast | undefined, padrao: number): ExternalToast {
  const duration = data?.duration ?? padrao;
  if (!Number.isFinite(duration)) return { ...data, duration };
  return {
    ...data,
    duration,
    style: { ...data?.style, ["--aviso-duracao" as string]: `${duration}ms` },
  };
}

export const toast = Object.assign(
  (mensagem: Mensagem, opcoes?: ExternalToast) =>
    sonner(mensagem, comPrazo(opcoes, DURACAO_PADRAO_AVISO)),
  sonner,
  {
    success: (mensagem: Mensagem, opcoes?: ExternalToast) =>
      sonner.success(mensagem, comPrazo(opcoes, DURACAO_PADRAO_AVISO)),
    info: (mensagem: Mensagem, opcoes?: ExternalToast) =>
      sonner.info(mensagem, comPrazo(opcoes, DURACAO_PADRAO_AVISO)),
    warning: (mensagem: Mensagem, opcoes?: ExternalToast) =>
      sonner.warning(mensagem, comPrazo(opcoes, DURACAO_PADRAO_AVISO)),
    message: (mensagem: Mensagem, opcoes?: ExternalToast) =>
      sonner.message(mensagem, comPrazo(opcoes, DURACAO_PADRAO_AVISO)),
    error: (mensagem: Mensagem, opcoes?: ExternalToast) =>
      sonner.error(mensagem, comPrazo(opcoes, Infinity)),
  },
);
