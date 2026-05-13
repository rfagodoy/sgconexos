import { createFileRoute } from "@tanstack/react-router";
import { PagePlaceholder } from "@/components/page-placeholder";

export const Route = createFileRoute("/_app/exportacoes")({
  component: () => (
    <PagePlaceholder
      title="Exportações"
      description="Exportações para Financeiro, PCP, DVD e demais áreas, com filtros e totalizadores."
    />
  ),
});
