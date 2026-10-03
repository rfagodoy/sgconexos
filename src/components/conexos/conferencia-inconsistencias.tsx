/**
 * Lista de inconsistências na conferência da importação (1.1.6).
 *
 * Cada item diz, nesta ordem: o que está diferente, o que acontece se a carga
 * for confirmada, e cada valor com as linhas em que aparece. A cor da faixa é
 * a gravidade. Os itens vêm prontos do servidor (`import-inconsistencias.ts`);
 * aqui é só apresentação, e o botão que baixa a planilha com as linhas.
 */
import { useState } from "react";
import { ChevronRight, Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { toast } from "@/lib/toast";
import type { Gravidade, Inconsistencia } from "@/lib/conexos/import-inconsistencias";
import { dadosPlanilhaInconsistencias } from "@/lib/conexos/import-actions";

const ESTILO: Record<Gravidade, { rotulo: string; faixa: string; chip: string }> = {
  // Não é uma linha que fica de fora: é a carga INTEIRA que não pode ser
  // aplicada enquanto o item existir (1.1.7). Vem antes de tudo na lista.
  impede: {
    rotulo: "Impede a carga",
    faixa: "bg-destructive",
    chip: "bg-destructive text-destructive-foreground",
  },
  desdobra: {
    rotulo: "Vira cadastro separado",
    faixa: "bg-sky-600",
    chip: "bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300",
  },
  confira: {
    rotulo: "Confira",
    faixa: "bg-slate-400",
    chip: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  },
  ajuste: {
    rotulo: "Ajuste automático",
    faixa: "bg-amber-500",
    chip: "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
  },
  recusa: {
    rotulo: "Linha recusada",
    faixa: "bg-destructive",
    chip: "bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300",
  },
};

/** Acima disso a tela lista só os primeiros; a planilha traz todos. */
const MAX_NA_TELA = 100;

const fmt = (n: number) => n.toLocaleString("pt-BR");

export function ConferenciaInconsistencias({
  importId,
  itens,
}: {
  importId: string;
  itens: Inconsistencia[];
}) {
  const [baixando, setBaixando] = useState(false);
  const [abertos, setAbertos] = useState<Set<string>>(() => new Set(itens[0] ? [itens[0].id] : []));

  const porGravidade = (g: Gravidade) => itens.filter((i) => i.gravidade === g).length;

  const baixar = async () => {
    setBaixando(true);
    try {
      const dados = await dadosPlanilhaInconsistencias({ data: { importId } });
      const { baixarPlanilhaInconsistencias } =
        await import("@/lib/conexos/planilha-inconsistencias");
      await baixarPlanilhaInconsistencias(dados);
      toast.success(`Planilha gerada com ${fmt(dados.linhas.length)} linha(s).`);
    } catch (e) {
      toast.error(`Não foi possível gerar a planilha: ${(e as Error).message}`);
    } finally {
      setBaixando(false);
    }
  };

  const alternar = (id: string) =>
    setAbertos((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <div className="mt-4 space-y-3" data-conferencia-inconsistencias>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-semibold">
          {/* Sem total de linhas: uma linha pode estar em mais de um item, e a
              soma contaria duas vezes. A planilha traz as linhas, sem repetir. */}
          Inconsistências encontradas ({fmt(itens.length)} {itens.length === 1 ? "item" : "itens"})
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={() => void baixar()}
          disabled={baixando}
          data-baixar-inconsistencias
        >
          {baixando ? (
            <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
          ) : (
            <Download className="mr-1 h-3.5 w-3.5" />
          )}
          Baixar planilha de inconsistências
        </Button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {(Object.keys(ESTILO) as Gravidade[]).map((g) =>
          porGravidade(g) ? (
            <span
              key={g}
              className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", ESTILO[g].chip)}
            >
              {ESTILO[g].rotulo} · {porGravidade(g)}
            </span>
          ) : null,
        )}
      </div>

      <div className="space-y-2">
        {itens.slice(0, MAX_NA_TELA).map((it) => {
          const e = ESTILO[it.gravidade];
          const aberto = abertos.has(it.id);
          return (
            <div
              key={it.id}
              className="overflow-hidden rounded-lg border"
              data-inconsistencia={it.gravidade}
            >
              <button
                type="button"
                onClick={() => alternar(it.id)}
                aria-expanded={aberto}
                className={cn(
                  "flex w-full items-stretch gap-3 px-3 py-2.5 text-left transition-colors hover:bg-muted/40",
                  aberto && "border-b bg-muted/30",
                )}
              >
                <span className={cn("w-1 shrink-0 rounded-full", e.faixa)} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold leading-snug">{it.titulo}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                    <span
                      className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", e.chip)}
                    >
                      {e.rotulo}
                    </span>
                    {it.campos.length > 0 && (
                      <span>
                        {it.campos.length > 1 ? "Colunas" : "Coluna"}: {it.campos.join(", ")}
                      </span>
                    )}
                  </span>
                </span>
                <span className="flex shrink-0 items-start gap-1 text-xs tabular-nums text-muted-foreground">
                  {fmt(it.linhas)} {it.unidade ?? (it.linhas === 1 ? "linha" : "linhas")}
                  <ChevronRight
                    className={cn("h-4 w-4 transition-transform", aberto && "rotate-90")}
                  />
                </span>
              </button>
              {aberto && (
                <div className="space-y-2.5 px-4 py-3 text-[13px]">
                  <div className="rounded-md bg-muted/50 px-3 py-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      Se você confirmar
                    </div>
                    <p className="mt-0.5 leading-snug">{it.consequencia}</p>
                  </div>
                  {it.valores && it.valores.length > 0 && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b text-left text-muted-foreground">
                            {it.colunaValor !== "Linhas" && (
                              <th className="py-1.5 pr-3 font-medium">{it.colunaValor}</th>
                            )}
                            <th className="py-1.5 pr-3 font-medium">Linhas</th>
                            <th className="py-1.5 pr-3 font-medium">Aparece nas linhas</th>
                            <th className="py-1.5 font-medium" />
                          </tr>
                        </thead>
                        <tbody className="tabular-nums">
                          {it.valores.map((v, i) => (
                            <tr key={i} className="border-b last:border-0 align-top">
                              {it.colunaValor !== "Linhas" && (
                                <td className="py-1.5 pr-3 font-medium">{v.valor}</td>
                              )}
                              <td className="py-1.5 pr-3">{fmt(v.linhas)}</td>
                              <td className="py-1.5 pr-3 text-muted-foreground">
                                {v.exemplos.join(", ")}
                                {v.linhas > v.exemplos.length ? " …" : ""}
                              </td>
                              <td className="py-1.5 text-muted-foreground">{v.nota}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {itens.length > MAX_NA_TELA && (
          <p className="text-xs italic text-muted-foreground">
            + {fmt(itens.length - MAX_NA_TELA)} outro(s) item(ns). A planilha de inconsistências
            traz todos.
          </p>
        )}
      </div>
    </div>
  );
}
