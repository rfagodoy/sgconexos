import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/access-denied")({
  head: () => ({ meta: [{ title: "Acesso negado — Gestão de Conexos" }] }),
  component: AccessDenied,
});

function AccessDenied() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate({ to: "/login" });
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-md rounded-lg border border-border bg-card p-8 text-center shadow-sm">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <ShieldAlert className="h-7 w-7" />
        </div>
        <h1 className="mt-4 text-xl font-semibold text-foreground">Acesso negado</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {user
            ? `${user.displayName}, sua conta não possui acesso ao Sistema de Gestão de Conexos.`
            : "Você precisa estar autenticado para acessar o sistema."}
        </p>

        <p className="mt-4 text-xs text-muted-foreground">
          Solicite acesso ao administrador do sistema informando seu usuário de rede.
        </p>

        <div className="mt-6 flex justify-center gap-2">
          <Button variant="outline" onClick={handleLogout}>
            Trocar usuário
          </Button>
        </div>
      </div>
    </div>
  );
}
