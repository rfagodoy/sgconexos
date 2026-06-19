import { createFileRoute } from "@tanstack/react-router";
import { LookupCrud } from "@/components/lookups/lookup-crud";
import { origemDespesaStore } from "@/lib/lookups/stores";

export const Route = createFileRoute("/_app/cadastros/origem-despesa")({
  component: () => (
    <LookupCrud
      title="Origem da despesa"
      description="Classificação da origem das despesas geradoras de conexos."
      nomeLabel="Origem"
      store={origemDespesaStore}
      permissionPrefix="cadastros.origem_despesa"
    />
  ),
});
