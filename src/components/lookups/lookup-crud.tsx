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
import { mensagemDaRecusa, type LookupStore } from "@/lib/lookups/store";
import { EXTRA_TEXTO_MAX, validarLookup } from "@/lib/lookups/regras";
import type { ExtraField, LookupItem } from "@/lib/lookups/types";

const PAGE_SIZE_ALL = Number.MAX_SAFE_INTEGER;
const PAGE_SIZES = [25, 50, 100, 250];

type Props = {
  title: string;
  description: string;
  nomeLabel: string;
  store: LookupStore;
  /** Padrão: os da tabela (`regras.ts`, 1.4.31). */
  extraFields?: ExtraField[];
  /** Padrão: o da tabela (`regras.ts`, 1.4.31) — o mesmo que o servidor cobra. */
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
  extraFields = store.extraFields,
  nameMaxLength = store.nameMaxLength,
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
                        store.toggleStatus(i.id).then(
                          () =>
                            toast.success(
                              i.status === "ATIVO" ? "Registro inativado." : "Registro ativado.",
                            ),
                          (erro) =>
                            toast.error(
                              mensagemDaRecusa(erro, "Não foi possível alterar o status."),
                            ),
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
        onSubmit={async (data) => {
          if (store.codeMode === "manual" && data.codigo && store.isCodigoTaken(data.codigo)) {
            toast.error("Já existe um registro com este código.");
            return;
          }
          // Espera o servidor (1.4.31): ele confere as mesmas regras e pode recusar.
          try {
            await store.criarConfirmado(data);
            toast.success("Registro criado.");
            setCreating(false);
          } catch (erro) {
            toast.error(mensagemDaRecusa(erro, "Não foi possível criar o registro."));
          }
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
        onSubmit={async (data) => {
          if (!editing) return;
          if (
            store.codeMode === "manual" &&
            data.codigo &&
            store.isCodigoTaken(data.codigo, editing.id)
          ) {
            toast.error("Já existe um registro com este código.");
            return;
          }
          try {
            await store.atualizarConfirmado(editing.id, data);
            toast.success("Registro atualizado.");
            setEditing(null);
          } catch (erro) {
            toast.error(mensagemDaRecusa(erro, "Não foi possível salvar o registro."));
          }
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
                // O aviso de sucesso só depois que o servidor aceitou (1.4.31). A
                // recusa por uso diz quem usa o registro ("em uso por 12 conexos").
                if (confirmDelete) {
                  store.remove(confirmDelete.id).then(
                    () => toast.success("Registro excluído."),
                    (erro) =>
                      toast.error(mensagemDaRecusa(erro, "Não foi possível excluir o registro.")),
                  );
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

// ── FORM DIALOG ───────────────────────────────────────────────────────────────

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
  onSubmit: (data: {
    nome: string;
    codigo?: string;
    extra?: Record<string, string>;
  }) => Promise<void>;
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
  const [salvando, setSalvando] = useState(false);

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
    // As mesmas regras que o servidor cobra (`regras.ts`, 1.4.31): na edição,
    // só o que mudou — um país da carga com código vazio continua editável.
    const extraEnviado = extraFields.length ? extra : undefined;
    const { falhas } = validarLookup(
      store.tabela,
      initial
        ? {
            codigo: initial.codigo,
            nome: initial.nome,
            status: initial.status,
            extra: initial.extra ?? null,
          }
        : null,
      { codigo, nome, status: initial?.status ?? "ATIVO", extra: extraEnviado ?? null },
    );
    const errs: Record<string, string> = {};
    for (const falha of falhas) {
      if (falha.campo !== "extra" && !errs[falha.campo]) errs[falha.campo] = falha.mensagem;
    }
    // O `extra` é conferido por campo aqui, para o aviso aparecer embaixo dele.
    for (const campo of extraFields) {
      const valor = (extra[campo.key] ?? "").trim();
      if (campo.required && !valor) errs[campo.key] = "Campo obrigatório.";
      else if (campo.type === "text" && valor.length > EXTRA_TEXTO_MAX)
        errs[campo.key] = `Máximo ${EXTRA_TEXTO_MAX} caracteres.`;
    }
    const falhaExtra = falhas.find((falha) => falha.campo === "extra");
    if (falhaExtra && !extraFields.some((campo) => errs[campo.key]))
      errs._extra = falhaExtra.mensagem;
    if (Object.keys(errs).length) {
      setErrors(errs);
      return;
    }
    setSalvando(true);
    onSubmit({
      nome: nome.trim(),
      codigo: store.codeMode === "manual" ? codigo.trim().toUpperCase() : undefined,
      extra: extraEnviado,
    }).finally(() => setSalvando(false));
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
                  maxLength={EXTRA_TEXTO_MAX}
                />
              )}
              {errors[campo.key] && <p className="text-xs text-destructive">{errors[campo.key]}</p>}
            </div>
          ))}

          {errors._extra && <p className="text-xs text-destructive">{errors._extra}</p>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={salvando}>
              Salvar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
