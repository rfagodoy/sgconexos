import { createFileRoute } from "@tanstack/react-router";
import { PagePlaceholder } from "@/components/page-placeholder";

export const Route = createFileRoute("/_app/produtos")({
  component: () => (
    <PagePlaceholder
      title="Produtos"
      description="Cadastro e manutenção de produtos (obras) controlados pelo sistema."
    />
  ),
});
