import { createContext, useContext, useState, useEffect, type ReactNode } from "react";

export type ADUser = {
  username: string;
  displayName: string;
  email: string;
  groups: string[];
};

const STORAGE_KEY = "conexos.auth.user";
export const AUTHORIZED_GROUP = "GP-CONEXOS-USERS";

// Mock de usuários de Active Directory para simulação
const MOCK_USERS: Record<string, { password: string; user: ADUser }> = {
  "ana.fluxo": {
    password: "123",
    user: {
      username: "ana.fluxo",
      displayName: "Ana Souza",
      email: "ana.souza@empresa.com.br",
      groups: ["GP-CONEXOS-USERS", "GP-FLUXO-CONTAS"],
    },
  },
  "carlos.dvd": {
    password: "123",
    user: {
      username: "carlos.dvd",
      displayName: "Carlos Lima",
      email: "carlos.lima@empresa.com.br",
      groups: ["GP-CONEXOS-USERS", "GP-DVD"],
    },
  },
  "joao.externo": {
    password: "123",
    user: {
      username: "joao.externo",
      displayName: "João Pereira",
      email: "joao.pereira@empresa.com.br",
      groups: ["GP-OUTROS"],
    },
  },
};

type AuthContextType = {
  user: ADUser | null;
  isAuthenticated: boolean;
  isAuthorized: boolean;
  isLoading: boolean;
  login: (username: string, password: string) => Promise<ADUser>;
  logout: () => void;
};

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<ADUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored) {
      try {
        setUser(JSON.parse(stored));
      } catch {
        window.localStorage.removeItem(STORAGE_KEY);
      }
    }
    setIsLoading(false);
  }, []);

  const login = async (username: string, password: string) => {
    await new Promise((r) => setTimeout(r, 400)); // simula chamada AD
    const record = MOCK_USERS[username.toLowerCase()];
    if (!record || record.password !== password) {
      throw new Error("Usuário ou senha inválidos.");
    }
    setUser(record.user);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(record.user));
    return record.user;
  };

  const logout = () => {
    setUser(null);
    window.localStorage.removeItem(STORAGE_KEY);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        isAuthorized: !!user && user.groups.includes(AUTHORIZED_GROUP),
        isLoading,
        login,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth deve ser usado dentro de AuthProvider");
  return ctx;
}
