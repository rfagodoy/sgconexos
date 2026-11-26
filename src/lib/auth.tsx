import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  type ReactNode,
} from "react";
import { toast } from "@/lib/toast";
import type { Permissao } from "@/lib/auth/permission-types";
import {
  EVENTO_COLUNAS,
  EVENTO_IMPORTACAO,
  EVENTO_JANELA_COLUNAS,
  EVENTO_JANELA_IMPORTACAO,
  EVENTO_PERMISSOES,
} from "@/lib/eventos/protocolo";
import { assinarEventos } from "@/lib/eventos/canal";
import { apagarPreferenciasLocais } from "@/lib/preferences/store";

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

/**
 * Rede de segurança do canal de eventos.
 *
 * O canal cobre o caso normal e é instantâneo. Este intervalo existe para o
 * caso anormal: proxy que derrubou a conexão e o navegador ainda não
 * reconectou, máquina que voltou de suspensão, ou um dia em que o sistema rode
 * em mais de um processo e o aviso não alcance todos. É deliberadamente folgado
 * — é rede, não mecanismo principal.
 */
const REVALIDAR_MS = 60_000;

/** Duas listas de permissão são a mesma coisa? A ordem não importa. */
function mesmasPermissoes(atuais: Permissao[] = [], novas: Permissao[] = []): boolean {
  if (atuais.length !== novas.length) return false;
  const ordenada = [...novas].sort();
  return [...atuais].sort().every((permissao, i) => permissao === ordenada[i]);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<ADUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // O valor mais recente, legível de dentro de callbacks que não devem ser
  // recriados a cada troca de estado (o EventSource seria reaberto a cada
  // render se `revalidar` dependesse de `user`).
  const userRef = useRef<ADUser | null>(null);
  userRef.current = user;

  /**
   * Relê do servidor quem eu sou e o que eu posso, e aplica se mudou.
   *
   * Só chama `setUser` quando as permissões REALMENTE mudaram. Sem essa
   * comparação, o intervalo abaixo re-renderizaria a árvore inteira a cada
   * minuto — e numa tela como a grade de Conexos isso é visível.
   */
  const revalidar = useCallback(async () => {
    let atual: ADUser | null;
    try {
      const { meAction } = await import("@/lib/admin/user-actions");
      atual = await meAction();
    } catch {
      // Rede caiu, servidor reiniciando: não é motivo para mexer na sessão.
      // A próxima passagem tenta de novo.
      return;
    }

    const anterior = userRef.current;

    // Sessão sumiu (conta desativada, sessão revogada). O interceptor de 401 não
    // pega este caso, porque `meAction` é rota pública e responde 200 com null.
    if (!atual) {
      if (anterior) {
        setUser(null);
        toast.error("Sua sessão foi encerrada. Entre novamente.");
        setTimeout(() => window.location.assign("/login"), 500);
      }
      return;
    }

    if (anterior && mesmasPermissoes(anterior.permissions, atual.permissions)) return;

    setUser(atual);

    // O aviso só faz sentido quando havia um estado anterior para comparar —
    // na primeira carga não houve mudança nenhuma, houve chegada.
    if (anterior) {
      toast.info("Suas permissões foram alteradas pelo administrador.", {
        description: "A tela foi atualizada para refletir o novo perfil de acesso.",
      });
    }
  }, []);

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

  /**
   * O canal de avisos, aberto enquanto houver alguém logado.
   *
   * A alteração de um perfil de acesso passava a valer no servidor na hora, mas
   * a TELA só se ajustava no próximo login ou num F5 — o usuário seguia vendo
   * botões que o servidor já recusava. Aqui o servidor avisa, e o cliente relê.
   *
   * O `EventSource` reconecta sozinho quando a conexão cai, então não há
   * tentativa de reconexão escrita à mão. `onerror` serve só para não sujar o
   * console: no navegador ele dispara a cada queda, inclusive nas normais.
   */
  useEffect(() => {
    if (typeof window === "undefined" || !user) return;

    // O canal é o compartilhado da janela (1.4.19, ver `eventos/canal.ts`):
    // um só para a autenticação, a presença e as abas de trabalho.
    const sair = assinarEventos({
      eventos: {
        [EVENTO_PERMISSOES]: () => void revalidar(),
        // Repassado pela JANELA a quem se interessar (o store de colunas), em
        // vez de cada interessado abrir o seu canal — ver `EVENTO_JANELA_COLUNAS`.
        [EVENTO_COLUNAS]: () => window.dispatchEvent(new Event(EVENTO_JANELA_COLUNAS)),
        [EVENTO_IMPORTACAO]: () => window.dispatchEvent(new Event(EVENTO_JANELA_IMPORTACAO)),
      },
    });

    const intervalo = setInterval(() => void revalidar(), REVALIDAR_MS);

    return () => {
      clearInterval(intervalo);
      sair();
    };
    // Só a PRESENÇA de usuário importa: reabrir o canal a cada troca de objeto
    // `user` (que a própria revalidação causa) derrubaria e refaria a conexão
    // justamente quando ela acabou de ser útil.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!user, revalidar]);

  // Sessão que expira NO MEIO do uso: os server functions respondem 401 (via
  // `recusar`), mas sem isto a falha só virava tela vazia / toast solto. Um
  // interceptor de fetch detecta qualquer 401 e manda para o login uma vez —
  // é o único ponto por onde toda chamada de server function passa. Falha de
  // LOGIN não cai aqui: `loginAction` recusa com 403 ou 429, nunca 401.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const original = window.fetch;
    let redirecionando = false;
    window.fetch = async (...args) => {
      const res = await original(...args);
      // 423: a gravação foi recusada porque começou uma importação (1.4.7). A
      // tela relê a trava na hora, em vez de esperar o aviso do canal.
      if (res.status === 423) window.dispatchEvent(new Event(EVENTO_JANELA_IMPORTACAO));
      if (res.status === 401 && !redirecionando && !window.location.pathname.startsWith("/login")) {
        redirecionando = true;
        apagarPreferenciasLocais();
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
      apagarPreferenciasLocais();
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
