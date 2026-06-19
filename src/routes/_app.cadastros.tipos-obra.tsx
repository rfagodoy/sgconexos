import { createFileRoute } from "@tanstack/react-router";
import { LookupCrud } from "@/components/lookups/lookup-crud";
import { tiposObraStore } from "@/lib/lookups/stores";

export const Route = createFileRoute("/_app/cadastros/tipos-obra")({
  component: () => (
    <LookupCrud
      title="Tipos de obra"
      description="Classificação dos tipos de obras controladas pelo sistema."
      nomeLabel="Tipo de obra"
      store={tiposObraStore}
      permissionPrefix="cadastros.tipos_obra"
    />
  ),
});
