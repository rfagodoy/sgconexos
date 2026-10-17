import { Fragment, useCallback, useEffect, useState, type ReactNode } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  RefreshCw,
  Search,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type {
  ContagemNivel,
  GrupoErros,
  NivelErro,
  OcorrenciaErro,
} from "@/lib/admin/erros-actions";

const PERIODOS = [
  [1, "24 horas"],
  [7, "7 dias"],
  [30, "30 dias"],
  [90, "90 dias"],
] as const;

type Dados = { grupos: GrupoErros[]; contagem: Record<NivelErro, ContagemNivel> };

const fmt = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

/** Seletor em pílula (o mesmo desenho do período). */
function Pilulas<T extends string | number>({
  rotulo,
  valor,
  opcoes,
  onChange,
}: {
  rotulo: string;
  valor: T;
  opcoes: readonly (readonly [T, ReactNode])[];
  onChange: (v: T) => void;
}) {
  return (
    <div
      className="inline-flex rounded-full bg-[oklch(0.45_0.06_258_/_0.08)] p-[2px]"
      role="group"
      aria-label={rotulo}
    >
      {opcoes.map(([v, texto]) => (
        <button
          key={String(v)}
          type="button"
          onClick={() => onChange(v)}
          aria-pressed={valor === v}
          className={cn(
            "inline-flex h-[22px] items-center gap-1 rounded-full px-2.5 text-xs",
            valor === v
              ? "bg-background font-semibold text-foreground shadow-sm"
              : "text-muted-foreground hover:bg-muted",
          )}
        >
          {texto}
        </button>
      ))}
    </div>
  );
}

function IconeNivel({ nivel, className }: { nivel: NivelErro; className?: string }) {
  return nivel === "alerta" ? (
    <AlertTriangle className={cn("h-3.5 w-3.5 text-amber-500", className)} aria-label="Alerta" />
  ) : (
    <AlertOctagon className={cn("h-3.5 w-3.5 text-destructive", className)} aria-label="Erro" />
  );
}

/**
 * Administração › Erros (1.2, issue #31). Os erros inesperados do servidor,
 * com quem estava usando, onde e a pilha de chamadas. Até a 1.1.14 isso só
 * existia no arquivo de log da máquina do cliente.
 *
 * 1.2.2: também os ALERTAS (aconteceu, mas com ressalva) e as ocorrências
 * iguais agrupadas numa linha só, com "N vezes"; abrir a linha lista as datas.
 */
export function ErrosTab() {
  const [dias, setDias] = useState(30);
  const [nivel, setNivel] = useState<NivelErro | "todos">("todos");
  const [busca, setBusca] = useState("");
  const [dados, setDados] = useState<Dados | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [falha, setFalha] = useState<string | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setFalha(null);
    try {
      const { listarErrosSistema } = await import("@/lib/admin/erros-actions");
      setDados(
        await listarErrosSistema({
          data: { dias, busca: busca || undefined, nivel: nivel === "todos" ? undefined : nivel },
        }),
      );
    } catch (e) {
      setFalha(e instanceof Error ? e.message : "Não foi possível ler o registro de erros.");
    } finally {
      setCarregando(false);
    }
  }, [dias, busca, nivel]);

  useEffect(() => {
    const t = setTimeout(() => void carregar(), 250);
    return () => clearTimeout(t);
  }, [carregar]);

  const c = dados?.contagem;
  const resumo = (n: ContagemNivel | undefined, um: string, varios: string) =>
    n && n.ocorrencias > 0
      ? `${n.ocorrencias.toLocaleString("pt-BR")} ${n.ocorrencias === 1 ? um : varios}`
      : null;
  const ocorrenciasVistas = dados?.grupos.reduce((s, g) => s + g.vezes, 0) ?? 0;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2">
            <AlertOctagon className="h-4 w-4 text-destructive" /> Erros e alertas do sistema
          </CardTitle>
          <CardDescription>
            Erro: algo não aconteceu (falha inesperada do servidor, backup não feito). Alerta:
            aconteceu, mas com uma ressalva que pede atenção. Guardados por 90 dias; as ocorrências
            iguais aparecem juntas. Recusa de permissão e conflito de gravação não aparecem aqui:
            são respostas normais do sistema.
          </CardDescription>
        </div>
        <Button variant="outline" size="sm" onClick={() => void carregar()} disabled={carregando}>
          <RefreshCw className={cn(carregando && "animate-spin")} /> Atualizar
        </Button>
      </CardHeader>
      <CardContent className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Pilulas rotulo="Período" valor={dias} opcoes={PERIODOS} onChange={setDias} />
          <Pilulas
            rotulo="Tipo"
            valor={nivel}
            onChange={setNivel}
            opcoes={[
              ["todos", "Todos"],
              [
                "erro",
                <>
                  <IconeNivel nivel="erro" className="h-3 w-3" /> Erros
                  {c ? ` (${c.erro.ocorrencias.toLocaleString("pt-BR")})` : ""}
                </>,
              ],
              [
                "alerta",
                <>
                  <IconeNivel nivel="alerta" className="h-3 w-3" /> Alertas
                  {c ? ` (${c.alerta.ocorrencias.toLocaleString("pt-BR")})` : ""}
                </>,
              ],
            ]}
          />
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
          {c && (
            <span className="text-xs text-muted-foreground" data-resumo-erros>
              {[resumo(c.erro, "erro", "erros"), resumo(c.alerta, "alerta", "alertas")]
                .filter(Boolean)
                .join(" e ") || "Nada registrado"}
              {dados &&
                dados.grupos.length > 0 &&
                ocorrenciasVistas > dados.grupos.length &&
                `; ${dados.grupos.length.toLocaleString("pt-BR")} diferentes`}
            </span>
          )}
        </div>

        {falha && <p className="text-sm text-destructive">{falha}</p>}

        {dados && dados.grupos.length === 0 && !carregando && (
          <div className="rounded-lg border border-dashed px-6 py-10 text-center text-sm text-muted-foreground">
            Nada no período. Quando o servidor falhar, ou uma tarefa terminar com ressalva, a
            ocorrência aparece aqui com quem estava usando e onde.
          </div>
        )}

        {dados && dados.grupos.length > 0 && (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-xs">
              <thead className="bg-muted/40 text-left text-muted-foreground">
                <tr>
                  <th className="w-6 px-2 py-2" />
                  <th className="w-6 px-1 py-2" aria-label="Tipo" />
                  <th className="px-2 py-2 font-medium">Última vez</th>
                  <th className="px-2 py-2 text-right font-medium">Vezes</th>
                  <th className="px-2 py-2 font-medium">Usuário</th>
                  <th className="px-2 py-2 font-medium">Onde</th>
                  <th className="px-2 py-2 font-medium">Mensagem</th>
                </tr>
              </thead>
              <tbody>
                {dados.grupos.map((g) => {
                  const abrir = aberto === g.id;
                  return (
                    <Fragment key={g.id}>
                      <tr
                        data-nivel={g.nivel}
                        data-vezes={g.vezes}
                        className={cn(
                          "cursor-pointer border-t hover:bg-muted/30",
                          g.nivel === "alerta" && "bg-amber-50/40 dark:bg-amber-500/5",
                        )}
                        onClick={() => setAberto(abrir ? null : g.id)}
                      >
                        <td className="px-2 py-0.5 text-muted-foreground">
                          {abrir ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                        </td>
                        <td className="px-1 py-0.5">
                          <IconeNivel nivel={g.nivel} />
                        </td>
                        <td className="whitespace-nowrap px-2 py-0.5 tabular-nums">
                          {fmt(g.ultima)}
                        </td>
                        <td className="px-2 py-0.5 text-right tabular-nums">
                          {g.vezes > 1 ? (
                            <span className="rounded-full bg-muted px-1.5 font-semibold">
                              {g.vezes.toLocaleString("pt-BR")}×
                            </span>
                          ) : (
                            <span className="text-muted-foreground">1</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-2 py-0.5">
                          {g.usuario ?? "—"}
                          {g.usuarios > 1 && (
                            <span className="text-muted-foreground"> +{g.usuarios - 1}</span>
                          )}
                        </td>
                        <td
                          className="max-w-[16rem] truncate px-2 py-0.5 font-mono text-[11px]"
                          title={g.origem}
                        >
                          {g.origem}
                        </td>
                        <td className="max-w-[28rem] truncate px-2 py-0.5" title={g.mensagem}>
                          {g.mensagem}
                        </td>
                      </tr>
                      {abrir && (
                        <tr className="border-t bg-muted/20">
                          <td />
                          <td colSpan={6} className="px-3 py-2">
                            <DetalheGrupo grupo={g} dias={dias} />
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

/** O grupo aberto: a mensagem inteira, as datas e os detalhes da mais recente. */
function DetalheGrupo({ grupo: g, dias }: { grupo: GrupoErros; dias: number }) {
  const [ocorrencias, setOcorrencias] = useState<OcorrenciaErro[] | null>(null);

  useEffect(() => {
    if (g.vezes < 2) return;
    let vivo = true;
    void import("@/lib/admin/erros-actions")
      .then(({ listarOcorrenciasErro }) =>
        listarOcorrenciasErro({
          data: { dias, nivel: g.nivel, origem: g.origem, mensagem: g.mensagem },
        }),
      )
      .then((o) => vivo && setOcorrencias(o))
      .catch(() => vivo && setOcorrencias([]));
    return () => {
      vivo = false;
    };
  }, [g, dias]);

  return (
    <div className="space-y-2">
      <p className="text-sm">{g.mensagem}</p>
      {g.vezes > 1 && (
        <div className="space-y-1" data-ocorrencias>
          <p className="text-muted-foreground">
            {g.vezes.toLocaleString("pt-BR")} vezes entre {fmt(g.primeira)} e {fmt(g.ultima)}
            {g.vezes > (ocorrencias?.length ?? 0) &&
              ocorrencias &&
              ocorrencias.length > 0 &&
              `; as ${ocorrencias.length} mais recentes:`}
          </p>
          {ocorrencias === null ? (
            <p className="text-muted-foreground">Carregando as datas…</p>
          ) : (
            <div className="flex flex-wrap gap-1">
              {ocorrencias.map((o) => (
                <span
                  key={o.id}
                  className="rounded-full bg-muted px-2 py-px tabular-nums"
                  title={o.contexto ?? undefined}
                >
                  {fmt(o.quando)}
                  {g.usuarios > 1 && o.usuario && ` · ${o.usuario}`}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
      {(g.contexto || g.detalhe) && g.vezes > 1 && (
        <p className="text-muted-foreground">Da ocorrência mais recente:</p>
      )}
      {g.contexto && (
        <pre className="overflow-x-auto rounded bg-muted p-2 font-mono text-[11px]">
          {g.contexto}
        </pre>
      )}
      {g.detalhe && (
        <pre className="max-h-64 overflow-auto rounded bg-muted p-2 font-mono text-[11px] text-muted-foreground">
          {g.detalhe}
        </pre>
      )}
    </div>
  );
}
