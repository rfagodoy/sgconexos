import { createFileRoute } from "@tanstack/react-router";
import { LookupCrud } from "@/components/lookups/lookup-crud";
import { indicesReajusteStore } from "@/lib/lookups/stores";

export const Route = createFileRoute("/_app/cadastros/indices")({
  head: () => ({ meta: [{ title: "Índices de reajuste — Gestão de Conexos" }] }),
  component: () => (
    <LookupCrud
      title="Índices de reajuste"
      description="Índices econômicos aplicáveis ao reajuste de contratos."
      nomeLabel="Descrição"
      store={indicesReajusteStore}
      permissionPrefix="cadastros.indices"
    />
  ),
});
