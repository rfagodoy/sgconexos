import { Fragment, useCallback, useEffect, useState } from "react";
import { AlertOctagon, ChevronDown, ChevronRight, RefreshCw, Search } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { ErroSistema } from "@/lib/admin/erros-actions";

const PERIODOS = [
  [1, "24 horas"],
  [7, "7 dias"],
  [30, "30 dias"],
  [90, "90 dias"],
] as const;

/**
 * Administração › Erros (1.2, issue #31). Os erros inesperados do servidor,
 * com quem estava usando, onde e a pilha de chamadas. Até a 1.1.14 isso só
 * existia no arquivo de log da máquina do cliente.
 */
export function ErrosTab() {
  const [dias, setDias] = useState(30);
  const [busca, setBusca] = useState("");
  const [dados, setDados] = useState<{ erros: ErroSistema[]; total: number } | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [falha, setFalha] = useState<string | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setFalha(null);
    try {
      const { listarErrosSistema } = await import("@/lib/admin/erros-actions");
      setDados(await listarErrosSistema({ data: { dias, busca: busca || undefined } }));
    } catch (e) {
      setFalha(e instanceof Error ? e.message : "Não foi possível ler o registro de erros.");
    } finally {
      setCarregando(false);
    }
  }, [dias, busca]);

  useEffect(() => {
    const t = setTimeout(() => void carregar(), 250);
    return () => clearTimeout(t);
  }, [carregar]);

  const fmt = (iso: string) =>
    new Date(iso).toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2">
            <AlertOctagon className="h-4 w-4 text-destructive" /> Erros do sistema
          </CardTitle>
          <CardDescription>
            Falhas inesperadas do servidor, guardadas por 90 dias. Recusa de permissão e conflito de
            gravação não aparecem aqui: são respostas normais do sistema.
          </CardDescription>
        </div>
        <Button variant="outline" size="sm" onClick={() => void carregar()} disabled={carregando}>
          <RefreshCw className={cn(carregando && "animate-spin")} /> Atualizar
        </Button>
      </CardHeader>
      <CardContent className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-full bg-[oklch(0.45_0.06_258_/_0.08)] p-[2px]"
            role="group"
            aria-label="Período"
          >
            {PERIODOS.map(([d, rotulo]) => (
              <button
                key={d}
                type="button"
                onClick={() => setDias(d)}
                aria-pressed={dias === d}
                className={cn(
                  "h-[22px] rounded-full px-2.5 text-xs",
                  dias === d
                    ? "bg-background font-semibold text-foreground shadow-sm"
                    : "text-muted-foreground hover:bg-muted",
                )}
              >
                {rotulo}
              </button>
            ))}
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar por mensagem, origem ou usuário"
              className="w-80 rounded-full pl-7"
              aria-label="Buscar erros"
            />
          </div>
          {dados && (
            <span className="text-xs text-muted-foreground">
              {dados.total.toLocaleString("pt-BR")} erro(s)
              {dados.total > dados.erros.length &&
                `, mostrando os ${dados.erros.length} mais recentes`}
            </span>
          )}
        </div>

        {falha && <p className="text-sm text-destructive">{falha}</p>}

        {dados && dados.erros.length === 0 && !carregando && (
          <div className="rounded-lg border border-dashed px-6 py-10 text-center text-sm text-muted-foreground">
            Nenhum erro no período. Quando o servidor falhar, a ocorrência aparece aqui com quem
            estava usando e onde.
          </div>
        )}

        {dados && dados.erros.length > 0 && (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-xs">
              <thead className="bg-muted/40 text-left text-muted-foreground">
                <tr>
                  <th className="w-6 px-2 py-2" />
                  <th className="px-3 py-2 font-medium">Quando</th>
                  <th className="px-3 py-2 font-medium">Usuário</th>
                  <th className="px-3 py-2 font-medium">Onde</th>
                  <th className="px-3 py-2 font-medium">Mensagem</th>
                </tr>
              </thead>
              <tbody>
                {dados.erros.map((e) => {
                  const abrir = aberto === e.id;
                  return (
                    <Fragment key={e.id}>
                      <tr
                        className="cursor-pointer border-t hover:bg-muted/30"
                        onClick={() => setAberto(abrir ? null : e.id)}
                      >
                        <td className="px-2 py-0.5 text-muted-foreground">
                          {abrir ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                        </td>
                        <td className="whitespace-nowrap px-2 py-0.5 tabular-nums">
                          {fmt(e.quando)}
                        </td>
                        <td className="whitespace-nowrap px-2 py-0.5">{e.usuario ?? "—"}</td>
                        <td
                          className="max-w-[16rem] truncate px-2 py-0.5 font-mono text-[11px]"
                          title={e.origem}
                        >
                          {e.origem}
                        </td>
                        <td className="max-w-[28rem] truncate px-2 py-0.5" title={e.mensagem}>
                          {e.mensagem}
                        </td>
                      </tr>
                      {abrir && (
                        <tr className="border-t bg-muted/20">
                          <td />
                          <td colSpan={4} className="space-y-2 px-3 py-2">
                            <p className="text-sm">{e.mensagem}</p>
                            {e.contexto && (
                              <pre className="overflow-x-auto rounded bg-muted p-2 font-mono text-[11px]">
                                {e.contexto}
                              </pre>
                            )}
                            {e.detalhe && (
                              <pre className="max-h-64 overflow-auto rounded bg-muted p-2 font-mono text-[11px] text-muted-foreground">
                                {e.detalhe}
                              </pre>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
