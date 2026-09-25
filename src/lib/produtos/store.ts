import { useSyncExternalStore } from "react";
import { toast } from "@/lib/toast";
import type { Produto, LicenciamentoItem, ReexibicaoItem } from "./types";
import {
  listProdutos,
  upsertProduto,
  deleteProdutoById,
  updateProdutoFields,
  updateLicenciamentoFields,
  updateReexibicaoFields,
} from "./actions";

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

/**
 * Marca o cache como velho SEM recarregar.
 *
 * Depois de uma importação em massa, a tela de Conexos precisa que os cadastros
 * sejam relidos — mas ela não os usa mais, e chamar `listProdutos()` dali custava
 * 46 MB para encher um cache que ninguém naquela tela lê (ver F7.1). Invalidar é
 * o que essa tela precisa: quem abrir Produtos depois busca do banco, na hora em
 * que realmente precisa.
 */
export function invalidarProdutos(): void {
  initialized = false;
  loading = true;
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

export function useProdutos(): Produto[] {
  if (typeof window !== "undefined") {
    initFromDB();
  }
  return useSyncExternalStore(
    subscribe,
    () => items,
    () => [],
  );
}

export function useProdutosLoading(): boolean {
  if (typeof window !== "undefined") {
    initFromDB();
  }
  return useSyncExternalStore(
    subscribe,
    () => loading,
    () => true,
  );
}

export function useProduto(id: string | undefined): Produto | undefined {
  const list = useProdutos();
  return id ? list.find((p) => p.id === id) : undefined;
}

export function getProduto(id: string): Produto | undefined {
  return items.find((p) => p.id === id);
}

export function createProduto(input: Omit<Produto, "id" | "criadoEm" | "atualizadoEm">): Produto {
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
    toast.error(
      "Falha ao salvar o produto no banco de dados. Verifique se todos os campos obrigatórios do elenco estão preenchidos.",
    );
    items = items.filter((x) => x.id !== p.id);
    notify();
  });
  return p;
}

export function updateProduto(id: string, patch: Partial<Produto>): Produto | undefined {
  const original = items.find((p) => p.id === id);
  let updated: Produto | undefined;
  items = items.map((p) => {
    if (p.id !== id) return p;
    updated = { ...p, ...patch, id: p.id, atualizadoEm: new Date().toISOString() };
    return updated;
  });
  notify();
  if (updated) {
    upsertProduto({ data: updated }).catch((e) => {
      console.error(`[produtos] falha ao gravar ${id}`, e);
      if (original) {
        items = items.map((p) => (p.id === id ? original : p));
        notify();
      }
      toast.error("Não foi possível salvar o produto. A alteração foi revertida.");
    });
  }
  return updated;
}

// ── Edição inline (grid de Conexos): patch parcial otimista + persistência ────
// por id, SEM reescrever os filhos (evita a violação de FK do upsert completo).
// Retornam a promise da gravação para o chamador poder aguardar antes do refetch.

export function patchProdutoFields(id: string, patch: Partial<Produto>): Promise<unknown> {
  items = items.map((p) =>
    p.id === id ? { ...p, ...patch, id: p.id, atualizadoEm: new Date().toISOString() } : p,
  );
  notify();
  return updateProdutoFields({ data: { id, patch } }).catch((err) => {
    console.error(`[produtos] falha ao gravar campos de ${id}`, err);
    toast.error("Não foi possível salvar a alteração no produto.");
  });
}

export function patchLicenciamentoFields(
  produtoId: string,
  licId: string,
  patch: Partial<LicenciamentoItem>,
): Promise<unknown> {
  items = items.map((p) =>
    p.id !== produtoId
      ? p
      : {
          ...p,
          licenciamentos: p.licenciamentos.map((l) => (l.id === licId ? { ...l, ...patch } : l)),
        },
  );
  notify();
  return updateLicenciamentoFields({ data: { id: licId, patch } }).catch((err) => {
    console.error(`[produtos] falha ao gravar licenciamento ${licId}`, err);
    toast.error("Não foi possível salvar a alteração no licenciamento.");
  });
}

export function patchReexibicaoFields(
  produtoId: string,
  rxId: string,
  patch: Partial<ReexibicaoItem>,
): Promise<unknown> {
  items = items.map((p) =>
    p.id !== produtoId
      ? p
      : {
          ...p,
          reexibicoes: p.reexibicoes.map((r) => (r.id === rxId ? { ...r, ...patch } : r)),
        },
  );
  notify();
  return updateReexibicaoFields({ data: { id: rxId, patch } }).catch((err) => {
    console.error(`[produtos] falha ao gravar reexibição ${rxId}`, err);
    toast.error("Não foi possível salvar a alteração na reexibição.");
  });
}

export function deleteProduto(id: string): void {
  const backup = items.find((p) => p.id === id);
  items = items.filter((p) => p.id !== id);
  notify();
  deleteProdutoById({ data: { id } }).catch((e) => {
    console.error(`[produtos] falha ao excluir ${id}`, e);
    if (backup) {
      items = [...items, backup];
      notify();
    }
    toast.error("Não foi possível excluir o produto. Ele foi mantido.");
  });
}

export function toggleStatusProduto(id: string): void {
  const p = items.find((x) => x.id === id);
  if (!p) return;
  updateProduto(id, { status: p.status === "ATIVO" ? "INATIVO" : "ATIVO" });
}
