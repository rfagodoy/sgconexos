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
 *
 * 1.1.15: e a quem está importando, que até então ficava preso no diálogo com
 * uma barra fina no rodapé. O cartão cobre a carga inteira de quem importa: o
 * ENVIO (com o % do arquivo subindo), a LEITURA (linhas lidas), a aplicação e,
 * no fim, o RESULTADO, com o atalho para a Auditoria.
 */
import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Circle,
  FileSpreadsheet,
  Loader2,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { FASE_LEITURA, ORDEM_ETAPAS, fracaoDaAplicacao } from "@/lib/conexos/etapas-importacao";

export interface TravaParaCartao {
  travada: boolean;
  texto: string;
  porQuem?: string;
  importId?: string;
  status?: string;
  desde?: string;
  minha?: boolean;
}

/** O envio da MINHA planilha, que só o navegador acompanha (1.1.15). */
export interface EnvioParaCartao {
  nome: string;
  /** Bytes. */
  tamanho: number;
  enviados: number;
}

/** O que a MINHA carga fez, para o cartão de conclusão (1.1.15). */
export interface ConclusaoParaCartao {
  conexos: number;
  atualizados: number;
  /** Linhas com ID iguais ao banco: nada a gravar nem a registrar (1.2.2). */
  semMudanca: number;
  camposAtualizados: number;
  produtos: number;
  pessoas: number;
  ignorados: number;
  idsDesconhecidos: number;
  segundos: number;
}

interface Andamento {
  fase: string;
  feitas?: number;
  total?: number;
}

/** De quanto em quanto tempo o cartão pergunta a etapa ao servidor. */
const INTERVALO_ANDAMENTO_MS = 3000;

const fmt = (numero: number) => numero.toLocaleString("pt-BR");
const mb = (bytes: number) =>
  (bytes / 1024 / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 });

function fmtDuracao(seg: number): string {
  if (seg < 60) return `${seg}s`;
  const minutos = Math.floor(seg / 60);
  const segundos = seg % 60;
  return minutos < 60
    ? `${minutos}min ${String(segundos).padStart(2, "0")}s`
    : `${Math.floor(minutos / 60)}h ${minutos % 60}min`;
}

/** Anel de progresso. Sem `fracao`, gira (etapa sem contagem). */
function Anel({ fracao, tamanho = 18 }: { fracao: number | null; tamanho?: number }) {
  if (fracao === null)
    return (
      <Loader2
        className="shrink-0 animate-spin text-primary"
        style={{ width: tamanho, height: tamanho }}
      />
    );
  const raio = 7;
  const circunferencia = 2 * Math.PI * raio;
  return (
    <svg
      width={tamanho}
      height={tamanho}
      viewBox="0 0 18 18"
      className="shrink-0 -rotate-90"
      aria-hidden="true"
    >
      <circle cx="9" cy="9" r={raio} fill="none" strokeWidth="2.5" className="stroke-muted" />
      <circle
        cx="9"
        cy="9"
        r={raio}
        fill="none"
        strokeWidth="2.5"
        strokeLinecap="round"
        className="stroke-primary transition-[stroke-dashoffset] duration-500"
        strokeDasharray={circunferencia}
        strokeDashoffset={circunferencia * (1 - fracao)}
      />
    </svg>
  );
}

function Barra({ pct, indeterminada }: { pct: number | null; indeterminada?: boolean }) {
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
      <div
        className={cn(
          "h-full rounded-full bg-primary transition-[width] duration-500",
          indeterminada && "animate-pulse opacity-40",
        )}
        style={{ width: `${indeterminada ? 100 : (pct ?? 0)}%` }}
      />
    </div>
  );
}

export function CartaoImportacao({
  trava,
  oculto,
  envio,
  conclusao,
  onRetomar,
  onDescartar,
  onVerAuditoria,
  onFecharConclusao,
}: {
  trava: TravaParaCartao | null;
  /** O diálogo de conferência está aberto: ele já mostra tudo isto. */
  oculto: boolean;
  envio?: EnvioParaCartao | null;
  conclusao?: ConclusaoParaCartao | null;
  onRetomar: () => void;
  onDescartar: () => void;
  onVerAuditoria?: () => void;
  onFecharConclusao?: () => void;
}) {
  const status = trava?.travada ? trava.status : undefined;
  const importId = trava?.importId;
  const aplicando = status === "APLICANDO";
  const lendo = status === "LENDO";
  // A minha planilha já chegou inteira e o servidor está lendo: o cartão passa
  // do % do envio para as linhas lidas.
  const envioCompleto = !!envio && envio.enviados >= envio.tamanho;

  const [andamento, setAndamento] = useState<Andamento | null>(null);
  useEffect(() => {
    setAndamento(null);
    if (!(aplicando || lendo) || !importId || oculto) return;
    let vivo = true;
    const ler = async () => {
      try {
        const { andamentoImportacao } = await import("@/lib/conexos/import-actions");
        const resposta = await andamentoImportacao({ data: { importId } });
        if (vivo && resposta.andamento) setAndamento(resposta.andamento);
      } catch {
        // Uma consulta que falhou não decide nada: a próxima tenta de novo, e
        // o fim da carga chega pelo canal de eventos, não por aqui.
      }
    };
    void ler();
    const intervalo = setInterval(() => void ler(), INTERVALO_ANDAMENTO_MS);
    return () => {
      vivo = false;
      clearInterval(intervalo);
    };
  }, [aplicando, lendo, importId, oculto]);

  // Minimizar vale para a situação em que foi feito. Quando a carga muda de
  // estado (passa a aguardar conferência, falha), o cartão reabre sozinho:
  // é justamente quando há algo novo a ler.
  const chave = conclusao
    ? "concluida"
    : envio && !envioCompleto
      ? "envio"
      : `${importId ?? ""}:${status ?? ""}`;
  const [minimizadoEm, setMinimizadoEm] = useState<string | null>(null);
  const minimizado = minimizadoEm === chave;

  if (oculto) return null;

  // ── Situação a mostrar ────────────────────────────────────────────────────
  type Vista = "concluida" | "envio" | "leitura" | "aplicando" | "erro" | "aguarda" | "outro";
  let vista: Vista;
  if (conclusao) vista = "concluida";
  else if (envio && !envioCompleto) vista = "envio";
  else if (lendo || (envio && envioCompleto)) vista = "leitura";
  else if (!trava?.travada) return null;
  else if (status === "ERRO_APLICACAO") vista = "erro";
  else if (aplicando) vista = "aplicando";
  else if (trava.minha && status === "PRONTA") vista = "aguarda";
  else vista = "outro";

  const minha = !!envio || !!conclusao || !!trava?.minha;
  // Carga sendo DESFEITA (1.4.33): o desfazer segura a trava, e `porQuem` já
  // traz quem pediu ("Fulano (desfazendo uma carga)").
  const quem =
    status === "DESFAZENDO"
      ? `Importação sendo desfeita por ${(trava?.porQuem ?? "outro usuário").replace(" (desfazendo uma carga)", "")}`
      : minha
        ? "Sua importação"
        : `Importação de ${trava?.porQuem ?? "outro usuário"}`;
  const hora = trava?.desde
    ? new Date(trava.desde).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
    : null;

  const fracao =
    vista === "envio" && envio
      ? envio.tamanho > 0
        ? Math.min(1, envio.enviados / envio.tamanho)
        : null
      : vista === "aplicando" && andamento
        ? fracaoDaAplicacao(andamento.fase, andamento.feitas, andamento.total)
        : null;
  const pct = fracao === null ? null : Math.round(fracao * 100);
  const linhasLidas =
    vista === "leitura" && andamento?.fase === FASE_LEITURA ? (andamento.feitas ?? 0) : 0;

  const titulo =
    vista === "concluida"
      ? "Importação concluída"
      : vista === "erro"
        ? "Importação interrompida"
        : vista === "aguarda"
          ? "Sua importação aguarda conferência"
          : quem;

  const icone = (grande: boolean) => {
    const cls = grande ? "mt-0.5 h-[18px] w-[18px] shrink-0" : "h-4 w-4";
    if (vista === "concluida")
      return <CheckCircle2 className={cn(cls, "text-emerald-600 dark:text-emerald-400")} />;
    if (vista === "erro") return <AlertTriangle className={cn(cls, "text-destructive")} />;
    if (vista === "envio")
      return pct === null ? (
        <Upload className={cn(cls, "text-primary")} />
      ) : (
        <Anel fracao={fracao} />
      );
    if (vista === "aplicando" || vista === "leitura") return <Anel fracao={fracao} />;
    return <FileSpreadsheet className={cn(cls, "text-primary")} />;
  };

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
          vista === "erro" && "border-destructive/50 text-destructive",
        )}
        aria-label={`${titulo}. Mostrar detalhes`}
      >
        {icone(false)}
        {vista === "erro"
          ? "Interrompida"
          : vista === "concluida"
            ? "Concluída"
            : pct !== null
              ? `${pct}%`
              : vista === "leitura"
                ? "Lendo"
                : vista === "aguarda"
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
        vista === "erro" && "border-destructive/50",
      )}
    >
      <header className="flex items-start gap-2.5">
        {icone(true)}
        <div className="min-w-0 flex-1">
          <p className="leading-tight font-semibold">{titulo}</p>
          {vista === "envio" && envio ? (
            <p className="mt-0.5 truncate text-[11px] text-muted-foreground" title={envio.nome}>
              Enviando {envio.nome}
            </p>
          ) : vista === "concluida" && conclusao ? (
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              Levou {fmtDuracao(conclusao.segundos)}
            </p>
          ) : (
            hora && <p className="mt-0.5 text-[11px] text-muted-foreground">Começou às {hora}</p>
          )}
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

      {vista === "envio" && envio && (
        <>
          <Barra pct={pct} />
          <p className="text-xs text-muted-foreground tabular-nums">
            {mb(envio.enviados)} de {mb(envio.tamanho)} MB enviados
          </p>
        </>
      )}

      {vista === "leitura" && (
        <>
          <Barra pct={null} indeterminada />
          <p className="text-xs text-muted-foreground tabular-nums">
            {minha
              ? "Lendo a planilha no servidor"
              : `${trava?.porQuem} está enviando uma planilha`}
            {linhasLidas > 0 ? ` · ${fmt(linhasLidas)} linhas lidas` : "…"}
          </p>
          {minha && (
            <p className="text-[11px] text-muted-foreground">
              A conferência abre sozinha quando a leitura terminar.
            </p>
          )}
        </>
      )}

      {vista === "erro" && (
        <p className="text-xs leading-relaxed text-muted-foreground">{trava?.texto}</p>
      )}

      {vista === "aguarda" && (
        <p className="text-xs leading-relaxed text-muted-foreground">
          A planilha já foi lida. Abra a conferência para aplicar ou descarte a carga.
        </p>
      )}

      {vista === "outro" && (
        <p className="text-xs leading-relaxed text-muted-foreground">
          {trava?.porQuem} está conferindo a planilha antes de aplicar
        </p>
      )}

      {vista === "aplicando" && (
        <>
          <Barra pct={pct} />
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
                        <span className="ml-1 font-normal text-muted-foreground tabular-nums">
                          · {fmt(andamento.feitas)}
                          {andamento.total ? ` de ${fmt(andamento.total)}` : ""}
                        </span>
                      )}
                  </span>
                </li>
              );
            })}
          </ol>
          <p className="text-[11px] text-muted-foreground">
            {minha
              ? "Você pode continuar usando a tela enquanto isso."
              : "O botão Importar volta quando esta carga terminar."}
          </p>
        </>
      )}

      {vista === "concluida" && conclusao && (
        <>
          <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-xs tabular-nums">
            {(
              [
                ["Conexos criados", conclusao.conexos],
                ["Conexos atualizados", conclusao.atualizados],
                ["Conexos sem mudança", conclusao.semMudanca],
                ["Obras novas", conclusao.produtos],
                ["Pessoas novas", conclusao.pessoas],
                ["Linhas ignoradas", conclusao.ignorados],
                ["Linhas com ID novo de fora", conclusao.idsDesconhecidos],
              ] as const
            )
              .filter(([rotulo, quantidade]) => quantidade > 0 || rotulo === "Conexos criados")
              .map(([rotulo, quantidade]) => (
                <div key={rotulo} className="contents">
                  <dt className="text-muted-foreground">{rotulo}</dt>
                  <dd className="text-right font-semibold">{fmt(quantidade)}</dd>
                </div>
              ))}
          </dl>
          {conclusao.atualizados > 0 && (
            <p className="text-[11px] text-muted-foreground">
              {fmt(conclusao.camposAtualizados)} campo(s) alterado(s) nas atualizações.
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={onFecharConclusao}>
              Fechar
            </Button>
            {onVerAuditoria && (
              <Button size="sm" onClick={onVerAuditoria}>
                Ver na Auditoria
              </Button>
            )}
          </div>
        </>
      )}

      {vista === "aguarda" && (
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
