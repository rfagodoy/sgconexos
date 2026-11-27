import { useCallback, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Plus, Pencil, Trash2, Power, PowerOff, MoreHorizontal } from "lucide-react";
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
  const buscarPagina = useCallback(
    (consulta: ConsultaPagina) => listPessoasPagina({ data: consulta }),
    [],
  );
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
        accessor: (pessoa) => pessoa.nome,
        width: 260,
        sticky: true,
        grow: true,
        render: (pessoa) => (
          <Link
            to="/cadastros/pessoas/$id"
            params={{ id: pessoa.id }}
            className="hover:underline font-medium"
          >
            {pessoa.nome}
          </Link>
        ),
      },
      {
        id: "tipoCadastro",
        header: "Tipo",
        type: "enum",
        accessor: (pessoa) => TIPO_CADASTRO_BADGE[pessoa.tipoCadastro],
        enumOptions: Object.values(TIPO_CADASTRO_BADGE),
        width: 130,
        render: (pessoa) => (
          <Badge variant="outline">{TIPO_CADASTRO_BADGE[pessoa.tipoCadastro]}</Badge>
        ),
      },
      {
        id: "documento",
        header: "Documento",
        type: "text",
        accessor: (pessoa) => getDocumento(pessoa),
        width: 160,
      },
      {
        id: "codigoSap",
        header: "Cód. SAP",
        type: "text",
        accessor: (pessoa) => pessoa.codigoSap,
        width: 100,
      },
      {
        id: "email",
        header: "E-mail",
        type: "text",
        accessor: (pessoa) => pessoa.email,
        width: 200,
      },
      {
        id: "dataNascimento",
        header: "Nascimento",
        type: "date",
        accessor: (pessoa) => pessoa.dataNascimento ?? "",
        width: 110,
      },
      {
        id: "status",
        header: "Status",
        type: "enum",
        accessor: (pessoa) => pessoa.status,
        enumOptions: ["ATIVO", "INATIVO"],
        width: 90,
        render: (pessoa) => <RecordStatus status={pessoa.status} />,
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
        render: (pessoa) =>
          canAlterar || canExcluir ? (
            <div onClick={(evento) => evento.stopPropagation()}>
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
                        navigate({ to: "/cadastros/pessoas/$id/editar", params: { id: pessoa.id } })
                      }
                    >
                      <Pencil /> Editar
                    </DropdownMenuItem>
                  )}
                  {canAlterar && (
                    <DropdownMenuItem
                      onClick={() => {
                        toggleStatus(pessoa.id, pessoa.status);
                        toast.success(
                          pessoa.status === "ATIVO" ? "Pessoa inativada." : "Pessoa ativada.",
                        );
                      }}
                    >
                      {pessoa.status === "ATIVO" ? (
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
                        onClick={() => setConfirmDelete(pessoa.id)}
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
    <div className="flex h-full flex-col gap-1.5">
      {/* Sem título de página (1.2.1): o caminho no cabeçalho já diz onde se
          está, como na Consulta de Conexos. A descrição virou a dica da busca. */}
      <BarraAcoes>
        <BarraAcoes.Busca
          value={busca}
          onChange={(evento) => setBusca(evento.target.value)}
          placeholder="Buscar pessoas: nome, CPF, CNPJ…"
          title="Cadastro unificado de pessoas físicas e jurídicas envolvidas em conexos."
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
        <BotaoExportar titulo="Pessoas" colunas={orderedColumns} obterLinhas={pagina.buscarTodas} />
        {canIncluir && (
          <Button size="sm" onClick={() => navigate({ to: "/cadastros/pessoas/novo" })}>
            <Plus /> Nova pessoa
          </Button>
        )}
      </BarraAcoes>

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
        getRowId={(pessoa) => pessoa.id}
        onRowClick={(pessoa) =>
          navigate({ to: "/cadastros/pessoas/$id", params: { id: pessoa.id } })
        }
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
                // O aviso (de sucesso ou da recusa) vem do store, depois da
                // resposta do servidor (1.4.31).
                if (confirmDelete) void deletePessoa(confirmDelete);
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
