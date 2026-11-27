import { createFileRoute } from "@tanstack/react-router";
import { LookupCrud } from "@/components/lookups/lookup-crud";
import { funcoesStore } from "@/lib/lookups/stores";

export const Route = createFileRoute("/_app/cadastros/funcoes")({
  head: () => ({ meta: [{ title: "Funções — Gestão de Conexos" }] }),
  component: () => (
    <LookupCrud
      title="Funções"
      description="Funções exercidas pelas pessoas vinculadas a uma obra."
      nomeLabel="Função"
      store={funcoesStore}
      permissionPrefix="cadastros.funcoes"
    />
  ),
});
