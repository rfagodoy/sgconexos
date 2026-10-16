/**
 * Etapa "Layout da planilha" da importação (1.1.14).
 *
 * Aparece ANTES da conferência, e só quando o assistente achou algo: coluna
 * fora do lugar (bloqueia) ou coluna com conteúdo de outro formato (confira).
 * Planilha boa vai direto para a conferência, sem passo a mais.
 *
 * A análise vem pronta do servidor (`layout-planilha.ts`); aqui só se mostra.
 *
 * 1.1.15: a tela era uma caixa vermelha com um parágrafo longo por trecho e
 * uma tabela de vizinhas embaixo — com três trechos, ninguém sabia por onde
 * começar. Agora uma frase diz quantos são, cada trecho vira um CARTÃO com a
 * régua de colunas (como o usuário vê no Excel) e a ação escrita, e a tabela
 * coluna a coluna fica recolhida para quem quiser o detalhe.
 * O import é só de TIPO, para não trazer `columns-sql` para o navegador.
 */
import { useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Columns3,
  MoveHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { AnaliseLayout, BlocoDeslocado, ColunaLayout } from "@/lib/conexos/layout-planilha";

/** A etapa só existe quando há o que mostrar. */
export function temEtapaLayout(layout: AnaliseLayout | null | undefined): boolean {
  return !!layout && (layout.blocos.length > 0 || layout.confira.length > 0);
}

/** Os passos da importação, no cabeçalho do diálogo. */
export function PassosImportacao({ atual }: { atual: "layout" | "conferencia" }) {
  const passos = [
    ["layout", "Layout da planilha"],
    ["conferencia", "Conferência"],
  ] as const;
  return (
    <ol className="flex flex-wrap items-center gap-1.5 text-xs" aria-label="Passos da importação">
      {passos.map(([id, rotulo], i) => {
        const feito = atual === "conferencia" && id === "layout";
        const ativo = atual === id;
        return (
          <li key={id} className="flex items-center gap-1.5">
            {i > 0 && <span className="h-px w-4 bg-border" aria-hidden="true" />}
            <span
              aria-current={ativo ? "step" : undefined}
              className={cn(
                "flex items-center gap-1 rounded-full border px-2.5 py-1",
                ativo && "border-primary bg-primary font-medium text-primary-foreground",
                feito &&
                  "border-transparent bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
                !ativo && !feito && "text-muted-foreground",
              )}
            >
              {feito ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : (
                <span className="tabular-nums">{i + 1}</span>
              )}
              {rotulo}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

const SITUACAO: Record<ColunaLayout["situacao"], { rotulo: string; classe: string }> = {
  deslocada: { rotulo: "Fora do lugar", classe: "bg-destructive/10 text-destructive" },
  confira: { rotulo: "Confira", classe: "bg-amber-500/15 text-amber-700 dark:text-amber-400" },
  certa: { rotulo: "Certa", classe: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" },
  vazia: { rotulo: "Vazia", classe: "bg-muted text-muted-foreground" },
  "sem-regra": { rotulo: "Texto livre", classe: "bg-muted text-muted-foreground" },
};

/** Acima disto a régua mostra as pontas e um "…" no meio. */
const MAX_CELULAS = 6;

const posicoes = (n: number) => (n === 1 ? "uma posição" : `${n} posições`);

/** O que um trecho deslocado diz, já desmontado para o cartão. */
function lerBloco(b: BlocoDeslocado, colunas: ColunaLayout[]) {
  const porLetra = new Map(colunas.map((c) => [c.letra, c]));
  const de = porLetra.get(b.de);
  const ate = porLetra.get(b.ate);
  const vazia = b.vazia ? (porLetra.get(b.vazia) ?? null) : null;
  const ini = de?.indice ?? 0;
  const fim = ate?.indice ?? ini;
  const n = fim - ini + 1;
  const k = b.deslocamento;
  // A coluna que deveria ter o conteúdo que foi parar no começo do trecho.
  const origem = colunas[ini - k] ?? null;

  const letras = n === 1 ? b.de : `${b.de}–${b.ate}`;
  const lado = k > 0 ? "à direita" : "à esquerda";
  const titulo = vazia
    ? `"${vazia.rotulo}" ficou vazia: ${n === 1 ? "o conteúdo dela está" : `${n} colunas estão`} ${posicoes(Math.abs(k))} ${lado}`
    : `"${de?.rotulo ?? b.de}" recebeu o conteúdo de "${origem?.rotulo ?? "outra coluna"}"`;
  const alvo = n === 1 ? `a coluna ${b.de}` : `as colunas ${b.de} a ${b.ate}`;
  const sentido = k > 0 ? "esquerda" : "direita";

  // A régua: o trecho, a coluna que ficou vazia e uma vizinha de cada lado,
  // quando cabem. Trecho comprido mostra só as pontas.
  let lo = Math.min(ini, vazia?.indice ?? ini);
  let hi = Math.max(fim, vazia?.indice ?? fim);
  if (hi - lo + 1 <= MAX_CELULAS - 2) {
    lo = Math.max(0, lo - 1);
    hi = Math.min(colunas.length - 1, hi + 1);
  }
  const celulas: (number | "…")[] = [];
  if (hi - lo + 1 > MAX_CELULAS) celulas.push(lo, lo + 1, "…", hi - 1, hi);
  else for (let i = lo; i <= hi; i++) celulas.push(i);

  return {
    letras,
    titulo,
    alvo,
    passo: `${posicoes(Math.abs(k))} para a ${sentido}`,
    origem: origem?.letra ?? null,
    varias: n > 1,
    celulas,
    texto: b.texto,
  };
}

function Regua({ indices, colunas }: { indices: (number | "…")[]; colunas: ColunaLayout[] }) {
  return (
    <div className="flex w-max max-w-full overflow-x-auto rounded-md border">
      {indices.map((i, pos) => {
        if (i === "…")
          return (
            <div
              key={`r${pos}`}
              className="flex items-center border-r px-2 text-muted-foreground last:border-r-0"
            >
              …
            </div>
          );
        const c = colunas[i];
        if (!c) return null;
        const vazia = c.preenchidos === 0;
        const fora = c.situacao === "deslocada";
        return (
          <div
            key={c.indice}
            className={cn(
              "grid w-32 shrink-0 border-r text-[11.5px] last:border-r-0",
              fora && !vazia && "shadow-[inset_0_-2px_0_var(--destructive)]",
              fora && vazia && "bg-destructive/[0.06]",
            )}
          >
            <span
              className={cn(
                "bg-muted px-2 py-0.5 text-center font-mono text-[11px] font-bold text-muted-foreground",
                fora && "bg-destructive/10 text-destructive",
                c.situacao === "certa" &&
                  "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
              )}
            >
              {c.letra}
            </span>
            <span className="truncate px-2 pt-1 font-medium" title={c.rotulo}>
              {c.rotulo}
            </span>
            <span
              className={cn(
                "truncate px-2 pt-0.5 pb-1.5 font-mono text-[10.5px] text-muted-foreground",
                vazia && "font-sans italic",
                vazia && fora && "text-destructive",
              )}
              title={c.exemplo ?? undefined}
            >
              {vazia ? "vazia" : (c.exemplo ?? "—")}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** A tabela coluna a coluna de antes, agora recolhida por padrão. */
function TabelaDetalhe({ linhas }: { linhas: ColunaLayout[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-xs">
        <thead className="bg-muted/40 text-left text-muted-foreground">
          <tr>
            <th className="px-3 py-2 font-medium">Coluna</th>
            <th className="px-3 py-2 font-medium">Deveria ter</th>
            <th className="px-3 py-2 font-medium">Encontrado</th>
            <th className="px-3 py-2 font-medium">Exemplo</th>
            <th className="px-3 py-2 font-medium" />
          </tr>
        </thead>
        <tbody>
          {linhas.map((c) => {
            const s = SITUACAO[c.situacao];
            const destaque = c.situacao === "deslocada" || c.situacao === "confira";
            return (
              <tr
                key={c.indice}
                className={cn("border-t", c.situacao === "deslocada" && "bg-destructive/[0.04]")}
              >
                <td className="whitespace-nowrap px-3 py-1.5">
                  <span className="mr-1.5 font-mono text-muted-foreground">{c.letra}</span>
                  <span className={cn(destaque && "font-medium")}>{c.rotulo}</span>
                </td>
                <td className="whitespace-nowrap px-3 py-1.5 text-muted-foreground">
                  {c.esperadoNome ?? "qualquer texto"}
                </td>
                <td className="whitespace-nowrap px-3 py-1.5">
                  {c.preenchidos === 0 ? (
                    <span className="text-muted-foreground">vazia</span>
                  ) : (
                    (c.encontradoNome ?? "—")
                  )}
                </td>
                <td className="max-w-[16rem] truncate px-3 py-1.5 font-mono text-[11px] text-muted-foreground">
                  {c.exemplo ?? "—"}
                </td>
                <td className="whitespace-nowrap px-3 py-1.5 text-right">
                  <span className={cn("rounded px-1.5 py-0.5 text-[11px] font-medium", s.classe)}>
                    {s.rotulo}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function EtapaLayout({
  layout,
  onContinuar,
  onCancelar,
}: {
  layout: AnaliseLayout;
  onContinuar: () => void;
  onCancelar: () => void;
}) {
  // O primeiro trecho já vem aberto: é por ele que se começa.
  const [abertos, setAbertos] = useState<Set<number>>(() => new Set([0]));
  const [detalhe, setDetalhe] = useState(false);
  const alternar = (i: number) =>
    setAbertos((s) => {
      const n = new Set(s);
      if (n.has(i)) n.delete(i);
      else n.add(i);
      return n;
    });

  // O detalhe mostra as colunas com problema e as vizinhas delas: o
  // deslocamento só se entende vendo a coluna do lado.
  const marcadas = new Set<number>();
  for (const c of layout.colunas)
    if (c.situacao === "deslocada" || c.situacao === "confira")
      for (const j of [c.indice - 1, c.indice, c.indice + 1]) marcadas.add(j);
  const linhas = layout.colunas.filter((c) => marcadas.has(c.indice) && c.campo);

  const nb = layout.blocos.length;
  const nc = layout.confira.length;

  return (
    <>
      <div className="flex-1 space-y-2 overflow-auto px-4 py-2.5">
        {/* A frase-resumo: quantos problemas, e se bloqueiam. */}
        <div className="flex items-start gap-3">
          <span
            className={cn(
              "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold tabular-nums",
              layout.bloqueia
                ? "bg-destructive/10 text-destructive"
                : "bg-amber-500/15 text-amber-700 dark:text-amber-400",
            )}
            aria-hidden="true"
          >
            {layout.bloqueia ? nb : nc}
          </span>
          <div className="min-w-0">
            <p className="text-[15px] leading-snug font-semibold">
              {layout.bloqueia
                ? nb === 1
                  ? "Um trecho da planilha está fora do lugar"
                  : `${nb} trechos da planilha estão fora do lugar`
                : nc === 1
                  ? "Uma coluna tem conteúdo diferente do esperado"
                  : `${nc} colunas têm conteúdo diferente do esperado`}
            </p>
            <p className="text-xs text-muted-foreground">
              {layout.bloqueia
                ? "Importar assim gravaria cada valor no campo errado. Corrija na planilha e importe de novo."
                : "Não impede a importação. Confira antes de continuar: valores no formato errado ficam de fora ou entram como texto."}
            </p>
          </div>
        </div>

        {/* Um cartão por trecho deslocado. */}
        {layout.blocos.map((b, i) => {
          const t = lerBloco(b, layout.colunas);
          const aberto = abertos.has(i);
          return (
            <div
              key={`${b.de}${b.ate}`}
              className={cn(
                "rounded-lg border bg-card transition-colors",
                aberto && "border-destructive/40",
              )}
            >
              <button
                type="button"
                onClick={() => alternar(i)}
                aria-expanded={aberto}
                title={t.texto}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-[13px] hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <span className="shrink-0 rounded-md bg-destructive/10 px-1.5 py-0.5 font-mono text-xs font-bold text-destructive">
                  {t.letras}
                </span>
                <span className="min-w-0 flex-1">{t.titulo}</span>
                <ChevronRight
                  className={cn(
                    "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
                    aberto && "rotate-90",
                  )}
                />
              </button>
              {aberto && (
                <div className="grid gap-2.5 px-3 pb-3">
                  <Regua indices={t.celulas} colunas={layout.colunas} />
                  <p className="flex items-start gap-2 rounded-md bg-primary/5 px-2.5 py-2 text-[12.5px]">
                    <MoveHorizontal className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <span>
                      Na planilha, mova{" "}
                      <b className="font-semibold text-primary">
                        {t.alvo} {t.passo}
                      </b>
                      {t.origem && (
                        <>
                          , de volta para <span className="font-mono">{t.origem}</span>
                          {t.varias ? " em diante" : ""}
                        </>
                      )}
                      .
                    </span>
                  </p>
                </div>
              )}
            </div>
          );
        })}

        {/* "Confira": uma linha por coluna, sem cartão — não bloqueia. */}
        {nc > 0 && (
          <div className="rounded-lg border border-amber-300/60 bg-amber-50/40 dark:border-amber-500/30 dark:bg-amber-950/20">
            {layout.bloqueia && (
              <p className="flex items-center gap-1.5 px-3 pt-2.5 text-xs font-semibold text-amber-700 dark:text-amber-400">
                <AlertTriangle className="h-3.5 w-3.5" />
                Confira também {nc === 1 ? "esta coluna" : `estas ${nc} colunas`} (não impede)
              </p>
            )}
            <ul className="divide-y divide-amber-300/40 dark:divide-amber-500/20">
              {layout.confira.map((c) => (
                <li
                  key={c.indice}
                  className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-3 py-2 text-[12.5px]"
                >
                  <span className="font-mono text-xs font-bold text-amber-700 dark:text-amber-400">
                    {c.letra}
                  </span>
                  <span className="font-medium">{c.rotulo}</span>
                  <span className="text-muted-foreground">
                    deveria ter {c.esperadoNome ?? "texto"}, veio{" "}
                    {c.encontradoNome ?? "outro formato"}
                  </span>
                  {c.exemplo && (
                    <span className="max-w-full truncate font-mono text-[11px] text-muted-foreground">
                      “{c.exemplo}”
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div>
          <button
            type="button"
            onClick={() => setDetalhe((v) => !v)}
            aria-expanded={detalhe}
            className="flex items-center gap-1 rounded text-xs font-medium text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <ChevronRight
              className={cn("h-3.5 w-3.5 transition-transform", detalhe && "rotate-90")}
            />
            Ver o detalhe coluna a coluna ({linhas.length})
          </button>
          {detalhe && (
            <div className="mt-2 space-y-2">
              <TabelaDetalhe linhas={linhas} />
              <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Columns3 className="h-3.5 w-3.5" />
                Conferido pelo nome técnico de cada coluna, em{" "}
                {layout.amostra.toLocaleString("pt-BR")} linhas espalhadas pela planilha. Vale para
                qualquer conjunto e ordem de colunas.
              </p>
            </div>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center justify-between gap-3 border-t bg-muted/30 px-4 py-2">
        <p className="text-xs text-muted-foreground">
          {layout.bloqueia
            ? "Continuar fica bloqueado enquanto houver trecho fora do lugar."
            : "As colunas em “Confira” não impedem a importação."}
        </p>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onCancelar}>
            {layout.bloqueia ? "Cancelar e corrigir a planilha" : "Cancelar"}
          </Button>
          <Button onClick={onContinuar} disabled={layout.bloqueia}>
            Continuar para a conferência
            <ArrowRight className="ml-1 h-4 w-4" />
          </Button>
        </div>
      </div>
    </>
  );
}
