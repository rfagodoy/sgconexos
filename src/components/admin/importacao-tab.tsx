import { useCallback, useEffect, useState } from "react";
import { Upload, ShieldAlert, CheckCircle2, Unlock } from "lucide-react";
import { toast } from "@/lib/toast";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
import { EVENTO_JANELA_IMPORTACAO } from "@/lib/eventos/protocolo";
import type { EstadoImportacao } from "@/lib/conexos/import-actions";

/**
 * A trava de importação, e o botão que a libera.
 *
 * Só uma importação roda por vez no sistema inteiro (migração 016). Quase
 * sempre a trava se resolve sozinha: ela acompanha a carga e cai quando a
 * importação termina, é cancelada, ou quando a aba de quem estava conferindo
 * morre e o prazo de 15 minutos passa.
 *
 * Esta tela existe para os dois casos em que ela NÃO cai sozinha, ambos com
 * risco de dado parcial: a aplicação que falhou no meio (ERRO_APLICACAO) e o
 * APLICANDO deixado para trás por um servidor que morreu. Liberar aqui devolve
 * o sistema a quem precisa importar — mas NÃO conserta a carga parcial. O
 * conserto é o "Desfazer" na tela de Auditoria, e é por isso que o aviso abaixo
 * insiste nessa ordem.
 */
export function ImportacaoTab() {
  const [estado, setEstado] = useState<(EstadoImportacao & { texto: string }) | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [liberando, setLiberando] = useState(false);
  const [confirmando, setConfirmando] = useState(false);

  const reload = useCallback(async () => {
    setCarregando(true);
    try {
      const { estadoImportacao } = await import("@/lib/conexos/import-actions");
      setEstado(await estadoImportacao());
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Ao vivo, pelo mesmo canal da grade: uma importação que termina enquanto o
  // administrador olha esta tela some daqui sozinha.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const reler = () => void reload();
    window.addEventListener(EVENTO_JANELA_IMPORTACAO, reler);
    return () => window.removeEventListener(EVENTO_JANELA_IMPORTACAO, reler);
  }, [reload]);

  async function liberar() {
    if (!estado?.importId) return;
    setLiberando(true);
    try {
      const { liberarImportacao } = await import("@/lib/conexos/import-actions");
      await liberarImportacao({ data: { importId: estado.importId } });
      toast.success("Importação liberada. O botão de importar volta para todos os usuários.");
      await reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível liberar.");
    } finally {
      setLiberando(false);
      setConfirmando(false);
    }
  }

  const arriscada = estado?.status === "ERRO_APLICACAO" || estado?.status === "APLICANDO";

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Upload className="h-4 w-4" /> Importação
        </CardTitle>
        <CardDescription>
          O sistema permite uma importação de cada vez. Enquanto uma carga está em andamento, o
          botão “Importar XLS” fica desabilitado para os demais usuários — e o servidor recusa o
          envio mesmo que alguém contorne a tela.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {carregando ? (
          <div className="text-sm text-muted-foreground">Carregando…</div>
        ) : !estado?.travada ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            Nenhuma importação em andamento. Não há nada a liberar.
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={arriscada ? "destructive" : "secondary"}>{estado.status}</Badge>
              <span className="text-sm font-medium">{estado.porQuem}</span>
              {estado.desde && (
                <span className="text-xs text-muted-foreground">
                  desde {new Date(estado.desde).toLocaleString("pt-BR")}
                </span>
              )}
              {estado.semFim && (
                <span className="text-xs text-muted-foreground">· não expira sozinha</span>
              )}
            </div>

            <p className="text-sm text-muted-foreground">{estado.texto}</p>

            {estado.status === "ERRO_APLICACAO" && (
              <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                <div>
                  Esta carga <strong>gravou dados pela metade</strong>. Liberar aqui devolve o
                  sistema a quem precisa importar, mas não desfaz nada. Antes de liberar, use{" "}
                  <strong>Desfazer</strong> na tela de Auditoria para reverter a carga parcial —
                  senão a próxima importação vai entrar por cima de um estado inconsistente.
                </div>
              </div>
            )}

            {!estado.semFim && (
              <p className="text-xs text-muted-foreground">
                Esta trava expira sozinha em poucos minutos se quem a segura tiver fechado a tela.
                Libere apenas se não puder esperar.
              </p>
            )}

            <div>
              <Button
                variant={arriscada ? "destructive" : "outline"}
                size="sm"
                disabled={liberando}
                onClick={() => setConfirmando(true)}
              >
                <Unlock className="mr-1 h-4 w-4" />
                {liberando ? "Liberando…" : "Liberar importação"}
              </Button>
            </div>
          </div>
        )}
      </CardContent>

      <AlertDialog open={confirmando} onOpenChange={setConfirmando}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Liberar a importação travada?</AlertDialogTitle>
            <AlertDialogDescription>
              {estado?.status === "APLICANDO"
                ? "Se a aplicação ainda estiver rodando, liberar agora permite que outra carga grave ao mesmo tempo. Só faça isso se tiver certeza de que o processo morreu."
                : estado?.status === "ERRO_APLICACAO"
                  ? "Os dados parciais desta carga continuam no banco. Liberar não os desfaz — confirme que já usou o Desfazer na Auditoria."
                  : "A pessoa que está com a carga aberta perderá a conferência em andamento e precisará enviar a planilha de novo."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => void liberar()}>Liberar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
