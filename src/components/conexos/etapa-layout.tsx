/**
 * Etapa "Layout da planilha" da importação (1.1.14).
 *
 * Aparece ANTES da conferência, e só quando o assistente achou algo: coluna
 * fora do lugar (bloqueia) ou coluna com conteúdo de outro formato (confira).
 * Planilha boa vai direto para a conferência, sem passo a mais.
 *
 * A análise vem pronta do servidor (`layout-planilha.ts`); aqui só se mostra.
 * O import é só de TIPO, para não trazer `columns-sql` para o navegador.
 */
import { AlertTriangle, ArrowRight, CheckCircle2, Columns3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { AnaliseLayout, ColunaLayout } from "@/lib/conexos/layout-planilha";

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

export function EtapaLayout({
  layout,
  onContinuar,
  onCancelar,
}: {
  layout: AnaliseLayout;
  onContinuar: () => void;
  onCancelar: () => void;
}) {
  // Mostra as colunas com problema e as vizinhas delas: o deslocamento só se
  // entende vendo a coluna do lado.
  const marcadas = new Set<number>();
  for (const c of layout.colunas)
    if (c.situacao === "deslocada" || c.situacao === "confira")
      for (const j of [c.indice - 1, c.indice, c.indice + 1]) marcadas.add(j);
  const linhas = layout.colunas.filter((c) => marcadas.has(c.indice) && c.campo);

  return (
    <>
      <div className="flex-1 space-y-4 overflow-auto px-6 py-4">
        {layout.bloqueia ? (
          <div className="rounded-lg border border-destructive/60 bg-destructive/5 p-3">
            <div className="mb-1 flex items-center gap-2 text-sm font-semibold text-destructive">
              <AlertTriangle className="h-4 w-4" />A planilha tem colunas fora do lugar
            </div>
            {layout.blocos.map((b) => (
              <p key={`${b.de}${b.ate}`} className="text-sm text-foreground/90">
                {b.texto}
              </p>
            ))}
            <p className="mt-2 text-xs text-muted-foreground">
              Importar assim gravaria cada valor no campo errado. Mova as colunas para o lugar na
              planilha e importe de novo.
            </p>
          </div>
        ) : (
          <div className="rounded-lg border border-amber-300/60 bg-amber-50/50 p-3 dark:bg-amber-950/20">
            <div className="mb-1 text-sm font-semibold text-amber-700 dark:text-amber-400">
              {layout.confira.length === 1
                ? "Uma coluna tem conteúdo diferente do esperado"
                : `${layout.confira.length} colunas têm conteúdo diferente do esperado`}
            </div>
            <p className="text-xs text-muted-foreground">
              Não impede a importação. Confira se está certo antes de continuar: valores no formato
              errado ficam de fora ou entram como texto.
            </p>
          </div>
        )}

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
                    className={cn(
                      "border-t",
                      c.situacao === "deslocada" && "bg-destructive/[0.04]",
                    )}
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
                      <span
                        className={cn("rounded px-1.5 py-0.5 text-[11px] font-medium", s.classe)}
                      >
                        {s.rotulo}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <Columns3 className="h-3.5 w-3.5" />
          Conferido pelo nome técnico de cada coluna, em {layout.amostra.toLocaleString(
            "pt-BR",
          )}{" "}
          linhas espalhadas pela planilha. Vale para qualquer conjunto e ordem de colunas.
        </p>
      </div>

      <div className="flex shrink-0 items-center justify-between gap-3 border-t bg-muted/30 px-6 py-4">
        <p className="text-xs text-muted-foreground">
          {layout.bloqueia
            ? "Continuar fica bloqueado enquanto houver coluna fora do lugar."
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
