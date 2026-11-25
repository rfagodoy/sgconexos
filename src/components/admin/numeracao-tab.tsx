import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Hash, Info, RefreshCw, XCircle } from "lucide-react";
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
import { cn } from "@/lib/utils";
import type { DiagnosticoNumeracao, FaixaAusente } from "@/lib/conexos/numeracao";

/**
 * Numeração dos conexos (1.1.9): o estado da numeração, para o administrador
 * conferir sem precisar de uma importação de teste. Só leitura, com duas
 * exceções que escrevem — Realinhar contador e, com a base vazia, Reiniciar do
 * 1 —, ambas exigindo a permissão de configurações. A regra e os porquês estão
 * em `src/lib/conexos/numeracao.ts`.
 */
export function NumeracaoTab() {
  const { has } = usePermissions();
  const podeAgir = has("administracao.configuracoes");
  const [diagnostico, setDiagnostico] = useState<DiagnosticoNumeracao | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [confirmarRealinhar, setConfirmarRealinhar] = useState(false);
  const [confirmarReiniciar, setConfirmarReiniciar] = useState(false);
  const [textoReiniciar, setTextoReiniciar] = useState("");
  const [agindo, setAgindo] = useState(false);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const { obterNumeracao } = await import("@/lib/conexos/numeracao-actions");
      setDiagnostico(await obterNumeracao());
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : "Não foi possível ler a numeração.");
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function realinhar() {
    setAgindo(true);
    try {
      const { realinharNumeracao } = await import("@/lib/conexos/numeracao-actions");
      const resultado = await realinharNumeracao();
      toast.success(
        `Contador realinhado: o próximo número é ${fmt(resultado.para)}. Nenhum ID existente mudou.`,
      );
      await carregar();
    } catch (falha) {
      toast.error(falha instanceof Error ? falha.message : "Não foi possível realinhar.");
    } finally {
      setAgindo(false);
      setConfirmarRealinhar(false);
    }
  }

  async function reiniciar() {
    if (textoReiniciar !== "REINICIAR") return;
    setAgindo(true);
    try {
      const { reiniciarNumeracaoConexos } = await import("@/lib/conexos/numeracao-actions");
      await reiniciarNumeracaoConexos({ data: { confirmacao: "REINICIAR" } });
      toast.success("Numeração reiniciada. A próxima importação sem ID começa em 1.");
      setTextoReiniciar("");
      await carregar();
    } catch (falha) {
      toast.error(falha instanceof Error ? falha.message : "Não foi possível reiniciar.");
    } finally {
      setAgindo(false);
      setConfirmarReiniciar(false);
    }
  }

  const estado = diagnostico ? estadoGeral(diagnostico) : null;

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
        <div className="space-y-1.5">
          <CardTitle className="flex items-center gap-2">
            <Hash className="h-4 w-4" /> Numeração dos conexos
          </CardTitle>
          <CardDescription className="max-w-3xl">
            A importação sem ID continua do maior ID + 1. Número de conexo excluído nunca volta;
            número de carga desfeita volta. Este painel só mostra o estado: nada aqui muda um ID
            existente.
          </CardDescription>
        </div>
        <Button variant="outline" size="sm" onClick={() => void carregar()} disabled={carregando}>
          <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", carregando && "animate-spin")} />
          Atualizar
        </Button>
      </CardHeader>

      <CardContent className="space-y-2.5" data-painel-numeracao>
        {erro && (
          <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
            {erro}
          </div>
        )}
        {!diagnostico && carregando && (
          <div className="text-sm text-muted-foreground">Carregando…</div>
        )}

        {diagnostico && estado && (
          <>
            <div
              className={cn(
                "flex items-start gap-3 rounded-lg px-4 py-3 text-sm",
                estado.nivel === "ok" &&
                  "bg-emerald-50 text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200",
                estado.nivel === "aviso" &&
                  "bg-amber-50 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200",
                estado.nivel === "erro" &&
                  "bg-red-50 text-red-900 dark:bg-red-500/10 dark:text-red-200",
                estado.nivel === "info" && "bg-primary/10 text-foreground",
              )}
              data-estado-numeracao={estado.nivel}
            >
              <IconeNivel nivel={estado.nivel} className="mt-0.5 h-5 w-5 shrink-0" />
              <div className="space-y-0.5">
                <div className="font-semibold">{estado.titulo}</div>
                <div>{estado.texto}</div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Quadro
                rotulo="Conexos cadastrados"
                valor={fmt(diagnostico.conexos)}
                nota={
                  diagnostico.menorId !== null && diagnostico.maiorId !== null
                    ? `IDs de ${fmt(diagnostico.menorId)} a ${fmt(diagnostico.maiorId)}`
                    : "nenhum"
                }
              />
              <Quadro
                rotulo="Maior ID em uso"
                valor={diagnostico.maiorId === null ? "—" : fmt(diagnostico.maiorId)}
              />
              <Quadro
                rotulo="Reservados por exclusão"
                valor={fmt(diagnostico.excluidos)}
                nota={
                  diagnostico.maiorExcluido === null
                    ? "não voltam"
                    : `o maior é ${fmt(diagnostico.maiorExcluido)} · não voltam`
                }
              />
              <Quadro
                destaque
                rotulo="Próximo ID da importação"
                valor={fmt(diagnostico.proximoDaImportacao)}
                nota={`maior ID usado ou excluído (${fmt(diagnostico.piso)}) + 1`}
              />
            </div>

            <div className="grid gap-5 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
              <div className="min-w-0 space-y-2">
                <h3 className="text-sm font-semibold">Números que não existem na sequência</h3>
                <p className="text-xs text-muted-foreground">
                  Números de 1 até o próximo ID que não pertencem a nenhum conexo, e o motivo de
                  cada faixa. Nenhum deles é reaproveitado: a numeração continua do maior + 1.
                </p>
                {diagnostico.faixas.length === 0 ? (
                  <div className="text-sm text-muted-foreground">
                    Nenhum: a sequência é contínua.
                  </div>
                ) : (
                  <div className="max-h-80 overflow-auto rounded-md border">
                    <table className="w-full text-xs" data-faixas-numeracao>
                      <thead className="sticky top-0 bg-muted text-left text-muted-foreground">
                        <tr>
                          <th className="px-2.5 py-1.5 font-medium">Faixa</th>
                          <th className="px-2.5 py-1.5 text-right font-medium">Números</th>
                          <th className="px-2.5 py-1.5 font-medium">Motivo</th>
                          <th className="px-2.5 py-1.5 font-medium">Quando</th>
                        </tr>
                      </thead>
                      <tbody>
                        {diagnostico.faixas.map((faixa) => (
                          <tr key={faixa.inicio} className="border-t">
                            <td className="px-2.5 py-1.5 font-mono whitespace-nowrap">
                              {faixa.inicio === faixa.fim
                                ? fmt(faixa.inicio)
                                : `${fmt(faixa.inicio)} – ${fmt(faixa.fim)}`}
                            </td>
                            <td className="px-2.5 py-1.5 text-right tabular-nums">
                              {fmt(faixa.quantidade)}
                            </td>
                            <td className="px-2.5 py-1.5">
                              <Motivo f={faixa} />
                            </td>
                            <td className="px-2.5 py-1.5 whitespace-nowrap text-muted-foreground">
                              {quando(faixa)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {diagnostico.totalFaixas > diagnostico.faixas.length && (
                  <p className="text-xs text-muted-foreground">
                    Mostrando as {fmt(diagnostico.faixas.length)} primeiras de{" "}
                    {fmt(diagnostico.totalFaixas)} faixas ({fmt(diagnostico.totalAusentes)} números
                    ao todo).
                  </p>
                )}
              </div>

              <div className="min-w-0 space-y-3">
                <h3 className="text-sm font-semibold">Conferências</h3>
                <ul className="space-y-2 text-sm" data-conferencias-numeracao>
                  {diagnostico.conferencias.map((conferencia) => (
                    <li key={conferencia.texto} className="flex items-start gap-2">
                      <IconeNivel nivel={conferencia.nivel} className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{conferencia.texto}</span>
                    </li>
                  ))}
                </ul>
                <div className="space-y-1.5 border-t pt-3">
                  <Button
                    size="sm"
                    onClick={() => setConfirmarRealinhar(true)}
                    disabled={!podeAgir || !diagnostico.podeRealinhar || agindo}
                    data-botao-realinhar
                  >
                    Realinhar contador
                  </Button>
                  <p className="text-xs text-muted-foreground">
                    {!podeAgir
                      ? "Pede a permissão de configurações do sistema."
                      : diagnostico.importacao.emAndamento
                        ? "Bloqueado enquanto houver importação em andamento."
                        : diagnostico.podeRealinhar
                          ? "Leva o contador ao próximo ID da importação. Nenhum ID existente muda."
                          : "Desabilitado: o contador já está no lugar."}
                  </p>
                </div>
              </div>
            </div>

            {diagnostico.conexos === 0 && podeAgir && (
              <div
                className="space-y-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4"
                data-secao-reiniciar
              >
                <h3 className="text-sm font-semibold text-destructive">
                  Reiniciar a numeração do 1
                </h3>
                <p className="max-w-3xl text-sm">
                  Para começar uma homologação limpa. Apaga o registro dos{" "}
                  <strong>{fmt(diagnostico.excluidos)} números excluídos</strong> e faz a próxima
                  importação começar em <strong className="font-mono">1</strong>. Só aparece com a
                  base sem nenhum conexo.
                </p>
                <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                  <li>
                    Planilhas e documentos antigos que citem esses números passam a poder apontar
                    para conexos novos.
                  </li>
                  <li>
                    O “Desfazer” das importações antigas continua valendo para obras, contratos e
                    pessoas, mas deixa de apagar conexos por número.
                  </li>
                  <li>Não tem volta. O backup do banco é o único caminho para desfazer.</li>
                  <li>Fica registrado na Auditoria, com usuário e data.</li>
                </ul>
                <div className="max-w-sm space-y-1.5">
                  <Label htmlFor="confirma-reiniciar">Para confirmar, digite REINICIAR</Label>
                  <Input
                    id="confirma-reiniciar"
                    value={textoReiniciar}
                    onChange={(evento) => setTextoReiniciar(evento.target.value)}
                    placeholder="REINICIAR"
                    autoComplete="off"
                    className="font-mono"
                  />
                </div>
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={textoReiniciar !== "REINICIAR" || !diagnostico.podeReiniciar || agindo}
                  onClick={() => setConfirmarReiniciar(true)}
                  data-botao-reiniciar
                >
                  Reiniciar numeração
                </Button>
                {diagnostico.importacao.emAndamento && (
                  <p className="text-xs text-muted-foreground">
                    Bloqueado enquanto houver importação em andamento.
                  </p>
                )}
              </div>
            )}

            <p className="text-xs text-muted-foreground">
              Conferido às {new Date(diagnostico.geradoEm).toLocaleTimeString("pt-BR")}.
            </p>
          </>
        )}
      </CardContent>

      <AlertDialog open={confirmarRealinhar} onOpenChange={setConfirmarRealinhar}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Realinhar o contador?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                <p>
                  O contador passa de{" "}
                  <strong className="font-mono">
                    {diagnostico?.proximoDoContador === null ||
                    diagnostico?.proximoDoContador === undefined
                      ? "?"
                      : fmt(diagnostico.proximoDoContador)}
                  </strong>{" "}
                  para{" "}
                  <strong className="font-mono">
                    {diagnostico ? fmt(diagnostico.proximoDaImportacao) : ""}
                  </strong>{" "}
                  (maior ID usado ou excluído + 1).
                </p>
                <ul className="list-disc space-y-1 pl-5">
                  <li>Nenhum ID existente muda.</li>
                  <li>É o mesmo ajuste que a importação faz antes de numerar.</li>
                  <li>Fica registrado na Auditoria, com usuário e data.</li>
                </ul>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={agindo}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={agindo}
              onClick={(evento) => {
                evento.preventDefault();
                void realinhar();
              }}
            >
              Realinhar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmarReiniciar} onOpenChange={setConfirmarReiniciar}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reiniciar a numeração do 1?</AlertDialogTitle>
            <AlertDialogDescription>
              O registro dos números excluídos é apagado e a próxima importação sem ID começa em 1.
              Não tem volta.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={agindo}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={agindo}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(evento) => {
                evento.preventDefault();
                void reiniciar();
              }}
            >
              Reiniciar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

const fmt = (numero: number) => numero.toLocaleString("pt-BR");

type Nivel = "ok" | "aviso" | "erro" | "info";

/** A faixa do topo: o resumo do painel numa frase. */
function estadoGeral(diagnostico: DiagnosticoNumeracao): {
  nivel: Nivel;
  titulo: string;
  texto: string;
} {
  const proximo = fmt(diagnostico.proximoDaImportacao);
  if (diagnostico.conferencias.some((conferencia) => conferencia.nivel === "erro")) {
    return {
      nivel: "erro",
      titulo: "A numeração pede atenção.",
      texto:
        diagnostico.contador === "atras"
          ? `O contador do banco está atrás do maior ID. A próxima importação corrige sozinha e começa em ${proximo}; para corrigir agora, use Realinhar contador.`
          : `Veja as conferências abaixo. A próxima importação sem ID começa em ${proximo}.`,
    };
  }
  if (diagnostico.conexos === 0) {
    return {
      nivel: "info",
      titulo: "A base não tem nenhum conexo.",
      texto: `A próxima importação sem ID começa em ${proximo}${diagnostico.piso > 0 ? ", depois dos números já usados e excluídos" : ""}.`,
    };
  }
  if (diagnostico.contador === "afrente") {
    return {
      nivel: "aviso",
      titulo: "O contador do banco está à frente.",
      texto: `Nenhum dado está errado: a próxima importação começa em ${proximo} e corrige o contador sozinha. Uma inclusão manual na tela, antes disso, pularia números.`,
    };
  }
  return {
    nivel: diagnostico.conferencias.some((conferencia) => conferencia.nivel === "aviso")
      ? "aviso"
      : "ok",
    titulo: "Numeração em ordem.",
    texto: `A próxima importação sem ID começa em ${proximo}.`,
  };
}

function IconeNivel({ nivel, className }: { nivel: Nivel; className?: string }) {
  if (nivel === "ok")
    return <CheckCircle2 className={cn("text-emerald-600 dark:text-emerald-400", className)} />;
  if (nivel === "aviso")
    return <AlertTriangle className={cn("text-amber-600 dark:text-amber-400", className)} />;
  if (nivel === "erro")
    return <XCircle className={cn("text-red-600 dark:text-red-400", className)} />;
  return <Info className={cn("text-primary", className)} />;
}

function Quadro({
  rotulo,
  valor,
  nota,
  destaque,
}: {
  rotulo: string;
  valor: string;
  nota?: string;
  destaque?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-1 rounded-lg border px-4 py-3",
        destaque && "border-2 border-primary bg-primary/5",
      )}
    >
      <span
        className={cn(
          "text-[11px] text-muted-foreground",
          destaque && "font-semibold text-primary",
        )}
      >
        {rotulo}
      </span>
      <span className="text-lg font-semibold tabular-nums">{valor}</span>
      {nota && <span className="text-xs text-muted-foreground">{nota}</span>}
    </div>
  );
}

/** O motivo de uma faixa: excluídos (e como), sem registro, ou a mistura. */
function Motivo({ f }: { f: FaixaAusente }) {
  const chip = (texto: string, tom: "excluido" | "neutro", titulo?: string) => (
    <span
      title={titulo}
      className={cn(
        "inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold",
        tom === "excluido"
          ? "bg-red-50 text-red-800 dark:bg-red-500/15 dark:text-red-200"
          : "bg-muted text-muted-foreground",
      )}
    >
      {texto}
    </span>
  );
  const semRegistro =
    "Sem registro de exclusão: número anterior à 1.1.7, de carga desfeita no meio da numeração ou de importação que falhou.";
  if (f.excluidos === 0) return chip("Sem registro", "neutro", semRegistro);
  const comoExcluido =
    f.porExclusao && f.porRegeracao
      ? "Excluídos (na tela e ao gerar de novo)"
      : f.porRegeracao
        ? "Conexos gerados de novo (obra)"
        : f.excluidos === 1
          ? "Excluído na tela"
          : "Excluídos na tela";
  if (f.excluidos === f.quantidade) return chip(comoExcluido, "excluido");
  return (
    <span className="inline-flex flex-wrap gap-1">
      {chip(`${fmt(f.excluidos)} ${comoExcluido.toLowerCase()}`, "excluido")}
      {chip(`${fmt(f.quantidade - f.excluidos)} sem registro`, "neutro", semRegistro)}
    </span>
  );
}

function quando(faixa: FaixaAusente): string {
  if (!faixa.desde) return "—";
  const dia = (data: string) => new Date(data).toLocaleDateString("pt-BR");
  const periodo =
    faixa.ate && dia(faixa.ate) !== dia(faixa.desde)
      ? `${dia(faixa.desde)} a ${dia(faixa.ate)}`
      : dia(faixa.desde);
  return faixa.quem
    ? `${periodo} · ${faixa.quem}${faixa.variosAutores ? " e outros" : ""}`
    : periodo;
}
