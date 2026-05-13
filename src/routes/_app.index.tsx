import { createFileRoute } from "@tanstack/react-router";
import {
  FileText,
  Package,
  Link2,
  Upload,
  AlertTriangle,
  CheckCircle2,
  Clock,
  TrendingUp,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/_app/")({
  component: Dashboard,
});

const kpis = [
  { label: "Contratos ativos", value: "128", icon: FileText, trend: "+4 este mês" },
  { label: "Produtos cadastrados", value: "1.342", icon: Package, trend: "+27 este mês" },
  { label: "Conexos no período", value: "486", icon: Link2, trend: "+58 este mês" },
  { label: "Importações pendentes", value: "3", icon: Upload, trend: "Aguardando validação" },
];

const recentActivity = [
  {
    title: "Importação concluída — Conexos Outubro/25",
    when: "há 2h",
    status: "ok" as const,
  },
  {
    title: "Contrato #C-2041 atualizado por Ana Souza",
    when: "há 5h",
    status: "info" as const,
  },
  {
    title: "Divergência em registro pago — gerado complemento",
    when: "ontem",
    status: "warn" as const,
  },
  {
    title: "Exportação para Financeiro gerada",
    when: "ontem",
    status: "ok" as const,
  },
];

const statusIcon = {
  ok: { icon: CheckCircle2, className: "text-emerald-600" },
  warn: { icon: AlertTriangle, className: "text-amber-600" },
  info: { icon: Clock, className: "text-sky-600" },
};

function Dashboard() {
  const { user } = useAuth();
  const firstName = user?.displayName.split(" ")[0] ?? "";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Olá, {firstName}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Visão geral do Sistema de Gestão de Conexos.
          </p>
        </div>
        <Badge variant="outline" className="gap-1">
          <TrendingUp className="h-3 w-3" /> Período: mês atual
        </Badge>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map((k) => (
          <Card key={k.label}>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                {k.label}
              </CardTitle>
              <k.icon className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-semibold text-foreground">{k.value}</div>
              <p className="mt-1 text-xs text-muted-foreground">{k.trend}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Atividade recente</CardTitle>
            <CardDescription>Últimas operações registradas no sistema.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-border">
              {recentActivity.map((a, i) => {
                const S = statusIcon[a.status];
                return (
                  <li key={i} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
                    <S.icon className={`mt-0.5 h-4 w-4 shrink-0 ${S.className}`} />
                    <div className="flex-1">
                      <div className="text-sm text-foreground">{a.title}</div>
                      <div className="text-xs text-muted-foreground">{a.when}</div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Atalhos</CardTitle>
            <CardDescription>Acesso rápido aos módulos principais.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            <a href="/contratos" className="rounded-md border border-border px-3 py-2 hover:bg-accent">
              Gerenciar contratos
            </a>
            <a href="/conexos" className="rounded-md border border-border px-3 py-2 hover:bg-accent">
              Consultar conexos
            </a>
            <a href="/importacoes" className="rounded-md border border-border px-3 py-2 hover:bg-accent">
              Nova importação
            </a>
            <a href="/exportacoes" className="rounded-md border border-border px-3 py-2 hover:bg-accent">
              Exportar dados
            </a>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
