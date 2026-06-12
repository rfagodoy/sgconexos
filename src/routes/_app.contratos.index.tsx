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
import { Label } from "@/components/ui/label";
import {
  useContratos,
  deleteContrato,
  toggleStatusContrato,
} from "@/lib/contratos/store";
import { TIPO_CONTRATO_LABEL, type TipoContrato } from "@/lib/contratos/types";
import { usePessoas } from "@/lib/pessoas/store";
import { moedasStore, paisesStore } from "@/lib/lookups/stores";

export const Route = createFileRoute("/_app/contratos/")({
  component: ContratosListPage,
});

function fmtDate(d: string) {
  if (!d) return "—";
  const [y, m, day] = d.split("-");
  return `${day}/${m}/${y}`;
}

function ContratosListPage() {
  const contratos = useContratos();
  const pessoas = usePessoas();
  const moedas = moedasStore.use();
  const paises = paisesStore.use();
  const navigate = useNavigate();
  const [busca, setBusca] = useState("");
  const [tipo, setTipo] = useState<TipoContrato | "TODOS">("TODOS");
  const [status, setStatus] = useState<"TODOS" | "ATIVO" | "INATIVO">("TODOS");
  const [moedaFiltro, setMoedaFiltro] = useState<string>("TODOS");
  const [paisFiltro, setPaisFiltro] = useState<string>("TODOS");
  const [participanteFiltro, setParticipanteFiltro] = useState<string>("TODOS");
  const [vigenciaInicio, setVigenciaInicio] = useState<string>("");
  const [vigenciaFim, setVigenciaFim] = useState<string>("");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return contratos.filter((c) => {
      if (tipo !== "TODOS" && c.tipoContrato !== tipo) return false;
      if (status !== "TODOS" && c.status !== status) return false;
      if (moedaFiltro !== "TODOS" && c.moedaId !== moedaFiltro) return false;
      if (paisFiltro !== "TODOS" && c.paisOrigemId !== paisFiltro) return false;
      if (
        participanteFiltro !== "TODOS" &&
        !c.partes.some((p) => p.pessoaId === participanteFiltro)
      )
        return false;
      // Vigência: contrato deve sobrepor o intervalo informado
      if (vigenciaInicio && c.terminoVigencia < vigenciaInicio) return false;
      if (vigenciaFim && c.inicioVigencia > vigenciaFim) return false;
      if (!q) return true;
      const partesNomes = c.partes
        .map((p) => pessoas.find((x) => x.id === p.pessoaId)?.nome ?? "")
        .join(" ")
        .toLowerCase();
      return (
        c.numeroContrato.toLowerCase().includes(q) ||
        (c.numeroContratoSUse ?? "").toLowerCase().includes(q) ||
        partesNomes.includes(q)
      );
    });
  }, [
    contratos,
    pessoas,
    busca,
    tipo,
    status,
    moedaFiltro,
    paisFiltro,
    participanteFiltro,
    vigenciaInicio,
    vigenciaFim,
  ]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Contratos</h1>
          <p className="text-sm text-muted-foreground">
            Gestão de contratos de venda e de serviços artísticos.
          </p>
        </div>
        <Button onClick={() => navigate({ to: "/contratos/novo" })}>
          <Plus /> Novo contrato
        </Button>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Busca e filtros</CardTitle>
          <CardDescription>
            Pesquise por número, sUse ou nome dos envolvidos.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 md:grid-cols-[1fr_200px_160px]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar por número, sUse ou envolvido..."
                className="pl-9"
              />
            </div>
            <Select value={tipo} onValueChange={(v) => setTipo(v as typeof tipo)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="TODOS">Todos os tipos</SelectItem>
                <SelectItem value="VENDA">Venda</SelectItem>
                <SelectItem value="SERVICOS_ARTISTICOS">Serviços artísticos</SelectItem>
              </SelectContent>
            </Select>
            <Select value={status} onValueChange={(v) => setStatus(v as typeof status)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="TODOS">Todos os status</SelectItem>
                <SelectItem value="ATIVO">Ativos</SelectItem>
                <SelectItem value="INATIVO">Inativos</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-3 md:grid-cols-5">
            <Select value={moedaFiltro} onValueChange={setMoedaFiltro}>
              <SelectTrigger><SelectValue placeholder="Moeda" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="TODOS">Todas as moedas</SelectItem>
                {moedas.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.codigo} — {m.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={paisFiltro} onValueChange={setPaisFiltro}>
              <SelectTrigger><SelectValue placeholder="País" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="TODOS">Todos os países</SelectItem>
                {paises.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.codigo} — {p.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={participanteFiltro} onValueChange={setParticipanteFiltro}>
              <SelectTrigger><SelectValue placeholder="Participante" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="TODOS">Todos os participantes</SelectItem>
                {pessoas.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Vigência de</Label>
              <Input
                type="date"
                value={vigenciaInicio}
                onChange={(e) => setVigenciaInicio(e.target.value)}
                aria-label="Vigência a partir de"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Vigência até</Label>
              <div className="flex items-center gap-2">
              <Input
                type="date"
                value={vigenciaFim}
                onChange={(e) => setVigenciaFim(e.target.value)}
                aria-label="Vigência até"
              />
              {(moedaFiltro !== "TODOS" ||
                paisFiltro !== "TODOS" ||
                participanteFiltro !== "TODOS" ||
                vigenciaInicio ||
                vigenciaFim) && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="self-end"
                  onClick={() => {
                    setMoedaFiltro("TODOS");
                    setPaisFiltro("TODOS");
                    setParticipanteFiltro("TODOS");
                    setVigenciaInicio("");
                    setVigenciaFim("");
                  }}
                >
                  Limpar
                </Button>
              )}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-1.5"></TableHead>
                <TableHead className="min-w-[180px]">Número</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead>Envolvidos</TableHead>
                <TableHead>Vigência</TableHead>
                <TableHead>Moeda</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-12 text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtrados.length === 0 && (
                <TableRow>
                  <TableCell colSpan={8} className="h-24 text-center text-sm text-muted-foreground">
                    Nenhum contrato encontrado.
                  </TableCell>
                </TableRow>
              )}
              {filtrados.map((c) => {
                const moeda = moedas.find((m) => m.id === c.moedaId);
                const isServicos = c.tipoContrato === "SERVICOS_ARTISTICOS";
                return (
                  <TableRow key={c.id}>
                    <TableCell
                      className={`p-0 ${isServicos ? "bg-indigo-500" : "bg-amber-500"}`}
                    />
                    <TableCell>
                      <Link
                        to="/contratos/$id"
                        params={{ id: c.id }}
                        className="font-medium font-mono hover:underline"
                      >
                        {c.numeroContrato || <span className="text-muted-foreground font-sans text-xs">s/n</span>}
                      </Link>
                      {(c.numeroContratoSUse || c.numeroContratoSUseLicenciamento) && (
                        <div className="mt-0.5 flex items-center gap-1 whitespace-nowrap">
                          <span className="rounded bg-muted px-1 py-px text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">sUse</span>
                          <span className="font-mono text-xs text-muted-foreground">
                            {c.numeroContratoSUse || c.numeroContratoSUseLicenciamento}
                          </span>
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge
                        className={
                          isServicos
                            ? "bg-indigo-100 text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950 dark:text-indigo-400 dark:hover:bg-indigo-950"
                            : "bg-amber-100 text-amber-800 hover:bg-amber-100 dark:bg-amber-950 dark:text-amber-400 dark:hover:bg-amber-950"
                        }
                      >
                        {TIPO_CONTRATO_LABEL[c.tipoContrato]}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-sm">
                      {c.partes
                        .map(
                          (p) =>
                            pessoas.find((x) => x.id === p.pessoaId)?.nome ??
                            "(removida)",
                        )
                        .join(", ")}
                    </TableCell>
                    <TableCell className="text-sm tabular-nums">
                      {fmtDate(c.inicioVigencia)} → {fmtDate(c.terminoVigencia)}
                    </TableCell>
                    <TableCell className="text-sm">
                      {moeda ? `${moeda.codigo}` : "—"}
                    </TableCell>
                    <TableCell>
                      {c.status === "ATIVO" ? (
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
                              navigate({ to: "/contratos/$id", params: { id: c.id } })
                            }
                          >
                            <Eye /> Visualizar
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() =>
                              navigate({
                                to: "/contratos/$id/editar",
                                params: { id: c.id },
                              })
                            }
                          >
                            <Pencil /> Editar
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => {
                              toggleStatusContrato(c.id);
                              toast.success(
                                c.status === "ATIVO"
                                  ? "Contrato inativado."
                                  : "Contrato ativado.",
                              );
                            }}
                          >
                            {c.status === "ATIVO" ? (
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
                            onClick={() => setConfirmDelete(c.id)}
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
        {filtrados.length} de {contratos.length} contrato(s)
      </p>

      <AlertDialog
        open={!!confirmDelete}
        onOpenChange={(open) => !open && setConfirmDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir contrato?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta ação é permanente. Para preservar histórico, considere inativar.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirmDelete) {
                  deleteContrato(confirmDelete);
                  toast.success("Contrato excluído.");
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
