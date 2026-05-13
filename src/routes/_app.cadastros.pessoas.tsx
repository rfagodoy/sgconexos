import { createFileRoute } from "@tanstack/react-router";
import { PagePlaceholder } from "@/components/page-placeholder";

export const Route = createFileRoute("/_app/cadastros/pessoas")({
  component: () => (
    <PagePlaceholder
      title="Pessoas / Clientes / Fornecedores"
      description="Cadastro unificado de pessoas físicas e jurídicas envolvidas em conexos."
    />
  ),
});
