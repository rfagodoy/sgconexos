import { useSyncExternalStore } from "react";
import type { Conexo, ConexoAudit } from "./types";
import type { Produto } from "@/lib/produtos/types";

const STORAGE_KEY = "conexos:conexos:v1";
const AUDIT_KEY = "conexos:conexos-audit:v1";

let items: Conexo[] = load<Conexo>(STORAGE_KEY);
let audit: ConexoAudit[] = load<ConexoAudit>(AUDIT_KEY);
const listeners = new Set<() => void>();

function load<T>(key: string): T[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T[]) : [];
  } catch {
    return [];
  }
}

function persist() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    window.localStorage.setItem(AUDIT_KEY, JSON.stringify(audit));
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

export function useConexos(): Conexo[] {
  return useSyncExternalStore(subscribe, () => items, () => items);
}

export function useConexosAudit(): ConexoAudit[] {
  return useSyncExternalStore(subscribe, () => audit, () => audit);
}

export function getConexosByProduto(produtoId: string): Conexo[] {
  return items.filter((c) => c.produtoId === produtoId);
}

export function updateConexo(id: string, patch: Partial<Conexo>): Conexo | undefined {
  let updated: Conexo | undefined;
  items = items.map((c) => {
    if (c.id !== id) return c;
    updated = { ...c, ...patch, id: c.id };
    return updated;
  });
  emit();
  return updated;
}

const uid = (p: string) =>
  `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

/**
 * Gera um registro de conexo (origem = VENDA) para cada membro do elenco do produto.
 * Substitui conexos de venda anteriores do mesmo produto para evitar duplicidade.
 */
export function gerarConexosVenda(produto: Produto): {
  criados: number;
  audit: ConexoAudit;
} {
  // Remove conexos de venda anteriores do produto (regeração idempotente).
  items = items.filter(
    (c) => !(c.produtoId === produto.id && c.origem === "VENDA"),
  );

  const now = new Date().toISOString();
  const primeiroLicVenda = produto.licenciamentos.find((l) => l.contratoId);

  const novos: Conexo[] = produto.elenco.map((e) => ({
    id: uid("cx"),
    produtoId: produto.id,
    contratoId: e.contratoId,
    elencoItemId: e.id,
    pessoaId: e.pessoaId,
    funcaoId: e.funcaoId,
    papel: e.papel,
    origem: "VENDA",
    licenciamentoId: primeiroLicVenda?.id,
    criadoEm: now,
  }));

  items = [...novos, ...items];

  const entry: ConexoAudit = {
    id: uid("au"),
    produtoId: produto.id,
    origem: "VENDA",
    quantidade: novos.length,
    detalhes: `Gerados ${novos.length} conexos de venda para "${produto.titulo}"`,
    criadoEm: now,
  };
  audit = [entry, ...audit];

  emit();
  return { criados: novos.length, audit: entry };
  emit();
  return { criados: novos.length, audit: entry };
}

/**
 * Gera um registro de conexo (origem = REEXIBICAO) para cada combinação
 * de reexibição × integrante do elenco. Substitui gerações anteriores de
 * reexibição do mesmo produto (idempotente).
 */
export function gerarConexosReexibicao(
  produto: Produto,
  reexibicaoId?: string,
): { criados: number; audit: ConexoAudit } {
  const reexibicoes = reexibicaoId
    ? produto.reexibicoes.filter((r) => r.id === reexibicaoId)
    : produto.reexibicoes;

  // Remove conexos de reexibição anteriores do escopo solicitado.
  items = items.filter((c) => {
    if (c.produtoId !== produto.id || c.origem !== "REEXIBICAO") return true;
    if (!reexibicaoId) return false;
    return c.reexibicaoId !== reexibicaoId;
  });

  const now = new Date().toISOString();
  const novos: Conexo[] = [];
  for (const rx of reexibicoes) {
    for (const e of produto.elenco) {
      novos.push({
        id: uid("cx"),
        produtoId: produto.id,
        contratoId: e.contratoId,
        elencoItemId: e.id,
        pessoaId: e.pessoaId,
        funcaoId: e.funcaoId,
        papel: e.papel,
        origem: "REEXIBICAO",
        reexibicaoId: rx.id,
        criadoEm: now,
      });
    }
  }

  items = [...novos, ...items];

  const entry: ConexoAudit = {
    id: uid("au"),
    produtoId: produto.id,
    origem: "REEXIBICAO",
    quantidade: novos.length,
    detalhes: reexibicaoId
      ? `Gerados ${novos.length} conexos de reexibição (1 reexibição) para "${produto.titulo}"`
      : `Gerados ${novos.length} conexos de reexibição (${reexibicoes.length} reexibições) para "${produto.titulo}"`,
    criadoEm: now,
  };
  audit = [entry, ...audit];

  emit();
  return { criados: novos.length, audit: entry };
}
