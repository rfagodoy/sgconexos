import { createFileRoute } from "@tanstack/react-router";
import { PagePlaceholder } from "@/components/page-placeholder";

export const Route = createFileRoute("/_app/cadastros/paises")({
  component: () => (
    <PagePlaceholder
      title="Países"
      description="Tabela de países utilizada nos cadastros e contratos."
    />
  ),
});
