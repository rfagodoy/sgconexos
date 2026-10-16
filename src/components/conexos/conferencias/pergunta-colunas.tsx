/**
 * Quando o sistema não reconhece uma coluna da planilha do SharePoint (1.1.15).
 *
 * Só aparece nesse caso — o SharePoint muda de layout de vez em quando. Para
 * cada coluna que faltou, a pessoa aponta qual coluna da planilha é (com
 * exemplos de valores para ajudar) ou diz que ela não está na planilha. A
 * escolha fica guardada para as próximas conferências.
 */
import { useMemo, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/lib/toast";
import type { Conferencia } from "@/lib/conexos/conferencia/acoes";
import { COLUNA_DO_CAMPO, type Campo } from "@/lib/conexos/conferencia/colunas";

const NAO_ESTA = "";

function letra(i: number): string {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26))
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

export function PerguntaColunas({
  conferencia,
  onRespondido,
  onCancelado,
}: {
  conferencia: Conferencia;
  onRespondido: () => void;
  onCancelado: () => void;
}) {
  const p = conferencia.colunasPendentes!;
  const opcoes = useMemo(
    () =>
      p.cabecalho
        .map((h, i) => ({ h, i, ex: (p.exemplos[i] ?? []).join(" · ") }))
        .filter((o) => o.h),
    [p],
  );
  const [escolhas, setEscolhas] = useState<Record<string, string>>({});
  const [enviando, setEnviando] = useState(false);

  const obrigatorio = (c: Campo) => c === "id" || c === "origemDespesaNome";
  const faltaObrigatorio = p.faltando.some((c) => obrigatorio(c) && !escolhas[c]);

  const continuar = async () => {
    setEnviando(true);
    try {
      const { responderColunas } = await import("@/lib/conexos/conferencia/acoes");
      const r = await responderColunas({
        data: {
          id: conferencia.id,
          escolhas: Object.fromEntries(p.faltando.map((c) => [c, escolhas[c] || null])),
        },
      });
      if (!r.ok) toast.error("Esta conferência já seguiu adiante. Abra-a de novo no histórico.");
      onRespondido();
    } catch (e) {
      toast.error(`Não foi possível continuar: ${(e as Error).message}`);
      setEnviando(false);
    }
  };

  const cancelar = async () => {
    const { cancelarConferencia } = await import("@/lib/conexos/conferencia/acoes");
    await cancelarConferencia({ data: { id: conferencia.id } }).catch(() => {});
    onCancelado();
  };

  return (
    <section className="grid gap-2.5 rounded-xl border border-[var(--vidro-borda)] bg-[var(--vidro-cartao)] p-3">
      <div className="grid gap-2 rounded-xl border border-amber-300/70 bg-amber-50/60 p-2.5 dark:border-amber-500/30 dark:bg-amber-950/20">
        <p className="flex items-center gap-2 font-semibold">
          <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          {p.faltando.length === 1
            ? `Não encontramos a coluna “${COLUNA_DO_CAMPO.get(p.faltando[0])?.rotulo}” na sua planilha`
            : `Não encontramos ${p.faltando.length} colunas na sua planilha`}
        </p>
        <p className="text-sm text-muted-foreground">
          Talvez elas tenham outro nome no SharePoint. Escolha qual coluna da planilha é cada uma. O
          sistema lembra desta escolha nas próximas conferências.
        </p>
      </div>

      <div className="grid gap-3">
        {p.faltando.map((c) => (
          <label
            key={c}
            className="grid gap-1 text-sm sm:grid-cols-[14rem_1fr] sm:items-center sm:gap-3"
          >
            <span className="font-medium">
              {COLUNA_DO_CAMPO.get(c)?.rotulo ?? c}
              {obrigatorio(c) && <span className="ml-1 text-xs text-destructive">obrigatória</span>}
            </span>
            <select
              value={escolhas[c] ?? NAO_ESTA}
              onChange={(e) => setEscolhas((s) => ({ ...s, [c]: e.target.value }))}
              className="h-9 min-w-0 rounded-lg border bg-card px-2.5 text-sm"
            >
              <option value={NAO_ESTA}>
                {obrigatorio(c) ? "Escolha a coluna…" : "Não está na planilha (conferir sem ela)"}
              </option>
              {opcoes.map((o) => (
                <option key={o.i} value={o.h}>
                  {letra(o.i)} · {o.h}
                  {o.ex ? ` — ${o.ex}` : ""}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>

      <div className="flex justify-between gap-2">
        <Button variant="ghost" onClick={() => void cancelar()} disabled={enviando}>
          Cancelar a conferência
        </Button>
        <Button onClick={() => void continuar()} disabled={enviando || faltaObrigatorio}>
          Continuar
        </Button>
      </div>
    </section>
  );
}
