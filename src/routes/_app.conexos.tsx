import { createFileRoute } from "@tanstack/react-router";
import { PagePlaceholder } from "@/components/page-placeholder";

export const Route = createFileRoute("/_app/conexos")({
  component: () => (
    <PagePlaceholder
      title="Conexos"
      description="Registros de direitos conexos: geração, consulta, atualização e complementos."
    />
  ),
});
