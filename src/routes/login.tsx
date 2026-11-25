import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Loader2, AlertCircle, ShieldCheck, Building2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useAuth } from "@/lib/auth";
import { APP_VERSION } from "@/lib/version";

export const Route = createFileRoute("/login")({
  head: () => ({ meta: [{ title: "Entrar — Gestão de Conexos" }] }),
  component: LoginPage,
});

function LoginPage() {
  const { isAuthenticated, isAuthorized, isLoading, login } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  /**
   * Estado do SSO. `null` enquanto carrega — os campos de senha não aparecem
   * antes disso, senão a tela pisca de "usuário e senha" para "botão do
   * provedor" a cada abertura em quem tem SSO ligado.
   */
  const [sso, setSso] = useState<{
    habilitado: boolean;
    rotuloBotao: string;
    loginEmergencia: string;
  } | null>(null);
  const [entrandoSso, setEntrandoSso] = useState(false);
  /** Mostra usuário e senha mesmo com SSO ligado — a saída de emergência. */
  const [mostrarLocal, setMostrarLocal] = useState(false);

  useEffect(() => {
    let vivo = true;
    void (async () => {
      try {
        const { estadoSsoPublico } = await import("@/lib/admin/sso-actions");
        const estado = await estadoSsoPublico();
        if (vivo) setSso(estado);
      } catch {
        // Sem resposta, cai no login local: melhor uma tela de senha que
        // funciona do que uma tela vazia por causa do provedor.
        if (vivo) setSso({ habilitado: false, rotuloBotao: "", loginEmergencia: "admin" });
      }
    })();
    return () => {
      vivo = false;
    };
  }, []);

  const entrarComProvedor = async () => {
    setError(null);
    setEntrandoSso(true);
    try {
      const { iniciarLoginSso } = await import("@/lib/admin/sso-actions");
      const { url } = await iniciarLoginSso({ data: { destino: "/" } });
      window.location.assign(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível iniciar o login.");
      setEntrandoSso(false);
    }
  };

  if (!isLoading && isAuthenticated && isAuthorized) return <Navigate to="/" />;
  if (!isLoading && isAuthenticated && !isAuthorized) return <Navigate to="/access-denied" />;

  const handleLogin = async () => {
    setError(null);
    setLoading(true);
    try {
      await login(username, password);
      window.location.assign("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha na autenticação.");
      setLoading(false);
    }
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      {/* Painel esquerdo — branding */}
      <div className="flex flex-col items-center justify-center gap-6 bg-[#303E9F] px-10">
        <img
          src="/logo-record.jpg"
          alt="Logo Record"
          className="w-64 select-none"
          draggable={false}
        />
      </div>

      {/* Painel direito — formulário */}
      <div
        className="flex items-center justify-center bg-white px-6 py-12"
        style={
          {
            colorScheme: "light",
            "--background": "oklch(1 0 0)",
            "--foreground": "oklch(0.129 0.042 264.695)",
            "--card": "oklch(1 0 0)",
            "--card-foreground": "oklch(0.129 0.042 264.695)",
            "--border": "oklch(0.929 0.013 255.508)",
            "--input": "oklch(0.929 0.013 255.508)",
            "--ring": "oklch(0.704 0.04 256.788)",
            "--muted": "oklch(0.968 0.007 247.896)",
            "--muted-foreground": "oklch(0.554 0.046 257.417)",
            "--primary": "oklch(0.38 0.12 250)",
            "--primary-foreground": "oklch(0.99 0.005 247)",
            "--destructive": "oklch(0.577 0.245 27.325)",
            "--destructive-foreground": "oklch(0.984 0.003 247.858)",
          } as React.CSSProperties
        }
      >
        <div className="w-full max-w-sm space-y-6">
          <img
            src="/logo-conexus-completo.png"
            alt="Conexus — Gestão de Direitos Conexos"
            className="mx-auto w-56 select-none"
            draggable={false}
          />
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
              Acesso ao sistema
            </h2>
            <p className="mt-1 text-sm text-slate-500">Use suas credenciais de rede corporativa.</p>
          </div>

          <form
            className="space-y-4"
            onSubmit={(evento) => {
              evento.preventDefault();
              if (!loading) handleLogin();
            }}
          >
            {error && (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}

            {/* SSO ligado: o caminho normal é o botão do provedor. Usuário e
                senha continuam existindo, atrás de um link, porque a conta de
                emergência precisa entrar quando o provedor está fora do ar —
                que é justamente quando ninguém consegue ir configurar nada. */}
            {sso?.habilitado && (
              <div className="space-y-3">
                <Button
                  type="button"
                  className="w-full"
                  disabled={entrandoSso}
                  onClick={entrarComProvedor}
                >
                  {entrandoSso ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Building2 className="mr-2 h-4 w-4" />
                  )}
                  {sso.rotuloBotao || "Entrar com a conta da empresa"}
                </Button>

                {!mostrarLocal && (
                  <button
                    type="button"
                    onClick={() => setMostrarLocal(true)}
                    className="w-full text-center text-xs text-slate-400 underline-offset-2 hover:text-slate-600 hover:underline"
                  >
                    Entrar com a conta de administração do sistema
                  </button>
                )}

                {mostrarLocal && (
                  <div className="flex items-center gap-3 pt-1">
                    <div className="h-px flex-1 bg-slate-200" />
                    <span className="text-[11px] uppercase tracking-wide text-slate-400">
                      conta de administração
                    </span>
                    <div className="h-px flex-1 bg-slate-200" />
                  </div>
                )}
              </div>
            )}

            {(!sso?.habilitado || mostrarLocal) && (
              <>
                <div className="space-y-2">
                  <Label htmlFor="username" className="text-slate-700">
                    Usuário
                  </Label>
                  <Input
                    id="username"
                    autoComplete="username"
                    placeholder="Login ou E-mail"
                    value={username}
                    onChange={(evento) => setUsername(evento.target.value)}
                    required
                    disabled={loading}
                    className="bg-white text-slate-900 placeholder:text-slate-400 border-slate-200"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="password" className="text-slate-700">
                    Senha
                  </Label>
                  <Input
                    id="password"
                    type="password"
                    autoComplete="current-password"
                    placeholder="Senha"
                    value={password}
                    onChange={(evento) => setPassword(evento.target.value)}
                    required
                    disabled={loading}
                    className="bg-white text-slate-900 placeholder:text-slate-400 border-slate-200"
                  />
                </div>

                <Button
                  type="submit"
                  className="w-full"
                  variant={sso?.habilitado ? "outline" : "default"}
                  disabled={loading}
                >
                  {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Entrar
                </Button>
              </>
            )}
          </form>

          <div className="flex items-center gap-2 text-xs text-slate-400">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            {sso?.habilitado
              ? "Autenticação corporativa pelo provedor da empresa"
              : "Autenticação pelo cadastro de usuários do sistema"}
          </div>

          <div className="mt-1 text-center text-xs text-slate-400">Versão {APP_VERSION}</div>
        </div>
      </div>
    </div>
  );
}
