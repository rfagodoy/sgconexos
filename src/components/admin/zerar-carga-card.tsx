import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Eraser, Loader2, XCircle } from "lucide-react";
import { toast } from "@/lib/toast";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { usePermissions } from "@/lib/auth/permissions";
import { invalidarContratos } from "@/lib/contratos/store";
import { invalidarPessoas } from "@/lib/pessoas/store";
import { invalidarProdutos } from "@/lib/produtos/store";
import type { EstadoZeragem } from "@/lib/admin/zerar-carga";

const CONFIRMACAO = "ZERAR";

/**
 * Zerar os dados da carga (1.4.7): apaga conexos, contratos, produtos e pessoas
 * para refazer a carga do zero. Usa-se UMA vez — feito, o cartão só mostra
 * quando e por quem. A regra e os porquês estão em `src/lib/admin/zerar-carga.ts`.
 */
export function ZerarCargaCard() {
  const { has } = usePermissions();
  const podeAgir = has("administracao.configuracoes");
  const [estado, setEstado] = useState<EstadoZeragem | null>(null);
  const [texto, setTexto] = useState("");
  const [confirmando, setConfirmando] = useState(false);
  const [agindo, setAgindo] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const { obterEstadoZeragem } = await import("@/lib/admin/zerar-carga-actions");
      setEstado(await obterEstadoZeragem());
    } catch {
      // Banco sem a migração 042 ou fora do ar: o cartão não aparece.
      setEstado(null);
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  // Acompanha a execução, que roda em segundo plano no servidor.
  const executando = estado?.status === "EXECUTANDO";
  useEffect(() => {
    if (!executando) return;
    const intervalo = setInterval(() => void carregar(), 2000);
    return () => clearInterval(intervalo);
  }, [executando, carregar]);

  // Ao concluir, as listas abertas em memória deixam de valer.
  useEffect(() => {
    if (estado?.status !== "CONCLUIDA") return;
    invalidarPessoas();
    invalidarProdutos();
    invalidarContratos();
  }, [estado?.status]);

  async function zerar() {
    setAgindo(true);
    try {
      const { zerarDadosDaCarga } = await import("@/lib/admin/zerar-carga-actions");
      await zerarDadosDaCarga({ data: { confirmacao: CONFIRMACAO } });
      setTexto("");
      await carregar();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível zerar.");
    } finally {
      setAgindo(false);
      setConfirmando(false);
    }
  }

  if (!estado) return null;
  const total = estado.contagens.reduce((soma, contagem) => soma + contagem.linhas, 0);
  const quando = (iso?: string) => (iso ? new Date(iso).toLocaleString("pt-BR") : "");

  return (
    <Card className="mt-3" data-zerar-carga={estado.status}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Eraser className="h-4 w-4" /> Zerar os dados da carga
        </CardTitle>
        <CardDescription className="max-w-3xl">
          Apaga conexos, contratos, produtos e pessoas para refazer a carga do zero. Mantém
          usuários, perfis, cadastros de apoio (funções, países, moedas, índices, orçamento,
          origens, situações, tipos), colunas do usuário e visões. Usa-se uma vez só.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-3 text-sm">
        {estado.status === "CONCLUIDA" && (
          <div className="flex items-start gap-3 rounded-lg bg-emerald-50 px-4 py-3 text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
            <div className="space-y-0.5">
              <div className="font-semibold">
                Dados zerados em {quando(estado.concluidaEm)} por {estado.usuarioNome}.
              </div>
              <div>
                {fmt(
                  Object.values(estado.apagadas ?? {}).reduce((soma, linhas) => soma + linhas, 0),
                )}{" "}
                linha(s) apagada(s). Backup de antes:{" "}
                <span className="font-mono">{estado.backup}</span>. Já pode refazer a carga.
              </div>
            </div>
          </div>
        )}

        {executando && (
          <div className="flex items-start gap-3 rounded-lg bg-primary/10 px-4 py-3">
            <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin" />
            <div className="space-y-0.5">
              <div className="font-semibold">Zerando… {estado.etapa}</div>
              <div className="text-muted-foreground">
                Iniciado por {estado.usuarioNome} às {quando(estado.iniciadaEm)}. A importação fica
                travada até terminar. Pode sair desta tela: o trabalho continua no servidor.
              </div>
            </div>
          </div>
        )}

        {estado.status === "FALHOU" && (
          <div className="flex items-start gap-3 rounded-lg bg-red-50 px-4 py-3 text-red-900 dark:bg-red-500/10 dark:text-red-200">
            <XCircle className="mt-0.5 h-5 w-5 shrink-0" />
            <div className="space-y-0.5">
              <div className="font-semibold">A última tentativa parou no meio.</div>
              <div>{estado.erro}</div>
              <div>
                Zerar de novo continua de onde parou. O detalhe está em Administração › Erros.
              </div>
            </div>
          </div>
        )}

        {estado.status !== "CONCLUIDA" && !executando && (
          <>
            <div className="max-w-xl overflow-hidden rounded-md border">
              <table className="w-full text-xs">
                <thead className="bg-muted text-left text-muted-foreground">
                  <tr>
                    <th className="px-2.5 py-1.5 font-medium">O que será apagado</th>
                    <th className="px-2.5 py-1.5 text-right font-medium">Linhas</th>
                  </tr>
                </thead>
                <tbody>
                  {estado.contagens.map((contagem) => (
                    <tr key={contagem.tabela} className="border-t">
                      <td className="px-2.5 py-1">{contagem.rotulo}</td>
                      <td className="px-2.5 py-1 text-right tabular-nums">
                        {fmt(contagem.linhas)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {podeAgir ? (
              <div className="space-y-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4">
                <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
                  <li>Antes de apagar, o sistema faz um backup completo do banco.</li>
                  <li>Não tem volta pela tela: o backup é o único caminho para desfazer.</li>
                  <li>
                    Cadastros feitos à mão (pessoas, contratos, produtos) também são apagados.
                  </li>
                  <li>Depois, refaça a carga inteira em Conexos › Importar.</li>
                </ul>
                <div className="max-w-sm space-y-1.5">
                  <Label htmlFor="confirma-zerar">Para confirmar, digite {CONFIRMACAO}</Label>
                  <Input
                    id="confirma-zerar"
                    value={texto}
                    onChange={(ev) => setTexto(ev.target.value)}
                    placeholder={CONFIRMACAO}
                    autoComplete="off"
                    className="font-mono"
                  />
                </div>
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={
                    texto !== CONFIRMACAO || estado.importacaoEmAndamento || agindo || total === 0
                  }
                  onClick={() => setConfirmando(true)}
                  data-botao-zerar
                >
                  Zerar os dados da carga
                </Button>
                {estado.importacaoEmAndamento && (
                  <p className="text-xs text-muted-foreground">
                    Bloqueado enquanto houver importação em andamento.
                  </p>
                )}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Pede a permissão de configurações do sistema.
              </p>
            )}
          </>
        )}
      </CardContent>

      <AlertDialog open={confirmando} onOpenChange={setConfirmando}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Zerar os dados da carga?</AlertDialogTitle>
            <AlertDialogDescription>
              {fmt(total)} linha(s) serão apagadas, entre elas{" "}
              {fmt(estado.contagens.find((contagem) => contagem.tabela === "conexos")?.linhas ?? 0)}{" "}
              conexos e{" "}
              {fmt(estado.contagens.find((contagem) => contagem.tabela === "pessoas")?.linhas ?? 0)}{" "}
              pessoas. O backup é feito antes. Não tem volta pela tela.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={agindo}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={agindo}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(ev) => {
                ev.preventDefault();
                void zerar();
              }}
            >
              Zerar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

const fmt = (numero: number) => numero.toLocaleString("pt-BR");
