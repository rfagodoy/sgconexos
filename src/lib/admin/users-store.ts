import { useSyncExternalStore } from "react";
import type { ManagedUser } from "./types";

const STORAGE_KEY = "conexos:admin:users:v2";

const DEFAULT_USERS: ManagedUser[] = [
  {
    id: "user-1",
    name: "Rafael Godoy",
    email: "rafael.f.godoy@gmail.com",
    login: "rfgodoy",
    profileId: "system-admin",
    active: true,
    adSync: false,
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
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch { /* ignore */ }
}

let users = load();
const listeners = new Set<() => void>();

function emit() {
  persist(users);
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function snapshot() {
  return users;
}

export function useUsers() {
  return useSyncExternalStore(subscribe, snapshot, () => DEFAULT_USERS);
}

function nextId(): string {
  return `user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

type UserData = Omit<ManagedUser, "id" | "createdAt" | "updatedAt">;

export function createUser(data: UserData): ManagedUser {
  const now = new Date().toISOString();
  const user: ManagedUser = {
    id: nextId(),
    name: data.name.trim(),
    email: data.email.trim(),
    login: data.login.trim().toLowerCase(),
    profileId: data.profileId,
    active: data.active,
    adSync: data.adSync,
    createdAt: now,
    updatedAt: now,
  };
  users = [...users, user];
  emit();
  return user;
}

export function updateUser(id: string, data: UserData): void {
  users = users.map((u) =>
    u.id === id
      ? {
          ...u,
          name: data.name.trim(),
          email: data.email.trim(),
          login: data.login.trim().toLowerCase(),
          profileId: data.profileId,
          active: data.active,
          adSync: data.adSync,
          updatedAt: new Date().toISOString(),
        }
      : u
  );
  emit();
}

export function deleteUser(id: string): void {
  users = users.filter((u) => u.id !== id);
  emit();
}
