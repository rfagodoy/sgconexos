import { createFileRoute } from "@tanstack/react-router";
import { PagePlaceholder } from "@/components/page-placeholder";

export const Route = createFileRoute("/_app/importacoes")({
  component: () => (
    <PagePlaceholder
      title="Importações"
      description="Importação de planilhas históricas e atualizações periódicas, com rastreabilidade."
    />
  ),
});
