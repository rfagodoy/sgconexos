/**
 * Lista de inconsistências na conferência da importação (1.1.6; painel com
 * filtros na 1.1.12).
 *
 * Uma tabela de casos — cada linha é um item (uma obra, uma pessoa, um tipo de
 * erro) com do que se trata, o que muda e quantas linhas —, filtrada por tipo.
 * Clicar no caso abre o que acontece se importar assim, o que fazer na
 * planilha e cada valor com as linhas em que aparece. Os itens vêm prontos do
 * servidor (`import-inconsistencias.ts`), já do mais grave para o menos; aqui
 * é só apresentação, e o botão que baixa a planilha com as linhas (gerada no
 * servidor desde a 1.1.13 — `rota-inconsistencias.ts`).
 */
import { useState } from "react";
import { CheckCircle2, ChevronRight, Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { toast } from "@/lib/toast";
import type { Gravidade, Inconsistencia } from "@/lib/conexos/import-inconsistencias";
import { CAMINHO_PLANILHA_INCONSISTENCIAS } from "@/lib/conexos/protocolo-inconsistencias";
import { GRAVIDADE_ROTULO, ORDEM_GRAVIDADE as ORDEM } from "@/lib/conexos/gravidade";

const ESTILO: Record<Gravidade, { faixa: string; chip: string }> = {
  impede: {
    faixa: "bg-destructive",
    chip: "bg-destructive text-destructive-foreground",
  },
  recusa: {
    faixa: "bg-destructive",
    chip: "bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300",
  },
  desdobra: {
    faixa: "bg-sky-600",
    chip: "bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300",
  },
  confira: {
    faixa: "bg-slate-400",
    chip: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  },
  ajuste: {
    faixa: "bg-amber-500",
    chip: "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
  },
};

/** Acima disso a tela lista só os primeiros; a planilha traz todos. */
const MAX_NA_TELA = 100;

const fmt = (numero: number) => numero.toLocaleString("pt-BR");

type Filtro = Gravidade | "tudo";

export function ConferenciaInconsistencias({
  importId,
  itens,
}: {
  importId: string;
  itens: Inconsistencia[];
}) {
  const [baixando, setBaixando] = useState(false);
  const [filtro, setFiltro] = useState<Filtro>("tudo");
  const [abertos, setAbertos] = useState<Set<string>>(() => new Set());

  const porGravidade = (gravidade: Gravidade) =>
    itens.filter((i) => i.gravidade === gravidade).length;
  const visiveis = filtro === "tudo" ? itens : itens.filter((i) => i.gravidade === filtro);

  // A planilha é gerada no servidor e chega pronta (1.1.13): numa carga
  // grande, montar no navegador estourava ("Invalid string length").
  const baixar = async () => {
    setBaixando(true);
    try {
      const resposta = await fetch(
        `${CAMINHO_PLANILHA_INCONSISTENCIAS}?id=${encodeURIComponent(importId)}`,
        { credentials: "same-origin" },
      );
      if (!resposta.ok) throw new Error((await resposta.text()) || `HTTP ${resposta.status}`);
      const nome =
        /filename\*=UTF-8''([^;]+)/.exec(resposta.headers.get("content-disposition") ?? "")?.[1] ??
        "inconsistencias.xlsx";
      const url = URL.createObjectURL(await resposta.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = decodeURIComponent(nome);
      link.click();
      URL.revokeObjectURL(url);
      toast.success(
        `Planilha gerada com ${fmt(Number(resposta.headers.get("x-linhas") ?? 0))} linha(s).`,
      );
    } catch (erro) {
      toast.error(`Não foi possível gerar a planilha: ${(erro as Error).message}`);
    } finally {
      setBaixando(false);
    }
  };

  const alternar = (id: string) =>
    setAbertos((anteriores) => {
      const novos = new Set(anteriores);
      if (novos.has(id)) novos.delete(id);
      else novos.add(id);
      return novos;
    });

  if (!itens.length) {
    return (
      <div
        className="flex items-start gap-3 rounded-lg border border-emerald-300/60 bg-emerald-50/50 p-2.5 dark:bg-emerald-950/20"
        data-conferencia-inconsistencias
      >
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
        <div>
          <div className="text-sm font-semibold">Nenhum ponto de atenção</div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            A planilha pode ser importada como está.
          </p>
        </div>
      </div>
    );
  }

  const botaoFiltro = (opcao: Filtro, rotulo: string, quantidade: number) => (
    <button
      key={opcao}
      type="button"
      onClick={() => setFiltro(opcao)}
      aria-pressed={filtro === opcao}
      data-filtro-gravidade={opcao}
      className={cn(
        "whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-semibold transition-colors",
        filtro === opcao
          ? "bg-background text-foreground shadow-sm ring-1 ring-border"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      {rotulo} · {fmt(quantidade)}
    </button>
  );

  return (
    <div className="min-w-0 space-y-3" data-conferencia-inconsistencias>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-semibold">Pontos de atenção</div>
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
          Baixar planilha com as linhas a corrigir
        </Button>
      </div>

      {/* Sem total de linhas no "Tudo": uma linha pode estar em mais de um
          caso, e a soma contaria duas vezes. A planilha traz as linhas, sem
          repetir. */}
      <div className="flex flex-wrap gap-1 rounded-lg border bg-muted/40 p-1">
        {botaoFiltro("tudo", "Tudo", itens.length)}
        {ORDEM.map((gravidade) =>
          porGravidade(gravidade)
            ? botaoFiltro(gravidade, GRAVIDADE_ROTULO[gravidade], porGravidade(gravidade))
            : null,
        )}
      </div>

      <div className="overflow-hidden rounded-lg border">
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_88px] gap-3 border-b bg-muted/30 px-2.5 py-1 text-[11px] font-semibold text-muted-foreground">
          <span>Do que se trata</span>
          <span>O que muda</span>
          <span className="text-right">Linhas</span>
        </div>
        {visiveis.slice(0, MAX_NA_TELA).map((it) => {
          const estilo = ESTILO[it.gravidade];
          const aberto = abertos.has(it.id);
          return (
            <div key={it.id} className="border-b last:border-0" data-inconsistencia={it.gravidade}>
              <button
                type="button"
                onClick={() => alternar(it.id)}
                aria-expanded={aberto}
                className={cn(
                  "grid w-full grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_88px] items-start gap-3 px-2.5 py-1 text-left transition-colors hover:bg-muted/40",
                  aberto && "bg-muted/30",
                )}
              >
                <span className="flex min-w-0 items-start gap-2">
                  <span className={cn("mt-1 h-3.5 w-1 shrink-0 rounded-full", estilo.faixa)} />
                  <span className="min-w-0">
                    <span className="block text-[12.5px] font-semibold leading-snug">
                      {it.assunto}
                    </span>
                    {filtro === "tudo" && (
                      <span
                        className={cn(
                          "mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold",
                          estilo.chip,
                        )}
                      >
                        {GRAVIDADE_ROTULO[it.gravidade]}
                      </span>
                    )}
                  </span>
                </span>
                <span className="text-xs leading-snug text-muted-foreground">{it.efeito}</span>
                <span className="flex items-start justify-end gap-1 text-xs tabular-nums text-muted-foreground">
                  {fmt(it.linhas)} {it.unidade ?? (it.linhas === 1 ? "linha" : "linhas")}
                  <ChevronRight
                    className={cn("h-4 w-4 shrink-0 transition-transform", aberto && "rotate-90")}
                  />
                </span>
              </button>
              {aberto && (
                <div className="space-y-1.5 border-t bg-muted/10 px-3 py-2 text-xs">
                  <p className="font-medium leading-snug">{it.titulo}</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="rounded-md bg-muted/50 px-2.5 py-1">
                      <div className="text-[11px] font-semibold text-muted-foreground">
                        Se importar assim
                      </div>
                      <p className="mt-0.5 leading-snug">{it.consequencia}</p>
                    </div>
                    <div className="rounded-md bg-emerald-50 px-2.5 py-1 dark:bg-emerald-950/30">
                      <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                        O que fazer
                      </div>
                      <p className="mt-0.5 leading-snug">{it.fazer}</p>
                    </div>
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
                          {it.valores.map((valores, i) => (
                            <tr key={i} className="border-b align-top last:border-0">
                              {it.colunaValor !== "Linhas" && (
                                <td className="py-1.5 pr-3 font-medium">{valores.valor}</td>
                              )}
                              <td className="py-1.5 pr-3">{fmt(valores.linhas)}</td>
                              <td className="py-1.5 pr-3 text-muted-foreground">
                                {valores.exemplos.join(", ")}
                                {valores.linhas > valores.exemplos.length ? " …" : ""}
                              </td>
                              <td className="py-1.5 text-muted-foreground">{valores.nota}</td>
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
      </div>
      {visiveis.length > MAX_NA_TELA && (
        <p className="text-xs italic text-muted-foreground">
          + {fmt(visiveis.length - MAX_NA_TELA)} outro(s) caso(s). A planilha com as linhas a
          corrigir traz todos.
        </p>
      )}
    </div>
  );
}
