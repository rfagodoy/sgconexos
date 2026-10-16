import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ContratoForm } from "@/components/contratos/contrato-form";
import { PermissionGuard } from "@/components/ui/permission-guard";
import { useContrato, useContratoCarregando } from "@/lib/contratos/store";

export const Route = createFileRoute("/_app/contratos/$id/editar")({
  head: () => ({ meta: [{ title: "Editar contrato — Gestão de Conexos" }] }),
  component: () => (
    <PermissionGuard permission="contratos.alterar">
      <EditarContratoPage />
    </PermissionGuard>
  ),
});

function EditarContratoPage() {
  const { id } = Route.useParams();
  const contrato = useContrato(id);
  const carregando = useContratoCarregando(id);

  if (!contrato && carregando) {
    return <p className="text-sm text-muted-foreground">Carregando…</p>;
  }

  if (!contrato) {
    return (
      <div className="space-y-1.5">
        <p className="text-sm text-muted-foreground">Contrato não encontrado.</p>
        <Button asChild variant="outline">
          <Link to="/contratos">Voltar à lista</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <Button asChild size="icon" variant="ghost">
          <Link to="/contratos/$id" params={{ id: contrato.id }}>
            <ArrowLeft />
          </Link>
        </Button>
        <div>
          <h1 className="text-[15px] font-semibold leading-tight">Editar contrato</h1>
          <p className="text-xs text-muted-foreground">{contrato.numeroContrato}</p>
        </div>
      </div>
      <ContratoForm mode="edit" initial={contrato} />
    </div>
  );
}
