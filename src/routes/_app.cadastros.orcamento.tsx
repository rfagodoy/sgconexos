import { createFileRoute } from "@tanstack/react-router";
import { LookupCrud } from "@/components/lookups/lookup-crud";
import { orcamentoStore } from "@/lib/lookups/stores";

export const Route = createFileRoute("/_app/cadastros/orcamento")({
  head: () => ({ meta: [{ title: "Orçamento — Gestão de Conexos" }] }),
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
