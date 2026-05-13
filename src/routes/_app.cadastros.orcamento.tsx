import { createFileRoute } from "@tanstack/react-router";
import { PagePlaceholder } from "@/components/page-placeholder";

export const Route = createFileRoute("/_app/cadastros/orcamento")({
  component: () => (
    <PagePlaceholder
      title="Orçamento"
      description="Definição e acompanhamento de orçamentos por área."
    />
  ),
});
