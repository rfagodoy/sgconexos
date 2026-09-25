import { useSyncExternalStore } from "react";
import { toast } from "@/lib/toast";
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

/** Marca o cache como velho sem recarregar. Ver `invalidarProdutos`. */
export function invalidarPessoas(): void {
  initialized = false;
  loading = true;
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
  upsertPessoa({ data: pessoa }).catch((e) => {
    console.error(`[pessoas] falha ao criar ${pessoa.id}`, e);
    pessoas = pessoas.filter((p) => p.id !== pessoa.id);
    notify();
    toast.error("Não foi possível criar a pessoa. O cadastro foi desfeito.");
  });
  return pessoa;
}

export function updatePessoa(id: string, patch: Partial<Pessoa>): Pessoa | undefined {
  const original = pessoas.find((p) => p.id === id);
  let updated: Pessoa | undefined;
  pessoas = pessoas.map((p) => {
    if (p.id !== id) return p;
    updated = { ...p, ...patch, id: p.id, atualizadoEm: new Date().toISOString() };
    return updated;
  });
  notify();
  if (updated) {
    upsertPessoa({ data: updated }).catch((e) => {
      console.error(`[pessoas] falha ao gravar ${id}`, e);
      if (original) {
        pessoas = pessoas.map((p) => (p.id === id ? original : p));
        notify();
      }
      toast.error("Não foi possível salvar a pessoa. A alteração foi revertida.");
    });
  }
  return updated;
}

export function deletePessoa(id: string): void {
  const backup = pessoas.find((p) => p.id === id);
  pessoas = pessoas.filter((p) => p.id !== id);
  notify();
  deletePessoaById({ data: { id } }).catch((e) => {
    console.error(`[pessoas] falha ao excluir ${id}`, e);
    if (backup) {
      pessoas = [...pessoas, backup];
      notify();
    }
    toast.error("Não foi possível excluir a pessoa. Ela foi mantida.");
  });
}

export function toggleStatus(id: string): void {
  const p = pessoas.find((x) => x.id === id);
  if (!p) return;
  updatePessoa(id, { status: p.status === "ATIVO" ? "INATIVO" : "ATIVO" });
}
