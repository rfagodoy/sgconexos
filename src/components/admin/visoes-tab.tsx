import { useCallback, useEffect, useMemo, useState } from "react";
import { Bookmark, BookmarkCheck, Trash2, Upload, RefreshCw } from "lucide-react";
import { toast } from "sonner";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { GRID_CONEXOS, type VisaoSistema } from "@/lib/admin/visoes-actions";
import { usePreference } from "@/lib/preferences/store";
import type { JsonValue } from "@/db/schema";

/** Mesma chave que a grade de Conexos usa para as visões PESSOAIS. */
const CHAVE_VISOES_PESSOAIS = "conexos:views:v1";

type VisaoPessoal = {
  id: string;
  nome: string;
  filters?: Record<string, JsonValue>;
  visibleCols?: Record<string, boolean>;
};

/**
 * Visões nativas do sistema — as que valem para todo mundo.
 *
 * O fluxo é PROMOVER, não editar aqui: o administrador monta o recorte na
 * própria grade de Conexos (onde vê o resultado), salva como visão dele, e
 * promove nesta tela. Reconstruir um seletor de 131 colunas dentro da
 * Administração seria uma segunda interface para o mesmo trabalho — e a pior
 * das duas, porque não mostra o resultado.
 */
export function VisoesTab() {
  const [visoes, setVisoes] = useState<VisaoSistema[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [removendo, setRemovendo] = useState<VisaoSistema | undefined>();

  // As visões pessoais de quem está logado saem do store de preferências, que
  // já as tem carregadas — é o mesmo dado que a grade de Conexos lê.
  const pessoais = usePreference<VisaoPessoal[]>(CHAVE_VISOES_PESSOAIS) ?? [];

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

  const nomesNativos = useMemo(() => new Set(visoes.map((v) => v.nome)), [visoes]);

  /**
   * Promove uma visão pessoal a nativa — ou atualiza o conteúdo da nativa de
   * mesmo nome, que é como "republicar" depois de ajustar o recorte na grade.
   */
  async function promover(p: VisaoPessoal) {
    setSalvando(true);
    try {
      const { salvarVisaoSistema } = await import("@/lib/admin/visoes-actions");
      const existente = visoes.find((v) => v.nome === p.nome);
      await salvarVisaoSistema({
        data: {
          id: existente?.id,
          gridId: GRID_CONEXOS,
          nome: p.nome,
          filters: p.filters ?? {},
          visibleCols: p.visibleCols ?? {},
        },
      });
      toast.success(
        existente
          ? `Visão "${p.nome}" atualizada para todos os usuários.`
          : `Visão "${p.nome}" publicada para todos os usuários.`,
      );
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao publicar a visão.");
    } finally {
      setSalvando(false);
    }
  }

  async function alternarPadrao(v: VisaoSistema, padrao: boolean) {
    setSalvando(true);
    try {
      const { definirVisaoPadrao } = await import("@/lib/admin/visoes-actions");
      await definirVisaoPadrao({ data: { id: v.id, padrao } });
      toast.success(
        padrao
          ? `"${v.nome}" passa a abrir para quem ainda não configurou colunas.`
          : `"${v.nome}" deixou de ser a visão inicial.`,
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
      toast.success(`Visão "${removendo.nome}" removida.`);
      setRemovendo(undefined);
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao remover a visão.");
    }
  }

  function contarColunas(v: VisaoSistema) {
    const total = Object.keys(v.visibleCols).length;
    const visiveis = Object.values(v.visibleCols).filter(Boolean).length;
    return total === 0 ? "todas as colunas" : `${visiveis} de ${total} colunas`;
  }

  return (
    <>
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <Bookmark className="h-4 w-4" />
              Visões do sistema — Conexos
            </CardTitle>
            <CardDescription className="mt-1">
              Visões nativas aparecem no menu <strong>Visões</strong> da grade de Conexos para{" "}
              <strong>todos os usuários</strong> e não podem ser apagadas por eles. A visão marcada
              como inicial abre automaticamente para quem ainda não configurou as próprias colunas.
            </CardDescription>
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" className="shrink-0" disabled={salvando}>
                <Upload className="h-4 w-4 mr-1.5" />
                Publicar uma visão minha
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72">
              <DropdownMenuLabel>Suas visões salvas em Conexos</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {pessoais.length === 0 && (
                <p className="px-2 py-2 text-xs text-muted-foreground">
                  Você ainda não salvou nenhuma visão. Monte o recorte na tela de Conexos e use
                  “Salvar visão atual…”.
                </p>
              )}
              {pessoais.map((p) => (
                <DropdownMenuItem key={p.id} className="cursor-pointer" onClick={() => promover(p)}>
                  <div className="flex w-full items-center gap-2">
                    <span className="flex-1 truncate">{p.nome}</span>
                    {nomesNativos.has(p.nome) && (
                      <RefreshCw className="h-3 w-3 shrink-0 text-muted-foreground" />
                    )}
                  </div>
                </DropdownMenuItem>
              ))}
              {pessoais.some((p) => nomesNativos.has(p.nome)) && (
                <>
                  <DropdownMenuSeparator />
                  <p className="px-2 py-1.5 text-[11px] leading-snug text-muted-foreground">
                    <RefreshCw className="mr-1 inline h-3 w-3" />
                    já existe como visão do sistema — publicar de novo substitui o conteúdo dela.
                  </p>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </CardHeader>

        <CardContent>
          {carregando ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Carregando…</p>
          ) : visoes.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Nenhuma visão do sistema. Publique uma das suas para que ela apareça para todos.
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-md border">
              {visoes.map((v) => (
                <li key={v.id} className="flex items-center gap-3 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium">{v.nome}</span>
                      {v.padrao && (
                        <Badge
                          variant="secondary"
                          className="gap-1 text-xs text-emerald-700 bg-emerald-50 border-emerald-200"
                        >
                          <BookmarkCheck className="h-3 w-3" /> Visão inicial
                        </Badge>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {contarColunas(v)}
                      {Object.keys(v.filters).length > 0 &&
                        ` · ${Object.keys(v.filters).length} filtro(s)`}
                      {v.atualizadoPor && ` · atualizada por ${v.atualizadoPor}`}
                    </p>
                  </div>

                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <div className="flex items-center gap-2">
                          <Switch
                            checked={v.padrao}
                            disabled={salvando}
                            onCheckedChange={(c) => alternarPadrao(v, c)}
                            aria-label="Usar como visão inicial"
                          />
                        </div>
                      </TooltipTrigger>
                      <TooltipContent>
                        Abrir esta visão para quem ainda não configurou colunas
                      </TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-destructive hover:text-destructive"
                          onClick={() => setRemovendo(v)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Remover visão do sistema</TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <AlertDialog open={!!removendo} onOpenChange={(o) => !o && setRemovendo(undefined)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover visão do sistema?</AlertDialogTitle>
            <AlertDialogDescription>
              A visão <strong>"{removendo?.nome}"</strong> deixará de aparecer para os usuários. As
              visões pessoais de cada um não são afetadas.
              {removendo?.padrao && (
                <>
                  {" "}
                  Como ela é a <strong>visão inicial</strong>, quem ainda não configurou colunas
                  passará a ver a grade com todas as colunas.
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
              Remover
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
