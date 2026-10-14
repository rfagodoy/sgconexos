import { useCallback, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Plus, Pencil, Trash2, Power, PowerOff, MoreHorizontal } from "lucide-react";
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
import { DataTable, type ColumnDef, type FilterValue } from "@/components/conexos/data-table";
import { ViewsButton, useTableViews } from "@/components/ui/table-views";
import { useColumnOrder } from "@/hooks/use-column-order";
import { usePermissions } from "@/lib/auth/permissions";
import { PermissionGuard } from "@/components/ui/permission-guard";
import { toast } from "@/lib/toast";
import { useVersaoListaPessoas, deletePessoa, toggleStatus } from "@/lib/pessoas/store";
import { listPessoasPagina } from "@/lib/pessoas/actions";
import { usePaginaServidor } from "@/hooks/use-pagina-servidor";
import type { Pessoa } from "@/lib/pessoas/types";
import { TIPO_CADASTRO_BADGE, getDocumento } from "@/lib/pessoas/types";
import type { ConsultaPagina } from "@/lib/cadastros/pagina";

const PAGE_SIZE_ALL = Number.MAX_SAFE_INTEGER;
const PAGE_SIZES = [25, 50, 100, 250];

export const Route = createFileRoute("/_app/cadastros/pessoas/")({
  head: () => ({ meta: [{ title: "Pessoas — Gestão de Conexos" }] }),
  component: PessoasListPage,
});

function PessoasListPage() {
  const { has } = usePermissions();
  const canIncluir = has("cadastros.pessoas.incluir");
  const canAlterar = has("cadastros.pessoas.alterar");
  const canExcluir = has("cadastros.pessoas.excluir");
  // (1.1.13) A lista é paginada no servidor: a tabela manda página, busca,
  // ordenação e filtros, e recebe só a página. Antes vinha a tabela inteira.
  const versaoLista = useVersaoListaPessoas();
  const buscarPagina = useCallback((q: ConsultaPagina) => listPessoasPagina({ data: q }), []);
  const pagina = usePaginaServidor(buscarPagina, versaoLista);
  const navigate = useNavigate();
  const [busca, setBusca] = useState("");
  const [pageSize, setPageSize] = useState(50);
  const [filters, setFilters] = useState<Record<string, FilterValue | undefined>>({});
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const { views, saveView, deleteView } = useTableViews("pessoas:views:v1");

  const columns = useMemo<ColumnDef<Pessoa>[]>(
    () => [
      {
        id: "nome",
        header: "Nome / Razão social",
        type: "text",
        accessor: (p) => p.nome,
        width: 260,
        sticky: true,
        grow: true,
        render: (p) => (
          <Link
            to="/cadastros/pessoas/$id"
            params={{ id: p.id }}
            className="hover:underline font-medium"
          >
            {p.nome}
          </Link>
        ),
      },
      {
        id: "tipoCadastro",
        header: "Tipo",
        type: "enum",
        accessor: (p) => TIPO_CADASTRO_BADGE[p.tipoCadastro],
        enumOptions: Object.values(TIPO_CADASTRO_BADGE),
        width: 130,
        render: (p) => <Badge variant="outline">{TIPO_CADASTRO_BADGE[p.tipoCadastro]}</Badge>,
      },
      {
        id: "documento",
        header: "Documento",
        type: "text",
        accessor: (p) => getDocumento(p),
        width: 160,
      },
      {
        id: "codigoSap",
        header: "Cód. SAP",
        type: "text",
        accessor: (p) => p.codigoSap,
        width: 100,
      },
      {
        id: "email",
        header: "E-mail",
        type: "text",
        accessor: (p) => p.email,
        width: 200,
      },
      {
        id: "dataNascimento",
        header: "Nascimento",
        type: "date",
        accessor: (p) => p.dataNascimento ?? "",
        width: 110,
      },
      {
        id: "status",
        header: "Status",
        type: "enum",
        accessor: (p) => p.status,
        enumOptions: ["ATIVO", "INATIVO"],
        width: 90,
        render: (p) => <RecordStatus status={p.status} />,
      },
      {
        id: "_actions",
        header: "",
        type: "text",
        accessor: () => "",
        width: 44,
        // Sem "Visualizar", um perfil que só enxerga não tem ação nenhuma aqui —
        // e um menu que abre vazio é pior do que menu nenhum. O detalhe continua
        // a um clique de distância: pelo nome da linha e pela própria linha.
        render: (p) =>
          canAlterar || canExcluir ? (
            <div onClick={(e) => e.stopPropagation()}>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="icon" variant="ghost" className="h-6 w-6" aria-label="Ações">
                    <MoreHorizontal className="h-3.5 w-3.5" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {canAlterar && (
                    <DropdownMenuItem
                      onClick={() =>
                        navigate({ to: "/cadastros/pessoas/$id/editar", params: { id: p.id } })
                      }
                    >
                      <Pencil /> Editar
                    </DropdownMenuItem>
                  )}
                  {canAlterar && (
                    <DropdownMenuItem
                      onClick={() => {
                        toggleStatus(p.id, p.status);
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
                  )}
                  {canExcluir && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="text-destructive focus:text-destructive"
                        onClick={() => setConfirmDelete(p.id)}
                      >
                        <Trash2 /> Excluir
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          ) : null,
      },
    ],
    // Mesma nota de `_app.produtos.index.tsx`: as ações da linha dependem da
    // permissão, então a permissão precisa estar nas dependências.
    [navigate, canAlterar, canExcluir],
  );

  const { orderedColumns, handleColumnReorder } = useColumnOrder("pessoas:col-order:v1", columns);

  if (!has("cadastros.pessoas.visualizar"))
    return <PermissionGuard permission="cadastros.pessoas.visualizar">{null}</PermissionGuard>;

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight title-gradient">
            Pessoas / Clientes / Fornecedores
          </h1>
          <p className="text-xs text-muted-foreground">
            Cadastro unificado de pessoas físicas e jurídicas envolvidas em conexos.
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
            <Button size="sm" onClick={() => navigate({ to: "/cadastros/pessoas/novo" })}>
              <Plus /> Novo
            </Button>
          )}
        </div>
      </div>

      <DataTable<Pessoa>
        gridId="pessoas"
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
        getRowId={(p) => p.id}
        onRowClick={(p) => navigate({ to: "/cadastros/pessoas/$id", params: { id: p.id } })}
        filters={filters}
        onFiltersChange={setFilters}
        onColumnReorder={handleColumnReorder}
        fill
      />

      <AlertDialog open={!!confirmDelete} onOpenChange={(open) => !open && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir cadastro?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta ação é permanente e não poderá ser desfeita. Para preservar histórico, considere
              inativar o cadastro.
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
