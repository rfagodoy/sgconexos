/**
 * Desfazer / Refazer na barra da grade de Conexos (1.1.11), com o histórico.
 *
 * O Ctrl+Z já existia (1.1.7), mas só com a grade em foco e sem dizer O QUE
 * ia desfazer. O botão mostra a pilha em português ("Excluiu 3 conexos",
 * "Valor bruto em 41182") e desfaz até o item clicado — ele e tudo o que veio
 * depois, que é a única ordem que não deixa o trabalho pela metade.
 *
 * A pilha mora na DataTable; isto só a desenha (`EstadoDaPilha`) e pede as
 * voltas pelo `ControleDesfazer`.
 */
import { useEffect, useState } from "react";
import { ChevronDown, ClipboardPaste, PencilLine, Plus, Redo2, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { haQuanto, type EstadoDaPilha, type TipoDeAcao } from "./grade-planilha";

const ICONE: Record<TipoDeAcao, React.ReactNode> = {
  edicao: <PencilLine className="h-3.5 w-3.5 text-primary" />,
  colagem: <ClipboardPaste className="h-3.5 w-3.5 text-primary" />,
  inclusao: <Plus className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />,
  exclusao: <Trash2 className="h-3.5 w-3.5 text-destructive" />,
};

/** Quantas ações o histórico lista. A pilha guarda mais; ninguém lê 500 linhas. */
const NO_HISTORICO = 15;

export function BotaoDesfazer({
  pilha,
  onDesfazer,
  onRefazer,
  onDesfazerAte,
}: {
  pilha: EstadoDaPilha;
  onDesfazer: () => void;
  onRefazer: () => void;
  onDesfazerAte: (i: number) => void;
}) {
  // "há 2 min" envelhece sozinho enquanto o menu está aberto.
  const [aberto, setAberto] = useState(false);
  const [, tique] = useState(0);
  useEffect(() => {
    if (!aberto) return;
    const intervalo = setInterval(() => tique((anterior) => anterior + 1), 30_000);
    return () => clearInterval(intervalo);
  }, [aberto]);

  const ultima = pilha.desfazer[0];
  const proxima = pilha.refazer[0];
  return (
    <div className="flex items-center gap-1" data-botao-desfazer>
      <div className="flex">
        <Button
          variant="outline"
          size="sm"
          className="rounded-r-none border-r-0"
          disabled={!ultima}
          onClick={onDesfazer}
          title={ultima ? `Desfazer: ${ultima.rotulo} (Ctrl+Z)` : "Nada para desfazer"}
          data-desfazer
        >
          <Undo2 className="mr-1 h-4 w-4" /> Desfazer
        </Button>
        <DropdownMenu open={aberto} onOpenChange={setAberto}>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              className="rounded-l-none px-1.5"
              disabled={!ultima}
              aria-label="Histórico do que dá para desfazer"
              data-historico-desfazer
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-80">
            <DropdownMenuLabel className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
              Pode desfazer · do mais recente
            </DropdownMenuLabel>
            {pilha.desfazer.slice(0, NO_HISTORICO).map((acao, i) => (
              <DropdownMenuItem
                key={`${acao.quando}-${i}`}
                className="items-start gap-2 py-1.5"
                onSelect={() => onDesfazerAte(i)}
                data-item-historico={i}
              >
                <span className="mt-0.5 shrink-0">{ICONE[acao.tipo]}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium first-letter:uppercase">
                    {acao.rotulo}
                  </span>
                  <span className="block text-[11px] text-muted-foreground">
                    {haQuanto(acao.quando)}
                  </span>
                </span>
                {i === 0 && (
                  <span className="mt-0.5 font-mono text-[10px] text-muted-foreground">Ctrl+Z</span>
                )}
              </DropdownMenuItem>
            ))}
            {pilha.desfazer.length > NO_HISTORICO && (
              <div className="px-2 py-1 text-[11px] text-muted-foreground">
                e mais {(pilha.desfazer.length - NO_HISTORICO).toLocaleString("pt-BR")} antes…
              </div>
            )}
            <DropdownMenuSeparator />
            <div className="px-2 py-1 text-[11px] text-muted-foreground">
              Clicar num item desfaz ele e tudo o que veio depois.
            </div>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <Button
        variant="outline"
        size="sm"
        className="px-2"
        disabled={!proxima}
        onClick={onRefazer}
        aria-label="Refazer"
        title={proxima ? `Refazer: ${proxima.rotulo} (Ctrl+Y)` : "Nada para refazer"}
        data-refazer
      >
        <Redo2 className="h-4 w-4" />
      </Button>
    </div>
  );
}
