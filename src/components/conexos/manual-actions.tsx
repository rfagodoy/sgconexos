import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ProdutoSelect, PessoaSelect } from "@/components/ui/entity-select";
import { createConexoManual, gerarRateioHerdeiros } from "@/lib/conexos/store";
import type { Conexo, OrigemConexo } from "@/lib/conexos/types";

/** Diálogo de criação manual de conexo (inclusive participante não cadastrado). */
export function NovoConexoDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated?: (c: Conexo) => void;
}) {
  const [produtoId, setProdutoId] = useState<string>("");
  const [pessoaId, setPessoaId] = useState<string>("");
  const [nomeAvulso, setNomeAvulso] = useState<string>("");
  const [papel, setPapel] = useState<string>("");
  // Sem valor pré-selecionado: a origem decide de qual lado do produto o conexo
  // lê (licenciamento ou reexibição) e entra no cálculo de venda. Com apenas
  // duas opções, um padrão silencioso viraria conexo criado no lado errado por
  // desatenção — então o formulário exige a escolha.
  const [origem, setOrigem] = useState<OrigemConexo | "">("");

  const reset = () => {
    setProdutoId("");
    setPessoaId("");
    setNomeAvulso("");
    setPapel("");
    setOrigem("");
  };

  const submit = async () => {
    if (!produtoId) {
      window.alert("Selecione um produto.");
      return;
    }
    if (!origem) {
      window.alert("Selecione a origem do conexo: Venda ou Reexibição.");
      return;
    }
    const c = await createConexoManual({
      produtoId,
      pessoaId: pessoaId || "",
      papel: papel || (pessoaId ? "" : nomeAvulso || "Participante não cadastrado"),
      origem,
    });
    reset();
    onClose();
    onCreated?.(c);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Novo conexo (manual)</DialogTitle>
          <DialogDescription>
            O ID será gerado automaticamente e é somente leitura. Participantes não cadastrados
            podem ser informados pelo nome avulso.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">
            <Label className="text-xs">Produto</Label>
            <ProdutoSelect value={produtoId} onChange={setProdutoId} placeholder="Selecione…" />
          </div>
          <div>
            <Label className="text-xs">Origem</Label>
            <Select value={origem} onValueChange={(v) => setOrigem(v as OrigemConexo)}>
              <SelectTrigger>
                <SelectValue placeholder="Selecione…" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="VENDA">Venda</SelectItem>
                <SelectItem value="REEXIBICAO">Reexibição</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">Participante (cadastrado)</Label>
            <PessoaSelect value={pessoaId} onChange={setPessoaId} placeholder="—" />
          </div>
          {!pessoaId && (
            <div className="col-span-2">
              <Label className="text-xs">Nome do participante não cadastrado</Label>
              <Input
                value={nomeAvulso}
                onChange={(e) => setNomeAvulso(e.target.value)}
                placeholder="Ex.: João da Silva"
              />
            </div>
          )}
          <div className="col-span-2">
            <Label className="text-xs">Papel</Label>
            <Input value={papel} onChange={(e) => setPapel(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => {
              reset();
              onClose();
            }}
          >
            Cancelar
          </Button>
          <Button onClick={submit}>Criar conexo</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface HerdeiroDraft {
  nome: string;
  pessoaId?: string;
  percentual: number;
}

/** Diálogo para rateio entre herdeiros a partir de um conexo existente. */
export function RateioHerdeirosDialog({
  conexo,
  onClose,
}: {
  conexo: Conexo | null;
  onClose: () => void;
}) {
  const [linhas, setLinhas] = useState<HerdeiroDraft[]>([
    { nome: "", percentual: 50 },
    { nome: "", percentual: 50 },
  ]);

  const total = linhas.reduce((acc, l) => acc + (Number(l.percentual) || 0), 0);

  const submit = async () => {
    if (!conexo) return;
    if (Math.abs(total - 100) > 0.01) {
      if (!window.confirm(`A soma dos percentuais é ${total}%. Deseja continuar mesmo assim?`))
        return;
    }
    const novos = await gerarRateioHerdeiros(
      conexo,
      linhas.filter((l) => l.percentual > 0),
    );
    window.alert(`${novos.length} linha(s) criada(s) para rateio.`);
    onClose();
    setLinhas([
      { nome: "", percentual: 50 },
      { nome: "", percentual: 50 },
    ]);
  };

  return (
    <Dialog open={!!conexo} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Rateio para herdeiros</DialogTitle>
          <DialogDescription>
            Cada linha gera um novo conexo (novo ID sequencial), com os valores monetários rateados
            conforme o percentual. Campos calculados continuam somente leitura.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          {linhas.map((l, i) => (
            <div key={i} className="grid grid-cols-12 items-end gap-2">
              <div className="col-span-5">
                <Label className="text-xs">Nome do herdeiro</Label>
                <Input
                  value={l.nome}
                  onChange={(e) => {
                    const next = [...linhas];
                    next[i] = { ...next[i], nome: e.target.value };
                    setLinhas(next);
                  }}
                />
              </div>
              <div className="col-span-4">
                <Label className="text-xs">Pessoa cadastrada (opcional)</Label>
                <PessoaSelect
                  value={l.pessoaId ?? ""}
                  onChange={(v) => {
                    const next = [...linhas];
                    next[i] = { ...next[i], pessoaId: v === "" ? undefined : v };
                    setLinhas(next);
                  }}
                  placeholder="—"
                />
              </div>
              <div className="col-span-2">
                <Label className="text-xs">%</Label>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  value={l.percentual}
                  onChange={(e) => {
                    const next = [...linhas];
                    next[i] = { ...next[i], percentual: Number(e.target.value) || 0 };
                    setLinhas(next);
                  }}
                />
              </div>
              <div className="col-span-1">
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setLinhas(linhas.filter((_, j) => j !== i))}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ))}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setLinhas([...linhas, { nome: "", percentual: 0 }])}
          >
            <Plus className="mr-1 h-4 w-4" /> Adicionar herdeiro
          </Button>
          <div className="text-right text-xs text-muted-foreground">Soma: {total}%</div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={submit}>Gerar rateio</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
