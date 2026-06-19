import { createFileRoute } from "@tanstack/react-router";
import { LookupCrud } from "@/components/lookups/lookup-crud";
import { situacoesPagamentoStore } from "@/lib/lookups/stores";

export const Route = createFileRoute("/_app/cadastros/situacoes-pagamento")({
  component: () => (
    <LookupCrud
      title="Situações de pagamento"
      description="Estados possíveis de pagamento de um registro de conexo."
      nomeLabel="Origem / Situação"
      nameMaxLength={100}
      store={situacoesPagamentoStore}
      permissionPrefix="cadastros.situacoes_pagamento"
    />
  ),
});
