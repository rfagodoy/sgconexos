import { createFileRoute } from "@tanstack/react-router";
import { ProdutoForm } from "@/components/produtos/produto-form";
import { PermissionGuard } from "@/components/ui/permission-guard";

export const Route = createFileRoute("/_app/produtos/novo")({
  head: () => ({ meta: [{ title: "Novo produto — Gestão de Conexos" }] }),
  component: () => (
    <PermissionGuard permission="produtos.incluir">
      <ProdutoForm mode="create" />
    </PermissionGuard>
  ),
});
