import { createFileRoute } from "@tanstack/react-router";
import { PagePlaceholder } from "@/components/page-placeholder";

export const Route = createFileRoute("/_app/cadastros/indices")({
  component: () => (
    <PagePlaceholder
      title="Índices de reajuste"
      description="Índices econômicos aplicáveis ao reajuste de contratos."
    />
  ),
});
