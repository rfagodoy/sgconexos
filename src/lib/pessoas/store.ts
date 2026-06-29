import { useSyncExternalStore } from "react";
import type { Pessoa } from "./types";
import { listPessoas, upsertPessoa, deletePessoaById } from "./actions";

let pessoas: Pessoa[] = [];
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
    const dbItems = await listPessoas();
    pessoas = dbItems;
  } catch (err) {
    console.error("[pessoas] failed to load from DB:", err);
    initialized = false;
  } finally {
    loading = false;
    notify();
  }
}

/** Recarrega pessoas do banco (usado após importação em massa). */
export async function reloadPessoas(): Promise<void> {
  try {
    pessoas = await listPessoas();
    initialized = true;
    loading = false;
    notify();
  } catch (err) {
    console.error("[pessoas] falha ao recarregar do banco:", err);
  }
}

export function usePessoas(): Pessoa[] {
  if (typeof window !== "undefined") {
    initFromDB();
  }
  return useSyncExternalStore(
    subscribe,
    () => pessoas,
    () => [],
  );
}

export function usePessoasLoading(): boolean {
  if (typeof window !== "undefined") {
    initFromDB();
  }
  return useSyncExternalStore(
    subscribe,
    () => loading,
    () => true,
  );
}

export function usePessoa(id: string | undefined): Pessoa | undefined {
  const list = usePessoas();
  return id ? list.find((p) => p.id === id) : undefined;
}

export function getPessoa(id: string): Pessoa | undefined {
  return pessoas.find((p) => p.id === id);
}

export function createPessoa(input: Omit<Pessoa, "id" | "criadoEm" | "atualizadoEm">): Pessoa {
  const now = new Date().toISOString();
  const pessoa: Pessoa = {
    ...input,
    id: `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    criadoEm: now,
    atualizadoEm: now,
  };
  pessoas = [pessoa, ...pessoas];
  notify();
  upsertPessoa({ data: pessoa }).catch(() => {
    pessoas = pessoas.filter((p) => p.id !== pessoa.id);
    notify();
  });
  return pessoa;
}

export function updatePessoa(id: string, patch: Partial<Pessoa>): Pessoa | undefined {
  let updated: Pessoa | undefined;
  pessoas = pessoas.map((p) => {
    if (p.id !== id) return p;
    updated = { ...p, ...patch, id: p.id, atualizadoEm: new Date().toISOString() };
    return updated;
  });
  notify();
  if (updated) {
    upsertPessoa({ data: updated }).catch(() => {
      console.error(`[pessoas] failed to update ${id} in DB`);
    });
  }
  return updated;
}

export function deletePessoa(id: string): void {
  const backup = pessoas.find((p) => p.id === id);
  pessoas = pessoas.filter((p) => p.id !== id);
  notify();
  deletePessoaById({ data: { id } }).catch(() => {
    if (backup) {
      pessoas = [...pessoas, backup];
      notify();
    }
  });
}

export function toggleStatus(id: string): void {
  const p = pessoas.find((x) => x.id === id);
  if (!p) return;
  updatePessoa(id, { status: p.status === "ATIVO" ? "INATIVO" : "ATIVO" });
}
