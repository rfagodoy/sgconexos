import { createFileRoute } from "@tanstack/react-router";
import { PagePlaceholder } from "@/components/page-placeholder";

export const Route = createFileRoute("/_app/cadastros/funcoes")({
  component: () => (
    <PagePlaceholder
      title="Funções"
      description="Funções exercidas pelas pessoas vinculadas a uma obra."
    />
  ),
});
