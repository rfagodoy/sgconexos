/**
 * Cache de cadastros POR ID, no navegador (1.1.13).
 *
 * Até a 1.1.12, cada store (`pessoas`, `produtos`, `contratos`) era a tabela
 * INTEIRA em memória: abrir o detalhe de um produto baixava todas as pessoas e
 * todos os contratos, e a lista de produtos baixava os filhos de todas as
 * obras. Depois de importar 80 mil conexos o sistema inteiro ficou lento — uma
 * resposta JSON grande segura o event loop do Node, e as outras telas esperam.
 *
 * Agora o store guarda só os registros que alguém abriu, cada um buscado pelo
 * id. As LISTAS não passam por aqui: são páginas pedidas ao servidor (ver
 * `@/lib/cadastros/pagina`). O que liga as duas coisas é `versaoLista` — toda
 * gravação feita pelo store a incrementa, e a lista aberta refaz a consulta.
 *
 * ⚠️ Os mutadores de cada store (`updatePessoa`…) partem do registro em cache
 * para montar o objeto completo do upsert. Por isso as telas de edição leem o
 * registro por `use…(id)` antes de abrir o formulário — e o mutador avisa, em
 * vez de não gravar em silêncio, quando o registro não está aqui.
 */
import { useSyncExternalStore } from "react";

export interface CacheRegistros<T extends { id: string }> {
  /** O registro (ou `undefined` enquanto carrega / se não existe). Busca sob demanda. */
  useRegistro(id: string | undefined): T | undefined;
  /** `true` enquanto o registro ainda não chegou do servidor pela primeira vez. */
  useCarregando(id: string | undefined): boolean;
  /** Muda a cada gravação: a lista paginada usa como dependência para recarregar. */
  useVersaoLista(): number;
  obter(id: string): T | undefined;
  gravarLocal(registro: T): void;
  removerLocal(id: string): void;
  /** Uma gravação terminou (bem ou mal): a lista aberta deve reler a página. */
  listaMudou(): void;
  /** Marca tudo como velho SEM buscar: quem estiver aberto, ou abrir depois, relê. */
  invalidar(): void;
}

export function criarCacheRegistros<T extends { id: string }>(
  nome: string,
  buscar: (id: string) => Promise<T | null>,
): CacheRegistros<T> {
  type Entrada = { valor: T | null; geracao: number };
  const registros = new Map<string, Entrada>();
  const pendentes = new Set<string>();
  let geracao = 0;
  let versaoLista = 0;
  const listeners = new Set<() => void>();

  const notify = () => listeners.forEach((ouvinte) => ouvinte());
  const subscribe = (cb: () => void) => {
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  };

  function carregar(id: string) {
    const existente = registros.get(id);
    if ((existente && existente.geracao === geracao) || pendentes.has(id)) return;
    pendentes.add(id);
    const geracaoPedida = geracao;
    buscar(id)
      .then((valor) => registros.set(id, { valor, geracao: geracaoPedida }))
      .catch((err) => {
        console.error(`[${nome}] falha ao carregar ${id}:`, err);
        // Registra a falha (mantendo o que já havia) para não buscar de novo a
        // cada renderização — senão um servidor fora viraria um laço de pedidos.
        registros.set(id, { valor: existente?.valor ?? null, geracao: geracaoPedida });
      })
      .finally(() => {
        pendentes.delete(id);
        notify();
      });
  }

  return {
    useRegistro(id) {
      // Mesmo padrão dos stores antigos: a busca é disparada na renderização,
      // e só no navegador (no SSR não há sessão para o servidor conferir).
      if (typeof window !== "undefined" && id) carregar(id);
      return useSyncExternalStore(
        subscribe,
        () => (id ? (registros.get(id)?.valor ?? undefined) : undefined),
        () => undefined,
      );
    },
    useCarregando(id) {
      return useSyncExternalStore(
        subscribe,
        () => !!id && !registros.has(id),
        () => true,
      );
    },
    useVersaoLista() {
      return useSyncExternalStore(
        subscribe,
        () => versaoLista,
        () => 0,
      );
    },
    obter: (id) => registros.get(id)?.valor ?? undefined,
    gravarLocal(registro) {
      registros.set(registro.id, { valor: registro, geracao });
      notify();
    },
    removerLocal(id) {
      registros.set(id, { valor: null, geracao });
      notify();
    },
    listaMudou() {
      versaoLista++;
      notify();
    },
    invalidar() {
      geracao++;
      versaoLista++;
      notify();
    },
  };
}
