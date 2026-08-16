import { createContext, useContext, useState, useEffect, type ReactNode } from "react";
import { toast } from "sonner";
import type { Permissao } from "@/lib/auth/permission-types";

/**
 * Identidade no CLIENTE — para desenhar a tela, e só.
 *
 * ⚠️ Isto não é mais a fonte da verdade sobre autorização. Antes era: o objeto
 * abaixo vivia em `localStorage` com um `expiresAt` que o próprio cliente
 * calculava, `usePermissions()` lia as permissões dali, e nenhum server function
 * conferia nada — então editar o JSON no navegador bastava para virar
 * administrador, e chamar o endpoint direto dispensava até isso.
 *
 * Hoje a sessão vive no servidor (`sessions`, endereçada por cookie HttpOnly) e
 * cada server function exige a sua permissão contra o BANCO. O que está aqui é
 * um espelho: serve para esconder botão e escolher rota. Adulterar não dá acesso
 * a nada — a requisição correspondente é recusada com 403.
 *
 * Por isso também não há mais cópia em `localStorage`: a verdade vem de
 * `meAction()` a cada carga da página.
 */
export type ADUser = {
  username: string;
  displayName: string;
  email: string;
  groups: string[];
  permissions: Permissao[];
  mustChangePassword?: boolean;
};

type AuthContextType = {
  user: ADUser | null;
  isAuthenticated: boolean;
  isAuthorized: boolean;
  isLoading: boolean;
  login: (username: string, password: string) => Promise<ADUser>;
  logout: () => Promise<void>;
  patchSession: (updates: Partial<ADUser>) => void;
};

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<ADUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Reidrata pelo SERVIDOR. Uma consulta indexada por carga de página — e é o
  // que faz sessão expirada, conta desativada ou permissão removida valerem de
  // imediato, em vez de só quando o `expiresAt` local vencesse.
  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const { meAction } = await import("@/lib/admin/user-actions");
        const atual = await meAction();
        if (vivo) setUser(atual);
      } catch {
        if (vivo) setUser(null);
      } finally {
        if (vivo) setIsLoading(false);
      }
    })();
    return () => {
      vivo = false;
    };
  }, []);

  // Sessão que expira NO MEIO do uso: os server functions respondem 401 (via
  // `recusar`), mas sem isto a falha só virava tela vazia / toast solto. Um
  // interceptor de fetch detecta qualquer 401 e manda para o login uma vez —
  // é o único ponto por onde toda chamada de server function passa. Falha de
  // LOGIN não cai aqui: `loginAction` lança Error comum (não 401).
  useEffect(() => {
    if (typeof window === "undefined") return;
    const original = window.fetch;
    let redirecionando = false;
    window.fetch = async (...args) => {
      const res = await original(...args);
      if (
        res.status === 401 &&
        !redirecionando &&
        !window.location.pathname.startsWith("/login")
      ) {
        redirecionando = true;
        setUser(null);
        toast.error("Sua sessão expirou. Entre novamente.");
        setTimeout(() => window.location.assign("/login"), 500);
      }
      return res;
    };
    return () => {
      window.fetch = original;
    };
  }, []);

  const login = async (username: string, password: string): Promise<ADUser> => {
    const { loginAction } = await import("@/lib/admin/user-actions");
    // O cookie de sessão vem na resposta desta chamada; o retorno é só a tela.
    const adUser = await loginAction({ data: { username, password } });
    setUser(adUser);
    return adUser;
  };

  const logout = async () => {
    const { logoutAction } = await import("@/lib/admin/user-actions");
    // Encerrar no servidor é o que importa: apaga a linha de `sessions`. Limpar
    // só o estado local deixaria o cookie válido.
    try {
      await logoutAction();
    } finally {
      setUser(null);
    }
  };

  /** Ajuste local de exibição (ex.: acabou de trocar a senha). Não dá acesso. */
  const patchSession = (updates: Partial<ADUser>) => {
    setUser((prev) => (prev ? { ...prev, ...updates } : prev));
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        isAuthorized: !!user,
        isLoading,
        login,
        logout,
        patchSession,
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
