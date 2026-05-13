import { createFileRoute } from "@tanstack/react-router";
import { PagePlaceholder } from "@/components/page-placeholder";

export const Route = createFileRoute("/_app/administracao")({
  component: () => (
    <PagePlaceholder
      title="Administração"
      description="Usuários, grupos AD, parâmetros do sistema e auditoria LGPD."
    />
  ),
});
