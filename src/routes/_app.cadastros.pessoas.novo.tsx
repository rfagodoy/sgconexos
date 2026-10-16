import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PessoaForm } from "@/components/pessoas/pessoa-form";
import { PermissionGuard } from "@/components/ui/permission-guard";

export const Route = createFileRoute("/_app/cadastros/pessoas/novo")({
  head: () => ({ meta: [{ title: "Novo cadastro — Gestão de Conexos" }] }),
  component: () => (
    <PermissionGuard permission="cadastros.pessoas.incluir">
      <NovaPessoaPage />
    </PermissionGuard>
  ),
});

function NovaPessoaPage() {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <Button asChild size="icon" variant="ghost">
          <Link to="/cadastros/pessoas">
            <ArrowLeft />
          </Link>
        </Button>
        <div>
          <h1 className="text-[15px] font-semibold leading-tight">Novo cadastro</h1>
          <p className="text-xs text-muted-foreground">
            Preencha os campos para registrar uma pessoa, cliente ou fornecedor.
          </p>
        </div>
      </div>
      <PessoaForm mode="create" />
    </div>
  );
}
