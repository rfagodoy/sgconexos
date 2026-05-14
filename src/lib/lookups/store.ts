import { useSyncExternalStore } from "react";
import type { LookupItem, StatusLookup } from "./types";

export interface LookupStore {
  use: () => LookupItem[];
  list: () => LookupItem[];
  create: (input: { nome: string; extra?: Record<string, string> }) => LookupItem;
  update: (id: string, patch: { nome?: string; extra?: Record<string, string> }) => void;
  remove: (id: string) => void;
  toggleStatus: (id: string) => void;
}

function pad2(n: number) {
  return n.toString().padStart(2, "0");
}

export function createLookupStore(opts: {
  storageKey: string;
  seed: Array<{ nome: string; extra?: Record<string, string> }>;
}): LookupStore {
  const { storageKey, seed } = opts;

  function buildSeed(): LookupItem[] {
    const now = new Date().toISOString();
    return seed.map((s, idx) => ({
      id: `${storageKey}-${idx + 1}`,
      codigo: pad2(idx + 1),
      nome: s.nome,
      extra: s.extra,
      status: "ATIVO" as StatusLookup,
      criadoEm: now,
      atualizadoEm: now,
    }));
  }

  function load(): LookupItem[] {
    if (typeof window === "undefined") return buildSeed();
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) return buildSeed();
      const parsed = JSON.parse(raw) as LookupItem[];
      return Array.isArray(parsed) && parsed.length ? parsed : buildSeed();
    } catch {
      return buildSeed();
    }
  }

  let items: LookupItem[] = load();
  const listeners = new Set<() => void>();

  function persist() {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(items));
    } catch {
      /* ignore */
    }
  }
  function emit() {
    persist();
    listeners.forEach((l) => l());
  }
  function subscribe(cb: () => void) {
    listeners.add(cb);
    return () => listeners.delete(cb);
  }

  function nextCodigo(): string {
    const max = items.reduce((acc, i) => Math.max(acc, parseInt(i.codigo, 10) || 0), 0);
    return pad2(max + 1);
  }

  return {
    use() {
      return useSyncExternalStore(
        subscribe,
        () => items,
        () => items,
      );
    },
    list() {
      return items;
    },
    create({ nome, extra }) {
      const now = new Date().toISOString();
      const item: LookupItem = {
        id: `${storageKey}-${Date.now().toString(36)}`,
        codigo: nextCodigo(),
        nome,
        extra,
        status: "ATIVO",
        criadoEm: now,
        atualizadoEm: now,
      };
      items = [...items, item];
      emit();
      return item;
    },
    update(id, patch) {
      items = items.map((i) =>
        i.id === id
          ? {
              ...i,
              nome: patch.nome ?? i.nome,
              extra: patch.extra !== undefined ? patch.extra : i.extra,
              atualizadoEm: new Date().toISOString(),
            }
          : i,
      );
      emit();
    },
    remove(id) {
      items = items.filter((i) => i.id !== id);
      emit();
    },
    toggleStatus(id) {
      items = items.map((i) =>
        i.id === id
          ? {
              ...i,
              status: i.status === "ATIVO" ? "INATIVO" : "ATIVO",
              atualizadoEm: new Date().toISOString(),
            }
          : i,
      );
      emit();
    },
  };
}
