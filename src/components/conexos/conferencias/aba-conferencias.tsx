/**
 * Conexos › aba Conferências (1.1.15): a conferência com o SharePoint.
 *
 * Desenhada para quem usa o sistema no dia a dia (decisão de 15/10/2026,
 * "Modelo 1 · Passo a passo"): a tela responde, nesta ordem, os números batem?,
 * por que não batem? e o que eu faço? Sem "insumo", sem "Δ"; todo motivo vem
 * com um conexo real de exemplo e o passo a passo para corrigir.
 *
 * À esquerda, o histórico; à direita, a conferência escolhida — ou o começo de
 * uma nova. O andamento chega por consulta a cada 2 s enquanto ela roda.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { FileSpreadsheet, History, Plus, Scale } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Conferencia, ItemHistorico } from "@/lib/conexos/conferencia/acoes";
import { NovaConferencia } from "./nova-conferencia";
import { PerguntaColunas } from "./pergunta-colunas";
import { AndamentoConferencia } from "./andamento-conferencia";
import { ResultadoConferencia } from "./resultado-conferencia";

const EM_ANDAMENTO = new Set(["LENDO", "COMPARANDO"]);

const fmtData = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

export function AbaConferencias() {
  const [lista, setLista] = useState<ItemHistorico[] | null>(null);
  const [selecionada, setSelecionada] = useState<string | null>(null);
  const [conf, setConf] = useState<Conferencia | null>(null);
  const [nova, setNova] = useState(false);
  /** Muda para recarregar a escolhida (depois de responder as colunas). */
  const [versao, setVersao] = useState(0);
  const pedido = useRef(0);

  const recarregarLista = useCallback(async () => {
    const { listarConferencias } = await import("@/lib/conexos/conferencia/acoes");
    const l = await listarConferencias();
    setLista(l);
    return l;
  }, []);

  useEffect(() => {
    void recarregarLista().then((l) => {
      if (l.length) setSelecionada(l[0].id);
      else setNova(true);
    });
  }, [recarregarLista]);

  // Carrega a escolhida e, enquanto ela roda, pergunta de novo a cada 2 s.
  useEffect(() => {
    if (!selecionada || nova) return;
    const meu = ++pedido.current;
    let parar = false;
    let t: ReturnType<typeof setTimeout>;
    const ler = async () => {
      try {
        const { obterConferencia } = await import("@/lib/conexos/conferencia/acoes");
        const c = await obterConferencia({ data: { id: selecionada } });
        if (parar || meu !== pedido.current) return;
        setConf(c);
        if (c && EM_ANDAMENTO.has(c.status)) t = setTimeout(() => void ler(), 2000);
        else if (c) void recarregarLista();
      } catch {
        if (!parar) t = setTimeout(() => void ler(), 4000);
      }
    };
    setConf(null);
    void ler();
    return () => {
      parar = true;
      clearTimeout(t);
    };
  }, [selecionada, nova, versao, recarregarLista]);

  const abrir = (id: string) => {
    setNova(false);
    setSelecionada(id);
  };

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[15rem_1fr] gap-3 max-lg:grid-cols-1">
      <aside className="vidro flex min-h-0 flex-col gap-2 rounded-2xl bg-[var(--vidro-controle)] p-3 print:hidden">
        <Button onClick={() => setNova(true)} className="justify-start" disabled={nova}>
          <Plus className="mr-1 h-4 w-4" /> Nova conferência
        </Button>
        <p className="mt-2 flex items-center gap-1.5 px-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
          <History className="h-3.5 w-3.5" /> Conferências feitas
        </p>
        <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-auto">
          {lista === null ? (
            <p className="px-1 text-xs text-muted-foreground">Carregando…</p>
          ) : lista.length === 0 ? (
            <p className="px-1 text-xs text-muted-foreground">
              Nenhuma ainda. A primeira aparece aqui assim que terminar.
            </p>
          ) : (
            lista.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => abrir(c.id)}
                className={cn(
                  "grid gap-0.5 rounded-lg border bg-card px-2.5 py-2 text-left text-xs transition-colors hover:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  !nova && selecionada === c.id && "border-primary ring-1 ring-primary",
                )}
              >
                <span className="font-semibold">{fmtData(c.criadoEm)}</span>
                <span className="truncate text-muted-foreground" title={c.arquivoNome ?? ""}>
                  {c.alcance === "CARGA"
                    ? `Importação: ${c.cargaNome ?? "—"}`
                    : "Os conexos do sistema"}
                </span>
                <span className="text-muted-foreground">
                  {c.status === "PRONTA"
                    ? c.motivos === 0
                      ? "Tudo bate"
                      : `${c.motivos} ${c.motivos === 1 ? "motivo" : "motivos"}`
                    : c.status === "ERRO"
                      ? "Não terminou"
                      : c.status === "COLUNAS"
                        ? "Aguarda as colunas"
                        : "Conferindo…"}
                </span>
              </button>
            ))
          )}
        </div>
      </aside>

      <main className="min-h-0 overflow-auto">
        {nova ? (
          <NovaConferencia
            onCriada={(id) => {
              void recarregarLista();
              abrir(id);
            }}
            onCancelar={lista?.length ? () => abrir(selecionada ?? lista[0].id) : undefined}
          />
        ) : !conf ? (
          <div className="flex h-40 items-center justify-center text-sm text-muted-foreground">
            <Scale className="mr-2 h-4 w-4" /> Carregando a conferência…
          </div>
        ) : conf.status === "COLUNAS" && conf.colunasPendentes ? (
          <PerguntaColunas
            conferencia={conf}
            onRespondido={() => setVersao((v) => v + 1)}
            onCancelado={() => {
              void recarregarLista().then((l) => (l.length ? abrir(l[0].id) : setNova(true)));
            }}
          />
        ) : EM_ANDAMENTO.has(conf.status) || conf.status === "COLUNAS" ? (
          <AndamentoConferencia conferencia={conf} />
        ) : conf.status === "ERRO" ? (
          <div className="rounded-2xl border border-destructive/40 bg-card p-6 shadow-sm">
            <h3 className="flex items-center gap-2 text-lg font-semibold">
              <FileSpreadsheet className="h-5 w-5 text-destructive" /> A conferência não terminou
            </h3>
            <p className="mt-2 max-w-prose text-sm text-muted-foreground">{conf.mensagem}</p>
            <Button className="mt-4" onClick={() => setNova(true)}>
              Tentar de novo
            </Button>
          </div>
        ) : (
          <ResultadoConferencia conferencia={conf} onAbrir={abrir} />
        )}
      </main>
    </div>
  );
}
