import { useSyncExternalStore } from "react";
import type { Contrato } from "./types";
import { listContratos, upsertContrato, deleteContratoById } from "./actions";

let items: Contrato[] = [];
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
    const dbItems = await listContratos();
    items = dbItems;
  } catch (err) {
    console.error("[contratos] failed to load from DB:", err);
    initialized = false;
  } finally {
    loading = false;
    notify();
  }
}

/** Recarrega contratos do banco (usado após importação em massa). */
export async function reloadContratos(): Promise<void> {
  try {
    items = await listContratos();
    initialized = true;
    loading = false;
    notify();
  } catch (err) {
    console.error("[contratos] falha ao recarregar do banco:", err);
  }
}

export function useContratos(): Contrato[] {
  if (typeof window !== "undefined") {
    initFromDB();
  }
  return useSyncExternalStore(
    subscribe,
    () => items,
    () => [],
  );
}

export function useContratosLoading(): boolean {
  if (typeof window !== "undefined") {
    initFromDB();
  }
  return useSyncExternalStore(
    subscribe,
    () => loading,
    () => true,
  );
}

export function useContrato(id: string | undefined): Contrato | undefined {
  const list = useContratos();
  return id ? list.find((c) => c.id === id) : undefined;
}

export function getContrato(id: string): Contrato | undefined {
  return items.find((c) => c.id === id);
}

export function createContrato(
  input: Omit<Contrato, "id" | "criadoEm" | "atualizadoEm">,
): Contrato {
  const now = new Date().toISOString();
  const c: Contrato = {
    ...input,
    id: `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    criadoEm: now,
    atualizadoEm: now,
  };
  items = [c, ...items];
  notify();
  upsertContrato({ data: c }).catch(() => {
    items = items.filter((x) => x.id !== c.id);
    notify();
  });
  return c;
}

export function updateContrato(id: string, patch: Partial<Contrato>): Contrato | undefined {
  let updated: Contrato | undefined;
  items = items.map((c) => {
    if (c.id !== id) return c;
    updated = { ...c, ...patch, id: c.id, atualizadoEm: new Date().toISOString() };
    return updated;
  });
  notify();
  if (updated) {
    upsertContrato({ data: updated }).catch(() => {
      console.error(`[contratos] failed to update ${id} in DB`);
    });
  }
  return updated;
}

export function deleteContrato(id: string): void {
  const backup = items.find((c) => c.id === id);
  items = items.filter((c) => c.id !== id);
  notify();
  deleteContratoById({ data: { id } }).catch(() => {
    if (backup) {
      items = [...items, backup];
      notify();
    }
  });
}

export function toggleStatusContrato(id: string): void {
  const c = items.find((x) => x.id === id);
  if (!c) return;
  updateContrato(id, { status: c.status === "ATIVO" ? "INATIVO" : "ATIVO" });
}
