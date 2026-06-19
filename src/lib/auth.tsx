import { createContext, useContext, useState, useEffect, type ReactNode } from "react";
import type { Permissao } from "@/lib/auth/permission-types";

export type ADUser = {
  username:           string;
  displayName:        string;
  email:              string;
  groups:             string[];
  permissions:        Permissao[];
  mustChangePassword?: boolean;
  expiresAt?:         number;
};

const STORAGE_KEY  = "conexos.auth.user";
const SESSION_TTL  = 8 * 60 * 60 * 1000; // 8 horas

type AuthContextType = {
  user:            ADUser | null;
  isAuthenticated: boolean;
  isAuthorized:    boolean;
  isLoading:       boolean;
  login:           (username: string, password: string) => Promise<ADUser>;
  logout:          () => void;
  patchSession:    (updates: Partial<ADUser>) => void;
};

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user,      setUser]      = useState<ADUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored) {
      try {
        const parsed: ADUser = JSON.parse(stored);
        const isValid =
          Array.isArray(parsed.permissions) &&
          (!parsed.expiresAt || parsed.expiresAt > Date.now());

        if (!isValid) {
          window.localStorage.removeItem(STORAGE_KEY);
        } else {
          setUser(parsed);
        }
      } catch {
        window.localStorage.removeItem(STORAGE_KEY);
      }
    }
    setIsLoading(false);
  }, []);

  const login = async (username: string, password: string): Promise<ADUser> => {
    const { loginAction } = await import("@/lib/admin/user-actions");
    const adUser = await loginAction({ data: { username, password } });
    const withExpiry: ADUser = { ...adUser, expiresAt: Date.now() + SESSION_TTL };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(withExpiry));
    setUser(withExpiry);
    return withExpiry;
  };

  const logout = () => {
    setUser(null);
    window.localStorage.removeItem(STORAGE_KEY);
  };

  const patchSession = (updates: Partial<ADUser>) => {
    setUser((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...updates };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  };

  return (
    <AuthContext.Provider value={{
      user, isAuthenticated: !!user, isAuthorized: !!user,
      isLoading, login, logout, patchSession,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth deve ser usado dentro de AuthProvider");
  return ctx;
}
