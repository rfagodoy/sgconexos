import { useCallback, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Plus, Eye, Pencil, Trash2, Power, PowerOff, MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BarraAcoes } from "@/components/ui/barra-acoes";
import { BotaoExportar } from "@/components/ui/botao-exportar";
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
import { DataTable, type ColumnDef, type FilterValue } from "@/components/conexos/data-table";
import { ViewsButton, useTableViews } from "@/components/ui/table-views";
import { useColumnOrder } from "@/hooks/use-column-order";
import { toast } from "@/lib/toast";
import {
  useVersaoListaContratos,
  deleteContrato,
  toggleStatusContrato,
} from "@/lib/contratos/store";
import { listContratosPagina } from "@/lib/contratos/actions";
import type { ContratoLinha } from "@/lib/contratos/types";
import { TIPO_CONTRATO_LABEL } from "@/lib/contratos/types";
import type { ConsultaPagina } from "@/lib/cadastros/pagina";
import { usePaginaServidor } from "@/hooks/use-pagina-servidor";
import { moedasStore, paisesStore } from "@/lib/lookups/stores";
import { cn } from "@/lib/utils";
import { usePermissions } from "@/lib/auth/permissions";
import { PermissionGuard } from "@/components/ui/permission-guard";
import { IrmaosBadge } from "@/components/ui/irmaos-badge";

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
  // (1.1.13) A lista é paginada no servidor, e os nomes dos envolvidos, a
  // moeda e o país chegam resolvidos — antes esta tela baixava TODAS as
  // pessoas só para escrever a coluna "Envolvidos".
  const versaoLista = useVersaoListaContratos();
  const buscarPagina = useCallback((q: ConsultaPagina) => listContratosPagina({ data: q }), []);
  const pagina = usePaginaServidor(buscarPagina, versaoLista);
  // As opções dos filtros de Moeda e País continuam vindo dos cadastros
  // auxiliares (listas pequenas).
  const moedas = moedasStore.use();
  const paises = paisesStore.use();
  const navigate = useNavigate();
  const [busca, setBusca] = useState("");
  const [pageSize, setPageSize] = useState(50);
  const [filters, setFilters] = useState<Record<string, FilterValue | undefined>>({});
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const { views, saveView, deleteView } = useTableViews("contratos:views:v1");

  // Contratos com o mesmo número — e, no de serviços artísticos, a mesma
  // contratada. O servidor manda os irmãos de cada contrato da página, com a
  // mesma regra que antes rodava aqui sobre a tabela inteira.
  const irmaos = pagina.resultado?.irmaos;

  const columns = useMemo<ColumnDef<ContratoLinha>[]>(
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
              irmaos={irmaos?.[c.id]}
              rota="/contratos/$id"
              singular="contrato"
              descrever={(x) =>
                [
                  x.dataAssinatura ? `assinado em ${fmtData(x.dataAssinatura)}` : "sem data",
                  x.numeroContratoSUse || x.numeroContratoSUseLicenciamento,
                  x.contratadaNome,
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
        accessor: (c) => c.envolvidos,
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
        accessor: (c) => c.moedaCodigo,
        enumOptions: moedas.map((m) => m.codigo),
        width: 80,
      },
      {
        id: "paisOrigem",
        header: "País",
        type: "enum",
        accessor: (c) => c.paisNome,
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
                      toggleStatusContrato(c.id, c.status);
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
    [moedas, paises, navigate, canAlterar, canExcluir, irmaos],
  );

  const { orderedColumns, handleColumnReorder } = useColumnOrder("contratos:col-order:v1", columns);

  if (!has("contratos.visualizar"))
    return <PermissionGuard permission="contratos.visualizar">{null}</PermissionGuard>;

  return (
    <div className="flex h-full flex-col gap-1.5">
      {/* Sem título de página (1.2.1): o caminho no cabeçalho já diz onde se
          está, como na Consulta de Conexos. A descrição virou a dica da busca. */}
      <BarraAcoes>
        <BarraAcoes.Busca
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar contratos: número, partes…"
          title="Gestão de contratos de venda e de serviços artísticos."
          largura="w-64"
        />
        <Select
          value={pageSize === PAGE_SIZE_ALL ? "all" : String(pageSize)}
          onValueChange={(v) => setPageSize(v === "all" ? PAGE_SIZE_ALL : Number(v))}
        >
          <SelectTrigger className="w-[108px] rounded-full">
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
        <BarraAcoes.Espaco />
        <BotaoExportar
          titulo="Contratos"
          colunas={orderedColumns}
          obterLinhas={pagina.buscarTodas}
        />
        {canIncluir && (
          <Button size="sm" onClick={() => navigate({ to: "/contratos/novo" })}>
            <Plus /> Novo contrato
          </Button>
        )}
      </BarraAcoes>

      <DataTable<ContratoLinha>
        gridId="contratos"
        rows={pagina.resultado?.rows ?? []}
        serverMode
        serverTotal={pagina.resultado?.total ?? 0}
        serverTotals={pagina.resultado?.totals}
        serverLoading={pagina.carregando}
        onServerChange={pagina.onServerChange}
        onTotalizadasChange={pagina.onTotalizadasChange}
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
