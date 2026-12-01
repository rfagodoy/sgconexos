/**
 * `fetch` das server functions no navegador, com teto de ritmo e nova
 * tentativa quando o WAF recusa por excesso.
 *
 * Motivo (01/12/2026): o WAF da produção tem limite de 100 requisições por
 * segundo, e arrastar a barra da grade de Conexos no modo "Todos" chegava a 88
 * por segundo com um usuário só (medido em `scripts/medir-rajadas-e2e.ts`). A
 * grade foi corrigida na origem (`carregarFaixa`); isto aqui é a proteção para
 * todas as outras telas, presentes e futuras:
 *
 * - **Teto de ritmo por aba** (balde de fichas): até `capacidade` chamadas de
 *   uma vez e, depois disso, `porSegundo`. O que passa espera na fila — a tela
 *   fica um instante mais lenta em vez de receber erro. O uso normal medido
 *   (abrir Conexos: 25 chamadas) cabe no balde cheio e não espera nada.
 * - **Nova tentativa no 429 do WAF**: espera o `Retry-After` (ou 0,5 s, 1 s,
 *   2 s) e manda de novo. Só quando a resposta NÃO veio do sistema: o 429 do
 *   próprio sistema (login bloqueado por tentativas) chega com o cabeçalho
 *   `x-tss-serialized` do TanStack e vai direto para a tela, como sempre foi.
 *   Reenviar é seguro: o 429 do WAF significa que a chamada não chegou ao
 *   servidor.
 *
 * Só roda no navegador: no SSR as server functions são chamadas direto.
 */

export type OpcoesFetchLimitado = {
  /** Chamadas permitidas de uma vez, com o balde cheio. */
  capacidade: number;
  /** Ritmo sustentado depois que o balde esvazia. */
  porSegundo: number;
  /** Novas tentativas depois de um 429 do WAF. */
  tentativas: number;
  /** Teto da espera entre tentativas, mesmo com `Retry-After` maior. */
  esperaMaximaMs: number;
  agora?: () => number;
  dormir?: (ms: number, sinal?: AbortSignal | null) => Promise<void>;
};

export const LIMITE_PADRAO: OpcoesFetchLimitado = {
  capacidade: 30,
  porSegundo: 20,
  tentativas: 3,
  esperaMaximaMs: 10_000,
};

/** Espera `ms`, ou rejeita na hora se o sinal abortar (consulta trocada). */
export function dormirAbortavel(ms: number, sinal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (sinal?.aborted) return reject(sinal.reason);
    const id = setTimeout(() => {
      sinal?.removeEventListener("abort", aoAbortar);
      resolve();
    }, ms);
    function aoAbortar() {
      clearTimeout(id);
      reject(sinal!.reason);
    }
    sinal?.addEventListener("abort", aoAbortar, { once: true });
  });
}

/** `Retry-After` em segundos ou data HTTP; nulo se ausente ou ilegível. */
function esperaPedida(resposta: Response, agora: number): number | null {
  const valor = resposta.headers.get("retry-after");
  if (!valor) return null;
  const segundos = Number(valor);
  if (Number.isFinite(segundos)) return Math.max(0, segundos * 1000);
  const data = Date.parse(valor);
  return Number.isNaN(data) ? null : Math.max(0, data - agora);
}

export function criarFetchLimitado(
  base: typeof fetch,
  opcoes: OpcoesFetchLimitado = LIMITE_PADRAO,
): typeof fetch {
  const agora = opcoes.agora ?? (() => performance.now());
  const dormir = opcoes.dormir ?? dormirAbortavel;
  let fichas = opcoes.capacidade;
  let ultimaRecarga = agora();

  /**
   * Reserva uma ficha. Fica negativa quando há fila: cada chamada sabe na hora
   * quanto esperar, sem precisar de uma fila explícita.
   */
  async function reservar(sinal?: AbortSignal | null) {
    const instante = agora();
    fichas = Math.min(
      opcoes.capacidade,
      fichas + ((instante - ultimaRecarga) / 1000) * opcoes.porSegundo,
    );
    ultimaRecarga = instante;
    fichas -= 1;
    if (fichas >= 0) return;
    try {
      await dormir((-fichas / opcoes.porSegundo) * 1000, sinal);
    } catch (erro) {
      fichas += 1; // desistiu antes de sair: devolve a vaga
      throw erro;
    }
  }

  return async function fetchLimitado(entrada, init) {
    const sinal = init?.signal ?? null;
    // Corpo em fluxo não pode ser reenviado; as server functions mandam texto
    // ou formulário, mas a regra fica explícita.
    const reenviavel = !(init?.body instanceof ReadableStream);
    for (let tentativa = 0; ; tentativa++) {
      await reservar(sinal);
      const resposta = await base(entrada, init);
      const doWaf = resposta.status === 429 && !resposta.headers.has("x-tss-serialized");
      if (!doWaf || !reenviavel || tentativa >= opcoes.tentativas) return resposta;
      const espera = Math.min(
        opcoes.esperaMaximaMs,
        esperaPedida(resposta, Date.now()) ?? 500 * 2 ** tentativa,
      );
      console.warn(
        `[rede] recusada por excesso de requisições (429); nova tentativa em ${Math.round(espera)} ms`,
      );
      await resposta.body?.cancel().catch(() => {});
      await dormir(espera, sinal);
    }
  } as typeof fetch;
}
