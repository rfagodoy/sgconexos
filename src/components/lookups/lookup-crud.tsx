import { useEffect, useMemo, useState } from "react";
import {
  Plus,
  Search,
  MoreHorizontal,
  Pencil,
  Trash2,
  Power,
  PowerOff,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import type { LookupStore } from "@/lib/lookups/store";
import type { ExtraField, LookupItem } from "@/lib/lookups/types";

type Props = {
  title: string;
  description: string;
  /** Label do campo principal (ex.: "Tipo de solicitação") */
  nomeLabel: string;
  store: LookupStore;
  extraFields?: ExtraField[];
  /** Tamanho máximo do nome (default 50). */
  nameMaxLength?: number;
  /** Label customizado da coluna/input de código (default "Código"). */
  codeLabel?: string;
};

export function LookupCrud({
  title,
  description,
  nomeLabel,
  store,
  extraFields = [],
  nameMaxLength = 50,
  codeLabel = "Código",
}: Props) {
  const items = store.use();
  const [busca, setBusca] = useState("");
  const [statusFiltro, setStatusFiltro] = useState<"TODOS" | "ATIVO" | "INATIVO">("TODOS");
  const [editing, setEditing] = useState<LookupItem | null>(null);
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<LookupItem | null>(null);

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return [...items]
      .sort((a, b) => a.codigo.localeCompare(b.codigo))
      .filter((i) => {
        if (statusFiltro !== "TODOS" && i.status !== statusFiltro) return false;
        if (!q) return true;
        if (i.nome.toLowerCase().includes(q)) return true;
        if (i.codigo.toLowerCase().includes(q)) return true;
        return false;
      });
  }, [items, busca, statusFiltro]);

  const extraLabel = (field: ExtraField, value?: string) => {
    if (!value) return "—";
    if (field.type === "select") {
      return field.options?.find((o) => o.value === value)?.label ?? value;
    }
    return value;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
        <Button onClick={() => setCreating(true)}>
          <Plus /> Novo registro
        </Button>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Busca e filtros</CardTitle>
          <CardDescription>Pesquise por código ou descrição.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-[1fr_180px]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar..."
              className="pl-9"
            />
          </div>
          <Select
            value={statusFiltro}
            onValueChange={(v) => setStatusFiltro(v as typeof statusFiltro)}
          >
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
                <TableHead className="w-24">{codeLabel}</TableHead>
                <TableHead>{nomeLabel}</TableHead>
                {extraFields.map((f) => (
                  <TableHead key={f.key}>{f.label}</TableHead>
                ))}
                <TableHead className="w-28">Status</TableHead>
                <TableHead className="w-12 text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtrados.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={4 + extraFields.length}
                    className="h-24 text-center text-sm text-muted-foreground"
                  >
                    Nenhum registro encontrado.
                  </TableCell>
                </TableRow>
              )}
              {filtrados.map((i) => (
                <TableRow key={i.id}>
                  <TableCell className="font-mono tabular-nums">{i.codigo}</TableCell>
                  <TableCell className="font-medium">{i.nome}</TableCell>
                  {extraFields.map((f) => (
                    <TableCell key={f.key} className="text-sm">
                      {extraLabel(f, i.extra?.[f.key])}
                    </TableCell>
                  ))}
                  <TableCell>
                    {i.status === "ATIVO" ? (
                      <Badge className="bg-emerald-100 text-emerald-700 hover:bg-emerald-100">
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
                        <DropdownMenuItem onClick={() => setEditing(i)}>
                          <Pencil /> Editar
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => {
                            store.toggleStatus(i.id);
                            toast.success(
                              i.status === "ATIVO"
                                ? "Registro inativado."
                                : "Registro ativado.",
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
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onClick={() => setConfirmDelete(i)}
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
        {filtrados.length} de {items.length} registro(s)
      </p>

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
        onOpenChange={(o) => !o && setEditing(null)}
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

      <AlertDialog
        open={!!confirmDelete}
        onOpenChange={(open) => !open && setConfirmDelete(null)}
      >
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
  }) => boolean;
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

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const trimmedNome = nome.trim();
    const trimmedCodigo = codigo.trim();
    if (!trimmedNome) errs.nome = "Campo obrigatório.";
    else if (trimmedNome.length > nameMaxLength)
      errs.nome = `Máximo ${nameMaxLength} caracteres.`;
    if (store.codeMode === "manual") {
      if (!trimmedCodigo) errs.codigo = "Campo obrigatório.";
      else if (trimmedCodigo.length > store.codeLength)
        errs.codigo = `Máximo ${store.codeLength} caracteres.`;
    }
    for (const f of extraFields) {
      if (f.required && !extra[f.key]) errs[f.key] = "Campo obrigatório.";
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
              onChange={(e) =>
                setCodigo(e.target.value.toUpperCase().slice(0, store.codeLength))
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
              onChange={(e) => setNome(e.target.value)}
              maxLength={nameMaxLength}
              autoFocus={codeReadOnly}
            />
            {errors.nome && <p className="text-xs text-destructive">{errors.nome}</p>}
          </div>

          {extraFields.map((f) => (
            <div key={f.key} className="grid gap-2">
              <Label htmlFor={f.key}>
                {f.label} {f.required && <span className="text-destructive">*</span>}
              </Label>
              {f.type === "select" ? (
                <Select
                  value={extra[f.key] ?? ""}
                  onValueChange={(v) => setExtra((s) => ({ ...s, [f.key]: v }))}
                >
                  <SelectTrigger id={f.key}>
                    <SelectValue placeholder="Selecione..." />
                  </SelectTrigger>
                  <SelectContent>
                    {f.options?.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  id={f.key}
                  value={extra[f.key] ?? ""}
                  onChange={(e) =>
                    setExtra((s) => ({ ...s, [f.key]: e.target.value }))
                  }
                  maxLength={50}
                />
              )}
              {errors[f.key] && (
                <p className="text-xs text-destructive">{errors[f.key]}</p>
              )}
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
