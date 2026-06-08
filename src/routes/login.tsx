import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { Loader2, AlertCircle, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/login")({
  component: LoginPage,
});

function RecordLogo({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
    >
      <circle cx="50" cy="50" r="44" stroke="white" strokeWidth="4.2" />
      {/* Traço vertical esquerdo */}
      <path
        d="M 24 16 C 15 33 15 67 24 84"
        stroke="white"
        strokeWidth="4.2"
        strokeLinecap="round"
      />
      {/* Arco superior do R */}
      <path
        d="M 24 16 C 50 7 80 20 75 43 C 70 60 46 57 24 55"
        stroke="white"
        strokeWidth="4.2"
        strokeLinecap="round"
      />
      {/* Perna diagonal do R */}
      <path
        d="M 42 55 C 54 63 65 73 75 84"
        stroke="white"
        strokeWidth="4.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function LoginPage() {
  const { isAuthenticated, isAuthorized, isLoading, login } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [botOpen, setBotOpen] = useState(false);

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
    <div className="grid min-h-screen lg:grid-cols-[68%_32%]">
      {/* Painel esquerdo — branding Record */}
      <div className="flex items-center justify-center bg-primary">
        <div className="flex flex-col items-center gap-5 select-none">
          <RecordLogo className="h-52 w-52" />
          <div className="text-3xl font-black tracking-[0.25em] text-white">RECORD</div>
          <div className="text-base font-semibold text-white/90 tracking-wide">
            Gestão de Conexos
          </div>
        </div>
      </div>

      {/* Painel direito — formulário */}
      <div className="flex items-center justify-center bg-muted/40 px-8">
        <div className="w-full max-w-xs space-y-3">
          {/* Botão SSO (desabilitado em ambiente de desenvolvimento) */}
          <Button
            type="button"
            className="h-14 w-full text-base font-semibold"
            disabled
            title="Disponível somente no ambiente corporativo"
          >
            Entrar com Login de Rede
          </Button>

          {/* Acesso BOT — mock AD para QA/desenvolvimento */}
          <Collapsible open={botOpen} onOpenChange={setBotOpen}>
            <CollapsibleTrigger className="flex w-full items-center justify-between rounded-md border border-border bg-background px-4 py-3 text-sm font-medium text-foreground transition-colors hover:bg-muted/60">
              Acesso BOT (QA)
              <ChevronDown
                className={cn(
                  "h-4 w-4 text-muted-foreground transition-transform duration-200",
                  botOpen && "rotate-180",
                )}
              />
            </CollapsibleTrigger>

            <CollapsibleContent className="overflow-hidden data-[state=closed]:animate-none">
              <form
                onSubmit={onSubmit}
                className="mt-1 space-y-3 rounded-md border border-border bg-background p-4"
              >
                {error && (
                  <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                )}

                <Input
                  id="username"
                  autoComplete="username"
                  placeholder="Usuário de rede (ex.: ana.fluxo)"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                  disabled={loading}
                />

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

                <Button type="submit" className="w-full" disabled={loading}>
                  {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Entrar
                </Button>

                <div className="rounded border border-dashed border-border bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
                  <span className="font-medium text-foreground">Usuários de teste:</span>
                  <span className="ml-1">ana.fluxo / 123</span>
                  <span className="mx-1 opacity-40">·</span>
                  <span>carlos.dvd / 123</span>
                </div>
              </form>
            </CollapsibleContent>
          </Collapsible>
        </div>
      </div>
    </div>
  );
}
