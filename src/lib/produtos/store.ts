import { useSyncExternalStore } from "react";
import type { Produto } from "./types";

const STORAGE_KEY = "conexos:produtos:v1";

const seed: Produto[] = [
  {
    id: "pr-001",
    tipoObraId: "conexos:tipos-obra:v1-1", // Novela
    titulo: "Sonhos do Amanhecer",
    numeroCapitulos: 120,
    dataInicioGravacao: "2024-03-01",
    dataFimGravacao: "2024-11-15",
    dataInicioExibicao: "2025-01-13",
    dataFimExibicao: "2025-06-20",
    totalPagoElenco: 5240000,
    elenco: [
      {
        id: "el-1",
        contratoId: "c-002",
        pessoaId: "p-002",
        funcaoId: "conexos:funcoes:v1-1",
        papel: "Protagonista",
        personagem: "Helena",
        valorPago: 850000,
        fotos: [],
      },
    ],
    licenciamentos: [
      {
        id: "lc-1",
        contratoId: "c-001",
        paisId: "conexos:paises:v1-3",
        janelaInicio: "2025-07-01",
        janelaFim: "2027-06-30",
        valor: 1200000,
      },
    ],
    reexibicoes: [
      { id: "rx-1", data: "2026-02-10", canal: "Vale a Pena Ver de Novo" },
    ],
    status: "ATIVO",
    criadoEm: "2025-01-10T10:00:00Z",
    atualizadoEm: "2025-01-10T10:00:00Z",
  },
  {
    id: "pr-002",
    tipoObraId: "conexos:tipos-obra:v1-2", // Série
    titulo: "Linha Tênue",
    numeroCapitulos: 10,
    dataInicioGravacao: "2025-05-02",
    dataFimGravacao: "2025-09-30",
    dataInicioExibicao: "2026-03-01",
    dataFimExibicao: "2026-05-10",
    totalPagoElenco: 1800000,
    elenco: [],
    licenciamentos: [],
    reexibicoes: [],
    status: "RASCUNHO",
    criadoEm: "2025-04-12T09:00:00Z",
    atualizadoEm: "2025-04-12T09:00:00Z",
  },
];

let items: Produto[] = load();
const listeners = new Set<() => void>();

function load(): Produto[] {
  if (typeof window === "undefined") return seed;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return seed;
    const parsed = JSON.parse(raw) as Produto[];
    return Array.isArray(parsed) && parsed.length ? parsed : seed;
  } catch {
    return seed;
  }
}

function persist() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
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

export function useProdutos(): Produto[] {
  return useSyncExternalStore(
    subscribe,
    () => items,
    () => seed,
  );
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
    id: `pr-${Date.now().toString(36)}`,
    criadoEm: now,
    atualizadoEm: now,
  };
  items = [p, ...items];
  emit();
  return p;
}

export function updateProduto(id: string, patch: Partial<Produto>): Produto | undefined {
  let updated: Produto | undefined;
  items = items.map((p) => {
    if (p.id !== id) return p;
    updated = { ...p, ...patch, id: p.id, atualizadoEm: new Date().toISOString() };
    return updated;
  });
  emit();
  return updated;
}

export function deleteProduto(id: string): void {
  items = items.filter((p) => p.id !== id);
  emit();
}

export function toggleStatusProduto(id: string): void {
  const p = items.find((x) => x.id === id);
  if (!p) return;
  updateProduto(id, { status: p.status === "ATIVO" ? "INATIVO" : "ATIVO" });
}
