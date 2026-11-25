import { useEffect, useState } from "react";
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
import { PessoaSelect } from "@/components/ui/entity-select";
import { toast } from "@/lib/toast";
import { criarPessoaConfirmada } from "@/lib/pessoas/store";
import { pessoaCardsByIds } from "@/lib/pessoas/actions";
import { TIPO_CADASTRO_BADGE, type TipoCadastro, type Pessoa } from "@/lib/pessoas/types";
import { type ParteContrato, type ParteContratoPapel, PAPEL_LABEL } from "@/lib/contratos/types";

type PessoaCard = { nome: string; tipoCadastro: Pessoa["tipoCadastro"]; codigoSap: string };

interface Props {
  value: ParteContrato[];
  onChange: (v: ParteContrato[]) => void;
  /** Quando "SERVICOS_ARTISTICOS", interveniente é obrigatório (UI sinaliza) */
  papeisDisponiveis: ParteContratoPapel[];
  error?: string;
}

export function PartesContratoField({ value, onChange, papeisDisponiveis, error }: Props) {
  // Exibição das partes já adicionadas: resolve nome/tipo/SAP por id no servidor
  // (não carrega a base inteira de pessoas).
  const [cards, setCards] = useState<Map<string, PessoaCard>>(new Map());
  const seedCard = (pessoa: Pessoa) =>
    setCards((prev) =>
      new Map(prev).set(pessoa.id, {
        nome: pessoa.nome,
        tipoCadastro: pessoa.tipoCadastro,
        codigoSap: pessoa.codigoSap,
      }),
    );

  useEffect(() => {
    const faltando = value.map((parte) => parte.pessoaId).filter((id) => id && !cards.has(id));
    if (faltando.length === 0) return;
    let cancelled = false;
    pessoaCardsByIds({ data: { ids: [...new Set(faltando)] } }).then((rows) => {
      if (cancelled) return;
      setCards((prev) => {
        const next = new Map(prev);
        for (const linha of rows)
          next.set(linha.id, {
            nome: linha.nome,
            tipoCadastro: linha.tipoCadastro,
            codigoSap: linha.codigoSap,
          });
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [value, cards]);

  const [novoPapel, setNovoPapel] = useState<ParteContratoPapel>(
    papeisDisponiveis[0] ?? "CONTRATADA",
  );
  const [createOpen, setCreateOpen] = useState(false);

  function add(pessoaId: string) {
    if (value.some((parte) => parte.pessoaId === pessoaId && parte.papel === novoPapel)) {
      toast.error("Esta pessoa já está incluída com este papel.");
      return;
    }
    onChange([...value, { pessoaId, papel: novoPapel }]);
  }

  function remove(idx: number) {
    onChange(value.filter((_, i) => i !== idx));
  }

  function updatePapel(idx: number, papel: ParteContratoPapel) {
    onChange(value.map((parte, i) => (i === idx ? { ...parte, papel } : parte)));
  }

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-end gap-2">
        <div className="grid gap-1.5">
          <Label className="text-xs">Papel</Label>
          <Select
            value={novoPapel}
            onValueChange={(valor) => setNovoPapel(valor as ParteContratoPapel)}
          >
            <SelectTrigger className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {papeisDisponiveis.map((papel) => (
                <SelectItem key={papel} value={papel}>
                  {PAPEL_LABEL[papel]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="grid gap-1.5">
          <Label className="text-xs">Pessoa</Label>
          <PessoaSelect
            value=""
            onChange={(id) => add(id)}
            placeholder="Adicionar pessoa"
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
          {value.map((parte, idx) => {
            const pessoa = cards.get(parte.pessoaId);
            return (
              <div
                key={`${parte.pessoaId}-${idx}`}
                className="flex items-center gap-3 rounded-md border bg-background p-3"
              >
                <div className="flex-1 min-w-0">
                  <p className="truncate font-medium text-sm">{pessoa?.nome ?? "…"}</p>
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
                  value={parte.papel}
                  onValueChange={(valor) => updatePapel(idx, valor as ParteContratoPapel)}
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
        onCreated={(pessoa) => {
          seedCard(pessoa);
          add(pessoa.id);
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
  onCreated: (pessoa: Pessoa) => void;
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

  async function handle(evento: React.FormEvent) {
    evento.preventDefault();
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
    // Espera o servidor (1.4.13): a recusa de Código SAP repetido precisa chegar
    // antes de a pessoa entrar nas partes do contrato.
    try {
      const created = await criarPessoaConfirmada({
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
      onCreated(created);
      reset();
    } catch (err) {
      const mensagem = (err as Error).message;
      if (mensagem.includes("Código SAP")) setErrs({ codigoSap: mensagem });
      toast.error(`Não foi possível criar a pessoa: ${mensagem}`);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(aberto) => {
        onOpenChange(aberto);
        if (!aberto) reset();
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
            <Select value={tipo} onValueChange={(valor) => setTipo(valor as TipoCadastro)}>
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
            <Input
              value={nome}
              maxLength={100}
              onChange={(evento) => setNome(evento.target.value)}
            />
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
            <Input value={doc} onChange={(evento) => setDoc(evento.target.value)} maxLength={20} />
            {errs.doc && <p className="text-xs text-destructive">{errs.doc}</p>}
          </div>
          <div className="grid gap-1.5">
            <Label>Código SAP *</Label>
            <Input
              value={codigoSap}
              maxLength={10}
              onChange={(evento) => setCodigoSap(evento.target.value.replace(/\D/g, ""))}
            />
            {errs.codigoSap && <p className="text-xs text-destructive">{errs.codigoSap}</p>}
          </div>
          <div className="grid gap-1.5">
            <Label>E-mail *</Label>
            <Input value={email} onChange={(evento) => setEmail(evento.target.value)} />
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
