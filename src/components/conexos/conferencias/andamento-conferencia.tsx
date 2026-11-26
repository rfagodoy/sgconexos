/**
 * "Conferindo…" (1.1.15; 1.2.3 no padrão da opção C): uma linha com o que está
 * sendo conferido, a barra com o percentual, as quatro fases lado a lado (cada
 * uma com o seu contador) e, embaixo, o esboço de onde o resultado vai entrar.
 */
import { Check, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Conferencia } from "@/lib/conexos/conferencia/acoes";
import type { Densidade } from "@/lib/densidade";

const FASES = [
  "Lendo a planilha",
  "Comparando os valores",
  "Procurando os conexos que faltam",
  "Concluindo",
] as const;

const fmt = (numero: number) => numero.toLocaleString("pt-BR");

export function AndamentoConferencia({
  conferencia,
  densidade,
}: {
  conferencia: Conferencia;
  densidade: Densidade;
}) {
  const andamento = conferencia.andamento;
  const atual = Math.max(
    0,
    andamento ? FASES.indexOf(andamento.fase as (typeof FASES)[number]) : 0,
  );
  const fracao =
    (atual + (andamento?.total ? Math.min(1, (andamento.feitas ?? 0) / andamento.total) : 0)) /
    FASES.length;
  const pct = Math.round(fracao * 100);
  const inicio = new Date(conferencia.criadoEm).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <div
      data-densidade={densidade}
      className="grid gap-[var(--d-gap)] text-[length:var(--d-texto)]"
    >
      <section
        data-andamento-conferencia
        className="grid gap-[var(--d-gap)] rounded-xl border border-[var(--vidro-borda)] bg-[var(--vidro-cartao)] p-[var(--d-pad)]"
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
          <h3 className="font-semibold">Conferindo com o SharePoint</h3>
          <span className="text-muted-foreground">
            {[
              conferencia.arquivoNome,
              conferencia.alcance === "CARGA"
                ? `Importação: ${conferencia.cargaNome ?? "—"}`
                : "Os conexos do sistema",
              `iniciada às ${inicio} por ${conferencia.usuarioNome}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
          <span aria-hidden className="flex-1" />
          <span className="text-muted-foreground">
            Pode continuar usando o sistema. O resultado aparece aqui quando terminar.
          </span>
          <b className="min-w-10 text-right tabular-nums">{pct}%</b>
        </div>
        <div
          className="h-1.5 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-label="Andamento da conferência"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
        >
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-500"
            style={{ width: `${Math.max(2, pct)}%` }}
          />
        </div>
        <ol className="grid gap-[var(--d-gap)] sm:grid-cols-2 lg:grid-cols-4">
          {FASES.map((fase, i) => {
            const estado = i < atual ? "feita" : i === atual ? "atual" : "falta";
            return (
              <li
                key={fase}
                data-fase={estado}
                className={cn(
                  "flex min-h-[var(--d-passo)] items-center gap-2 rounded-lg px-[var(--d-pad)]",
                  estado === "atual" ? "bg-primary/10 ring-1 ring-primary/25" : "bg-muted/50",
                )}
              >
                <span
                  className={cn(
                    "flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full text-[10.5px] font-bold",
                    estado === "feita" && "bg-emerald-600 text-white",
                    estado === "atual" && "bg-primary text-primary-foreground",
                    estado === "falta" &&
                      "text-muted-foreground ring-[1.5px] ring-border ring-inset",
                  )}
                  aria-hidden="true"
                >
                  {estado === "feita" ? <Check className="h-3 w-3" /> : i + 1}
                </span>
                <span className="grid min-w-0 leading-snug">
                  <span
                    className={cn(estado === "falta" ? "text-muted-foreground" : "font-semibold")}
                  >
                    {fase}
                  </span>
                  <span className="text-[length:var(--d-rotulo)] text-muted-foreground tabular-nums">
                    {estado === "feita"
                      ? "Pronto"
                      : estado === "falta"
                        ? "A seguir"
                        : andamento?.feitas
                          ? `${fmt(andamento.feitas)}${andamento.total ? ` de ${fmt(andamento.total)}` : ""} linhas`
                          : "Começando…"}
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
      </section>

      {/* O esboço do resultado: a tela não fica vazia enquanto espera. */}
      <div
        aria-hidden="true"
        className="grid animate-pulse gap-[var(--d-gap)] lg:grid-cols-[minmax(0,1fr)_22rem]"
      >
        <div className="overflow-hidden rounded-xl border border-dashed bg-[var(--vidro-cartao)]/60">
          {[62, 48, 55, 40, 58, 44, 51, 36].map((largura) => (
            <div
              key={largura}
              className="grid h-[var(--d-linha)] grid-cols-[minmax(0,1fr)_9rem_9rem_11rem] items-center gap-3 border-t px-[var(--d-pad)] first:border-t-0"
            >
              <span className="h-2 rounded bg-muted" style={{ width: `${largura}%` }} />
              <span className="h-2 rounded bg-muted" />
              <span className="h-2 rounded bg-muted" />
              <span className="h-2 rounded bg-muted" />
            </div>
          ))}
        </div>
        <div className="h-24 rounded-xl border border-dashed bg-[var(--vidro-cartao)]/60" />
      </div>
    </div>
  );
}
