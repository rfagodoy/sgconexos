/**
 * "Incluir nova pessoa" sem sair da tela (1.4.0): o mesmo formulário de
 * Cadastros › Pessoas, numa janela. Nasce na grade de Conexos, para a cessão
 * de direitos — quem recebe os direitos quase nunca está cadastrado ainda, e
 * a célula Participante só aceita quem está.
 */
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PessoaForm } from "@/components/pessoas/pessoa-form";
import type { Pessoa, TipoCadastro } from "@/lib/pessoas/types";

export interface PedidoInclusaoPessoa {
  nome: string;
  /** Para que a pessoa nova serve, numa frase ("Depois, a troca do participante abre já com ela."). */
  depois?: string;
  tipoInicial?: TipoCadastro;
  /** Só estes cards de tipo de cadastro (1.4.13). Sem isto, os quatro. */
  tiposPermitidos?: readonly TipoCadastro[];
  /** Código SAP e E-mail podem ficar vazios (herdeiro, 1.4.13; contratado e/ou favorecido, 1.4.19). */
  sapEmailOpcionais?: boolean;
}

export function IncluirPessoaDialog({
  pedido,
  onClose,
  onIncluida,
}: {
  pedido: PedidoInclusaoPessoa | null;
  onClose: () => void;
  onIncluida: (p: Pessoa) => void;
}) {
  return (
    <Dialog open={!!pedido} onOpenChange={(aberto) => !aberto && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Incluir nova pessoa</DialogTitle>
          <DialogDescription>
            O mesmo cadastro de Cadastros › Pessoas.{pedido?.depois ? ` ${pedido.depois}` : ""}
          </DialogDescription>
        </DialogHeader>
        {pedido && (
          <PessoaForm
            mode="create"
            janela={{
              nomeInicial: pedido.nome,
              tipoInicial: pedido.tipoInicial,
              tiposPermitidos: pedido.tiposPermitidos,
              sapEmailOpcionais: pedido.sapEmailOpcionais,
              onSalvo: onIncluida,
              onCancelar: onClose,
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
