import { createFileRoute } from "@tanstack/react-router";
import { LookupCrud } from "@/components/lookups/lookup-crud";
import { situacoesPagamentoStore } from "@/lib/lookups/stores";

export const Route = createFileRoute("/_app/cadastros/situacoes-pagamento")({
  head: () => ({ meta: [{ title: "Situações de pagamento — Gestão de Conexos" }] }),
  component: () => (
    <LookupCrud
      title="Situações de pagamento"
      description="Estados possíveis de pagamento de um registro de conexo."
      nomeLabel="Situação"
      nameMaxLength={100}
      store={situacoesPagamentoStore}
      permissionPrefix="cadastros.situacoes_pagamento"
    />
  ),
});
