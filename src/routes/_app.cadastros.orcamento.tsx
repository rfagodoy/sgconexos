import { createFileRoute } from "@tanstack/react-router";
import { LookupCrud } from "@/components/lookups/lookup-crud";
import { orcamentoStore } from "@/lib/lookups/stores";

export const Route = createFileRoute("/_app/cadastros/orcamento")({
  component: () => (
    <LookupCrud
      title="Orçamento"
      description="Definição e acompanhamento de orçamentos por área."
      nomeLabel="Descrição"
      store={orcamentoStore}
      permissionPrefix="cadastros.orcamento"
    />
  ),
});
