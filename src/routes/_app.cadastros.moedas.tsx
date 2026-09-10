import { createFileRoute } from "@tanstack/react-router";
import { LookupCrud } from "@/components/lookups/lookup-crud";
import { moedasStore } from "@/lib/lookups/stores";

export const Route = createFileRoute("/_app/cadastros/moedas")({
  head: () => ({ meta: [{ title: "Moedas — Gestão de Conexos" }] }),
  component: () => (
    <LookupCrud
      title="Moedas"
      description="Moedas suportadas para contratos e pagamentos."
      nomeLabel="Moeda"
      store={moedasStore}
      nameMaxLength={30}
      permissionPrefix="cadastros.moedas"
    />
  ),
});
