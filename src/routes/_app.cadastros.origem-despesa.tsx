import { createFileRoute } from "@tanstack/react-router";
import { PagePlaceholder } from "@/components/page-placeholder";

export const Route = createFileRoute("/_app/cadastros/origem-despesa")({
  component: () => (
    <PagePlaceholder
      title="Origem da despesa"
      description="Classificação da origem das despesas geradoras de conexos."
    />
  ),
});
