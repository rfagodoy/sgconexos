import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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

interface Props {
  label: string;
  value?: string;
  onChange: (id: string) => void;
  store: LookupStore;
  required?: boolean;
  placeholder?: string;
  error?: string;
  /** Texto do botão "criar novo" */
  novoLabel?: string;
}

/**
 * Select integrado a um LookupStore, com botão "+ Novo" que abre modal de criação.
 * Após criar, seleciona automaticamente o item recém-criado.
 */
export function LookupSelect({
  label,
  value,
  onChange,
  store,
  required,
  placeholder = "Selecione...",
  error,
  novoLabel = "Novo",
}: Props) {
  const items = store.use();
  const [open, setOpen] = useState(false);
  const [nome, setNome] = useState("");
  const [codigo, setCodigo] = useState("");
  const [errors, setErrors] = useState<{ nome?: string; codigo?: string }>({});

  const ativos = useMemo(() => items.filter((i) => i.status === "ATIVO"), [items]);
  const isManual = store.codeMode === "manual";

  function handleOpen(o: boolean) {
    setOpen(o);
    if (o) {
      setNome("");
      setCodigo(isManual ? "" : store.nextCodigo());
      setErrors({});
    }
  }

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const errs: { nome?: string; codigo?: string } = {};
    if (!nome.trim()) errs.nome = "Obrigatório";
    if (isManual) {
      if (!codigo.trim()) errs.codigo = "Obrigatório";
      else if (store.isCodigoTaken(codigo)) errs.codigo = "Já existe";
    }
    if (Object.keys(errs).length) {
      setErrors(errs);
      return;
    }
    const created = store.create({
      nome: nome.trim(),
      codigo: isManual ? codigo.trim() : undefined,
    });
    onChange(created.id);
    toast.success("Registro criado.");
    setOpen(false);
  }

  return (
    <div>
      <Label className="mb-1.5 block">
        {label}
        {required && <span className="ml-0.5 text-destructive">*</span>}
      </Label>
      <div className="flex gap-2">
        <Select value={value || undefined} onValueChange={onChange}>
          <SelectTrigger className="flex-1">
            <SelectValue placeholder={placeholder} />
          </SelectTrigger>
          <SelectContent>
            {ativos.length === 0 && (
              <div className="px-2 py-1.5 text-xs text-muted-foreground">
                Nenhum registro ativo.
              </div>
            )}
            {ativos.map((i) => (
              <SelectItem key={i.id} value={i.id}>
                <span className="font-mono text-xs text-muted-foreground mr-2">
                  {i.codigo}
                </span>
                {i.nome}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button type="button" variant="outline" size="icon" onClick={() => handleOpen(true)}>
          <Plus />
        </Button>
      </div>
      {error && <p className="mt-1 text-xs font-medium text-destructive">{error}</p>}

      <Dialog open={open} onOpenChange={handleOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{novoLabel}</DialogTitle>
            <DialogDescription>
              Crie um novo registro sem sair do contrato.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="grid gap-2">
              <Label>
                Código {isManual && <span className="text-destructive">*</span>}
              </Label>
              <Input
                value={codigo}
                onChange={(e) =>
                  setCodigo(e.target.value.toUpperCase().slice(0, store.codeLength))
                }
                disabled={!isManual}
                readOnly={!isManual}
                maxLength={store.codeLength}
                className="font-mono w-32"
              />
              {errors.codigo && (
                <p className="text-xs text-destructive">{errors.codigo}</p>
              )}
            </div>
            <div className="grid gap-2">
              <Label>
                Descrição <span className="text-destructive">*</span>
              </Label>
              <Input
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                maxLength={50}
                autoFocus
              />
              {errors.nome && <p className="text-xs text-destructive">{errors.nome}</p>}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit">Salvar</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
