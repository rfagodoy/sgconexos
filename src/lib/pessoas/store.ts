import { useSyncExternalStore } from "react";
import type { Pessoa } from "./types";

const STORAGE_KEY = "conexos:pessoas:v1";

const seed: Pessoa[] = [
  {
    id: "p-001",
    tipoCadastro: "PJ_BRASILEIRA",
    nome: "Globosat Programadora Ltda.",
    cnpj: "27.865.757/0001-02",
    codigoSap: "1000045",
    email: "contato@globosat.com.br",
    telefonesCelular: ["(21) 99876-5432"],
    telefonesFixo: ["(21) 2540-3000"],
    status: "ATIVO",
    criadoEm: "2025-09-12T10:00:00Z",
    atualizadoEm: "2025-09-12T10:00:00Z",
  },
  {
    id: "p-002",
    tipoCadastro: "PF_BRASILEIRA",
    nome: "Maria Clara Souza",
    cpf: "390.533.447-05",
    codigoSap: "2000128",
    email: "maria.souza@example.com",
    telefonesCelular: ["(11) 98765-4321"],
    telefonesFixo: [],
    status: "ATIVO",
    criadoEm: "2025-10-04T14:22:00Z",
    atualizadoEm: "2025-10-04T14:22:00Z",
  },
  {
    id: "p-003",
    tipoCadastro: "PJ_ESTRANGEIRA",
    nome: "BBC Studios Distribution Ltd.",
    numeroIdentificacao: "GB123456789",
    codigoSap: "3000077",
    email: "licensing@bbcstudios.com",
    telefonesCelular: [],
    telefonesFixo: [],
    status: "ATIVO",
    criadoEm: "2025-08-01T09:15:00Z",
    atualizadoEm: "2025-11-10T11:00:00Z",
  },
  {
    id: "p-004",
    tipoCadastro: "PF_ESTRANGEIRA",
    nome: "John A. Whitman",
    numeroIdentificacao: "US987654321",
    codigoSap: "3000078",
    email: "john.whitman@example.com",
    telefonesCelular: [],
    telefonesFixo: [],
    status: "INATIVO",
    criadoEm: "2024-12-20T16:00:00Z",
    atualizadoEm: "2025-04-18T08:30:00Z",
  },
];

let pessoas: Pessoa[] = load();
const listeners = new Set<() => void>();

function load(): Pessoa[] {
  if (typeof window === "undefined") return seed;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return seed;
    const parsed = JSON.parse(raw) as Pessoa[];
    return Array.isArray(parsed) && parsed.length ? parsed : seed;
  } catch {
    return seed;
  }
}

function persist() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(pessoas));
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

export function usePessoas(): Pessoa[] {
  return useSyncExternalStore(
    subscribe,
    () => pessoas,
    () => seed,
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
    id: `p-${Date.now().toString(36)}`,
    criadoEm: now,
    atualizadoEm: now,
  };
  pessoas = [pessoa, ...pessoas];
  emit();
  return pessoa;
}

export function updatePessoa(id: string, patch: Partial<Pessoa>): Pessoa | undefined {
  let updated: Pessoa | undefined;
  pessoas = pessoas.map((p) => {
    if (p.id !== id) return p;
    updated = { ...p, ...patch, id: p.id, atualizadoEm: new Date().toISOString() };
    return updated;
  });
  emit();
  return updated;
}

export function deletePessoa(id: string): void {
  pessoas = pessoas.filter((p) => p.id !== id);
  emit();
}

export function toggleStatus(id: string): void {
  const p = pessoas.find((x) => x.id === id);
  if (!p) return;
  updatePessoa(id, { status: p.status === "ATIVO" ? "INATIVO" : "ATIVO" });
}
