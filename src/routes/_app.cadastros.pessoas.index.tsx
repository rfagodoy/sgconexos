import { useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  Plus,
  Search,
  MoreHorizontal,
  Eye,
  Pencil,
  Trash2,
  Power,
  PowerOff,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import {
  usePessoas,
  deletePessoa,
  toggleStatus,
} from "@/lib/pessoas/store";
import {
  TIPO_CADASTRO_BADGE,
  getDocumento,
  type TipoCadastro,
} from "@/lib/pessoas/types";

export const Route = createFileRoute("/_app/cadastros/pessoas/")({
  component: PessoasListPage,
});

function PessoasListPage() {
  const pessoas = usePessoas();
  const navigate = useNavigate();
  const [busca, setBusca] = useState("");
  const [tipo, setTipo] = useState<TipoCadastro | "TODOS">("TODOS");
  const [status, setStatus] = useState<"TODOS" | "ATIVO" | "INATIVO">("TODOS");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const filtradas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return pessoas.filter((p) => {
      if (tipo !== "TODOS" && p.tipoCadastro !== tipo) return false;
      if (status !== "TODOS" && p.status !== status) return false;
      if (!q) return true;
      return (
        p.nome.toLowerCase().includes(q) ||
        p.email.toLowerCase().includes(q) ||
        p.codigoSap.includes(q) ||
        (p.cpf ?? "").includes(q) ||
        (p.cnpj ?? "").includes(q) ||
        (p.numeroIdentificacao ?? "").toLowerCase().includes(q)
      );
    });
  }, [pessoas, busca, tipo, status]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Pessoas / Clientes / Fornecedores
          </h1>
          <p className="text-sm text-muted-foreground">
            Cadastro unificado de pessoas físicas e jurídicas envolvidas em conexos.
          </p>
        </div>
        <Button onClick={() => navigate({ to: "/cadastros/pessoas/novo" })}>
          <Plus /> Novo cadastro
        </Button>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Busca e filtros</CardTitle>
          <CardDescription>
            Pesquise por nome, e-mail, código SAP, CPF, CNPJ ou identificação.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-[1fr_220px_180px]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar..."
              className="pl-9"
            />
          </div>
          <Select value={tipo} onValueChange={(v) => setTipo(v as typeof tipo)}>
            <SelectTrigger>
              <SelectValue placeholder="Tipo" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="TODOS">Todos os tipos</SelectItem>
              <SelectItem value="PF_BRASILEIRA">PF Brasileira</SelectItem>
              <SelectItem value="PF_ESTRANGEIRA">PF Estrangeira</SelectItem>
              <SelectItem value="PJ_BRASILEIRA">PJ Brasileira</SelectItem>
              <SelectItem value="PJ_ESTRANGEIRA">PJ Estrangeira</SelectItem>
            </SelectContent>
          </Select>
          <Select value={status} onValueChange={(v) => setStatus(v as typeof status)}>
            <SelectTrigger>
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="TODOS">Todos os status</SelectItem>
              <SelectItem value="ATIVO">Ativos</SelectItem>
              <SelectItem value="INATIVO">Inativos</SelectItem>
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nome / Razão social</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead>Documento</TableHead>
                <TableHead>Cód. SAP</TableHead>
                <TableHead>E-mail</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-12 text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtradas.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={7}
                    className="h-24 text-center text-sm text-muted-foreground"
                  >
                    Nenhum registro encontrado.
                  </TableCell>
                </TableRow>
              )}
              {filtradas.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="font-medium">
                    <Link
                      to="/cadastros/pessoas/$id"
                      params={{ id: p.id }}
                      className="hover:underline"
                    >
                      {p.nome}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{TIPO_CADASTRO_BADGE[p.tipoCadastro]}</Badge>
                  </TableCell>
                  <TableCell className="text-sm tabular-nums">{getDocumento(p)}</TableCell>
                  <TableCell className="tabular-nums">{p.codigoSap}</TableCell>
                  <TableCell className="text-sm">{p.email}</TableCell>
                  <TableCell>
                    {p.status === "ATIVO" ? (
                      <Badge className="bg-emerald-100 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950 dark:text-emerald-400 dark:hover:bg-emerald-950">
                        Ativo
                      </Badge>
                    ) : (
                      <Badge variant="secondary">Inativo</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button size="icon" variant="ghost" aria-label="Ações">
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          onClick={() =>
                            navigate({
                              to: "/cadastros/pessoas/$id",
                              params: { id: p.id },
                            })
                          }
                        >
                          <Eye /> Visualizar
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() =>
                            navigate({
                              to: "/cadastros/pessoas/$id/editar",
                              params: { id: p.id },
                            })
                          }
                        >
                          <Pencil /> Editar
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => {
                            toggleStatus(p.id);
                            toast.success(
                              p.status === "ATIVO" ? "Pessoa inativada." : "Pessoa ativada.",
                            );
                          }}
                        >
                          {p.status === "ATIVO" ? (
                            <>
                              <PowerOff /> Inativar
                            </>
                          ) : (
                            <>
                              <Power /> Ativar
                            </>
                          )}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onClick={() => setConfirmDelete(p.id)}
                        >
                          <Trash2 /> Excluir
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground">
        {filtradas.length} de {pessoas.length} registro(s)
      </p>

      <AlertDialog
        open={!!confirmDelete}
        onOpenChange={(open) => !open && setConfirmDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir cadastro?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta ação é permanente e não poderá ser desfeita. Para preservar histórico,
              considere inativar o cadastro.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirmDelete) {
                  deletePessoa(confirmDelete);
                  toast.success("Cadastro excluído.");
                }
                setConfirmDelete(null);
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
