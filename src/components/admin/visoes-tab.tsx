import { useCallback, useEffect, useState } from "react";
import { Bookmark, BookmarkCheck, Trash2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { GRID_CONEXOS, type VisaoSistema } from "@/lib/admin/visoes-actions";

/**
 * Visões da grade de Conexos — todas valem para todos os usuários.
 *
 * Elas são criadas NA GRADE, por quem pode gerenciar colunas, e já nascem
 * disponíveis para todo mundo (não existe mais visão pessoal nem "publicar").
 * Aqui a Administração faz o que só ela faz: escolher a visão INICIAL — a que
 * abre para quem ainda não escolheu nenhuma — e apagar qualquer visão.
 */
export function VisoesTab() {
  const [visoes, setVisoes] = useState<VisaoSistema[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [removendo, setRemovendo] = useState<VisaoSistema | undefined>();

  const reload = useCallback(async () => {
    setCarregando(true);
    try {
      const { listVisoesSistema } = await import("@/lib/admin/visoes-actions");
      setVisoes((await listVisoesSistema({ data: { gridId: GRID_CONEXOS } })) as VisaoSistema[]);
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  async function alternarPadrao(visao: VisaoSistema, padrao: boolean) {
    setSalvando(true);
    try {
      const { definirVisaoPadrao } = await import("@/lib/admin/visoes-actions");
      await definirVisaoPadrao({ data: { id: visao.id, padrao } });
      toast.success(
        padrao
          ? `"${visao.nome}" passa a abrir para quem ainda não escolheu uma visão.`
          : `"${visao.nome}" deixou de ser a visão inicial.`,
      );
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao definir a visão inicial.");
    } finally {
      setSalvando(false);
    }
  }

  async function confirmarRemocao() {
    if (!removendo) return;
    try {
      const { removerVisaoSistema } = await import("@/lib/admin/visoes-actions");
      await removerVisaoSistema({ data: { id: removendo.id } });
      toast.success(`Visão "${removendo.nome}" apagada.`);
      setRemovendo(undefined);
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao apagar a visão.");
    }
  }

  function contarColunas(visao: VisaoSistema) {
    const total = Object.keys(visao.visibleCols).length;
    const visiveis = Object.values(visao.visibleCols).filter(Boolean).length;
    return total === 0 ? "todas as colunas" : `${visiveis} de ${total} colunas`;
  }

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Bookmark className="h-4 w-4" />
            Visões — Conexos
          </CardTitle>
          <CardDescription className="mt-1">
            Toda visão criada na grade de Conexos aparece no menu <strong>Visões</strong> para{" "}
            <strong>todos os usuários</strong>. Quem a criou (ou um administrador) pode alterá-la e
            apagá-la; os demais a usam e, se mexerem nas colunas, salvam como uma visão nova. A
            visão marcada como <strong>inicial</strong> abre para quem ainda não escolheu nenhuma.
          </CardDescription>
        </CardHeader>

        <CardContent>
          {carregando ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Carregando…</p>
          ) : visoes.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Nenhuma visão ainda. Elas são criadas na grade de Conexos, pelo menu Visões.
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-md border">
              {visoes.map((visao) => (
                <li key={visao.id} className="flex items-center gap-3 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium">{visao.nome}</span>
                      {visao.padrao && (
                        <Badge
                          variant="secondary"
                          className="gap-1 text-xs text-emerald-700 bg-emerald-50 border-emerald-200"
                        >
                          <BookmarkCheck className="h-3 w-3" /> Visão inicial
                        </Badge>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {contarColunas(visao)}
                      {Object.keys(visao.filters).length > 0 &&
                        ` · ${Object.keys(visao.filters).length} filtro(s)`}
                      {(visao.criadoPorNome || visao.criadoPor) &&
                        ` · criada por ${visao.criadoPorNome ?? visao.criadoPor}`}
                      {visao.atualizadoPor && ` · atualizada por ${visao.atualizadoPor}`}
                    </p>
                  </div>

                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <div className="flex items-center gap-2">
                          <Switch
                            checked={visao.padrao}
                            disabled={salvando}
                            onCheckedChange={(marcado) => alternarPadrao(visao, marcado)}
                            aria-label="Usar como visão inicial"
                          />
                        </div>
                      </TooltipTrigger>
                      <TooltipContent>
                        Abrir esta visão para quem ainda não escolheu uma visão
                      </TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-destructive hover:text-destructive"
                          onClick={() => setRemovendo(visao)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Apagar a visão (para todos os usuários)</TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <AlertDialog open={!!removendo} onOpenChange={(aberto) => !aberto && setRemovendo(undefined)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Apagar a visão?</AlertDialogTitle>
            <AlertDialogDescription>
              A visão <strong>"{removendo?.nome}"</strong> deixará de aparecer para todos os
              usuários. Quem estiver usando volta para a visão inicial.
              {removendo?.padrao && (
                <>
                  {" "}
                  Como ela é a <strong>visão inicial</strong>, quem ainda não escolheu uma visão
                  passará a ver a grade só com a coluna ID.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmarRemocao}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Apagar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
