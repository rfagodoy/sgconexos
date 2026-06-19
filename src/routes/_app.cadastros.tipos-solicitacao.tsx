import { createFileRoute } from "@tanstack/react-router";
import { LookupCrud } from "@/components/lookups/lookup-crud";
import { tiposSolicitacaoStore } from "@/lib/lookups/stores";

export const Route = createFileRoute("/_app/cadastros/tipos-solicitacao")({
  component: () => (
    <LookupCrud
      title="Tipos de solicitação"
      description="Catálogo dos tipos de solicitação utilizados no fluxo de conexos."
      nomeLabel="Tipo de solicitação"
      store={tiposSolicitacaoStore}
      permissionPrefix="cadastros.tipos_solicitacao"
    />
  ),
});
