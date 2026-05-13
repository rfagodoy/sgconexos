import { createFileRoute } from "@tanstack/react-router";
import { PagePlaceholder } from "@/components/page-placeholder";

export const Route = createFileRoute("/_app/contratos")({
  component: () => (
    <PagePlaceholder
      title="Contratos"
      description="Gestão de contratos vinculados a obras, contratantes e direitos conexos."
    />
  ),
});
