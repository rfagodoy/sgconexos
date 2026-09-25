import { useSyncExternalStore } from "react";
import { toast } from "@/lib/toast";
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

/** Marca o cache como velho sem recarregar. Ver `invalidarProdutos`. */
export function invalidarContratos(): void {
  initialized = false;
  loading = true;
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
  const original = items.find((c) => c.id === id);
  let updated: Contrato | undefined;
  items = items.map((c) => {
    if (c.id !== id) return c;
    updated = { ...c, ...patch, id: c.id, atualizadoEm: new Date().toISOString() };
    return updated;
  });
  notify();
  if (updated) {
    upsertContrato({ data: updated }).catch((e) => {
      console.error(`[contratos] falha ao gravar ${id}`, e);
      // Reverte o otimismo: sem isto o usuário via o dado "salvo" que não gravou.
      if (original) {
        items = items.map((c) => (c.id === id ? original : c));
        notify();
      }
      toast.error("Não foi possível salvar o contrato. A alteração foi revertida.");
    });
  }
  return updated;
}

export function deleteContrato(id: string): void {
  const backup = items.find((c) => c.id === id);
  items = items.filter((c) => c.id !== id);
  notify();
  deleteContratoById({ data: { id } }).catch((e) => {
    console.error(`[contratos] falha ao excluir ${id}`, e);
    if (backup) {
      items = [...items, backup];
      notify();
    }
    toast.error("Não foi possível excluir o contrato. Ele foi mantido.");
  });
}

export function toggleStatusContrato(id: string): void {
  const c = items.find((x) => x.id === id);
  if (!c) return;
  updateContrato(id, { status: c.status === "ATIVO" ? "INATIVO" : "ATIVO" });
}
