import { useSyncExternalStore } from "react";
import type { AccessProfile } from "./types";
import type { Permissao } from "@/lib/auth/permissions";

const STORAGE_KEY = "conexos:admin:profiles:v2";

const DEFAULT_PROFILES: AccessProfile[] = [
  {
    id: "system-admin",
    name: "Administrador",
    description: "Acesso total a todos os módulos e funções administrativas.",
    permissions: [
      "cadastros.ver",
      "cadastros.editar",
      "contratos.ver",
      "contratos.editar",
      "produtos.ver",
      "produtos.editar",
      "produtos.gerar_conexos",
      "conexos.ver",
      "conexos.editar",
      "conexos.gerar_complemento",
      "conexos.importar",
      "conexos.atualizar_em_massa",
      "conexos.exportar",
      "conexos.gerenciar_colunas",
      "administracao.ver",
    ],
    isSystem: true,
    createdAt: "2024-01-01T00:00:00.000Z",
    updatedAt: "2024-01-01T00:00:00.000Z",
  },
];

function load(): AccessProfile[] {
  if (typeof window === "undefined") return DEFAULT_PROFILES;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PROFILES;
    const stored: AccessProfile[] = JSON.parse(raw);
    const customProfiles = stored.filter((p) => !p.isSystem);
    return [...DEFAULT_PROFILES, ...customProfiles];
  } catch {
    return DEFAULT_PROFILES;
  }
}

function persist(data: AccessProfile[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch { /* ignore */ }
}

let profiles = load();
const listeners = new Set<() => void>();

function emit() {
  persist(profiles);
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function snapshot() {
  return profiles;
}

export function useProfiles() {
  return useSyncExternalStore(subscribe, snapshot, () => DEFAULT_PROFILES);
}

export function getProfiles() {
  return profiles;
}

function nextId(): string {
  return `profile-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function createProfile(data: {
  name: string;
  description: string;
  permissions: Permissao[];
}): AccessProfile {
  const now = new Date().toISOString();
  const profile: AccessProfile = {
    id: nextId(),
    name: data.name.trim(),
    description: data.description.trim(),
    permissions: data.permissions,
    isSystem: false,
    createdAt: now,
    updatedAt: now,
  };
  profiles = [...profiles, profile];
  emit();
  return profile;
}

export function updateProfile(
  id: string,
  data: { name: string; description: string; permissions: Permissao[] }
): void {
  profiles = profiles.map((p) =>
    p.id === id
      ? {
          ...p,
          name: data.name.trim(),
          description: data.description.trim(),
          permissions: data.permissions,
          updatedAt: new Date().toISOString(),
        }
      : p
  );
  emit();
}

export function deleteProfile(id: string): void {
  profiles = profiles.filter((p) => p.id !== id);
  emit();
}
