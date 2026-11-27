import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "@/lib/toast";
import { mensagemDaRecusa, type LookupStore } from "@/lib/lookups/store";
import { validarLookup } from "@/lib/lookups/regras";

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
  const [salvando, setSalvando] = useState(false);

  const ativos = useMemo(() => items.filter((i) => i.status === "ATIVO"), [items]);
  const lookupOptions = useMemo(
    () => ativos.map((i) => ({ value: i.id, label: `${i.codigo} — ${i.nome}` })),
    [ativos],
  );
  const isManual = store.codeMode === "manual";

  function handleOpen(aberto: boolean) {
    setOpen(aberto);
    if (aberto) {
      setNome("");
      setCodigo(isManual ? "" : store.nextCodigo());
      setErrors({});
    }
  }

  async function handleCreate(evento: React.FormEvent) {
    evento.preventDefault();
    if (salvando) return;
    // As mesmas regras que o servidor cobra para esta tabela (`regras.ts`,
    // 1.4.31) — o tamanho do nome e do código varia (moeda: 30 caracteres).
    const { falhas } = validarLookup(store.tabela, null, {
      codigo: isManual ? codigo.trim() : "",
      nome: nome.trim(),
      status: "ATIVO",
      extra: null,
    });
    const errs: { nome?: string; codigo?: string } = {};
    for (const falha of falhas) {
      if ((falha.campo === "nome" || falha.campo === "codigo") && !errs[falha.campo])
        errs[falha.campo] = falha.mensagem;
    }
    if (!nome.trim()) errs.nome = "Obrigatório";
    if (isManual) {
      if (!codigo.trim()) errs.codigo = "Obrigatório";
      else if (store.isCodigoTaken(codigo)) errs.codigo = "Já existe";
    }
    if (Object.keys(errs).length) {
      setErrors(errs);
      return;
    }
    // Espera o servidor (1.4.31): antes o item era escolhido e o aviso
    // "Registro criado." aparecia na hora; se o servidor recusasse, o item
    // sumia do select sem explicação e o contrato depois não salvava.
    setSalvando(true);
    try {
      const criado = await store.criarConfirmado({
        nome: nome.trim(),
        codigo: isManual ? codigo.trim() : undefined,
      });
      onChange(criado.id);
      toast.success("Registro criado.");
      setOpen(false);
    } catch (erro) {
      toast.error(mensagemDaRecusa(erro, "Não foi possível criar o registro."));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div>
      <Label className="mb-1.5 block">
        {label}
        {required && <span className="ml-0.5 text-destructive">*</span>}
      </Label>
      <div className="flex gap-2">
        <SearchableSelect
          value={value ?? ""}
          onChange={onChange}
          options={lookupOptions}
          placeholder={placeholder}
          emptyText="Nenhum registro ativo."
          className="flex-1"
        />
        <Button type="button" variant="outline" size="icon" onClick={() => handleOpen(true)}>
          <Plus />
        </Button>
      </div>
      {error && <p className="mt-1 text-xs font-medium text-destructive">{error}</p>}

      <Dialog open={open} onOpenChange={handleOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{novoLabel}</DialogTitle>
            <DialogDescription>Crie um novo registro sem sair do contrato.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="grid gap-2">
              <Label>Código {isManual && <span className="text-destructive">*</span>}</Label>
              <Input
                value={codigo}
                onChange={(evento) =>
                  setCodigo(evento.target.value.toUpperCase().slice(0, store.codeLength))
                }
                disabled={!isManual}
                readOnly={!isManual}
                maxLength={store.codeLength}
                className="font-mono w-32"
              />
              {errors.codigo && <p className="text-xs text-destructive">{errors.codigo}</p>}
            </div>
            <div className="grid gap-2">
              <Label>
                Descrição <span className="text-destructive">*</span>
              </Label>
              <Input
                value={nome}
                onChange={(evento) => setNome(evento.target.value)}
                maxLength={store.nameMaxLength}
                autoFocus
              />
              {errors.nome && <p className="text-xs text-destructive">{errors.nome}</p>}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={salvando}>
                {salvando ? "Salvando..." : "Salvar"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
