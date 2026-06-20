import { useMemo, useState } from "react";
import { Trash2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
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
import { SearchableSelect } from "@/components/ui/searchable-select";
import { toast } from "sonner";
import { usePessoas, createPessoa } from "@/lib/pessoas/store";
import { TIPO_CADASTRO_BADGE, type TipoCadastro } from "@/lib/pessoas/types";
import { type ParteContrato, type ParteContratoPapel, PAPEL_LABEL } from "@/lib/contratos/types";

interface Props {
  value: ParteContrato[];
  onChange: (v: ParteContrato[]) => void;
  /** Quando "SERVICOS_ARTISTICOS", interveniente é obrigatório (UI sinaliza) */
  papeisDisponiveis: ParteContratoPapel[];
  error?: string;
}

export function PartesContratoField({ value, onChange, papeisDisponiveis, error }: Props) {
  const pessoas = usePessoas();
  const ativas = useMemo(() => pessoas.filter((p) => p.status === "ATIVO"), [pessoas]);
  const pessoaById = useMemo(() => new Map(pessoas.map((p) => [p.id, p])), [pessoas]);
  const pessoaOptions = useMemo(
    () =>
      ativas.map((p) => ({
        value: p.id,
        label: `${p.nome} — ${TIPO_CADASTRO_BADGE[p.tipoCadastro]} · SAP ${p.codigoSap}`,
      })),
    [ativas],
  );
  const [novoPapel, setNovoPapel] = useState<ParteContratoPapel>(
    papeisDisponiveis[0] ?? "CONTRATADA",
  );
  const [createOpen, setCreateOpen] = useState(false);

  function add(pessoaId: string) {
    if (value.some((v) => v.pessoaId === pessoaId && v.papel === novoPapel)) {
      toast.error("Esta pessoa já está incluída com este papel.");
      return;
    }
    onChange([...value, { pessoaId, papel: novoPapel }]);
  }

  function remove(idx: number) {
    onChange(value.filter((_, i) => i !== idx));
  }

  function updatePapel(idx: number, papel: ParteContratoPapel) {
    onChange(value.map((p, i) => (i === idx ? { ...p, papel } : p)));
  }

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-end gap-2">
        <div className="grid gap-1.5">
          <Label className="text-xs">Papel</Label>
          <Select value={novoPapel} onValueChange={(v) => setNovoPapel(v as ParteContratoPapel)}>
            <SelectTrigger className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {papeisDisponiveis.map((p) => (
                <SelectItem key={p} value={p}>
                  {PAPEL_LABEL[p]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="grid gap-1.5">
          <Label className="text-xs">Pessoa</Label>
          <SearchableSelect
            value=""
            onChange={(id) => add(id)}
            options={pessoaOptions}
            placeholder="Adicionar pessoa"
            emptyText="Nenhuma pessoa ativa encontrada."
            className="w-72"
          />
        </div>

        <Button type="button" variant="ghost" onClick={() => setCreateOpen(true)}>
          <UserPlus /> Cadastrar nova
        </Button>
      </div>

      {value.length === 0 ? (
        <div className="rounded-md border border-dashed bg-muted/30 px-4 py-8 text-center text-sm text-muted-foreground">
          Nenhum envolvido adicionado ainda.
        </div>
      ) : (
        <div className="space-y-2">
          {value.map((p, idx) => {
            const pessoa = pessoaById.get(p.pessoaId);
            return (
              <div
                key={`${p.pessoaId}-${idx}`}
                className="flex items-center gap-3 rounded-md border bg-background p-3"
              >
                <div className="flex-1 min-w-0">
                  <p className="truncate font-medium text-sm">
                    {pessoa?.nome ?? "(pessoa removida)"}
                  </p>
                  {pessoa && (
                    <p className="text-xs text-muted-foreground">
                      <Badge variant="outline" className="mr-2">
                        {TIPO_CADASTRO_BADGE[pessoa.tipoCadastro]}
                      </Badge>
                      SAP {pessoa.codigoSap}
                    </p>
                  )}
                </div>
                <Select
                  value={p.papel}
                  onValueChange={(v) => updatePapel(idx, v as ParteContratoPapel)}
                >
                  <SelectTrigger className="w-44">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {papeisDisponiveis.map((pp) => (
                      <SelectItem key={pp} value={pp}>
                        {PAPEL_LABEL[pp]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  onClick={() => remove(idx)}
                  aria-label="Remover"
                >
                  <Trash2 />
                </Button>
              </div>
            );
          })}
        </div>
      )}

      {error && <p className="mt-2 text-xs font-medium text-destructive">{error}</p>}

      <PessoaQuickCreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={(id) => {
          add(id);
          setCreateOpen(false);
        }}
      />
    </div>
  );
}

function PessoaQuickCreateDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onCreated: (id: string) => void;
}) {
  const [tipo, setTipo] = useState<TipoCadastro>("PJ_BRASILEIRA");
  const [nome, setNome] = useState("");
  const [codigoSap, setCodigoSap] = useState("");
  const [email, setEmail] = useState("");
  const [doc, setDoc] = useState("");
  const [errs, setErrs] = useState<Record<string, string>>({});

  function reset() {
    setTipo("PJ_BRASILEIRA");
    setNome("");
    setCodigoSap("");
    setEmail("");
    setDoc("");
    setErrs({});
  }

  function handle(e: React.FormEvent) {
    e.preventDefault();
    const e2: Record<string, string> = {};
    if (!nome.trim()) e2.nome = "Obrigatório";
    if (!codigoSap.trim()) e2.codigoSap = "Obrigatório";
    if (!email.trim() || !email.includes("@")) e2.email = "E-mail inválido";
    if (!doc.trim()) e2.doc = "Obrigatório";
    if (Object.keys(e2).length) {
      setErrs(e2);
      return;
    }
    const isPF_BR = tipo === "PF_BRASILEIRA";
    const isPJ_BR = tipo === "PJ_BRASILEIRA";
    const isExt = tipo === "PF_ESTRANGEIRA" || tipo === "PJ_ESTRANGEIRA";
    const created = createPessoa({
      tipoCadastro: tipo,
      nome: nome.trim(),
      codigoSap: codigoSap.trim(),
      email: email.trim(),
      telefonesCelular: [],
      telefonesFixo: [],
      status: "ATIVO",
      ...(isPF_BR ? { cpf: doc } : {}),
      ...(isPJ_BR ? { cnpj: doc } : {}),
      ...(isExt ? { numeroIdentificacao: doc } : {}),
    });
    toast.success("Pessoa criada.");
    onCreated(created.id);
    reset();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) reset();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Cadastrar nova pessoa</DialogTitle>
          <DialogDescription>
            Cadastro rápido. Você poderá completar os demais dados na tela de Pessoas.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handle} className="space-y-3">
          <div className="grid gap-1.5">
            <Label>Tipo</Label>
            <Select value={tipo} onValueChange={(v) => setTipo(v as TipoCadastro)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="PJ_BRASILEIRA">PJ Brasileira</SelectItem>
                <SelectItem value="PF_BRASILEIRA">PF Brasileira</SelectItem>
                <SelectItem value="PJ_ESTRANGEIRA">PJ Estrangeira</SelectItem>
                <SelectItem value="PF_ESTRANGEIRA">PF Estrangeira</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label>Nome / Razão Social *</Label>
            <Input value={nome} maxLength={100} onChange={(e) => setNome(e.target.value)} />
            {errs.nome && <p className="text-xs text-destructive">{errs.nome}</p>}
          </div>
          <div className="grid gap-1.5">
            <Label>
              {tipo === "PF_BRASILEIRA"
                ? "CPF"
                : tipo === "PJ_BRASILEIRA"
                  ? "CNPJ"
                  : "Número de identificação"}{" "}
              *
            </Label>
            <Input value={doc} onChange={(e) => setDoc(e.target.value)} maxLength={20} />
            {errs.doc && <p className="text-xs text-destructive">{errs.doc}</p>}
          </div>
          <div className="grid gap-1.5">
            <Label>Código SAP *</Label>
            <Input
              value={codigoSap}
              maxLength={10}
              onChange={(e) => setCodigoSap(e.target.value.replace(/\D/g, ""))}
            />
            {errs.codigoSap && <p className="text-xs text-destructive">{errs.codigoSap}</p>}
          </div>
          <div className="grid gap-1.5">
            <Label>E-mail *</Label>
            <Input value={email} onChange={(e) => setEmail(e.target.value)} />
            {errs.email && <p className="text-xs text-destructive">{errs.email}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit">Cadastrar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
