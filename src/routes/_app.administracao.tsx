import { createFileRoute } from "@tanstack/react-router";
import { useMemo } from "react";
import {
  Shield,
  Users as UsersIcon,
  FileText,
  Package,
  Link2,
} from "lucide-react";
import { ProfilesTab } from "@/components/admin/profiles-tab";
import { UsersTab } from "@/components/admin/users-tab";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/lib/auth";
import { useConexos } from "@/lib/conexos/store";
import { useProdutos } from "@/lib/produtos/store";
import { useContratos } from "@/lib/contratos/store";
import { usePessoas } from "@/lib/pessoas/store";

export const Route = createFileRoute("/_app/administracao")({
  component: AdministracaoPage,
});

function AdministracaoPage() {
  const { user } = useAuth();
  const conexos = useConexos();
  const produtos = useProdutos();
  const contratos = useContratos();
  const pessoas = usePessoas();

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

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard icon={FileText} label="Contratos" value={contratos.length} />
        <KpiCard icon={Package} label="Produtos" value={produtos.length} />
        <KpiCard icon={Link2} label="Conexos" value={conexos.length} />
        <KpiCard icon={UsersIcon} label="Pessoas" value={pessoas.length} />
      </div>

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

function KpiCard({
  icon: Icon,
  label,
  value,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: number;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
        <Icon className="h-4 w-4 text-muted-foreground" />
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-semibold tabular-nums">{value}</div>
      </CardContent>
    </Card>
  );
}
