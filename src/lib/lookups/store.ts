import { useSyncExternalStore } from "react";
import type { LookupItem, StatusLookup } from "./types";

export interface LookupStore {
  use: () => LookupItem[];
  list: () => LookupItem[];
  /** Modo do código: "auto" (sequencial 2 dígitos) ou "manual" (texto). */
  codeMode: "auto" | "manual";
  /** Comprimento máximo do código (relevante em modo manual). */
  codeLength: number;
  create: (input: { nome: string; codigo?: string; extra?: Record<string, string> }) => LookupItem;
  update: (
    id: string,
    patch: { nome?: string; codigo?: string; extra?: Record<string, string> },
  ) => void;
  remove: (id: string) => void;
  toggleStatus: (id: string) => void;
  /** Verifica se o código já existe (excluindo opcionalmente um id). */
  isCodigoTaken: (codigo: string, ignoreId?: string) => boolean;
  /** Próximo código sugerido (apenas modo auto). */
  nextCodigo: () => string;
}

function pad2(n: number) {
  return n.toString().padStart(2, "0");
}

export function createLookupStore(opts: {
  storageKey: string;
  seed: Array<{ nome: string; codigo?: string; extra?: Record<string, string> }>;
  /** "auto" gera código sequencial de 2 dígitos. "manual" usa código informado. */
  codeMode?: "auto" | "manual";
  /** Comprimento máximo do código (default: 2 para auto, 3 para manual). */
  codeLength?: number;
}): LookupStore {
  const codeMode = opts.codeMode ?? "auto";
  const codeLength = opts.codeLength ?? (codeMode === "auto" ? 2 : 3);
  const { storageKey, seed } = opts;

  function buildSeed(): LookupItem[] {
    const now = new Date().toISOString();
    return seed.map((s, idx) => ({
      id: `${storageKey}-${idx + 1}`,
      codigo: s.codigo ?? pad2(idx + 1),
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

  function isCodigoTaken(codigo: string, ignoreId?: string) {
    const c = codigo.trim().toUpperCase();
    return items.some((i) => i.id !== ignoreId && i.codigo.toUpperCase() === c);
  }

  return {
    codeMode,
    codeLength,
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
    nextCodigo,
    isCodigoTaken,
    create({ nome, codigo, extra }) {
      const now = new Date().toISOString();
      const code =
        codeMode === "auto" ? nextCodigo() : (codigo ?? "").trim();
      const item: LookupItem = {
        id: `${storageKey}-${Date.now().toString(36)}`,
        codigo: code,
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
              codigo:
                codeMode === "manual" && patch.codigo !== undefined
                  ? patch.codigo.trim()
                  : i.codigo,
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
