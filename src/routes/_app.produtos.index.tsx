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
  useProdutos,
  deleteProduto,
  toggleStatusProduto,
} from "@/lib/produtos/store";
import { STATUS_PRODUTO_LABEL } from "@/lib/produtos/types";
import { tiposObraStore } from "@/lib/lookups/stores";

export const Route = createFileRoute("/_app/produtos/")({
  component: ProdutosListPage,
});

function fmtDate(d: string) {
  if (!d) return "—";
  const [y, m, day] = d.split("-");
  return `${day}/${m}/${y}`;
}

function ProdutosListPage() {
  const produtos = useProdutos();
  const tiposObra = tiposObraStore.use();
  const navigate = useNavigate();
  const [busca, setBusca] = useState("");
  const [tipoObra, setTipoObra] = useState<string>("TODOS");
  const [status, setStatus] = useState<"TODOS" | "RASCUNHO" | "ATIVO" | "INATIVO">("TODOS");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return produtos.filter((p) => {
      if (tipoObra !== "TODOS" && p.tipoObraId !== tipoObra) return false;
      if (status !== "TODOS" && p.status !== status) return false;
      if (!q) return true;
      return p.titulo.toLowerCase().includes(q);
    });
  }, [produtos, busca, tipoObra, status]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Produtos</h1>
          <p className="text-sm text-muted-foreground">
            Obras controladas pelo sistema: elenco, licenciamento e reexibições.
          </p>
        </div>
        <Button onClick={() => navigate({ to: "/produtos/novo" })}>
          <Plus /> Novo produto
        </Button>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Busca e filtros</CardTitle>
          <CardDescription>Pesquise por título da obra.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 md:grid-cols-[1fr_220px_180px]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar por título..."
                className="pl-9"
              />
            </div>
            <Select value={tipoObra} onValueChange={setTipoObra}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="TODOS">Todos os tipos de obra</SelectItem>
                {tiposObra.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.codigo} — {t.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={status} onValueChange={(v) => setStatus(v as typeof status)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="TODOS">Todos os status</SelectItem>
                <SelectItem value="RASCUNHO">Rascunho</SelectItem>
                <SelectItem value="ATIVO">Ativo</SelectItem>
                <SelectItem value="INATIVO">Inativo</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Título</TableHead>
                <TableHead>Tipo de obra</TableHead>
                <TableHead className="text-right">Capítulos</TableHead>
                <TableHead>Gravação</TableHead>
                <TableHead>Exibição</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-12 text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtrados.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="h-24 text-center text-sm text-muted-foreground">
                    Nenhum produto encontrado.
                  </TableCell>
                </TableRow>
              )}
              {filtrados.map((p) => {
                const t = tiposObra.find((x) => x.id === p.tipoObraId);
                return (
                  <TableRow key={p.id}>
                    <TableCell className="font-medium">
                      <Link
                        to="/produtos/$id"
                        params={{ id: p.id }}
                        className="hover:underline"
                      >
                        {p.titulo}
                      </Link>
                    </TableCell>
                    <TableCell className="text-sm">{t ? t.nome : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {p.numeroCapitulos}
                    </TableCell>
                    <TableCell className="text-xs tabular-nums">
                      {fmtDate(p.dataInicioGravacao)} → {fmtDate(p.dataFimGravacao)}
                    </TableCell>
                    <TableCell className="text-xs tabular-nums">
                      {fmtDate(p.dataInicioExibicao)} → {fmtDate(p.dataFimExibicao)}
                    </TableCell>
                    <TableCell>
                      {p.status === "ATIVO" && (
                        <Badge className="bg-emerald-100 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950 dark:text-emerald-400 dark:hover:bg-emerald-950">
                          Ativo
                        </Badge>
                      )}
                      {p.status === "RASCUNHO" && (
                        <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100 dark:bg-amber-950 dark:text-amber-400 dark:hover:bg-amber-950">
                          Rascunho
                        </Badge>
                      )}
                      {p.status === "INATIVO" && <Badge variant="secondary">Inativo</Badge>}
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
                              navigate({ to: "/produtos/$id", params: { id: p.id } })
                            }
                          >
                            <Eye /> Visualizar
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() =>
                              navigate({
                                to: "/produtos/$id/editar",
                                params: { id: p.id },
                              })
                            }
                          >
                            <Pencil /> Editar
                          </DropdownMenuItem>
                          {p.status !== "RASCUNHO" && (
                            <DropdownMenuItem
                              onClick={() => {
                                toggleStatusProduto(p.id);
                                toast.success(
                                  p.status === "ATIVO"
                                    ? "Produto inativado."
                                    : "Produto ativado.",
                                );
                              }}
                            >
                              {p.status === "ATIVO" ? (
                                <><PowerOff /> Inativar</>
                              ) : (
                                <><Power /> Ativar</>
                              )}
                            </DropdownMenuItem>
                          )}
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
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground">
        {filtrados.length} de {produtos.length} produto(s)
      </p>

      <AlertDialog
        open={!!confirmDelete}
        onOpenChange={(open) => !open && setConfirmDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir produto?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta ação é permanente. Para preservar histórico, considere inativar.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirmDelete) {
                  deleteProduto(confirmDelete);
                  toast.success("Produto excluído.");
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
