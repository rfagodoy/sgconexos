import { useSyncExternalStore } from "react";
import type { Contrato } from "./types";

const STORAGE_KEY = "conexos:contratos:v1";

const seed: Contrato[] = [
  {
    id: "c-001",
    tipoContrato: "VENDA",
    // numeroContrato espelha instrumentoLicenciamento para exibição na listagem/detalhe
    numeroContrato: "LIC-2025-0001",
    instrumentoLicenciamento: "LIC-2025-0001",
    numeroContratoSUseLicenciamento: "SU-9087",
    // numeroContratoSUse removido — exclusivo de Serviços Artísticos
    partes: [{ pessoaId: "p-003", papel: "CLIENTE" }],
    inicioVigencia: "2025-01-01",
    terminoVigencia: "2027-12-31",
    indiceReajusteId: undefined,
    moedaId: "conexos:moedas:v1-2", // EUR
    paisOrigemId: "conexos:paises:v1-3", // GBR
    dataAssinatura: "2024-12-15",
    observacoes: "Contrato de licenciamento internacional.",
    status: "ATIVO",
    financeiroVenda: {
      vendaBruta: 100000,
      taxaConversao: 5.5,
      deducoes: 5000,
      valorBrutoContrato: 550000,
      valorLiquidoRepasse: 545000,
      percentualSobreVenda: 10,
      percentualSobreVendaParcial: undefined,
    },
    criadoEm: "2024-12-15T10:00:00Z",
    atualizadoEm: "2024-12-15T10:00:00Z",
  },
  {
    id: "c-002",
    tipoContrato: "SERVICOS_ARTISTICOS",
    numeroContrato: "SA-2025-0042",
    partes: [
      { pessoaId: "p-002", papel: "CONTRATADA" },
      { pessoaId: "p-001", papel: "INTERVENIENTE" },
    ],
    inicioVigencia: "2025-03-01",
    terminoVigencia: "2026-02-28",
    moedaId: "conexos:moedas:v1-1", // BRL
    paisOrigemId: "conexos:paises:v1-1", // BRA
    dataAssinatura: "2025-02-20",
    observacoes: "Prestação de serviços artísticos – elenco principal.",
    status: "ATIVO",
    financeiroServicos: {
      percentualSobreReexibicao: 15,
      percentualSobreReexibicaoParcial: undefined,
    },
    criadoEm: "2025-02-20T09:00:00Z",
    atualizadoEm: "2025-02-20T09:00:00Z",
  },
];

let items: Contrato[] = load();
const listeners = new Set<() => void>();

function load(): Contrato[] {
  if (typeof window === "undefined") return seed;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return seed;
    const parsed = JSON.parse(raw) as Contrato[];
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

export function useContratos(): Contrato[] {
  return useSyncExternalStore(
    subscribe,
    () => items,
    () => seed,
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
    id: `c-${Date.now().toString(36)}`,
    criadoEm: now,
    atualizadoEm: now,
  };
  items = [c, ...items];
  emit();
  return c;
}

export function updateContrato(
  id: string,
  patch: Partial<Contrato>,
): Contrato | undefined {
  let updated: Contrato | undefined;
  items = items.map((c) => {
    if (c.id !== id) return c;
    updated = {
      ...c,
      ...patch,
      id: c.id,
      atualizadoEm: new Date().toISOString(),
    };
    return updated;
  });
  emit();
  return updated;
}

export function deleteContrato(id: string): void {
  items = items.filter((c) => c.id !== id);
  emit();
}

export function toggleStatusContrato(id: string): void {
  const c = items.find((x) => x.id === id);
  if (!c) return;
  updateContrato(id, { status: c.status === "ATIVO" ? "INATIVO" : "ATIVO" });
}