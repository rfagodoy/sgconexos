import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Pencil, Trash2, Power, PowerOff, MoreHorizontal } from "lucide-react";
import { usePermissions } from "@/lib/auth/permissions";
import { PermissionGuard } from "@/components/ui/permission-guard";
import type { Permissao } from "@/lib/auth/permission-types";
import { Button } from "@/components/ui/button";
import { BarraAcoes } from "@/components/ui/barra-acoes";
import { BotaoExportar } from "@/components/ui/botao-exportar";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RecordStatus } from "@/components/ui/status-badge";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DataTable, type ColumnDef, type FilterValue } from "@/components/conexos/data-table";
import { ViewsButton, useTableViews } from "@/components/ui/table-views";
import { useColumnOrder } from "@/hooks/use-column-order";
import { toast } from "@/lib/toast";
import type { LookupStore } from "@/lib/lookups/store";
import type { ExtraField, LookupItem } from "@/lib/lookups/types";

const PAGE_SIZE_ALL = Number.MAX_SAFE_INTEGER;
const PAGE_SIZES = [25, 50, 100, 250];

type Props = {
  title: string;
  description: string;
  nomeLabel: string;
  store: LookupStore;
  extraFields?: ExtraField[];
  nameMaxLength?: number;
  codeLabel?: string;
  permissionPrefix?: string;
  /** Ordenação inicial da tabela (ex.: { id: "nome", dir: "asc" }). */
  defaultSort?: { id: string; dir: "asc" | "desc" };
};

export function LookupCrud({
  title,
  description,
  nomeLabel,
  store,
  extraFields = [],
  nameMaxLength = 50,
  codeLabel = "Código",
  permissionPrefix,
  defaultSort,
}: Props) {
  const items = store.use();
  const { has } = usePermissions();
  const perm = (action: "visualizar" | "incluir" | "alterar" | "excluir") =>
    permissionPrefix ? has(`${permissionPrefix}.${action}` as Permissao) : true;
  const canIncluir = perm("incluir");
  const canAlterar = perm("alterar");
  const canExcluir = perm("excluir");
  const [busca, setBusca] = useState("");
  const [pageSize, setPageSize] = useState(PAGE_SIZE_ALL);
  const [filters, setFilters] = useState<Record<string, FilterValue | undefined>>({});
  const [editing, setEditing] = useState<LookupItem | null>(null);
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<LookupItem | null>(null);
  const { views, saveView, deleteView } = useTableViews(`lookup:${title}:views:v1`);
  // O que a tabela está mostrando (busca, filtros, ordem): é o que se exporta.
  const linhasDaTela = useRef<LookupItem[]>([]);

  const columns = useMemo<ColumnDef<LookupItem>[]>(
    () => [
      {
        id: "codigo",
        header: codeLabel,
        type: "text",
        accessor: (i) => i.codigo,
        width: 100,
      },
      {
        id: "nome",
        header: nomeLabel,
        type: "text",
        accessor: (i) => i.nome,
        width: 320,
        grow: true,
      },
      ...extraFields.map(
        (campo): ColumnDef<LookupItem> => ({
          id: campo.key,
          header: campo.label,
          type: campo.type === "select" ? "enum" : "text",
          accessor: (i) => {
            const valor = i.extra?.[campo.key];
            if (!valor) return "";
            if (campo.type === "select")
              return campo.options?.find((opcao) => opcao.value === valor)?.label ?? valor;
            return valor;
          },
          enumOptions:
            campo.type === "select" ? campo.options?.map((opcao) => opcao.label) : undefined,
          width: 160,
        }),
      ),
      {
        id: "status",
        header: "Status",
        type: "enum",
        accessor: (i) => i.status,
        enumOptions: ["ATIVO", "INATIVO"],
        width: 90,
        render: (i) => <RecordStatus status={i.status} />,
      },
      {
        id: "_actions",
        header: "",
        type: "text",
        accessor: () => "",
        width: 44,
        // Idem `_app.cadastros.pessoas.index.tsx`: menu que abre vazio é pior
        // do que menu nenhum.
        render: (i) =>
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
                    <DropdownMenuItem onClick={() => setEditing(i)}>
                      <Pencil /> Editar
                    </DropdownMenuItem>
                  )}
                  {canAlterar && (
                    <DropdownMenuItem
                      onClick={() => {
                        store.toggleStatus(i.id);
                        toast.success(
                          i.status === "ATIVO" ? "Registro inativado." : "Registro ativado.",
                        );
                      }}
                    >
                      {i.status === "ATIVO" ? (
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
                        onClick={() => setConfirmDelete(i)}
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
    // As permissões entram nas dependências: as ações da linha dependem delas, e
    // desde que a alteração de perfil passou a valer ao vivo, elas mudam sem
    // recarregar a página.
    [codeLabel, nomeLabel, extraFields, store, canAlterar, canExcluir],
  );

  const { orderedColumns, handleColumnReorder } = useColumnOrder(
    `lookup:${title}:col-order:v1`,
    columns,
  );

  if (permissionPrefix && !perm("visualizar")) {
    return (
      <PermissionGuard permission={`${permissionPrefix}.visualizar` as Permissao}>
        {null}
      </PermissionGuard>
    );
  }

  return (
    <div className="flex h-full flex-col gap-1.5">
      {/* Sem título de página (1.2.1): o caminho no cabeçalho já diz onde se
          está, como na Consulta de Conexos. A descrição virou a dica da busca. */}
      <BarraAcoes>
        <BarraAcoes.Busca
          value={busca}
          onChange={(evento) => setBusca(evento.target.value)}
          placeholder="Busca global..."
          title={description}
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
          titulo={title}
          colunas={orderedColumns}
          obterLinhas={() => linhasDaTela.current}
        />
        {canIncluir && (
          <Button size="sm" onClick={() => setCreating(true)}>
            <Plus /> Novo
          </Button>
        )}
      </BarraAcoes>

      <DataTable<LookupItem>
        // Mesma convenção de `useTableViews` acima: a chave da preferência sai
        // do título do cadastro, que é o que distingue um lookup do outro.
        gridId={`lookup:${title}`}
        rows={items}
        columns={orderedColumns}
        search={busca}
        pageSize={pageSize}
        getRowId={(i) => i.id}
        filters={filters}
        onFiltersChange={setFilters}
        onColumnReorder={handleColumnReorder}
        onFilteredRowsChange={(linhas) => {
          linhasDaTela.current = linhas;
        }}
        defaultSort={defaultSort}
        fill
      />

      <LookupFormDialog
        open={creating}
        onOpenChange={setCreating}
        title={`Novo registro — ${title}`}
        nomeLabel={nomeLabel}
        codeLabel={codeLabel}
        nameMaxLength={nameMaxLength}
        extraFields={extraFields}
        store={store}
        onSubmit={(data) => {
          if (store.codeMode === "manual" && data.codigo && store.isCodigoTaken(data.codigo)) {
            toast.error("Já existe um registro com este código.");
            return false;
          }
          store.create(data);
          toast.success("Registro criado.");
          setCreating(false);
          return true;
        }}
      />

      <LookupFormDialog
        open={!!editing}
        onOpenChange={(aberto) => !aberto && setEditing(null)}
        title={`Editar registro — ${title}`}
        nomeLabel={nomeLabel}
        codeLabel={codeLabel}
        nameMaxLength={nameMaxLength}
        extraFields={extraFields}
        store={store}
        initial={editing ?? undefined}
        onSubmit={(data) => {
          if (!editing) return false;
          if (
            store.codeMode === "manual" &&
            data.codigo &&
            store.isCodigoTaken(data.codigo, editing.id)
          ) {
            toast.error("Já existe um registro com este código.");
            return false;
          }
          store.update(editing.id, data);
          toast.success("Registro atualizado.");
          setEditing(null);
          return true;
        }}
      />

      <AlertDialog open={!!confirmDelete} onOpenChange={(open) => !open && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir registro?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta ação é permanente. Para preservar histórico, considere inativar.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirmDelete) {
                  store.remove(confirmDelete.id);
                  toast.success("Registro excluído.");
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

// ── FORM DIALOG (unchanged) ───────────────────────────────────────────────────

type FormDialogProps = {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  nomeLabel: string;
  codeLabel: string;
  nameMaxLength: number;
  extraFields: ExtraField[];
  store: LookupStore;
  initial?: LookupItem;
  onSubmit: (data: { nome: string; codigo?: string; extra?: Record<string, string> }) => boolean;
};

function LookupFormDialog({
  open,
  onOpenChange,
  title,
  nomeLabel,
  codeLabel,
  nameMaxLength,
  extraFields,
  store,
  initial,
  onSubmit,
}: FormDialogProps) {
  const [nome, setNome] = useState("");
  const [codigo, setCodigo] = useState("");
  const [extra, setExtra] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (open) {
      setNome(initial?.nome ?? "");
      setCodigo(initial?.codigo ?? (store.codeMode === "auto" ? store.nextCodigo() : ""));
      setExtra(initial?.extra ?? {});
      setErrors({});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initial?.id]);

  function handleSubmit(evento: React.FormEvent) {
    evento.preventDefault();
    const errs: Record<string, string> = {};
    const trimmedNome = nome.trim();
    const trimmedCodigo = codigo.trim();
    if (!trimmedNome) errs.nome = "Campo obrigatório.";
    else if (trimmedNome.length > nameMaxLength) errs.nome = `Máximo ${nameMaxLength} caracteres.`;
    if (store.codeMode === "manual") {
      if (!trimmedCodigo) errs.codigo = "Campo obrigatório.";
      else if (trimmedCodigo.length > store.codeLength)
        errs.codigo = `Máximo ${store.codeLength} caracteres.`;
    }
    for (const campo of extraFields) {
      if (campo.required && !extra[campo.key]) errs[campo.key] = "Campo obrigatório.";
    }
    if (Object.keys(errs).length) {
      setErrors(errs);
      return;
    }
    onSubmit({
      nome: trimmedNome,
      codigo: store.codeMode === "manual" ? trimmedCodigo : undefined,
      extra: extraFields.length ? extra : undefined,
    });
  }

  const codeReadOnly = store.codeMode === "auto";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {codeReadOnly
              ? "O código é gerado automaticamente e não pode ser editado."
              : `Informe um código único de até ${store.codeLength} caracteres.`}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-2">
            <Label htmlFor="codigo">
              {codeLabel} {!codeReadOnly && <span className="text-destructive">*</span>}
            </Label>
            <Input
              id="codigo"
              value={codigo}
              onChange={(evento) =>
                setCodigo(evento.target.value.toUpperCase().slice(0, store.codeLength))
              }
              readOnly={codeReadOnly}
              disabled={codeReadOnly}
              maxLength={store.codeLength}
              className="font-mono w-28"
              autoFocus={!codeReadOnly}
            />
            {errors.codigo && <p className="text-xs text-destructive">{errors.codigo}</p>}
          </div>

          <div className="grid gap-2">
            <Label htmlFor="nome">
              {nomeLabel} <span className="text-destructive">*</span>
            </Label>
            <Input
              id="nome"
              value={nome}
              onChange={(evento) => setNome(evento.target.value)}
              maxLength={nameMaxLength}
              autoFocus={codeReadOnly}
            />
            {errors.nome && <p className="text-xs text-destructive">{errors.nome}</p>}
          </div>

          {extraFields.map((campo) => (
            <div key={campo.key} className="grid gap-2">
              <Label htmlFor={campo.key}>
                {campo.label} {campo.required && <span className="text-destructive">*</span>}
              </Label>
              {campo.type === "select" ? (
                <Select
                  value={extra[campo.key] ?? ""}
                  onValueChange={(valor) =>
                    setExtra((anterior) => ({ ...anterior, [campo.key]: valor }))
                  }
                >
                  <SelectTrigger id={campo.key}>
                    <SelectValue placeholder="Selecione..." />
                  </SelectTrigger>
                  <SelectContent>
                    {campo.options?.map((opcao) => (
                      <SelectItem key={opcao.value} value={opcao.value}>
                        {opcao.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  id={campo.key}
                  value={extra[campo.key] ?? ""}
                  onChange={(evento) =>
                    setExtra((anterior) => ({ ...anterior, [campo.key]: evento.target.value }))
                  }
                  maxLength={50}
                />
              )}
              {errors[campo.key] && <p className="text-xs text-destructive">{errors[campo.key]}</p>}
            </div>
          ))}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit">Salvar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
