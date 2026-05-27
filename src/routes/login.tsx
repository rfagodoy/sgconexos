import { createFileRoute, Navigate, useNavigate, Link } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { Link2, Loader2, ShieldCheck, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useAuth, AUTHORIZED_GROUP } from "@/lib/auth";

export const Route = createFileRoute("/login")({
  component: LoginPage,
});

function LoginPage() {
  const { isAuthenticated, isAuthorized, login } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  if (isAuthenticated && isAuthorized) return <Navigate to="/conexos" />;
  if (isAuthenticated && !isAuthorized) return <Navigate to="/access-denied" />;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const u = await login(username, password);
      if (!u.groups.includes(AUTHORIZED_GROUP)) {
        navigate({ to: "/access-denied" });
      } else {
        navigate({ to: "/conexos" });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha na autenticação.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      {/* Branding lateral */}
      <div className="relative hidden flex-col justify-between bg-primary p-10 text-primary-foreground lg:flex">
        <div className="flex items-center gap-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-md bg-primary-foreground/10">
            <Link2 className="h-5 w-5" />
          </div>
          <div className="leading-tight">
            <div className="text-sm font-semibold">Sistema de Gestão</div>
            <div className="text-xs uppercase tracking-wider opacity-70">Conexos</div>
          </div>
        </div>

        <div className="space-y-3">
          <h1 className="text-3xl font-semibold leading-tight">
            Controle centralizado de direitos conexos
          </h1>
          <p className="text-sm text-primary-foreground/80">
            Substitui o controle por planilha, garantindo rastreabilidade, integridade dos dados
            e conformidade com a LGPD.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs text-primary-foreground/70">
          <ShieldCheck className="h-4 w-4" />
          Autenticação corporativa via Active Directory
        </div>
      </div>

      {/* Formulário */}
      <div className="flex items-center justify-center bg-background px-6 py-12">
        <div className="w-full max-w-sm space-y-6">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-foreground">
              Acesso ao sistema
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Use suas credenciais de rede corporativa.
            </p>
          </div>

          <form onSubmit={onSubmit} className="space-y-4">
            {error && (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}

            <div className="space-y-2">
              <Label htmlFor="username">Usuário de rede</Label>
              <Input
                id="username"
                autoComplete="username"
                placeholder="ex.: ana.fluxo"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                disabled={loading}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="password">Senha</Label>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                disabled={loading}
              />
            </div>

            <Button type="submit" className="w-full" disabled={loading}>
              {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Entrar
            </Button>
          </form>

          <div className="rounded-md border border-dashed border-border bg-muted/40 p-3 text-xs text-muted-foreground">
            <p className="font-medium text-foreground">Usuários de teste (mock AD)</p>
            <ul className="mt-2 space-y-1">
              <li>
                <code>ana.fluxo</code> / <code>123</code> — autorizado
              </li>
              <li>
                <code>carlos.dvd</code> / <code>123</code> — autorizado
              </li>
              <li>
                <code>joao.externo</code> / <code>123</code> — sem permissão
              </li>
            </ul>
          </div>

          <p className="text-center text-xs text-muted-foreground">
            Problemas de acesso?{" "}
            <Link to="/access-denied" className="underline">
              Saiba mais
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
