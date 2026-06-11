import { createFileRoute } from "@tanstack/react-router";
import { Shield } from "lucide-react";
import { ProfilesTab } from "@/components/admin/profiles-tab";
import { UsersTab } from "@/components/admin/users-tab";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/_app/administracao")({
  component: AdministracaoPage,
});

function AdministracaoPage() {
  const { user } = useAuth();

  return (
    <div className="space-y-6">
      <header className="flex items-center gap-3 border-b border-border pb-4">
        <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
          <Shield className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Administração</h1>
          <p className="text-sm text-muted-foreground">
            Gerencie perfis de acesso e usuários do sistema.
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
        </TabsList>

        <TabsContent value="perfis">
          <ProfilesTab />
        </TabsContent>

        <TabsContent value="usuarios">
          <UsersTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}
