import { createFileRoute, useParams, Link } from "@tanstack/react-router";
import { ProdutoForm } from "@/components/produtos/produto-form";
import { useProduto, useProdutoCarregando } from "@/lib/produtos/store";
import { Button } from "@/components/ui/button";
import { PermissionGuard } from "@/components/ui/permission-guard";

export const Route = createFileRoute("/_app/produtos/$id/editar")({
  head: () => ({ meta: [{ title: "Editar produto — Gestão de Conexos" }] }),
  component: () => (
    <PermissionGuard permission="produtos.alterar">
      <EditarProdutoPage />
    </PermissionGuard>
  ),
});

function EditarProdutoPage() {
  const { id } = useParams({ from: "/_app/produtos/$id/editar" });
  const produto = useProduto(id);
  const carregando = useProdutoCarregando(id);

  if (!produto && carregando) {
    return <p className="text-sm text-muted-foreground">Carregando…</p>;
  }

  if (!produto) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">Produto não encontrado</h1>
        <Button asChild>
          <Link to="/produtos">Voltar à listagem</Link>
        </Button>
      </div>
    );
  }
  return <ProdutoForm mode="edit" initial={produto} />;
}
