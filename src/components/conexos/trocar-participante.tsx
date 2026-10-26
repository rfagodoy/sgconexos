import { useEffect, useState } from "react";
import { ArrowRight, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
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
import {
  encerrarRegraTroca,
  historicoTrocaParticipante,
  previaTrocaParticipante,
  trocarParticipanteDosConexos,
} from "@/lib/conexos/troca-participante-actions";
import {
  CANAIS_TROCA,
  MOTIVOS_DA_TELA,
  MOTIVOS_TROCA,
  type CanalTroca,
} from "@/lib/conexos/troca-participante-entradas";
import type { HistoricoTroca, LinhaPrevia } from "@/lib/conexos/troca-participante";

/**
 * Troca do participante de um ou mais conexos (1.3.0): cessão de direitos,
 * herança, correção. Muda só os conexos — o cadastro das pessoas não é
 * tocado. Ver `troca-participante.ts`.
 */

/** "2024-03-02" → "02/03/2024"; o resto, como veio. */
const dataBR = (iso: string | null) =>
  iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10).split("-").reverse().join("/") : "";

const quandoBR = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
};

const mensagemDe = (e: unknown) => (e instanceof Error ? e.message : String(e));

export interface PedidoTroca {
  conexoIds: string[];
  /** Pessoa já escolhida (pela célula); ausente no lote, que escolhe aqui. */
  pessoaId?: string;
  pessoaNome?: string;
}

export function TrocarParticipanteDialog({
  pedido,
  onClose,
  onTrocado,
  onIncluirPessoa,
}: {
  pedido: PedidoTroca | null;
  onClose: () => void;
  onTrocado: () => void;
  /**
   * "Incluir nova pessoa" (1.4.0): fecha esta janela, abre o cadastro e, ao
   * salvar, a troca volta já com a pessoa nova. Sem a permissão, não aparece.
   */
  onIncluirPessoa?: (conexoIds: string[]) => void;
}) {
  const [linhas, setLinhas] = useState<LinhaPrevia[] | null>(null);
  const [pessoaId, setPessoaId] = useState("");
  const [motivo, setMotivo] = useState<(typeof MOTIVOS_DA_TELA)[number]>("CESSAO");
  const [descricao, setDescricao] = useState("");
  const [incluirPagos, setIncluirPagos] = useState(false);
  const [conexosFuturos, setConexosFuturos] = useState(false);
  const [gravando, setGravando] = useState(false);

  useEffect(() => {
    if (!pedido) return;
    setLinhas(null);
    setPessoaId(pedido.pessoaId ?? "");
    setMotivo("CESSAO");
    setDescricao("");
    setIncluirPagos(false);
    setConexosFuturos(false);
    let vivo = true;
    previaTrocaParticipante({ data: { conexoIds: pedido.conexoIds } })
      .then((l) => vivo && setLinhas(l))
      .catch((e) => {
        toast.error(`Não foi possível ler os conexos: ${mensagemDe(e)}`);
        onClose();
      });
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedido]);

  const pagos = linhas?.filter((l) => l.pago).length ?? 0;
  const alcancados = (linhas ?? []).filter(
    (l) => (incluirPagos || !l.pago) && l.pessoaId !== pessoaId,
  ).length;
  const atuais = [...new Set((linhas ?? []).map((l) => l.participante))];
  const faltaDescricao = motivo === "OUTRO" && !descricao.trim();
  const podeGravar = !!linhas && !!pessoaId && alcancados > 0 && !faltaDescricao && !gravando;

  const gravar = async () => {
    if (!pedido || !podeGravar) return;
    setGravando(true);
    try {
      const r = await trocarParticipanteDosConexos({
        data: {
          conexoIds: pedido.conexoIds,
          pessoaId,
          motivo,
          descricao: motivo === "OUTRO" ? descricao.trim() : undefined,
          incluirPagos,
          conexosFuturos,
        },
      });
      const extras = [
        r.pagosFora ? `${r.pagosFora} pago(s) ficaram fora` : "",
        r.regras ? "vale também para conexos futuros" : "",
      ].filter(Boolean);
      toast.success(
        `Participante trocado em ${r.trocados.toLocaleString("pt-BR")} conexo(s)` +
          (extras.length ? ` — ${extras.join("; ")}.` : "."),
      );
      onTrocado();
      onClose();
    } catch (e) {
      toast.error(`A troca não foi gravada: ${mensagemDe(e)}`);
    } finally {
      setGravando(false);
    }
  };

  const n = pedido?.conexoIds.length ?? 0;
  return (
    <Dialog open={!!pedido} onOpenChange={(o) => !o && !gravando && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            Trocar participante {n === 1 ? "do conexo" : `de ${n.toLocaleString("pt-BR")} conexos`}
          </DialogTitle>
          <DialogDescription>
            A troca vale só para estes conexos. O cadastro das pessoas não é alterado, e nas outras
            obras o participante continua o mesmo.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-sm">
          <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-3">
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">De</Label>
              <div className="flex h-9 items-center rounded-md border bg-muted/40 px-3 font-medium">
                {linhas === null
                  ? "…"
                  : atuais.length === 1
                    ? atuais[0] || "—"
                    : `${atuais.length} participantes diferentes`}
              </div>
            </div>
            <ArrowRight className="mb-2 h-4 w-4 text-muted-foreground" aria-hidden />
            <div className="space-y-1">
              <Label htmlFor="troca-pessoa" className="text-xs">
                Para (Cadastro de Pessoas)
              </Label>
              <PessoaSelect
                id="troca-pessoa"
                value={pessoaId}
                initialLabel={pedido?.pessoaNome}
                onChange={setPessoaId}
                placeholder="Escolha a pessoa"
              />
              {onIncluirPessoa && pedido && (
                <button
                  type="button"
                  className="flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                  onClick={() => onIncluirPessoa(pedido.conexoIds)}
                >
                  <Plus className="h-3.5 w-3.5" /> Não está na lista? Incluir nova pessoa
                </button>
              )}
            </div>
          </div>

          {linhas && (
            <div className="max-h-48 overflow-auto rounded-md border">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-muted text-left">
                  <tr>
                    <th className="px-2 py-1.5 font-medium">Conexo</th>
                    <th className="px-2 py-1.5 font-medium">Obra · origem</th>
                    <th className="px-2 py-1.5 font-medium">Participante hoje</th>
                    <th className="px-2 py-1.5 font-medium">Será trocado?</th>
                  </tr>
                </thead>
                <tbody>
                  {linhas.map((l) => {
                    const fica = l.pago && !incluirPagos;
                    const igual = l.pessoaId === pessoaId;
                    return (
                      <tr key={l.id} className="border-t">
                        <td className="px-2 py-1.5">{l.id}</td>
                        <td className="px-2 py-1.5">
                          {l.obra} · {l.origem === "VENDA" ? "Venda" : "Reexibição"}
                          {l.dataReexibicao ? ` ${dataBR(l.dataReexibicao)}` : ""}
                        </td>
                        <td className="px-2 py-1.5">{l.participante || "—"}</td>
                        <td className={`px-2 py-1.5 ${fica ? "font-medium text-destructive" : ""}`}>
                          {fica ? "Não — já pago" : igual ? "Já é esta pessoa" : "Sim"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {pagos > 0 && (
            <label className="flex items-start gap-2">
              <Checkbox
                checked={incluirPagos}
                onCheckedChange={(v) => setIncluirPagos(v === true)}
                className="mt-0.5"
              />
              <span>
                Trocar também {pagos === 1 ? "o conexo já pago" : `os ${pagos} conexos já pagos`}{" "}
                <span className="text-muted-foreground">
                  (o pagamento feito continua registrado para quem recebeu)
                </span>
              </span>
            </label>
          )}

          <fieldset className="space-y-2">
            <legend className="mb-1 font-medium">
              Motivo da troca <span className="text-destructive">*</span>
            </legend>
            <RadioGroup
              value={motivo}
              onValueChange={(v) => setMotivo(v as (typeof MOTIVOS_DA_TELA)[number])}
              className="grid grid-cols-2 gap-2"
            >
              {MOTIVOS_DA_TELA.map((m) => (
                <label
                  key={m}
                  className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 ${
                    motivo === m ? "border-primary bg-primary/5" : ""
                  }`}
                >
                  <RadioGroupItem value={m} />
                  {MOTIVOS_TROCA[m]}
                </label>
              ))}
            </RadioGroup>
            {motivo === "OUTRO" && (
              <div className="space-y-1">
                <Label htmlFor="troca-descricao" className="text-xs">
                  Descrição do motivo <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="troca-descricao"
                  value={descricao}
                  maxLength={500}
                  onChange={(e) => setDescricao(e.target.value)}
                  placeholder="Descreva o motivo"
                />
              </div>
            )}
          </fieldset>

          <label className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 dark:border-amber-700 dark:bg-amber-950/30">
            <Checkbox
              checked={conexosFuturos}
              onCheckedChange={(v) => setConexosFuturos(v === true)}
              className="mt-0.5"
            />
            <span>
              <span className="font-medium">Vale também para os conexos futuros desta obra</span>
              <span className="block text-muted-foreground">
                Conexo novo da obra (uma reexibição nova, por exemplo) com o participante de hoje já
                nasce com a pessoa escolhida.
              </span>
            </span>
          </label>
        </div>

        <DialogFooter className="items-center sm:justify-between">
          <span className="text-xs text-muted-foreground">
            {linhas === null
              ? "Lendo os conexos…"
              : `${alcancados.toLocaleString("pt-BR")} conexo(s) serão trocados`}
          </span>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose} disabled={gravando}>
              Cancelar
            </Button>
            <Button onClick={gravar} disabled={!podeGravar}>
              {gravando ? "Trocando…" : "Trocar participante"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** O histórico das trocas de um conexo e as regras de conexos futuros da obra. */
export function HistoricoParticipanteDialog({
  conexoId,
  podeEditar,
  onClose,
}: {
  conexoId: string | null;
  podeEditar: boolean;
  onClose: () => void;
}) {
  const [h, setH] = useState<HistoricoTroca | null>(null);
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    if (!conexoId) return;
    setH(null);
    let vivo = true;
    historicoTrocaParticipante({ data: { conexoId } })
      .then((r) => vivo && setH(r))
      .catch((e) => toast.error(`Não foi possível ler o histórico: ${mensagemDe(e)}`));
    return () => {
      vivo = false;
    };
  }, [conexoId, versao]);

  const encerrar = async (regraId: string) => {
    try {
      await encerrarRegraTroca({ data: { regraId } });
      toast.success("Regra encerrada. As trocas já feitas continuam.");
      setVersao((v) => v + 1);
    } catch (e) {
      toast.error(`Não foi possível encerrar: ${mensagemDe(e)}`);
    }
  };

  return (
    <Dialog open={!!conexoId} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Histórico do participante · conexo {conexoId}</DialogTitle>
          <DialogDescription>
            {h
              ? `${h.obra} · participante hoje: ${h.participante || "—"}` +
                (h.original && h.original !== h.participante ? ` · original: ${h.original}` : "")
              : "Lendo…"}
          </DialogDescription>
        </DialogHeader>

        {h && (
          <div className="space-y-4 text-sm">
            {h.trocas.length === 0 ? (
              <p className="text-muted-foreground">
                Este conexo nunca teve o participante trocado.
              </p>
            ) : (
              <ol className="space-y-3">
                {h.trocas.map((t) => (
                  <li key={t.id} className="border-l-2 border-primary/40 pl-3">
                    <div className="text-xs text-muted-foreground">
                      {quandoBR(t.quando)} · {t.quem} · pela{" "}
                      {CANAIS_TROCA[t.canal as CanalTroca] ?? t.canal}
                    </div>
                    <div className="font-medium">
                      {t.de} → {t.para}
                    </div>
                    <div>
                      Motivo: {t.motivo}
                      {t.descricao ? ` — ${t.descricao}` : ""}
                    </div>
                  </li>
                ))}
              </ol>
            )}

            {h.regras.length > 0 && (
              <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 dark:border-amber-700 dark:bg-amber-950/30">
                <div className="font-medium">Regra da obra em vigor</div>
                {h.regras.map((r) => (
                  <div key={r.id} className="flex items-start justify-between gap-3">
                    <span>
                      Conexos novos de {r.de} nesta obra nascem com <b>{r.para}</b> ({r.motivo},
                      desde {quandoBR(r.quando)}, por {r.quem}).
                    </span>
                    {podeEditar && (
                      <Button size="sm" variant="outline" onClick={() => void encerrar(r.id)}>
                        Encerrar
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Fechar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
