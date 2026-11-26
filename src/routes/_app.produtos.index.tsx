import { useCallback, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Plus, Eye, Pencil, Trash2, Power, PowerOff, MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BarraAcoes } from "@/components/ui/barra-acoes";
import { BotaoExportar } from "@/components/ui/botao-exportar";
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
import { useVersaoListaProdutos, deleteProduto, toggleStatusProduto } from "@/lib/produtos/store";
import { listProdutosPagina } from "@/lib/produtos/actions";
import { fmtCapitulos, type ProdutoLinha } from "@/lib/produtos/types";
import type { ConsultaPagina } from "@/lib/cadastros/pagina";
import { usePaginaServidor } from "@/hooks/use-pagina-servidor";
import { tiposObraStore } from "@/lib/lookups/stores";
import { usePermissions } from "@/lib/auth/permissions";
import { PermissionGuard } from "@/components/ui/permission-guard";
import { IrmaosBadge } from "@/components/ui/irmaos-badge";

const fmtData = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

const PAGE_SIZE_ALL = Number.MAX_SAFE_INTEGER;
const PAGE_SIZES = [25, 50, 100, 250];

export const Route = createFileRoute("/_app/produtos/")({
  head: () => ({ meta: [{ title: "Produtos — Gestão de Conexos" }] }),
  component: ProdutosListPage,
});

function ProdutosListPage() {
  const { has } = usePermissions();
  const canIncluir = has("produtos.incluir");
  const canAlterar = has("produtos.alterar");
  const canExcluir = has("produtos.excluir");
  // (1.1.13) A lista é paginada no servidor e não traz mais os filhos (elenco,
  // licenciamentos, reexibições) de todas as obras — eram 46 MB com 200 mil
  // conexos importados.
  const versaoLista = useVersaoListaProdutos();
  const buscarPagina = useCallback(
    (consulta: ConsultaPagina) => listProdutosPagina({ data: consulta }),
    [],
  );
  const pagina = usePaginaServidor(buscarPagina, versaoLista);
  const tiposObra = tiposObraStore.use();
  const navigate = useNavigate();
  const [busca, setBusca] = useState("");
  const [pageSize, setPageSize] = useState(50);
  const [filters, setFilters] = useState<Record<string, FilterValue | undefined>>({});
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const { views, saveView, deleteView } = useTableViews("produtos:views:v1");

  // Obras com o mesmo título — a importação separa quando os valores diferem.
  // O servidor manda os irmãos de cada obra da página (antes saíam de agrupar a
  // tabela inteira aqui).
  const irmaos = pagina.resultado?.irmaos;

  const columns = useMemo<ColumnDef<ProdutoLinha>[]>(
    () => [
      {
        id: "titulo",
        header: "Título",
        type: "text",
        accessor: (produto) => produto.titulo,
        width: 280,
        sticky: true,
        grow: true,
        render: (produto) => (
          <span className="inline-flex items-center">
            <Link
              to="/produtos/$id"
              params={{ id: produto.id }}
              className="hover:underline font-medium"
            >
              {produto.titulo}
            </Link>
            <IrmaosBadge
              atual={produto}
              irmaos={irmaos?.[produto.id]}
              rota="/produtos/$id"
              singular="obra"
              descrever={(irmao) =>
                [
                  `${fmtCapitulos(irmao.numeroCapitulos)} capítulos`,
                  tiposObra.find((tipo) => tipo.id === irmao.tipoObraId)?.nome,
                  irmao.dataInicioGravacao && `gravação ${fmtData(irmao.dataInicioGravacao)}`,
                ]
                  .filter(Boolean)
                  .join(" · ")
              }
            />
          </span>
        ),
      },
      {
        id: "tipoObra",
        header: "Tipo de obra",
        type: "enum",
        accessor: (produto) => produto.tipoObraNome,
        enumOptions: tiposObra.map((tipo) => tipo.nome),
        width: 160,
      },
      {
        id: "numeroCapitulos",
        header: "Capítulos",
        type: "number",
        accessor: (produto) => produto.numeroCapitulos ?? 0,
        width: 90,
      },
      {
        id: "dataInicioGravacao",
        header: "Início gravação",
        type: "date",
        accessor: (produto) => produto.dataInicioGravacao ?? "",
        width: 130,
      },
      {
        id: "dataFimGravacao",
        header: "Fim gravação",
        type: "date",
        accessor: (produto) => produto.dataFimGravacao ?? "",
        width: 130,
      },
      {
        id: "dataInicioExibicao",
        header: "Início exibição",
        type: "date",
        accessor: (produto) => produto.dataInicioExibicao ?? "",
        width: 130,
      },
      {
        id: "dataFimExibicao",
        header: "Fim exibição",
        type: "date",
        accessor: (produto) => produto.dataFimExibicao ?? "",
        width: 130,
      },
      {
        id: "status",
        header: "Status",
        type: "enum",
        accessor: (produto) => produto.status,
        enumOptions: ["RASCUNHO", "ATIVO", "INATIVO"],
        width: 100,
        render: (produto) => <RecordStatus status={produto.status} />,
      },
      {
        id: "_actions",
        header: "",
        type: "text",
        accessor: () => "",
        width: 44,
        render: (produto) => (
          <div onClick={(evento) => evento.stopPropagation()}>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="icon" variant="ghost" className="h-6 w-6" aria-label="Ações">
                  <MoreHorizontal className="h-3.5 w-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  onClick={() => navigate({ to: "/produtos/$id", params: { id: produto.id } })}
                >
                  <Eye /> Visualizar
                </DropdownMenuItem>
                {canAlterar && (
                  <DropdownMenuItem
                    onClick={() =>
                      navigate({ to: "/produtos/$id/editar", params: { id: produto.id } })
                    }
                  >
                    <Pencil /> Editar
                  </DropdownMenuItem>
                )}
                {canAlterar && produto.status !== "RASCUNHO" && (
                  <DropdownMenuItem
                    onClick={() => {
                      toggleStatusProduto(produto.id, produto.status);
                      toast.success(
                        produto.status === "ATIVO" ? "Produto inativado." : "Produto ativado.",
                      );
                    }}
                  >
                    {produto.status === "ATIVO" ? (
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
                      onClick={() => setConfirmDelete(produto.id)}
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
    // Ver a nota em `_app.contratos.index.tsx`: as ações dependem da permissão,
    // então a permissão precisa estar nas dependências.
    [tiposObra, navigate, canAlterar, canExcluir, irmaos],
  );

  const { orderedColumns, handleColumnReorder } = useColumnOrder("produtos:col-order:v1", columns);

  if (!has("produtos.visualizar"))
    return <PermissionGuard permission="produtos.visualizar">{null}</PermissionGuard>;

  return (
    <div className="flex h-full flex-col gap-1.5">
      {/* Sem título de página (1.2.1): o caminho no cabeçalho já diz onde se
          está, como na Consulta de Conexos. A descrição virou a dica da busca. */}
      <BarraAcoes>
        <BarraAcoes.Busca
          value={busca}
          onChange={(evento) => setBusca(evento.target.value)}
          placeholder="Buscar obras: título, tipo…"
          title="Obras controladas pelo sistema: elenco, licenciamento e reexibições."
          largura="w-64"
        />
        <Select
          value={pageSize === PAGE_SIZE_ALL ? "all" : String(pageSize)}
          onValueChange={(valor) => setPageSize(valor === "all" ? PAGE_SIZE_ALL : Number(valor))}
        >
          <SelectTrigger className="w-[108px] rounded-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PAGE_SIZES.map((tamanho) => (
              <SelectItem key={tamanho} value={String(tamanho)}>
                {tamanho} / página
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
          titulo="Produtos"
          colunas={orderedColumns}
          obterLinhas={pagina.buscarTodas}
        />
        {canIncluir && (
          <Button size="sm" onClick={() => navigate({ to: "/produtos/novo" })}>
            <Plus /> Novo produto
          </Button>
        )}
      </BarraAcoes>

      <DataTable<ProdutoLinha>
        gridId="produtos"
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
        getRowId={(produto) => produto.id}
        onRowClick={(produto) => navigate({ to: "/produtos/$id", params: { id: produto.id } })}
        filters={filters}
        onFiltersChange={setFilters}
        onColumnReorder={handleColumnReorder}
        fill
      />

      <AlertDialog open={!!confirmDelete} onOpenChange={(open) => !open && setConfirmDelete(null)}>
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
