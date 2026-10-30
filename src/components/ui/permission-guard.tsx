import { ShieldOff } from "lucide-react";
import type { Permissao } from "@/lib/auth/permission-types";
import { usePermissions } from "@/lib/auth/permissions";

type Props = { permission: Permissao; children: React.ReactNode };

export function PermissionGuard({ permission, children }: Props) {
  // Pelo perfil: uma importação que começa não tira ninguém do formulário.
  const { doPerfil } = usePermissions();
  if (!doPerfil(permission)) return <AccessDenied />;
  return <>{children}</>;
}

function AccessDenied() {
  return (
    <div className="flex flex-col items-center justify-center min-h-[360px] space-y-4 text-center">
      <div className="rounded-full bg-destructive/10 p-5">
        <ShieldOff className="h-8 w-8 text-destructive" />
      </div>
      <div className="space-y-1">
        <h2 className="text-base font-semibold">Acesso restrito</h2>
        <p className="text-sm text-muted-foreground max-w-xs">
          Você não tem permissão para acessar este módulo.
          <br />
          Entre em contato com o administrador do sistema.
        </p>
      </div>
    </div>
  );
}
