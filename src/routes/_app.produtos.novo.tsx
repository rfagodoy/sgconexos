import { createFileRoute } from "@tanstack/react-router";
import { ProdutoForm } from "@/components/produtos/produto-form";

export const Route = createFileRoute("/_app/produtos/novo")({
  head: () => ({ meta: [{ title: "Novo produto — Gestão de Conexos" }] }),
  component: () => <ProdutoForm mode="create" />,
});
