import { createFileRoute } from "@tanstack/react-router";
import { useMemo } from "react";
import {
  Shield,
  Users as UsersIcon,
  ScrollText,
  Activity,
  CheckCircle2,
  XCircle,
  FileText,
  Package,
  Link2,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  PERFIS_ORDEM,
  PERFIL_LABEL,
  PERMISSAO_LABEL,
  PERMISSOES_ORDEM,
  matrizPermissoes,
  perfisDeGrupos,
} from "@/lib/auth/permissions";
import { useAuth } from "@/lib/auth";
import { useConexos, useConexosAudit } from "@/lib/conexos/store";
import { useProdutos } from "@/lib/produtos/store";
import { useContratos } from "@/lib/contratos/store";
import { usePessoas } from "@/lib/pessoas/store";
import { EmptyState } from "@/components/ui/empty-state";

export const Route = createFileRoute("/_app/administracao")({
  component: AdministracaoPage,
});

const MOCK_AD_USERS = [
  { username: "ana.fluxo", displayName: "Ana Souza", groups: ["GP-CONEXOS-USERS", "GP-FLUXO-CONTAS"] },
  { username: "carlos.dvd", displayName: "Carlos Lima", groups: ["GP-CONEXOS-USERS", "GP-DVD"] },
  { username: "joao.externo", displayName: "João Pereira", groups: ["GP-OUTROS"] },
];

function AdministracaoPage() {
  const { user } = useAuth();
  const conexos = useConexos();
  const audit = useConexosAudit();
  const produtos = useProdutos();
  const contratos = useContratos();
  const pessoas = usePessoas();

  const matriz = useMemo(() => matrizPermissoes(), []);

  const integridade = useMemo(() => {
    const orfaos = {
      produto: conexos.filter((c) => c.produtoId && !produtos.find((p) => p.id === c.produtoId)).length,
      contrato: conexos.filter((c) => c.contratoId && !contratos.find((x) => x.id === c.contratoId)).length,
      pessoa: conexos.filter((c) => c.pessoaId && !pessoas.find((p) => p.id === c.pessoaId)).length,
    };
    const pagos = conexos.filter((c) => c.bloqueado).length;
    const complementos = conexos.filter((c) => c.complementoDeId).length;
    return { orfaos, pagos, complementos };
  }, [conexos, produtos, contratos, pessoas]);

  return (
    <div className="space-y-6">
      <header className="flex items-center gap-3 border-b border-border pb-4">
        <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
          <Shield className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Administração</h1>
          <p className="text-sm text-muted-foreground">
            Perfis, permissões, auditoria e integridade do Sistema de Gestão de Conexos.
          </p>
        </div>
        <div className="ml-auto">
          <Badge variant="outline">Sessão: {user?.displayName ?? "—"}</Badge>
        </div>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard icon={FileText} label="Contratos" value={contratos.length} />
        <KpiCard icon={Package} label="Produtos" value={produtos.length} />
        <KpiCard icon={Link2} label="Conexos" value={conexos.length} hint={`${integridade.pagos} pagos · ${integridade.complementos} complementos`} />
        <KpiCard icon={UsersIcon} label="Pessoas" value={pessoas.length} />
      </div>

      <Tabs defaultValue="permissoes" className="space-y-4">
        <TabsList>
          <TabsTrigger value="permissoes">Perfis e permissões</TabsTrigger>
          <TabsTrigger value="usuarios">Usuários (AD)</TabsTrigger>
          <TabsTrigger value="auditoria">Auditoria</TabsTrigger>
          <TabsTrigger value="integridade">Integridade</TabsTrigger>
        </TabsList>

        <TabsContent value="permissoes" className="space-y-3">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Matriz de permissões</CardTitle>
              <CardDescription>
                Permissões consolidadas por perfil funcional. Fonte única usada por menus, telas e ações.
              </CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <Table className="text-xs">
                <TableHeader>
                  <TableRow>
                    <TableHead className="min-w-[260px]">Permissão</TableHead>
                    {PERFIS_ORDEM.map((p) => (
                      <TableHead key={p} className="text-center whitespace-nowrap">
                        {PERFIL_LABEL[p]}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {PERMISSOES_ORDEM.map((perm) => (
                    <TableRow key={perm}>
                      <TableCell className="font-medium">{PERMISSAO_LABEL[perm]}</TableCell>
                      {PERFIS_ORDEM.map((p) => (
                        <TableCell key={p} className="text-center">
                          {matriz[p].has(perm) ? (
                            <CheckCircle2 className="mx-auto h-4 w-4 text-emerald-600" />
                          ) : (
                            <XCircle className="mx-auto h-4 w-4 text-muted-foreground/40" />
                          )}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="usuarios">
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <UsersIcon className="h-4 w-4" /> Usuários do diretório
              </CardTitle>
              <CardDescription>
                Usuários autenticados via Active Directory. Os perfis são derivados dos grupos AD.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table className="text-sm">
                <TableHeader>
                  <TableRow>
                    <TableHead>Usuário</TableHead>
                    <TableHead>Nome</TableHead>
                    <TableHead>Grupos AD</TableHead>
                    <TableHead>Perfis efetivos</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {MOCK_AD_USERS.map((u) => {
                    const perfis = perfisDeGrupos(u.groups);
                    return (
                      <TableRow key={u.username}>
                        <TableCell className="font-mono text-xs">{u.username}</TableCell>
                        <TableCell>{u.displayName}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {u.groups.join(", ")}
                        </TableCell>
                        <TableCell>
                          {perfis.length === 0 ? (
                            <Badge variant="destructive">Sem acesso</Badge>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {perfis.map((p) => (
                                <Badge key={p} variant="secondary">
                                  {PERFIL_LABEL[p]}
                                </Badge>
                              ))}
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="auditoria">
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <ScrollText className="h-4 w-4" /> Log consolidado
              </CardTitle>
              <CardDescription>
                Todas as gerações, importações, complementos e atualizações em massa de conexos.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {audit.length === 0 ? (
                <EmptyState
                  icon={ScrollText}
                  title="Nenhuma operação registrada"
                  description="Gere conexos, importe um histórico ou faça uma atualização em massa para começar a registrar auditoria."
                />
              ) : (
                <Table className="text-xs">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Quando</TableHead>
                      <TableHead>Tipo</TableHead>
                      <TableHead>Origem</TableHead>
                      <TableHead className="text-right">Qtd.</TableHead>
                      <TableHead>Usuário</TableHead>
                      <TableHead>Detalhes</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {audit.slice(0, 100).map((a) => (
                      <TableRow key={a.id}>
                        <TableCell className="whitespace-nowrap">
                          {new Date(a.criadoEm).toLocaleString("pt-BR")}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">{a.tipo ?? "GERACAO"}</Badge>
                        </TableCell>
                        <TableCell>{a.origem}</TableCell>
                        <TableCell className="text-right tabular-nums">{a.quantidade}</TableCell>
                        <TableCell>{a.usuarioNome ?? a.usuario ?? "—"}</TableCell>
                        <TableCell className="max-w-[420px] truncate" title={a.detalhes}>
                          {a.detalhes}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="integridade">
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <Activity className="h-4 w-4" /> Relacionamentos
                </CardTitle>
                <CardDescription>
                  Verifica conexos com referências inválidas a Produto / Contrato / Pessoa.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <IntegridadeRow label="Conexos órfãos de Produto" value={integridade.orfaos.produto} />
                <IntegridadeRow label="Conexos órfãos de Contrato" value={integridade.orfaos.contrato} />
                <IntegridadeRow label="Conexos órfãos de Pessoa" value={integridade.orfaos.pessoa} />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Bloqueios e complementos</CardTitle>
                <CardDescription>
                  Registros pagos travados contra recálculo e seus complementos gerados.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <IntegridadeRow label="Conexos pagos (bloqueados)" value={integridade.pagos} ok />
                <IntegridadeRow label="Complementos gerados" value={integridade.complementos} ok />
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function KpiCard({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: number;
  hint?: string;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
        <Icon className="h-4 w-4 text-muted-foreground" />
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-semibold tabular-nums">{value}</div>
        {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}

function IntegridadeRow({ label, value, ok }: { label: string; value: number; ok?: boolean }) {
  const danger = !ok && value > 0;
  return (
    <div className="flex items-center justify-between rounded-md border border-border bg-card/40 px-3 py-2">
      <span className="text-muted-foreground">{label}</span>
      <Badge variant={danger ? "destructive" : "secondary"} className="tabular-nums">
        {value}
      </Badge>
    </div>
  );
}
