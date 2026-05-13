import { createFileRoute } from "@tanstack/react-router";
import { PagePlaceholder } from "@/components/page-placeholder";

export const Route = createFileRoute("/_app/cadastros/tipos-solicitacao")({
  component: () => (
    <PagePlaceholder
      title="Tipos de solicitação"
      description="Catálogo dos tipos de solicitação utilizados no fluxo de conexos."
    />
  ),
});
