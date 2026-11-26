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

const posicoes = (quantidade: number) =>
  quantidade === 1 ? "uma posição" : `${quantidade} posições`;

/** O que um trecho deslocado diz, já desmontado para o cartão. */
function lerBloco(bloco: BlocoDeslocado, colunas: ColunaLayout[]) {
  const porLetra = new Map(colunas.map((coluna) => [coluna.letra, coluna]));
  const de = porLetra.get(bloco.de);
  const ate = porLetra.get(bloco.ate);
  const vazia = bloco.vazia ? (porLetra.get(bloco.vazia) ?? null) : null;
  const ini = de?.indice ?? 0;
  const fim = ate?.indice ?? ini;
  const quantidade = fim - ini + 1;
  const deslocamento = bloco.deslocamento;
  // A coluna que deveria ter o conteúdo que foi parar no começo do trecho.
  const origem = colunas[ini - deslocamento] ?? null;

  const letras = quantidade === 1 ? bloco.de : `${bloco.de}–${bloco.ate}`;
  const lado = deslocamento > 0 ? "à direita" : "à esquerda";
  const titulo = vazia
    ? `"${vazia.rotulo}" ficou vazia: ${quantidade === 1 ? "o conteúdo dela está" : `${quantidade} colunas estão`} ${posicoes(Math.abs(deslocamento))} ${lado}`
    : `"${de?.rotulo ?? bloco.de}" recebeu o conteúdo de "${origem?.rotulo ?? "outra coluna"}"`;
  const alvo = quantidade === 1 ? `a coluna ${bloco.de}` : `as colunas ${bloco.de} a ${bloco.ate}`;
  const sentido = deslocamento > 0 ? "esquerda" : "direita";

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
    passo: `${posicoes(Math.abs(deslocamento))} para a ${sentido}`,
    origem: origem?.letra ?? null,
    varias: quantidade > 1,
    celulas,
    texto: bloco.texto,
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
        const coluna = colunas[i];
        if (!coluna) return null;
        const vazia = coluna.preenchidos === 0;
        const fora = coluna.situacao === "deslocada";
        return (
          <div
            key={coluna.indice}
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
                coluna.situacao === "certa" &&
                  "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
              )}
            >
              {coluna.letra}
            </span>
            <span className="truncate px-2 pt-1 font-medium" title={coluna.rotulo}>
              {coluna.rotulo}
            </span>
            <span
              className={cn(
                "truncate px-2 pt-0.5 pb-1.5 font-mono text-[10.5px] text-muted-foreground",
                vazia && "font-sans italic",
                vazia && fora && "text-destructive",
              )}
              title={coluna.exemplo ?? undefined}
            >
              {vazia ? "vazia" : (coluna.exemplo ?? "—")}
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
          {linhas.map((coluna) => {
            const estilo = SITUACAO[coluna.situacao];
            const destaque = coluna.situacao === "deslocada" || coluna.situacao === "confira";
            return (
              <tr
                key={coluna.indice}
                className={cn(
                  "border-t",
                  coluna.situacao === "deslocada" && "bg-destructive/[0.04]",
                )}
              >
                <td className="whitespace-nowrap px-3 py-1.5">
                  <span className="mr-1.5 font-mono text-muted-foreground">{coluna.letra}</span>
                  <span className={cn(destaque && "font-medium")}>{coluna.rotulo}</span>
                </td>
                <td className="whitespace-nowrap px-3 py-1.5 text-muted-foreground">
                  {coluna.esperadoNome ?? "qualquer texto"}
                </td>
                <td className="whitespace-nowrap px-3 py-1.5">
                  {coluna.preenchidos === 0 ? (
                    <span className="text-muted-foreground">vazia</span>
                  ) : (
                    (coluna.encontradoNome ?? "—")
                  )}
                </td>
                <td className="max-w-[16rem] truncate px-3 py-1.5 font-mono text-[11px] text-muted-foreground">
                  {coluna.exemplo ?? "—"}
                </td>
                <td className="whitespace-nowrap px-3 py-1.5 text-right">
                  <span
                    className={cn("rounded px-1.5 py-0.5 text-[11px] font-medium", estilo.classe)}
                  >
                    {estilo.rotulo}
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
    setAbertos((anteriores) => {
      const novos = new Set(anteriores);
      if (novos.has(i)) novos.delete(i);
      else novos.add(i);
      return novos;
    });

  // O detalhe mostra as colunas com problema e as vizinhas delas: o
  // deslocamento só se entende vendo a coluna do lado.
  const marcadas = new Set<number>();
  for (const coluna of layout.colunas)
    if (coluna.situacao === "deslocada" || coluna.situacao === "confira")
      for (const j of [coluna.indice - 1, coluna.indice, coluna.indice + 1]) marcadas.add(j);
  const linhas = layout.colunas.filter((coluna) => marcadas.has(coluna.indice) && coluna.campo);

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
        {layout.blocos.map((bloco, i) => {
          const trecho = lerBloco(bloco, layout.colunas);
          const aberto = abertos.has(i);
          return (
            <div
              key={`${bloco.de}${bloco.ate}`}
              className={cn(
                "rounded-lg border bg-card transition-colors",
                aberto && "border-destructive/40",
              )}
            >
              <button
                type="button"
                onClick={() => alternar(i)}
                aria-expanded={aberto}
                title={trecho.texto}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-[13px] hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <span className="shrink-0 rounded-md bg-destructive/10 px-1.5 py-0.5 font-mono text-xs font-bold text-destructive">
                  {trecho.letras}
                </span>
                <span className="min-w-0 flex-1">{trecho.titulo}</span>
                <ChevronRight
                  className={cn(
                    "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
                    aberto && "rotate-90",
                  )}
                />
              </button>
              {aberto && (
                <div className="grid gap-2.5 px-3 pb-3">
                  <Regua indices={trecho.celulas} colunas={layout.colunas} />
                  <p className="flex items-start gap-2 rounded-md bg-primary/5 px-2.5 py-2 text-[12.5px]">
                    <MoveHorizontal className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <span>
                      Na planilha, mova{" "}
                      <b className="font-semibold text-primary">
                        {trecho.alvo} {trecho.passo}
                      </b>
                      {trecho.origem && (
                        <>
                          , de volta para <span className="font-mono">{trecho.origem}</span>
                          {trecho.varias ? " em diante" : ""}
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
              {layout.confira.map((coluna) => (
                <li
                  key={coluna.indice}
                  className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-3 py-2 text-[12.5px]"
                >
                  <span className="font-mono text-xs font-bold text-amber-700 dark:text-amber-400">
                    {coluna.letra}
                  </span>
                  <span className="font-medium">{coluna.rotulo}</span>
                  <span className="text-muted-foreground">
                    deveria ter {coluna.esperadoNome ?? "texto"}, veio{" "}
                    {coluna.encontradoNome ?? "outro formato"}
                  </span>
                  {coluna.exemplo && (
                    <span className="max-w-full truncate font-mono text-[11px] text-muted-foreground">
                      “{coluna.exemplo}”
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
            onClick={() => setDetalhe((anterior) => !anterior)}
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
