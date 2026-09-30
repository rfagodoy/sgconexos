import { useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Plus, Eye, Pencil, Trash2, Power, PowerOff, MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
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
import { RecordStatus } from "@/components/ui/status-badge";
import { TableSkeleton } from "@/components/ui/table-skeleton";
import { DataTable, type ColumnDef, type FilterValue } from "@/components/conexos/data-table";
import { ViewsButton, useTableViews } from "@/components/ui/table-views";
import { useColumnOrder } from "@/hooks/use-column-order";
import { toast } from "@/lib/toast";
import {
  useContratos,
  useContratosLoading,
  deleteContrato,
  toggleStatusContrato,
} from "@/lib/contratos/store";
import type { Contrato } from "@/lib/contratos/types";
import { TIPO_CONTRATO_LABEL } from "@/lib/contratos/types";
import { usePessoas } from "@/lib/pessoas/store";
import { moedasStore, paisesStore } from "@/lib/lookups/stores";
import { cn } from "@/lib/utils";
import { usePermissions } from "@/lib/auth/permissions";
import { PermissionGuard } from "@/components/ui/permission-guard";
import { IrmaosBadge } from "@/components/ui/irmaos-badge";
import { agruparIrmaos } from "@/lib/irmaos";

const fmtData = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

const PAGE_SIZE_ALL = Number.MAX_SAFE_INTEGER;
const PAGE_SIZES = [25, 50, 100, 250];

export const Route = createFileRoute("/_app/contratos/")({
  head: () => ({ meta: [{ title: "Contratos — Gestão de Conexos" }] }),
  component: ContratosListPage,
});

function fmtDate(d: string) {
  if (!d) return "—";
  const [y, m, day] = d.split("-");
  return `${day}/${m}/${y}`;
}

function ContratosListPage() {
  const { has } = usePermissions();
  const canIncluir = has("contratos.incluir");
  const canAlterar = has("contratos.alterar");
  const canExcluir = has("contratos.excluir");
  const contratos = useContratos();
  const isLoading = useContratosLoading();
  const pessoas = usePessoas();
  const moedas = moedasStore.use();
  const paises = paisesStore.use();
  const navigate = useNavigate();

  // Índices por id — evitam .find() linear por linha (roda a cada tecla da busca).
  const pessoaById = useMemo(() => new Map(pessoas.map((p) => [p.id, p])), [pessoas]);
  const moedaById = useMemo(() => new Map(moedas.map((m) => [m.id, m])), [moedas]);
  const paisById = useMemo(() => new Map(paises.map((p) => [p.id, p])), [paises]);
  const [busca, setBusca] = useState("");
  const [pageSize, setPageSize] = useState(50);
  const [filters, setFilters] = useState<Record<string, FilterValue | undefined>>({});
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const { views, saveView, deleteView } = useTableViews("contratos:views:v1");

  // Contratos com o mesmo número — e, no de serviços artísticos, a mesma
  // contratada: é a identidade que a importação usa, e ela os separa quando os
  // valores das linhas diferem. "RPCI" de 661 pessoas diferentes não são irmãos.
  const irmaos = useMemo(
    () =>
      agruparIrmaos(contratos, (c) => {
        const n = c.numeroContrato.trim().toLowerCase();
        // "s/n" não é número: vários contratos diferentes o usam.
        if (!n || /^s\s*\/?\s*n\.?(º|o)?$/.test(n) || n === "sn" || n === "-") return null;
        const contratada =
          c.tipoContrato === "SERVICOS_ARTISTICOS"
            ? (c.partes.find((p) => p.papel === "CONTRATADA")?.pessoaId ?? "")
            : "";
        return `${c.tipoContrato}|${n}|${contratada}`;
      }),
    [contratos],
  );

  const columns = useMemo<ColumnDef<Contrato>[]>(
    () => [
      {
        id: "numeroContrato",
        header: "Número",
        type: "text",
        accessor: (c) => c.numeroContrato,
        width: 160,
        sticky: true,
        render: (c) => (
          <span className="inline-flex items-center">
            <Link
              to="/contratos/$id"
              params={{ id: c.id }}
              className="font-medium font-mono hover:underline"
            >
              {c.numeroContrato || <span className="text-muted-foreground font-sans">s/n</span>}
            </Link>
            <IrmaosBadge
              atual={c}
              irmaos={irmaos.get(c.id)}
              rota="/contratos/$id"
              singular="contrato"
              descrever={(x) =>
                [
                  x.dataAssinatura ? `assinado em ${fmtData(x.dataAssinatura)}` : "sem data",
                  x.numeroContratoSUse || x.numeroContratoSUseLicenciamento,
                  pessoaById.get(x.partes.find((p) => p.papel === "CONTRATADA")?.pessoaId ?? "")
                    ?.nome,
                ]
                  .filter(Boolean)
                  .join(" · ")
              }
            />
          </span>
        ),
      },
      {
        id: "numeroSUse",
        header: "Nº sUse",
        type: "text",
        accessor: (c) => c.numeroContratoSUse || c.numeroContratoSUseLicenciamento || "",
        width: 180,
      },
      {
        id: "tipoContrato",
        header: "Tipo",
        type: "enum",
        accessor: (c) => TIPO_CONTRATO_LABEL[c.tipoContrato],
        enumOptions: Object.values(TIPO_CONTRATO_LABEL),
        width: 160,
        render: (c) => {
          const isServicos = c.tipoContrato === "SERVICOS_ARTISTICOS";
          return (
            <Badge
              className={cn(
                "px-1.5 py-0 text-[11px] font-medium",
                isServicos
                  ? "bg-indigo-100 text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950 dark:text-indigo-400"
                  : "bg-amber-100 text-amber-800 hover:bg-amber-100 dark:bg-amber-950 dark:text-amber-400",
              )}
            >
              {TIPO_CONTRATO_LABEL[c.tipoContrato]}
            </Badge>
          );
        },
      },
      {
        id: "envolvidos",
        header: "Envolvidos",
        type: "text",
        accessor: (c) =>
          c.partes
            .map((p) => pessoaById.get(p.pessoaId)?.nome ?? "")
            .filter(Boolean)
            .join(", "),
        width: 240,
        grow: true,
      },
      {
        id: "inicioVigencia",
        header: "Início vigência",
        type: "date",
        accessor: (c) => c.inicioVigencia,
        width: 130,
      },
      {
        id: "terminoVigencia",
        header: "Término vigência",
        type: "date",
        accessor: (c) => c.terminoVigencia,
        width: 130,
      },
      {
        id: "dataAssinatura",
        header: "Assinatura",
        type: "date",
        accessor: (c) => c.dataAssinatura,
        width: 110,
      },
      {
        id: "moeda",
        header: "Moeda",
        type: "enum",
        accessor: (c) => moedaById.get(c.moedaId)?.codigo ?? "",
        enumOptions: moedas.map((m) => m.codigo),
        width: 80,
      },
      {
        id: "paisOrigem",
        header: "País",
        type: "enum",
        accessor: (c) => paisById.get(c.paisOrigemId ?? "")?.nome ?? "",
        enumOptions: paises.map((p) => p.nome),
        width: 120,
      },
      {
        id: "status",
        header: "Status",
        type: "enum",
        accessor: (c) => c.status,
        enumOptions: ["ATIVO", "INATIVO"],
        width: 90,
        render: (c) => <RecordStatus status={c.status} />,
      },
      {
        id: "_actions",
        header: "",
        type: "text",
        accessor: () => "",
        width: 44,
        render: (c) => (
          <div onClick={(e) => e.stopPropagation()}>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="icon" variant="ghost" className="h-6 w-6" aria-label="Ações">
                  <MoreHorizontal className="h-3.5 w-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  onClick={() => navigate({ to: "/contratos/$id", params: { id: c.id } })}
                >
                  <Eye /> Visualizar
                </DropdownMenuItem>
                {canAlterar && (
                  <DropdownMenuItem
                    onClick={() => navigate({ to: "/contratos/$id/editar", params: { id: c.id } })}
                  >
                    <Pencil /> Editar
                  </DropdownMenuItem>
                )}
                {canAlterar && (
                  <DropdownMenuItem
                    onClick={() => {
                      toggleStatusContrato(c.id);
                      toast.success(
                        c.status === "ATIVO" ? "Contrato inativado." : "Contrato ativado.",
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
                )}
                {canExcluir && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className="text-destructive focus:text-destructive"
                      onClick={() => setConfirmDelete(c.id)}
                    >
                      <Trash2 /> Excluir
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ),
      },
    ],
    // `canAlterar`/`canExcluir` entram nas dependências: as ações da linha são
    // desenhadas conforme a permissão, e sem elas a coluna não recalcularia se a
    // permissão mudasse dentro da sessão — o que passou a ser possível, já que
    // as permissões agora são relidas do banco a cada requisição.
    [pessoaById, moedaById, paisById, moedas, paises, navigate, canAlterar, canExcluir, irmaos],
  );

  const { orderedColumns, handleColumnReorder } = useColumnOrder("contratos:col-order:v1", columns);

  if (!has("contratos.visualizar"))
    return <PermissionGuard permission="contratos.visualizar">{null}</PermissionGuard>;

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div>
          <h1 className="text-lg font-semibold tracking-tight title-gradient">Contratos</h1>
          <p className="text-xs text-muted-foreground">
            Gestão de contratos de venda e de serviços artísticos.
          </p>
        </div>
        <TableSkeleton columns={10} rows={6} />
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight title-gradient">Contratos</h1>
          <p className="text-xs text-muted-foreground">
            Gestão de contratos de venda e de serviços artísticos.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Busca global..."
            className="h-8 w-48 text-sm"
          />
          <Select
            value={pageSize === PAGE_SIZE_ALL ? "all" : String(pageSize)}
            onValueChange={(v) => setPageSize(v === "all" ? PAGE_SIZE_ALL : Number(v))}
          >
            <SelectTrigger className="h-8 text-sm w-28">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PAGE_SIZES.map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n} / página
                </SelectItem>
              ))}
              <SelectItem value="all">Todos</SelectItem>
            </SelectContent>
          </Select>
          <ViewsButton
            views={views}
            currentFilters={filters}
            onApply={setFilters}
            onSave={saveView}
            onDelete={deleteView}
          />
          {canIncluir && (
            <Button size="sm" onClick={() => navigate({ to: "/contratos/novo" })}>
              <Plus /> Novo
            </Button>
          )}
        </div>
      </div>

      <DataTable<Contrato>
        gridId="contratos"
        rows={contratos}
        columns={orderedColumns}
        search={busca}
        pageSize={pageSize}
        getRowId={(c) => c.id}
        onRowClick={(c) => navigate({ to: "/contratos/$id", params: { id: c.id } })}
        filters={filters}
        onFiltersChange={setFilters}
        onColumnReorder={handleColumnReorder}
        fill
      />

      <AlertDialog open={!!confirmDelete} onOpenChange={(open) => !open && setConfirmDelete(null)}>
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
