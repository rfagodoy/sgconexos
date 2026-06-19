import { useSyncExternalStore } from "react";
import type { ManagedUser } from "./types";

const STORAGE_KEY = "conexos:admin:users:v4";

const DEFAULT_USERS: ManagedUser[] = [
  {
    id: "user-1",
    name: "Rafael Godoy",
    email: "rafael.f.godoy@gmail.com",
    login: "rfgodoy",
    password: "123",
    profileId: "system-admin",
    active: true,
    adSync: false,
    mustChangePassword: true,
    createdAt: "2024-01-01T00:00:00.000Z",
    updatedAt: "2024-01-01T00:00:00.000Z",
  },
];

function load(): ManagedUser[] {
  if (typeof window === "undefined") return DEFAULT_USERS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as ManagedUser[]) : DEFAULT_USERS;
  } catch {
    return DEFAULT_USERS;
  }
}

function persist(data: ManagedUser[]) {
  if (typeof window === "undefined") return;
  try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch { /* ignore */ }
}

let users = load();
const listeners = new Set<() => void>();

function emit() { persist(users); listeners.forEach((l) => l()); }
function subscribe(cb: () => void) { listeners.add(cb); return () => listeners.delete(cb); }
function snapshot() { return users; }

export function useUsers() {
  return useSyncExternalStore(subscribe, snapshot, () => DEFAULT_USERS);
}

export function getUsers(): ManagedUser[] { return users; }

function nextId(): string {
  return `user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

type CreateUserData = Omit<ManagedUser, "id" | "createdAt" | "updatedAt">;
type UpdateUserData = Omit<ManagedUser, "id" | "createdAt" | "updatedAt" | "password"> & { password?: string };

export function createUser(data: CreateUserData): ManagedUser {
  const now = new Date().toISOString();
  const user: ManagedUser = {
    id: nextId(), ...data,
    login: data.login.trim().toLowerCase(),
    name: data.name.trim(),
    email: data.email.trim(),
    mustChangePassword: true, // sempre obriga troca na 1ª entrada
    createdAt: now, updatedAt: now,
  };
  users = [...users, user];
  emit();
  return user;
}

export function changePassword(login: string, newPassword: string): void {
  users = users.map((u) =>
    u.login !== login ? u : { ...u, password: newPassword, mustChangePassword: false, updatedAt: new Date().toISOString() }
  );
  emit();
}

export function updateUser(id: string, data: UpdateUserData): void {
  users = users.map((u) =>
    u.id !== id ? u : {
      ...u,
      name: data.name.trim(),
      email: data.email.trim(),
      login: data.login.trim().toLowerCase(),
      profileId: data.profileId,
      active: data.active,
      adSync: data.adSync,
      ...(data.password ? { password: data.password } : {}),
      updatedAt: new Date().toISOString(),
    }
  );
  emit();
}

export function deleteUser(id: string): void {
  users = users.filter((u) => u.id !== id);
  emit();
}
