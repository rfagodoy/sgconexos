import { createFileRoute } from "@tanstack/react-router";
import { PagePlaceholder } from "@/components/page-placeholder";

export const Route = createFileRoute("/_app/cadastros/situacoes-pagamento")({
  component: () => (
    <PagePlaceholder
      title="Situações de pagamento"
      description="Estados possíveis de pagamento de um registro de conexo."
    />
  ),
});
