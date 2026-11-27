import { useSyncExternalStore } from "react";
import { lerRecusaSomenteConsulta } from "@/lib/auth/somente-consulta-regra";
import type { ExtraField, LookupItem } from "./types";
import type { LookupTableActions } from "./actions";
import { REGRAS_LOOKUP, normalizarCodigo, proximoCodigo, type TabelaLookup } from "./regras";

type EntradaLookup = { nome: string; codigo?: string; extra?: Record<string, string> };

export interface LookupStore {
  use: () => LookupItem[];
  list: () => LookupItem[];
  reload: () => Promise<void>;
  tabela: TabelaLookup;
  codeMode: "auto" | "manual";
  codeLength: number;
  nameMaxLength: number;
  extraFields: ExtraField[];
  /**
   * Inclui sem esperar o servidor (o item aparece na hora; recusado, some).
   * Para a tela que precisa do id na mesma hora, como o select de contratos.
   */
  create: (input: EntradaLookup) => LookupItem;
  /**
   * Inclui e ESPERA o servidor (1.4.31): a recusa (nome repetido, código em
   * uso, regra do cadastro) sobe como erro com a frase do servidor, e o aviso
   * de sucesso só aparece depois que ele aceitou.
   */
  criarConfirmado: (input: EntradaLookup) => Promise<LookupItem>;
  /**
   * Atualiza na hora na tela e grava no banco. A promessa resolve quando o
   * banco respondeu (`false` se falhou; nunca rejeita): quem precisa do dado
   * gravado antes de seguir, como a grade de Conexos, espera por ela.
   */
  update: (
    id: string,
    patch: { nome?: string; codigo?: string; extra?: Record<string, string> },
  ) => Promise<boolean>;
  /** O mesmo que `update`, mas a recusa sobe como erro com a frase do servidor. */
  atualizarConfirmado: (
    id: string,
    patch: { nome?: string; codigo?: string; extra?: Record<string, string> },
  ) => Promise<void>;
  /** Exclui e ESPERA o servidor (1.4.31); recusada, o item volta e o erro sobe. */
  remove: (id: string) => Promise<void>;
  /** Ativa/inativa e espera o servidor; recusada, volta o status e o erro sobe. */
  toggleStatus: (id: string) => Promise<void>;
  isCodigoTaken: (codigo: string, ignoreId?: string) => boolean;
  nextCodigo: () => string;
}

/** A frase de uma recusa do servidor para o aviso da tela. */
export function mensagemDaRecusa(erro: unknown, padrao: string): string {
  return (
    lerRecusaSomenteConsulta(erro) ??
    (erro instanceof Error && erro.message ? erro.message : padrao)
  );
}

export function createLookupStore(opts: {
  storageKey: string;
  /** A tabela no banco; dela saem as regras (`regras.ts`, 1.4.31). */
  tabela: TabelaLookup;
  /** Sem uso desde que os lookups vêm do banco; fica pela assinatura de `stores.ts`. */
  seed: Array<EntradaLookup>;
  actions: LookupTableActions;
}): LookupStore {
  const { storageKey, actions, tabela } = opts;
  const regra = REGRAS_LOOKUP[tabela];
  const { codeMode, codeLength } = regra;

  let items: LookupItem[] = [];
  let initialized = false;
  const listeners = new Set<() => void>();

  function notify() {
    listeners.forEach((ouvinte) => ouvinte());
  }

  function subscribe(cb: () => void) {
    listeners.add(cb);
    return () => listeners.delete(cb);
  }

  async function initFromDB() {
    if (initialized) return;
    initialized = true;
    try {
      const dbItems = await actions.listAll();
      if (dbItems.length > 0) {
        items = dbItems;
        notify();
      }
    } catch (err) {
      console.error(`[${storageKey}] failed to load from DB:`, err);
      initialized = false;
    }
  }

  function nextCodigo(): string {
    return proximoCodigo(
      items.map((i) => i.codigo),
      codeLength,
    );
  }

  function isCodigoTaken(codigo: string, ignoreId?: string) {
    const codigoLimpo = normalizarCodigo(codigo);
    return items.some((i) => i.id !== ignoreId && normalizarCodigo(i.codigo) === codigoLimpo);
  }

  /** Troca o item pelo id (ou o tira, com `null`) e avisa a tela. */
  function substituir(id: string, item: LookupItem | null) {
    items = item ? items.map((i) => (i.id === id ? item : i)) : items.filter((i) => i.id !== id);
    notify();
  }

  function novoItem({ nome, codigo, extra }: EntradaLookup): LookupItem {
    const now = new Date().toISOString();
    return {
      id: `${storageKey}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      // Código automático: o número aqui é só a prévia; o servidor numera
      // (1.4.31) e o que ele gravou substitui este quando a resposta chega.
      codigo: codeMode === "auto" ? nextCodigo() : normalizarCodigo(codigo),
      nome,
      extra,
      status: "ATIVO",
      criadoEm: now,
      atualizadoEm: now,
    };
  }

  async function gravarNovo(item: LookupItem): Promise<LookupItem> {
    items = [...items, item];
    notify();
    try {
      const { codigo } = await actions.upsert({ data: item });
      const gravado = { ...item, codigo };
      substituir(item.id, gravado);
      return gravado;
    } catch (erro) {
      substituir(item.id, null);
      throw erro;
    }
  }

  async function atualizarConfirmado(
    id: string,
    patch: { nome?: string; codigo?: string; extra?: Record<string, string> },
  ): Promise<void> {
    const original = items.find((i) => i.id === id);
    if (!original) throw new Error("Registro não encontrado: recarregue a página.");
    const updated: LookupItem = {
      ...original,
      nome: patch.nome ?? original.nome,
      codigo:
        codeMode === "manual" && patch.codigo !== undefined
          ? normalizarCodigo(patch.codigo)
          : original.codigo,
      extra: patch.extra !== undefined ? patch.extra : original.extra,
      atualizadoEm: new Date().toISOString(),
    };
    substituir(id, updated);
    try {
      await actions.upsert({ data: updated });
    } catch (erro) {
      // Recusado: a tela volta a mostrar o que está gravado.
      substituir(id, original);
      throw erro;
    }
  }

  return {
    tabela,
    codeMode,
    codeLength,
    nameMaxLength: regra.nameMaxLength,
    extraFields: regra.extraFields,
    use() {
      if (typeof window !== "undefined") {
        initFromDB();
      }
      return useSyncExternalStore(
        subscribe,
        () => items,
        () => items,
      );
    },
    list() {
      return items;
    },
    async reload() {
      try {
        items = await actions.listAll();
        initialized = true;
        notify();
      } catch (err) {
        console.error(`[${storageKey}] falha ao recarregar do banco:`, err);
      }
    },
    nextCodigo,
    isCodigoTaken,
    create(input) {
      const item = novoItem(input);
      gravarNovo(item).catch((erro) => {
        console.error(`[${storageKey}] falha ao incluir`, erro);
      });
      return item;
    },
    criarConfirmado(input) {
      return gravarNovo(novoItem(input));
    },
    update(id, patch) {
      return atualizarConfirmado(id, patch).then(
        () => true,
        (erro) => {
          console.error(`[${storageKey}] failed to update ${id} in DB`, erro);
          return false;
        },
      );
    },
    atualizarConfirmado,
    async remove(id) {
      // Só sai da tela depois que o servidor aceitou (1.4.31): antes a linha
      // sumia e o aviso "Registro excluído." aparecia mesmo quando o banco
      // recusava a exclusão de um registro em uso.
      await actions.delete({ data: { id } });
      substituir(id, null);
    },
    async toggleStatus(id) {
      const original = items.find((i) => i.id === id);
      if (!original) return;
      const updated: LookupItem = {
        ...original,
        status: original.status === "ATIVO" ? "INATIVO" : "ATIVO",
        atualizadoEm: new Date().toISOString(),
      };
      substituir(id, updated);
      try {
        await actions.upsert({ data: updated });
      } catch (erro) {
        substituir(id, original);
        throw erro;
      }
    },
  };
}
