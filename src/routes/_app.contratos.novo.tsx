import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ContratoForm } from "@/components/contratos/contrato-form";
import { PermissionGuard } from "@/components/ui/permission-guard";

export const Route = createFileRoute("/_app/contratos/novo")({
  head: () => ({ meta: [{ title: "Novo contrato — Gestão de Conexos" }] }),
  component: () => (
    <PermissionGuard permission="contratos.incluir">
      <NovoContratoPage />
    </PermissionGuard>
  ),
});

function NovoContratoPage() {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <Button asChild size="icon" variant="ghost">
          <Link to="/contratos">
            <ArrowLeft />
          </Link>
        </Button>
        <div>
          <h1 className="text-[15px] font-semibold leading-tight">Novo contrato</h1>
          <p className="text-xs text-muted-foreground">
            Preencha os dados do contrato. Campos obrigatórios marcados com *.
          </p>
        </div>
      </div>
      <ContratoForm mode="create" />
    </div>
  );
}
