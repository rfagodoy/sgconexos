import { createFileRoute } from "@tanstack/react-router";
import { ProdutoForm } from "@/components/produtos/produto-form";

export const Route = createFileRoute("/_app/produtos/novo")({
  component: () => <ProdutoForm mode="create" />,
});
