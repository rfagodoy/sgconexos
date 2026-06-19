import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import type { Produto } from "./types";
import { listProdutos, upsertProduto, deleteProdutoById } from "./actions";

let items: Produto[] = [];
let initialized = false;
let loading = true;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

async function initFromDB() {
  if (initialized) return;
  initialized = true;
  try {
    const dbItems = await listProdutos();
    items = dbItems;
  } catch (err) {
    console.error("[produtos] failed to load from DB:", err);
    initialized = false;
  } finally {
    loading = false;
    notify();
  }
}

/** Recarrega produtos do banco (usado após importação em massa). */
export async function reloadProdutos(): Promise<void> {
  try {
    items = await listProdutos();
    initialized = true;
    loading = false;
    notify();
  } catch (err) {
    console.error("[produtos] falha ao recarregar do banco:", err);
  }
}

export function useProdutos(): Produto[] {
  if (typeof window !== "undefined") {
    initFromDB();
  }
  return useSyncExternalStore(subscribe, () => items, () => []);
}

export function useProdutosLoading(): boolean {
  if (typeof window !== "undefined") {
    initFromDB();
  }
  return useSyncExternalStore(subscribe, () => loading, () => true);
}

export function useProduto(id: string | undefined): Produto | undefined {
  const list = useProdutos();
  return id ? list.find((p) => p.id === id) : undefined;
}

export function getProduto(id: string): Produto | undefined {
  return items.find((p) => p.id === id);
}

export function createProduto(
  input: Omit<Produto, "id" | "criadoEm" | "atualizadoEm">,
): Produto {
  const now = new Date().toISOString();
  const p: Produto = {
    ...input,
    id: `pr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    criadoEm: now,
    atualizadoEm: now,
  };
  items = [p, ...items];
  notify();
  upsertProduto({ data: p }).catch((err) => {
    console.error("[produtos] falha ao salvar no banco:", err);
    toast.error("Falha ao salvar o produto no banco de dados. Verifique se todos os campos obrigatórios do elenco estão preenchidos.");
    items = items.filter((x) => x.id !== p.id);
    notify();
  });
  return p;
}

export function updateProduto(
  id: string,
  patch: Partial<Produto>,
): Produto | undefined {
  let updated: Produto | undefined;
  items = items.map((p) => {
    if (p.id !== id) return p;
    updated = { ...p, ...patch, id: p.id, atualizadoEm: new Date().toISOString() };
    return updated;
  });
  notify();
  if (updated) {
    upsertProduto({ data: updated }).catch(() => {
      console.error(`[produtos] failed to update ${id} in DB`);
    });
  }
  return updated;
}

export function deleteProduto(id: string): void {
  const backup = items.find((p) => p.id === id);
  items = items.filter((p) => p.id !== id);
  notify();
  deleteProdutoById({ data: { id } }).catch(() => {
    if (backup) {
      items = [...items, backup];
      notify();
    }
  });
}

export function toggleStatusProduto(id: string): void {
  const p = items.find((x) => x.id === id);
  if (!p) return;
  updateProduto(id, { status: p.status === "ATIVO" ? "INATIVO" : "ATIVO" });
}
