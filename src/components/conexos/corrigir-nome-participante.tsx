import { useEffect, useState } from "react";
import { ArrowLeftRight, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  corrigirNomeParticipanteDoConexo,
  impactoNomeDoParticipante,
} from "@/lib/conexos/edicao-cadastros-actions";
import type { ImpactoNome } from "@/lib/conexos/edicao-cadastros";
import type { Densidade } from "@/lib/densidade";
import { toast } from "@/lib/toast";

/**
 * Corrigir o NOME do participante (1.4.1) ou do contratado (1.4.13) no cadastro.
 *
 * As células "Participante" e "Contratado e/ou favorecido" trocam a pessoa só do
 * conexo; corrigir a grafia muda o cadastro, e com ele o nome em todos os conexos
 * e contratos da pessoa. Esta janela é a confirmação: mostra onde o nome aparece antes de
 * gravar, e oferece a troca para quem percebe que era outra pessoa.
 */

export interface PedidoCorrecaoNome {
  conexoId: string;
  /** O que foi digitado na célula; vazio = começa com o nome atual. */
  texto: string;
  /** De qual coluna veio. Sem isto, é o Participante. */
  alvo?: "participante" | "contratada";
}

const mensagemDe = (erro: unknown) => (erro instanceof Error ? erro.message : String(erro));
const plural = (quantidade: number, um: string, varios: string) =>
  `${quantidade.toLocaleString("pt-BR")} ${quantidade === 1 ? um : varios}`;

export function CorrigirNomeParticipanteDialog({
  pedido,
  densidade = "compacta",
  onClose,
  onCorrigido,
  onTrocar,
}: {
  pedido: PedidoCorrecaoNome | null;
  densidade?: Densidade;
  onClose: () => void;
  onCorrigido: () => void;
  /** "Era outra pessoa": fecha esta janela e abre a troca da mesma coluna. */
  onTrocar: (conexoId: string, alvo: "participante" | "contratada") => void;
}) {
  const alvo = pedido?.alvo ?? "participante";
  const nomeDoAlvo = alvo === "participante" ? "participante" : "contratado";
  const [impacto, setImpacto] = useState<ImpactoNome | null>(null);
  const [nome, setNome] = useState("");
  const [gravando, setGravando] = useState(false);

  useEffect(() => {
    if (!pedido) return;
    setImpacto(null);
    setNome(pedido.texto);
    let vivo = true;
    impactoNomeDoParticipante({ data: { conexoId: pedido.conexoId, alvo } })
      .then((i) => {
        if (!vivo) return;
        setImpacto(i);
        if (!pedido.texto) setNome(i.nome);
      })
      .catch((erro) => {
        toast.error(mensagemDe(erro));
        onClose();
      });
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedido]);

  const novo = nome.trim().replace(/\s+/g, " ");
  const mudou = !!impacto && !!novo && novo !== impacto.nome;
  const podeGravar = mudou && !gravando;

  const gravar = async () => {
    if (!pedido || !podeGravar) return;
    setGravando(true);
    try {
      const resultado = await corrigirNomeParticipanteDoConexo({
        data: { conexoId: pedido.conexoId, alvo, nome: novo },
      });
      toast.success(
        `Nome corrigido no cadastro: ${resultado.pessoaNome} — vale para ${plural(resultado.conexosAfetados, "conexo", "conexos")}.`,
      );
      onCorrigido();
      onClose();
    } catch (erro) {
      toast.error(`O nome não foi corrigido: ${mensagemDe(erro)}`);
    } finally {
      setGravando(false);
    }
  };

  return (
    <Dialog open={!!pedido} onOpenChange={(aberto) => !aberto && !gravando && onClose()}>
      <DialogContent className="sm:max-w-lg" data-densidade={densidade}>
        <DialogHeader>
          <DialogTitle>Corrigir o nome no cadastro</DialogTitle>
          <DialogDescription>
            Muda o nome da pessoa no Cadastro de Pessoas. O {nomeDoAlvo} do conexo continua o mesmo.
          </DialogDescription>
        </DialogHeader>

        <form
          className="flex flex-col gap-[calc(var(--d-gap)*2)] text-[length:var(--d-texto)]"
          onSubmit={(evento) => {
            evento.preventDefault();
            void gravar();
          }}
        >
          <div className="flex flex-col gap-1">
            <span className="text-[length:var(--d-rotulo)] font-semibold text-muted-foreground">
              Nome atual
            </span>
            <span className="text-[length:var(--d-destaque)] font-semibold">
              {impacto ? impacto.nome : "…"}
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="nome-correto" className="text-[length:var(--d-rotulo)] font-semibold">
              Nome correto
            </Label>
            <Input
              id="nome-correto"
              autoFocus
              value={nome}
              maxLength={400}
              disabled={!impacto}
              onChange={(evento) => setNome(evento.target.value)}
            />
          </div>

          <div className="flex gap-[var(--d-gap)] rounded-lg border bg-muted/60 p-[var(--d-pad)]">
            <Info className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden />
            <p className="leading-snug">
              {impacto ? (
                <>
                  Vale para <b>{plural(impacto.conexos, "conexo", "conexos")}</b> em{" "}
                  <b>{plural(impacto.obras, "obra", "obras")}</b>
                  {impacto.contratos > 0 ? (
                    <>
                      {" "}
                      e para <b>{plural(impacto.contratos, "contrato", "contratos")}</b> em que a
                      pessoa é parte
                    </>
                  ) : null}
                  .
                </>
              ) : (
                "Contando onde o nome aparece…"
              )}
            </p>
          </div>

          <p className="text-[length:var(--d-rotulo)] text-muted-foreground">
            Outra pessoa passou a receber neste conexo?{" "}
            <button
              type="button"
              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
              onClick={() => pedido && onTrocar(pedido.conexoId, alvo)}
            >
              <ArrowLeftRight className="size-3" aria-hidden /> Trocar {nomeDoAlvo}
            </button>
          </p>

          <DialogFooter className="items-center gap-2 border-t pt-3 sm:space-x-0">
            <Button type="button" variant="outline" onClick={onClose} disabled={gravando}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!podeGravar}>
              {gravando ? "Corrigindo…" : "Corrigir o nome"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
