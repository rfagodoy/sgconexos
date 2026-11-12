/**
 * Um canal de eventos (SSE) por janela do navegador, compartilhado (1.4.19).
 *
 * Até a 1.4.18, a autenticação e a presença da grade abriam cada uma o seu
 * `EventSource`. Com as abas de trabalho (`src/lib/abas.ts`), cada aba é o
 * sistema inteiro de novo, e cada uma abriria os seus. Em HTTP/1.1 o navegador
 * aceita só 6 conexões simultâneas por servidor, e um SSE prende uma para
 * sempre: com 3 ou 4 abas, nenhuma outra requisição sairia e o sistema
 * pararia. (No PRD o sistema responde direto na porta 3000, em HTTP/1.1.)
 *
 * Agora há UM `EventSource`, na janela principal, e todos assinam nele: a
 * autenticação, a presença e as abas (que alcançam a janela de cima, da mesma
 * origem). O servidor manda permissões, colunas, importação e presença a toda
 * conexão do usuário, então uma conexão só recebe tudo o que as duas recebiam.
 *
 * O `EventSource` é criado no contexto da janela DONA, para não morrer junto
 * com a aba que por acaso pediu primeiro. Cada assinatura devolve a sua
 * limpeza; a última a sair fecha a conexão.
 */
import { CAMINHO_EVENTOS } from "./protocolo";

interface Canal {
  fonte: EventSource | null;
  assinantes: number;
}

type JanelaComCanal = Window & { __sgcCanalDeEventos?: Canal };

/** A janela de cima, se for do sistema (mesma origem); senão, esta. */
function janelaDona(): JanelaComCanal {
  try {
    const topo = window.top as JanelaComCanal | null;
    // Ler `location.origin` de outra origem lança — e aí a dona é esta.
    if (topo && topo !== window && topo.location.origin === window.location.origin) return topo;
  } catch {
    /* outra origem */
  }
  return window as JanelaComCanal;
}

export interface Assinatura {
  /** Eventos nomeados do servidor (`EVENTO_PERMISSOES`, `EVENTO_PRESENCA`…). */
  eventos: Record<string, (ev: MessageEvent<string>) => void>;
  aoAbrir?: () => void;
  aoCair?: () => void;
}

/** Assina o canal; devolve a função que desfaz a assinatura. */
export function assinarEventos({ eventos, aoAbrir, aoCair }: Assinatura): () => void {
  const dona = janelaDona();
  const canal = (dona.__sgcCanalDeEventos ??= { fonte: null, assinantes: 0 });
  if (!canal.fonte) {
    const Construtor = (dona as unknown as { EventSource: typeof EventSource }).EventSource;
    canal.fonte = new Construtor(CAMINHO_EVENTOS);
    // Queda é esperada (suspensão, troca de rede, reinício do servidor): o
    // EventSource tenta de novo sozinho. Isto só evita sujar o console.
    canal.fonte.onerror = () => {};
  }
  const fonte = canal.fonte;
  canal.assinantes++;

  const ouvintes: Array<[string, EventListener]> = Object.entries(eventos).map(([nome, fn]) => [
    nome,
    ((ev: Event) => fn(ev as MessageEvent<string>)) as EventListener,
  ]);
  if (aoAbrir) ouvintes.push(["open", () => aoAbrir()]);
  if (aoCair) ouvintes.push(["error", () => aoCair()]);
  for (const [nome, fn] of ouvintes) fonte.addEventListener(nome, fn);
  // Chegou depois de aberto: o "open" já passou.
  if (aoAbrir && fonte.readyState === EventSource.OPEN) queueMicrotask(aoAbrir);

  let ativa = true;
  const sair = () => {
    if (!ativa) return;
    ativa = false;
    for (const [nome, fn] of ouvintes) fonte.removeEventListener(nome, fn);
    canal.assinantes--;
    if (canal.assinantes <= 0 && canal.fonte === fonte) {
      fonte.close();
      canal.fonte = null;
      canal.assinantes = 0;
    }
  };
  // Uma aba fechada não roda os `return` dos efeitos: sem isto, os ouvintes
  // dela ficariam presos ao canal da janela principal.
  if (dona !== window) window.addEventListener("pagehide", sair, { once: true });
  return sair;
}
