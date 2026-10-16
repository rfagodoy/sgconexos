/** "Conferindo…" (1.1.15): as fases e quanto de cada uma já foi. */
import { Check, Circle, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Conferencia } from "@/lib/conexos/conferencia/acoes";

const FASES = [
  "Lendo a planilha",
  "Comparando os valores",
  "Procurando os conexos que faltam",
  "Concluindo",
] as const;

const fmt = (n: number) => n.toLocaleString("pt-BR");

export function AndamentoConferencia({ conferencia }: { conferencia: Conferencia }) {
  const a = conferencia.andamento;
  const atual = a ? FASES.indexOf(a.fase as (typeof FASES)[number]) : 0;
  const fracao =
    atual < 0
      ? 0
      : (atual + (a?.total ? Math.min(1, (a.feitas ?? 0) / a.total) : 0)) / FASES.length;
  return (
    <section className="grid gap-2.5 rounded-xl border border-[var(--vidro-borda)] bg-[var(--vidro-cartao)] p-3">
      <div className="grid gap-1">
        <h3 className="text-[13.5px] font-semibold">Conferindo…</h3>
        <p className="text-sm text-muted-foreground">
          Pode continuar usando o sistema. O resultado aparece aqui quando terminar.
        </p>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-500"
          style={{ width: `${Math.round(fracao * 100)}%` }}
        />
      </div>
      <ol className="grid gap-2 text-sm">
        {FASES.map((f, i) => {
          const estado = i < atual ? "feita" : i === atual ? "atual" : "falta";
          return (
            <li
              key={f}
              className={cn(
                "flex items-center gap-2.5",
                estado === "falta" && "text-muted-foreground",
                estado === "atual" && "font-semibold",
              )}
            >
              {estado === "feita" ? (
                <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              ) : estado === "atual" ? (
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
              ) : (
                <Circle className="h-4 w-4" />
              )}
              <span>
                {f}
                {estado === "atual" && a?.feitas ? (
                  <span className="ml-1 font-normal text-muted-foreground tabular-nums">
                    · {fmt(a.feitas)}
                    {a.total ? ` de ${fmt(a.total)}` : " linhas"}
                  </span>
                ) : null}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
