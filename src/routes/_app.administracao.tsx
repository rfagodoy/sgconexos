import { createFileRoute } from "@tanstack/react-router";
import { AlertOctagon, Bookmark, Hash, History, Settings2, Upload } from "lucide-react";
import { PermissionGuard } from "@/components/ui/permission-guard";
import { ProfilesTab } from "@/components/admin/profiles-tab";
import { UsersTab } from "@/components/admin/users-tab";
import { ConfigTab } from "@/components/admin/config-tab";
import { VisoesTab } from "@/components/admin/visoes-tab";
import { ImportacaoTab } from "@/components/admin/importacao-tab";
import { NumeracaoTab } from "@/components/admin/numeracao-tab";
import { ErrosTab } from "@/components/admin/erros-tab";
import { HistoricoTab } from "@/components/admin/historico-tab";
import { ZerarCargaCard } from "@/components/admin/zerar-carga-card";
import { AbasNoTopo } from "@/components/abas-no-topo";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { usePermissions } from "@/lib/auth/permissions";

export const Route = createFileRoute("/_app/administracao")({
  head: () => ({ meta: [{ title: "Administração — Gestão de Conexos" }] }),
  component: AdministracaoPage,
});

function AdministracaoPage() {
  const { has } = usePermissions();
  const canSettings = has("administracao.configuracoes");
  const podeVerHistorico = has("administracao.historico");

  return (
    <PermissionGuard permission="administracao.acessar">
      {/*
        Sem cabeçalho próprio (1.2.1): o caminho do topo diz "Administração", o
        avatar diz quem está na sessão, e as abas sobem para o cabeçalho escuro,
        como na Consulta de Conexos.
      */}
      <Tabs defaultValue="perfis" className="space-y-1.5">
        <AbasNoTopo>
          <TabsList>
            <TabsTrigger value="perfis">Perfis</TabsTrigger>
            <TabsTrigger value="usuarios">Usuários</TabsTrigger>
            <TabsTrigger value="visoes">
              <Bookmark /> Visões
            </TabsTrigger>
            <TabsTrigger value="importacao">
              <Upload /> Importação
            </TabsTrigger>
            <TabsTrigger value="numeracao">
              <Hash /> Numeração
            </TabsTrigger>
            <TabsTrigger value="erros">
              <AlertOctagon /> Erros
            </TabsTrigger>
            {podeVerHistorico && (
              <TabsTrigger value="historico">
                <History /> Histórico
              </TabsTrigger>
            )}
            {canSettings && (
              <TabsTrigger value="configuracoes">
                <Settings2 /> Configurações
              </TabsTrigger>
            )}
          </TabsList>
        </AbasNoTopo>

        <TabsContent value="perfis">
          <ProfilesTab />
        </TabsContent>

        <TabsContent value="usuarios">
          <UsersTab />
        </TabsContent>

        <TabsContent value="visoes">
          <VisoesTab />
        </TabsContent>

        <TabsContent value="importacao">
          <ImportacaoTab />
          <ZerarCargaCard />
        </TabsContent>

        <TabsContent value="numeracao">
          <NumeracaoTab />
        </TabsContent>

        {podeVerHistorico && (
          <TabsContent value="historico">
            <HistoricoTab />
          </TabsContent>
        )}

        <TabsContent value="erros">
          <ErrosTab />
        </TabsContent>

        {canSettings && (
          <TabsContent value="configuracoes">
            <ConfigTab />
          </TabsContent>
        )}
      </Tabs>
    </PermissionGuard>
  );
}
