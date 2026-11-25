import { useSyncExternalStore } from "react";
import type { LookupItem, StatusLookup } from "./types";
import type { LookupTableActions } from "./actions";

export interface LookupStore {
  use: () => LookupItem[];
  list: () => LookupItem[];
  reload: () => Promise<void>;
  codeMode: "auto" | "manual";
  codeLength: number;
  create: (input: { nome: string; codigo?: string; extra?: Record<string, string> }) => LookupItem;
  /**
   * Atualiza na hora na tela e grava no banco. A promessa resolve quando o
   * banco respondeu (`false` se falhou; nunca rejeita): quem precisa do dado
   * gravado antes de seguir, como a grade de Conexos, espera por ela.
   */
  update: (
    id: string,
    patch: { nome?: string; codigo?: string; extra?: Record<string, string> },
  ) => Promise<boolean>;
  remove: (id: string) => void;
  toggleStatus: (id: string) => void;
  isCodigoTaken: (codigo: string, ignoreId?: string) => boolean;
  nextCodigo: () => string;
}

function pad2(numero: number) {
  return numero.toString().padStart(2, "0");
}

export function createLookupStore(opts: {
  storageKey: string;
  seed: Array<{ nome: string; codigo?: string; extra?: Record<string, string> }>;
  codeMode?: "auto" | "manual";
  codeLength?: number;
  actions: LookupTableActions;
}): LookupStore {
  const codeMode = opts.codeMode ?? "auto";
  const codeLength = opts.codeLength ?? (codeMode === "auto" ? 2 : 3);
  const { storageKey, seed, actions } = opts;

  function buildSeed(): LookupItem[] {
    const now = new Date().toISOString();
    return seed.map((semente, idx) => ({
      id: `${storageKey}-${idx + 1}`,
      codigo: semente.codigo ?? pad2(idx + 1),
      nome: semente.nome,
      extra: semente.extra,
      status: "ATIVO" as StatusLookup,
      criadoEm: now,
      atualizadoEm: now,
    }));
  }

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
    const max = items.reduce((acc, i) => Math.max(acc, parseInt(i.codigo, 10) || 0), 0);
    return (max + 1).toString().padStart(codeLength, "0");
  }

  function isCodigoTaken(codigo: string, ignoreId?: string) {
    const codigoLimpo = codigo.trim().toUpperCase();
    return items.some((i) => i.id !== ignoreId && i.codigo.toUpperCase() === codigoLimpo);
  }

  return {
    codeMode,
    codeLength,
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
    create({ nome, codigo, extra }) {
      const now = new Date().toISOString();
      const code = codeMode === "auto" ? nextCodigo() : (codigo ?? "").trim();
      const item: LookupItem = {
        id: `${storageKey}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        codigo: code,
        nome,
        extra,
        status: "ATIVO",
        criadoEm: now,
        atualizadoEm: now,
      };
      items = [...items, item];
      notify();
      actions.upsert({ data: item }).catch(() => {
        items = items.filter((i) => i.id !== item.id);
        notify();
      });
      return item;
    },
    update(id, patch) {
      let updated: LookupItem | undefined;
      items = items.map((i) => {
        if (i.id !== id) return i;
        updated = {
          ...i,
          nome: patch.nome ?? i.nome,
          codigo:
            codeMode === "manual" && patch.codigo !== undefined ? patch.codigo.trim() : i.codigo,
          extra: patch.extra !== undefined ? patch.extra : i.extra,
          atualizadoEm: new Date().toISOString(),
        };
        return updated;
      });
      notify();
      if (!updated) return Promise.resolve(false);
      return actions.upsert({ data: updated }).then(
        () => true,
        () => {
          console.error(`[${storageKey}] failed to update ${id} in DB`);
          return false;
        },
      );
    },
    remove(id) {
      const backup = items.find((i) => i.id === id);
      items = items.filter((i) => i.id !== id);
      notify();
      actions.delete({ data: { id } }).catch(() => {
        if (backup) {
          items = [...items, backup];
          notify();
        }
      });
    },
    toggleStatus(id) {
      let updated: LookupItem | undefined;
      items = items.map((i) => {
        if (i.id !== id) return i;
        updated = {
          ...i,
          status: i.status === "ATIVO" ? "INATIVO" : "ATIVO",
          atualizadoEm: new Date().toISOString(),
        };
        return updated;
      });
      notify();
      if (updated) {
        actions.upsert({ data: updated }).catch(() => {
          console.error(`[${storageKey}] failed to toggle status ${id} in DB`);
        });
      }
    },
  };
}
