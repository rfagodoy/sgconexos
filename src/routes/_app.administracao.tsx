import { createFileRoute } from "@tanstack/react-router";
import { AlertOctagon, Bookmark, Hash, Settings2, Shield, Upload } from "lucide-react";
import { PermissionGuard } from "@/components/ui/permission-guard";
import { ProfilesTab } from "@/components/admin/profiles-tab";
import { UsersTab } from "@/components/admin/users-tab";
import { ConfigTab } from "@/components/admin/config-tab";
import { VisoesTab } from "@/components/admin/visoes-tab";
import { ImportacaoTab } from "@/components/admin/importacao-tab";
import { NumeracaoTab } from "@/components/admin/numeracao-tab";
import { ErrosTab } from "@/components/admin/erros-tab";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/lib/auth";
import { usePermissions } from "@/lib/auth/permissions";

export const Route = createFileRoute("/_app/administracao")({
  head: () => ({ meta: [{ title: "Administração — Gestão de Conexos" }] }),
  component: AdministracaoPage,
});

function AdministracaoPage() {
  const { user } = useAuth();
  const { has } = usePermissions();
  const canSettings = has("administracao.configuracoes");

  return (
    <PermissionGuard permission="administracao.acessar">
      <div className="space-y-6">
        <header className="flex items-center gap-3 border-b border-border pb-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
            <Shield className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Administração</h1>
            <p className="text-sm text-muted-foreground">
              Gerencie perfis de acesso, usuários, visões e configurações do sistema.
            </p>
          </div>
          <div className="ml-auto">
            <Badge variant="outline">Sessão: {user?.displayName ?? "—"}</Badge>
          </div>
        </header>

        <Tabs defaultValue="perfis" className="space-y-4">
          <TabsList>
            <TabsTrigger value="perfis">Perfis</TabsTrigger>
            <TabsTrigger value="usuarios">Usuários</TabsTrigger>
            <TabsTrigger value="visoes" className="flex items-center gap-1.5">
              <Bookmark className="h-3.5 w-3.5" /> Visões
            </TabsTrigger>
            <TabsTrigger value="importacao" className="flex items-center gap-1.5">
              <Upload className="h-3.5 w-3.5" /> Importação
            </TabsTrigger>
            <TabsTrigger value="numeracao" className="flex items-center gap-1.5">
              <Hash className="h-3.5 w-3.5" /> Numeração
            </TabsTrigger>
            <TabsTrigger value="erros" className="flex items-center gap-1.5">
              <AlertOctagon className="h-3.5 w-3.5" /> Erros
            </TabsTrigger>
            {canSettings && (
              <TabsTrigger value="configuracoes" className="flex items-center gap-1.5">
                <Settings2 className="h-3.5 w-3.5" /> Configurações
              </TabsTrigger>
            )}
          </TabsList>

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
          </TabsContent>

          <TabsContent value="numeracao">
            <NumeracaoTab />
          </TabsContent>

          <TabsContent value="erros">
            <ErrosTab />
          </TabsContent>

          {canSettings && (
            <TabsContent value="configuracoes">
              <ConfigTab />
            </TabsContent>
          )}
        </Tabs>
      </div>
    </PermissionGuard>
  );
}
