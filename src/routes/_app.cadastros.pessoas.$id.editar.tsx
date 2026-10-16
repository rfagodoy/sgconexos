import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PessoaForm } from "@/components/pessoas/pessoa-form";
import { PermissionGuard } from "@/components/ui/permission-guard";
import { usePessoa, usePessoaCarregando } from "@/lib/pessoas/store";

export const Route = createFileRoute("/_app/cadastros/pessoas/$id/editar")({
  head: () => ({ meta: [{ title: "Editar cadastro — Gestão de Conexos" }] }),
  component: () => (
    <PermissionGuard permission="cadastros.pessoas.alterar">
      <EditarPessoaPage />
    </PermissionGuard>
  ),
});

function EditarPessoaPage() {
  const { id } = Route.useParams();
  const pessoa = usePessoa(id);
  const carregando = usePessoaCarregando(id);

  if (!pessoa && carregando) {
    return <p className="text-sm text-muted-foreground">Carregando…</p>;
  }

  if (!pessoa) {
    return (
      <div className="space-y-1.5">
        <p className="text-sm text-muted-foreground">Cadastro não encontrado.</p>
        <Button asChild variant="outline">
          <Link to="/cadastros/pessoas">Voltar à lista</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <Button asChild size="icon" variant="ghost">
          <Link to="/cadastros/pessoas/$id" params={{ id: pessoa.id }}>
            <ArrowLeft />
          </Link>
        </Button>
        <div>
          <h1 className="text-[15px] font-semibold leading-tight">Editar cadastro</h1>
          <p className="text-xs text-muted-foreground">{pessoa.nome}</p>
        </div>
      </div>
      <PessoaForm mode="edit" initial={pessoa} />
    </div>
  );
}
