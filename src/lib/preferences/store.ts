import { useSyncExternalStore } from "react";
import { getUserPreferences, setUserPreference } from "./actions";

// ─── Estado global em memória ────────────────────────────────────────────────

let cache: Record<string, unknown> = {};
let currentUserId: string | null = null;
let initialized = false;

const listeners = new Set<() => void>();
function notify() {
  listeners.forEach((ouvinte) => ouvinte());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

// ─── Inicialização ────────────────────────────────────────────────────────────

/**
 * Called once after login with the authenticated user's ID.
 * Loads all preferences from DB; falls back to localStorage while loading.
 */
export function initPreferences(userId: string) {
  if (initialized && currentUserId === userId) return;
  currentUserId = userId;
  initialized = false;

  // Fast path: seed from localStorage so tables render with saved order instantly
  const lsKey = `prefs:${userId}`;
  try {
    const raw = window.localStorage.getItem(lsKey);
    if (raw) {
      cache = { ...cache, ...JSON.parse(raw) };
      notify();
    }
  } catch {
    /* ignore */
  }

  // Authoritative path: load from DB, overwrite cache, persist back to localStorage.
  // O DONO da preferência é resolvido pela SESSÃO no servidor; o `userId` daqui
  // só nomeia a chave do cache local.
  getUserPreferences()
    .then((dbPrefs) => {
      cache = { ...cache, ...(dbPrefs as Record<string, unknown>) };
      initialized = true;
      try {
        window.localStorage.setItem(lsKey, JSON.stringify(cache));
      } catch {
        /* ignore */
      }
      notify();
    })
    .catch(() => {
      // DB unreachable — localStorage values remain in cache
      initialized = true;
      notify();
    });
}

/**
 * Apaga a cópia local das preferências (`prefs:<usuário>` no localStorage) ao
 * SAIR — logout ou sessão expirada (1.4.29). Ela só serve para a grade abrir
 * rápido com o layout salvo; a fonte é o banco, relida a cada login. Sem isto,
 * layouts e visões de quem usou o computador ficavam gravados nele depois da
 * saída.
 *
 * ⚠️ Não chamar em `clearPreferences`: aquela roda também enquanto a página
 * carrega (usuário ainda desconhecido) e apagaria a cópia a cada recarga.
 */
export function apagarPreferenciasLocais() {
  try {
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const chave = window.localStorage.key(i);
      if (chave?.startsWith("prefs:")) window.localStorage.removeItem(chave);
    }
  } catch {
    /* sem armazenamento local, nada a apagar */
  }
}

/** Clears in-memory cache on logout. */
export function clearPreferences() {
  cache = {};
  currentUserId = null;
  initialized = false;
  notify();
}

// ─── API pública ──────────────────────────────────────────────────────────────

export function getPreference<T>(key: string): T | undefined {
  return cache[key] as T | undefined;
}

/**
 * Optimistically updates the in-memory cache and localStorage,
 * then persists to the DB in the background.
 */
export async function setPreference(key: string, value: unknown): Promise<void> {
  if (!currentUserId) return;
  cache = { ...cache, [key]: value };

  // Update localStorage cache
  const lsKey = `prefs:${currentUserId}`;
  try {
    window.localStorage.setItem(lsKey, JSON.stringify(cache));
  } catch {
    /* ignore */
  }

  notify();

  // Persist to DB (fire-and-forget; failures are silent — localStorage keeps the value)
  setUserPreference({ data: { key, value } }).catch(() => {});
}

// ─── Hooks ────────────────────────────────────────────────────────────────────

/** Returns the value for a preference key, re-renders when it changes. */
export function usePreference<T>(key: string): T | undefined {
  return useSyncExternalStore(
    subscribe,
    () => cache[key] as T | undefined,
    () => undefined,
  );
}

/** True while the initial DB load is still in flight. */
export function usePreferencesReady(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => initialized,
    () => false,
  );
}
