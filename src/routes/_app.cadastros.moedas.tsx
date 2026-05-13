import { createFileRoute } from "@tanstack/react-router";
import { PagePlaceholder } from "@/components/page-placeholder";

export const Route = createFileRoute("/_app/cadastros/moedas")({
  component: () => (
    <PagePlaceholder
      title="Moedas"
      description="Moedas suportadas para contratos e pagamentos."
    />
  ),
});
