/**
 * Diálogo da importação: a etapa "Layout da planilha" (1.1.14), a
 * conferência e o andamento da aplicação.
 *
 * Saiu de `_app.conexos.tsx` na 1.2 (issue #30). Só desenha: o estado (o
 * resumo, a etapa, a trava) e as ações (aplicar, cancelar) continuam na tela,
 * que é quem conversa com o servidor.
 */
import { CheckCircle2, FileSpreadsheet, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ResumoImportacao } from "@/lib/conexos/import-actions";
import { EtapaLayout, PassosImportacao, temEtapaLayout } from "@/components/conexos/etapa-layout";
import { ConferenciaInconsistencias } from "@/components/conexos/conferencia-inconsistencias";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";

export type EtapaImportacao = "layout" | "conferencia";

export function DialogoImportacao({
  aberto,
  resumo,
  etapa,
  onEtapa,
  aplicando,
  andamento,
  onEncerrar,
  onConfirmar,
}: {
  aberto: boolean;
  resumo: ResumoImportacao | null;
  etapa: EtapaImportacao;
  onEtapa: (e: EtapaImportacao) => void;
  aplicando: boolean;
  /** Fase e linhas gravadas, enquanto a aplicação roda no servidor. */
  andamento: { fase: string; done: number; total: number } | null;
  /** Toda saída (X, Cancelar): cancela a carga e solta a trava. */
  onEncerrar: () => void;
  onConfirmar: () => void;
}) {
  return (
    <Dialog
      open={aberto}
      onOpenChange={(o) => {
        if (!o) onEncerrar();
      }}
    >
      <DialogContent
        className="flex h-[90vh] max-h-[920px] w-[96vw] max-w-5xl flex-col gap-0 overflow-hidden p-0"
        // Clique fora e Esc NÃO fecham: esta tela segura a trava de
        // importação do sistema inteiro, e fechar agora cancela a carga.
        // Um clique sem querer custaria o reenvio da planilha. Sair é pelo
        // X ou pelo "Cancelar", que são explícitos.
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        {/* Cabeçalho com faixa */}
        <div className="shrink-0 border-b bg-gradient-to-br from-primary/[0.07] via-primary/[0.03] to-transparent px-6 py-5">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/20">
                <FileSpreadsheet className="h-5 w-5" />
              </div>
              <div className="space-y-0.5">
                <DialogTitle className="text-lg">
                  {etapa === "layout" ? "Conferir o layout da planilha" : "Confirmar importação"}
                </DialogTitle>
                <DialogDescription>
                  {etapa === "layout"
                    ? "Cada coluna tem o conteúdo que deveria? Nada é gravado até você confirmar."
                    : "Revise o que será aplicado. Nada é gravado até você confirmar."}
                </DialogDescription>
              </div>
              {resumo && temEtapaLayout(resumo.layout) && (
                <div className="ml-auto hidden sm:block">
                  <PassosImportacao atual={etapa} />
                </div>
              )}
            </div>
          </DialogHeader>
        </div>

        {resumo && etapa === "layout" && resumo.layout && (
          <EtapaLayout
            layout={resumo.layout}
            onContinuar={() => onEtapa("conferencia")}
            onCancelar={() => onEncerrar()}
          />
        )}

        {resumo && etapa === "conferencia" && (
          <div className="flex-1 overflow-auto px-6 py-4">
            {/* O resumo vem PRONTO do servidor: contagens por agregação em SQL,
                não listas. Antes esta tela recebia todas as linhas da planilha
                — 0,44 GB de JSON para uma carga de 200 mil.

                Painel com filtros (1.1.12): o resumo fica fixo à esquerda e os
                pontos de atenção, filtráveis por tipo, à direita. Os textos
                técnicos (etapas, numeração) foram para "Como a importação
                funciona", fechado. */}
            {(resumo.bloqueios.length > 0 || resumo.atualizacoes > 0) && (
              <div className="mb-4 space-y-3">
                {/* Conferência prévia (F6.2). Bloqueio para antes de gravar
                    qualquer cadastro. */}
                {resumo.bloqueios.length > 0 && (
                  <div className="rounded-lg border border-destructive/60 bg-destructive/5 p-3">
                    <div className="mb-1 text-sm font-semibold text-destructive">
                      Esta importação não pode ser feita
                    </div>
                    {resumo.bloqueios.map((b) => (
                      <p key={b} className="text-xs text-muted-foreground">
                        {b}
                      </p>
                    ))}
                    {resumo.inconsistencias.length > 0 && (
                      <p className="mt-1.5 text-xs text-muted-foreground">
                        Corrija na planilha tudo o que aparece abaixo, de uma vez, e importe de
                        novo.
                      </p>
                    )}
                  </div>
                )}
                {/* Único ponto da importação que SOBRESCREVE cadastro existente:
                    o aviso precisa estar na frente de quem confirma. */}
                {resumo.atualizacoes > 0 && (
                  <div className="rounded-lg border border-amber-300/60 bg-amber-50/50 p-3 dark:bg-amber-950/20">
                    <div className="text-sm font-semibold text-amber-700 dark:text-amber-400">
                      {resumo.atualizacoes.toLocaleString("pt-BR")}{" "}
                      {resumo.atualizacoes === 1
                        ? "conexo que já existe será alterado"
                        : "conexos que já existem serão alterados"}
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      São as linhas com o ID de um conexo do sistema. Célula preenchida troca o
                      valor atual; célula vazia não mexe em nada. Colunas de obra, contrato, pessoa
                      e função valem para <strong>todos os conexos</strong> que usam esse cadastro,
                      não só para as linhas da planilha. Dá para desfazer depois, na aba Auditoria.
                    </p>
                  </div>
                )}
              </div>
            )}

            <div className="grid gap-4 md:grid-cols-[210px_minmax(0,1fr)]">
              <div className="space-y-1.5" data-resumo-importacao>
                <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  O que vai acontecer
                </div>
                {(
                  [
                    // Criar é criar, com id da sequence ou com o id que a planilha
                    // trouxe. Somar os dois aqui evita o "0 a criar" que travava o
                    // botão numa carga histórica, em que TODA linha traz id. As
                    // linhas que ficam de fora já vêm descontadas (1.1.12).
                    [
                      "Incluir",
                      resumo.inclusoes + resumo.inclusoesComId,
                      "",
                      resumo.inclusoesComId > 0
                        ? `${resumo.inclusoesComId.toLocaleString("pt-BR")} com o ID da planilha`
                        : "",
                    ],
                    [
                      "Alterar",
                      resumo.atualizacoes,
                      resumo.atualizacoes > 0 ? "text-amber-600" : "",
                      "",
                    ],
                    [
                      "Fica de fora",
                      resumo.ficaDeFora,
                      resumo.ficaDeFora > 0 ? "text-destructive" : "",
                      "",
                    ],
                    ["Obras novas", resumo.produtosNovos, "", ""],
                    ["Pessoas novas", resumo.pessoasNovas, "", ""],
                  ] as Array<[string, number, string, string]>
                ).map(([rotulo, valor, cor, nota]) => (
                  <div key={rotulo} className="rounded-lg border bg-muted/20 px-3 py-2">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs text-muted-foreground">{rotulo}</span>
                      <span className={cn("text-base font-bold tabular-nums", cor)}>
                        {valor.toLocaleString("pt-BR")}
                      </span>
                    </div>
                    {nota && <div className="text-[11px] text-muted-foreground">{nota}</div>}
                  </div>
                ))}
                <p className="pt-1 text-[11px] text-muted-foreground">
                  {resumo.totalLinhas.toLocaleString("pt-BR")} linha(s) lida(s) da planilha. Nada é
                  gravado até você clicar em Importar.
                </p>
              </div>

              {/* Inconsistências (1.1.6): cada uma diz o que difere, o que
                  acontece ao confirmar, o que fazer e em quais linhas — e a
                  planilha com as linhas marcadas sai pelo botão. Aparecem
                  MESMO com bloqueio (1.1.7): escondê-las fazia o usuário
                  corrigir um problema por importação. */}
              <ConferenciaInconsistencias
                key={resumo.importId}
                importId={resumo.importId}
                itens={resumo.inconsistencias}
              />
            </div>

            {resumo.totalPendencias > 0 && (
              <div className="mt-4 rounded-lg border border-amber-300/60 bg-amber-50/50 p-3 dark:bg-amber-950/20">
                <div className="mb-2 text-xs font-semibold text-amber-700 dark:text-amber-400">
                  Pendências ({resumo.totalPendencias.toLocaleString("pt-BR")}) — as linhas afetadas
                  entram sem esses campos
                </div>
                <div className="max-h-40 space-y-1 overflow-auto">
                  {resumo.pendencias.map((p, i) => (
                    <div key={i} className="text-xs text-muted-foreground">
                      Linha {p.linha}
                      {p.campo ? ` · ${p.campo}` : ""}: {p.mensagem}
                    </div>
                  ))}
                  {resumo.totalPendencias > resumo.pendencias.length && (
                    <div className="text-xs italic text-muted-foreground">
                      +{" "}
                      {(resumo.totalPendencias - resumo.pendencias.length).toLocaleString("pt-BR")}{" "}
                      outra(s)…
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* F7.5 — a importação NÃO é atômica, e quem confirma precisa
                poder saber. As fases commitam uma a uma de propósito
                (transação única seguraria lock por dezenas de minutos), então
                um erro no meio deixa gravado o que já entrou. */}
            <details className="group mt-4 rounded-lg border bg-muted/20 px-3 py-2">
              <summary className="cursor-pointer select-none text-xs font-semibold">
                Como a importação funciona
              </summary>
              <div className="mt-2 space-y-2 text-xs leading-snug text-muted-foreground">
                <p>
                  Pessoas, contratos, obras e conexos entram em etapas separadas, e cada uma é
                  gravada assim que termina. É o que permite carregar centenas de milhares de linhas
                  sem travar o banco. Se algo falhar no meio,{" "}
                  <strong>o que já entrou permanece</strong>: use o botão Desfazer na aba Auditoria
                  para reverter a carga inteira.
                </p>
                {resumo.inclusoesComId > 0 && (
                  <p>
                    Linhas com um ID que ainda não existe no sistema são incluídas com esse mesmo
                    ID, o que preserva a numeração de origem numa carga histórica. A numeração
                    automática continua depois do maior ID informado, para as próximas inclusões não
                    caírem sobre esses números.
                  </p>
                )}
                <p>
                  Linhas sem ID viram conexos novos, com a numeração do sistema. Linhas com o ID de
                  um conexo que existe alteram esse conexo.
                </p>
              </div>
            </details>

            {resumo.previa.length > 0 && (
              <details className="mt-2 rounded-lg border bg-muted/20 px-3 py-2">
                <summary className="cursor-pointer select-none text-xs font-semibold">
                  Prévia das primeiras linhas
                </summary>
                <div className="mt-2 max-h-48 overflow-auto rounded-lg border bg-background">
                  {resumo.previa.map((l) => (
                    <div
                      key={l.linha}
                      className="flex gap-3 border-b px-3 py-1.5 text-xs last:border-0"
                    >
                      <span className="w-12 shrink-0 tabular-nums text-muted-foreground">
                        L{l.linha}
                      </span>
                      <span className="w-20 shrink-0 text-muted-foreground">{l.origem}</span>
                      <span className="flex-1 truncate font-medium">{l.produto}</span>
                      <span className="flex-1 truncate text-muted-foreground">
                        {l.participante}
                      </span>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </div>
        )}

        <div>
          {/* Barra de progresso (durante a gravação em massa) */}
          {aplicando && andamento && (
            <div className="shrink-0 border-t px-6 py-3">
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 font-medium text-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" /> {andamento.fase}…
                </span>
                <span className="tabular-nums text-muted-foreground">
                  {andamento.total > 0
                    ? `${andamento.done.toLocaleString("pt-BR")} / ` +
                      `${andamento.total.toLocaleString("pt-BR")} ` +
                      `(${Math.round((andamento.done / andamento.total) * 100)}%)`
                    : andamento.done > 0
                      ? `${andamento.done.toLocaleString("pt-BR")} linha(s)`
                      : ""}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-all duration-300"
                  style={{
                    width: `${andamento.total > 0 ? Math.round((andamento.done / andamento.total) * 100) : 0}%`,
                  }}
                />
              </div>
            </div>
          )}

          {/* Rodapé (a etapa de layout tem o seu) */}
          {etapa === "conferencia" && (
            <div className="flex shrink-0 items-center justify-between gap-3 border-t bg-muted/30 px-6 py-4">
              <p className="text-xs text-muted-foreground">
                {(() => {
                  const criar = (resumo?.inclusoes ?? 0) + (resumo?.inclusoesComId ?? 0);
                  const atualizar = resumo?.atualizacoes ?? 0;
                  const fora = resumo?.ficaDeFora ?? 0;
                  return (
                    [
                      criar
                        ? `${criar.toLocaleString("pt-BR")} ${criar === 1 ? "inclusão" : "inclusões"}`
                        : null,
                      atualizar
                        ? `${atualizar.toLocaleString("pt-BR")} ${atualizar === 1 ? "alteração" : "alterações"}`
                        : null,
                      fora
                        ? `${fora.toLocaleString("pt-BR")} ${fora === 1 ? "linha fica" : "linhas ficam"} de fora`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ") || "nada a aplicar"
                  );
                })()}
              </p>
              <div className="flex gap-2">
                <Button variant="ghost" onClick={() => onEncerrar()} disabled={aplicando}>
                  Cancelar
                </Button>
                {/* O botão libera com QUALQUER linha aplicável. São três formas,
                  e esquecer uma delas trava a importação inteira: planilha só
                  de atualizações tem `inclusoes === 0`, e carga histórica tem
                  `inclusoes === 0` E `atualizacoes === 0`, porque toda linha
                  traz um id que ainda não existe. */}
                <Button
                  onClick={onConfirmar}
                  disabled={
                    aplicando ||
                    !resumo ||
                    // Conferência prévia reprovou: nem oferece o botão.
                    resumo.bloqueios.length > 0 ||
                    resumo.inclusoes + resumo.inclusoesComId + resumo.atualizacoes === 0
                  }
                  className="min-w-[170px]"
                >
                  {aplicando ? (
                    <>
                      <Loader2 className="mr-1 h-4 w-4 animate-spin" /> Aplicando…
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="mr-1 h-4 w-4" />
                      {(() => {
                        // O botão diz o que faz (1.1.12): quantos conexos entram
                        // ou mudam. Antes era "Confirmar (n)", e o n não contava
                        // as inclusões com ID da planilha.
                        const n = resumo
                          ? resumo.inclusoes + resumo.inclusoesComId + resumo.atualizacoes
                          : 0;
                        return n > 0
                          ? `Importar ${n.toLocaleString("pt-BR")} ${n === 1 ? "conexo" : "conexos"}`
                          : "Importar";
                      })()}
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
