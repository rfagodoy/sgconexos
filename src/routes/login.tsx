import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { Loader2, AlertCircle, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/login")({
  component: LoginPage,
});

function LoginPage() {
  const { isAuthenticated, isAuthorized, isLoading, login } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  if (!isLoading && isAuthenticated && isAuthorized) return <Navigate to="/conexos" />;
  if (!isLoading && isAuthenticated && !isAuthorized) return <Navigate to="/access-denied" />;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await login(username, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha na autenticação.");
    } finally {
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
        <p className="text-center text-2xl font-semibold tracking-wide text-white">
          Gestão de Conexos
        </p>
      </div>

      {/* Painel direito — formulário */}
      <div
        className="flex items-center justify-center bg-white px-6 py-12"
        style={{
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
        } as React.CSSProperties}
      >
        <div className="w-full max-w-sm space-y-6">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
              Acesso ao sistema
            </h2>
            <p className="mt-1 text-sm text-slate-500">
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
                placeholder="Senha"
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

          <div className="rounded-md border border-dashed border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
            <p className="font-medium text-slate-800">Usuários de teste (mock AD)</p>
            <ul className="mt-2 space-y-1">
              <li><code>ana.fluxo</code> / <code>123</code> — autorizado</li>
              <li><code>carlos.dvd</code> / <code>123</code> — autorizado</li>
              <li><code>joao.externo</code> / <code>123</code> — sem permissão</li>
            </ul>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-400">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            Autenticação corporativa via Active Directory
          </div>
        </div>
      </div>
    </div>
  );
}
