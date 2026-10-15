/**
 * O aviso de importação da tela de Conexos, num cartão flutuante (1.1.14).
 *
 * Até a 1.1.13 os avisos "Importação em andamento" e "Sua importação aguarda
 * conferência" entravam DENTRO da pílula de ferramentas: ela alargava, quebrava
 * de linha e empurrava a grade para baixo, e tudo pulava de volta quando a
 * carga terminava. Aqui eles saem do fluxo da página. O cabeçalho não muda de
 * tamanho com importação nenhuma.
 *
 * O cartão também passa a mostrar o ANDAMENTO a quem só está olhando. Antes só
 * quem importava via a etapa, dentro do diálogo de conferência.
 */
import { useEffect, useState } from "react";
import { AlertTriangle, Check, ChevronDown, Circle, FileSpreadsheet, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ORDEM_ETAPAS, fracaoDaAplicacao } from "@/lib/conexos/etapas-importacao";

export interface TravaParaCartao {
  travada: boolean;
  texto: string;
  porQuem?: string;
  importId?: string;
  status?: string;
  desde?: string;
  minha?: boolean;
}

interface Andamento {
  fase: string;
  feitas?: number;
  total?: number;
}

/** De quanto em quanto tempo o cartão pergunta a etapa ao servidor. */
const INTERVALO_ANDAMENTO_MS = 3000;

const fmt = (n: number) => n.toLocaleString("pt-BR");

/** Anel de progresso. Sem `fracao`, gira (etapa sem contagem). */
function Anel({ fracao, tamanho = 18 }: { fracao: number | null; tamanho?: number }) {
  if (fracao === null)
    return (
      <Loader2
        className="shrink-0 animate-spin text-primary"
        style={{ width: tamanho, height: tamanho }}
      />
    );
  const r = 7;
  const c = 2 * Math.PI * r;
  return (
    <svg
      width={tamanho}
      height={tamanho}
      viewBox="0 0 18 18"
      className="shrink-0 -rotate-90"
      aria-hidden="true"
    >
      <circle cx="9" cy="9" r={r} fill="none" strokeWidth="2.5" className="stroke-muted" />
      <circle
        cx="9"
        cy="9"
        r={r}
        fill="none"
        strokeWidth="2.5"
        strokeLinecap="round"
        className="stroke-primary transition-[stroke-dashoffset] duration-500"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - fracao)}
      />
    </svg>
  );
}

export function CartaoImportacao({
  trava,
  oculto,
  onRetomar,
  onDescartar,
}: {
  trava: TravaParaCartao | null;
  /** O diálogo de conferência está aberto: ele já mostra tudo isto. */
  oculto: boolean;
  onRetomar: () => void;
  onDescartar: () => void;
}) {
  const status = trava?.travada ? trava.status : undefined;
  const importId = trava?.importId;
  const aplicando = status === "APLICANDO";

  const [andamento, setAndamento] = useState<Andamento | null>(null);
  useEffect(() => {
    setAndamento(null);
    if (!aplicando || !importId || oculto) return;
    let vivo = true;
    const ler = async () => {
      try {
        const { andamentoImportacao } = await import("@/lib/conexos/import-actions");
        const a = await andamentoImportacao({ data: { importId } });
        if (vivo && a.andamento) setAndamento(a.andamento);
      } catch {
        // Uma consulta que falhou não decide nada: a próxima tenta de novo, e
        // o fim da carga chega pelo canal de eventos, não por aqui.
      }
    };
    void ler();
    const t = setInterval(() => void ler(), INTERVALO_ANDAMENTO_MS);
    return () => {
      vivo = false;
      clearInterval(t);
    };
  }, [aplicando, importId, oculto]);

  // Minimizar vale para a situação em que foi feito. Quando a carga muda de
  // estado (passa a aguardar conferência, falha), o cartão reabre sozinho:
  // é justamente quando há algo novo a ler.
  const chave = `${importId ?? ""}:${status ?? ""}`;
  const [minimizadoEm, setMinimizadoEm] = useState<string | null>(null);
  const minimizado = minimizadoEm === chave;

  if (!trava?.travada || oculto) return null;
  // A minha planilha ainda subindo: o aviso de envio da própria tela já fala disso.
  if (trava.minha && status === "LENDO") return null;

  const erro = status === "ERRO_APLICACAO";
  const aguardaMinha = trava.minha && status === "PRONTA";
  const quem = trava.minha ? "Sua importação" : `Importação de ${trava.porQuem ?? "outro usuário"}`;
  const hora = trava.desde
    ? new Date(trava.desde).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
    : null;

  const fracao =
    aplicando && andamento
      ? fracaoDaAplicacao(andamento.fase, andamento.feitas, andamento.total)
      : null;
  const pct = fracao === null ? null : Math.round(fracao * 100);

  const titulo = erro
    ? "Importação interrompida"
    : aguardaMinha
      ? "Sua importação aguarda conferência"
      : quem;

  const subtitulo = erro
    ? null
    : aplicando
      ? (andamento?.fase ?? "Iniciando…")
      : status === "LENDO"
        ? `${trava.porQuem} está enviando uma planilha`
        : aguardaMinha
          ? "A planilha já foi lida. Abra a conferência para aplicar ou descarte a carga."
          : `${trava.porQuem} está conferindo a planilha antes de aplicar`;

  // ⚠️ `fixed` com fundo OPACO (`bg-card`): por baixo passa a grade, e fundo
  // translúcido aqui embaralharia o texto — ver `check:sobreposicao`.
  // `bottom-[4.75rem]` deixa livre o rodapé da grade: colado no canto, o
  // cartão minimizado cobria o botão "Próxima" da paginação.
  if (minimizado)
    return (
      <button
        type="button"
        onClick={() => setMinimizadoEm(null)}
        className={cn(
          "fixed right-4 bottom-[4.75rem] z-40 flex items-center gap-2 rounded-full border bg-card py-1.5 pr-3 pl-2 text-xs font-medium shadow-lg",
          "transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          erro && "border-destructive/50 text-destructive",
        )}
        aria-label={`${titulo}. Mostrar detalhes`}
      >
        {erro ? (
          <AlertTriangle className="h-4 w-4" />
        ) : aplicando ? (
          <Anel fracao={fracao} />
        ) : (
          <FileSpreadsheet className="h-4 w-4 text-primary" />
        )}
        {erro
          ? "Interrompida"
          : pct !== null
            ? `${pct}%`
            : aguardaMinha
              ? "Aguarda conferência"
              : "Importação"}
      </button>
    );

  return (
    <section
      role="status"
      aria-live="polite"
      aria-label={titulo}
      className={cn(
        "fixed right-4 bottom-[4.75rem] z-40 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-3 rounded-xl border bg-card p-4 text-sm shadow-xl",
        "animate-in fade-in slide-in-from-bottom-2 duration-200",
        erro && "border-destructive/50",
      )}
    >
      <header className="flex items-start gap-2.5">
        {erro ? (
          <AlertTriangle className="mt-0.5 h-[18px] w-[18px] shrink-0 text-destructive" />
        ) : aplicando ? (
          <Anel fracao={fracao} />
        ) : (
          <FileSpreadsheet className="mt-0.5 h-[18px] w-[18px] shrink-0 text-primary" />
        )}
        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-tight">{titulo}</p>
          {hora && <p className="mt-0.5 text-[11px] text-muted-foreground">Começou às {hora}</p>}
        </div>
        {pct !== null && <span className="text-sm font-semibold tabular-nums">{pct}%</span>}
        <Button
          variant="ghost"
          size="icon"
          className="-mt-1 -mr-2 h-7 w-7 shrink-0 text-muted-foreground"
          onClick={() => setMinimizadoEm(chave)}
          aria-label="Minimizar"
          title="Minimizar"
        >
          <ChevronDown className="h-4 w-4" />
        </Button>
      </header>

      {erro ? (
        <p className="text-xs leading-relaxed text-muted-foreground">{trava.texto}</p>
      ) : (
        subtitulo &&
        !aplicando && <p className="text-xs leading-relaxed text-muted-foreground">{subtitulo}</p>
      )}

      {aplicando && (
        <>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-500"
              style={{ width: `${pct ?? 0}%` }}
            />
          </div>
          <ol className="flex flex-col gap-1 text-xs">
            {ORDEM_ETAPAS.map((etapa, i) => {
              const atual = andamento ? ORDEM_ETAPAS.indexOf(andamento.fase) : -1;
              const estado = i < atual ? "feita" : i === atual ? "atual" : "falta";
              return (
                <li
                  key={etapa}
                  className={cn(
                    "flex items-start gap-2",
                    estado === "feita" && "text-muted-foreground",
                    estado === "falta" && "text-muted-foreground/60",
                    estado === "atual" && "font-medium text-foreground",
                  )}
                >
                  {estado === "feita" ? (
                    <Check className="mt-px h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  ) : estado === "atual" ? (
                    <Loader2 className="mt-px h-3.5 w-3.5 shrink-0 animate-spin text-primary" />
                  ) : (
                    <Circle className="mt-px h-3.5 w-3.5 shrink-0" />
                  )}
                  <span className="min-w-0">
                    {etapa}
                    {estado === "atual" &&
                      andamento?.feitas !== undefined &&
                      andamento.feitas > 0 && (
                        <span className="ml-1 font-normal tabular-nums text-muted-foreground">
                          · {fmt(andamento.feitas)}
                          {andamento.total ? ` de ${fmt(andamento.total)}` : ""}
                        </span>
                      )}
                  </span>
                </li>
              );
            })}
          </ol>
          {!trava.minha && (
            <p className="text-[11px] text-muted-foreground">
              O botão Importar volta quando esta carga terminar.
            </p>
          )}
        </>
      )}

      {aguardaMinha && (
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={onDescartar}>
            Descartar
          </Button>
          <Button size="sm" onClick={onRetomar}>
            Retomar conferência
          </Button>
        </div>
      )}
    </section>
  );
}
