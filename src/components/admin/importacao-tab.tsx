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
 * Desde a 1.4.3 também a carga que caiu no meio (ERRO_APLICACAO, ou o
 * APLICANDO deixado por um servidor que morreu) se resolve sozinha: o sistema a
 * desfaz e solta a trava (`import-recuperacao`). Esta tela fica para quando
 * isso não acontece — o desfazer automático recusado ou o banco que não volta.
 * Liberar aqui NÃO conserta a carga parcial, e é por isso que o aviso abaixo
 * insiste no Desfazer antes.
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
    } catch (erro) {
      toast.error(erro instanceof Error ? erro.message : "Não foi possível liberar.");
    } finally {
      setLiberando(false);
      setConfirmando(false);
    }
  }

  // DESFAZENDO (1.4.33): o desfazer pela Auditoria segura a trava enquanto roda.
  const arriscada =
    estado?.status === "ERRO_APLICACAO" ||
    estado?.status === "APLICANDO" ||
    estado?.status === "DESFAZENDO";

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
                  Esta carga <strong>gravou dados pela metade</strong>. O sistema a desfaz sozinho e
                  libera a importação ao terminar — acompanhe pela Auditoria. Liberar aqui não
                  desfaz nada: só faça isso se o desfazer automático tiver sido recusado (o motivo
                  aparece na Auditoria e em Erros), senão a próxima importação vai entrar por cima
                  de um estado inconsistente.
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
                : estado?.status === "DESFAZENDO"
                  ? "Esta carga está sendo desfeita. Se o desfazer ainda estiver rodando, liberar agora permite que outros gravem enquanto ele apaga dados. Se ele caiu no meio, o sistema o retoma sozinho; liberar o tira dessa retomada, e será preciso clicar em Desfazer de novo na Auditoria."
                  : estado?.status === "ERRO_APLICACAO"
                    ? "Os dados parciais desta carga continuam no banco. Liberar não os desfaz e tira a carga do desfazer automático — só faça isso se ele tiver sido recusado."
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
