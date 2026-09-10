import { createFileRoute } from "@tanstack/react-router";
import { LookupCrud } from "@/components/lookups/lookup-crud";
import { paisesStore } from "@/lib/lookups/stores";

export const Route = createFileRoute("/_app/cadastros/paises")({
  head: () => ({ meta: [{ title: "Países — Gestão de Conexos" }] }),
  component: () => (
    <LookupCrud
      title="Países"
      description="Tabela de países utilizada nos cadastros e contratos."
      nomeLabel="Descrição"
      store={paisesStore}
      permissionPrefix="cadastros.paises"
    />
  ),
});
