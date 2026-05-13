import { createFileRoute } from "@tanstack/react-router";
import { PagePlaceholder } from "@/components/page-placeholder";

export const Route = createFileRoute("/_app/cadastros/tipos-obra")({
  component: () => (
    <PagePlaceholder
      title="Tipos de obra"
      description="Classificação dos tipos de obras controladas pelo sistema."
    />
  ),
});
