import { Fragment, useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronRight, History, RefreshCw, Search } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Pilulas } from "@/components/ui/pilulas";
import { cn } from "@/lib/utils";
import type { LinhaHistorico } from "@/lib/admin/historico-actions";
import {
  CADASTROS_HISTORICO,
  ROTULO_ACAO,
  ROTULO_CAMPO,
  ROTULO_ORIGEM,
  type CadastroHistorico,
} from "@/lib/historico/cadastros";
import type { AcaoHistorico, ValorHistorico } from "@/lib/historico/diferencas";

const PERIODOS = [
  [1, "24 horas"],
  [7, "7 dias"],
  [30, "30 dias"],
  [365, "1 ano"],
  [0, "Tudo"],
] as const;

const ACOES = [
  ["todas", "Todas"],
  ["inclusao", ROTULO_ACAO.inclusao],
  ["alteracao", ROTULO_ACAO.alteracao],
  ["exclusao", ROTULO_ACAO.exclusao],
] as const;

const COR_ACAO: Record<AcaoHistorico, string> = {
  inclusao: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  alteracao: "bg-sky-500/10 text-sky-700 dark:text-sky-400",
  exclusao: "bg-destructive/10 text-destructive",
};

const fmt = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

const rotuloCadastro = (chave: string) => CADASTROS_HISTORICO[chave as CadastroHistorico] ?? chave;

const rotuloCampo = (campo: string) => ROTULO_CAMPO[campo] ?? campo;

/** Valor de um campo como texto; lista/objeto (partes, elenco) em JSON legível. */
function textoDoValor(valor: ValorHistorico): string {
  if (valor === null) return "";
  if (typeof valor === "boolean") return valor ? "Sim" : "Não";
  if (typeof valor === "string" && /^[[{]/.test(valor)) {
    try {
      return JSON.stringify(JSON.parse(valor), null, 1);
    } catch {
      return valor;
    }
  }
  return String(valor);
}

function Valor({ valor, riscado }: { valor: ValorHistorico; riscado?: boolean }) {
  if (valor === null) return <span className="text-muted-foreground italic">vazio</span>;
  const texto = textoDoValor(valor);
  return (
    <span
      className={cn(
        "whitespace-pre-wrap break-words",
        texto.includes("\n") && "font-mono text-[11px]",
        riscado && "text-muted-foreground line-through decoration-destructive/50",
      )}
    >
      {texto}
    </span>
  );
}

/** Numa lista alterada só vão os itens que mudaram (ver `diferencas`). */
function RotuloLista({ texto }: { texto: string }) {
  return (
    <p className="mb-0.5 text-[10px] font-semibold uppercase text-muted-foreground">{texto}</p>
  );
}

/**
 * Administração › Histórico (1.4.30). Quem incluiu, alterou ou excluiu cada
 * cadastro, com os valores antes e depois. Guardado para sempre e só de
 * inclusão: nem o sistema nem o banco deixam apagar ou reescrever uma linha.
 */
export function HistoricoTab() {
  const [dias, setDias] = useState<number>(30);
  const [cadastro, setCadastro] = useState<string>("");
  const [acao, setAcao] = useState<AcaoHistorico | "todas">("todas");
  const [busca, setBusca] = useState("");
  const [linhas, setLinhas] = useState<LinhaHistorico[] | null>(null);
  const [temMais, setTemMais] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [falha, setFalha] = useState<string | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);

  const carregar = useCallback(
    async (antesDe?: string) => {
      setCarregando(true);
      setFalha(null);
      try {
        const { listarHistorico } = await import("@/lib/admin/historico-actions");
        const pagina = await listarHistorico({
          data: {
            dias,
            cadastro: cadastro || undefined,
            acao: acao === "todas" ? undefined : acao,
            busca: busca.trim() || undefined,
            antesDe,
          },
        });
        setLinhas((anteriores) =>
          antesDe ? [...(anteriores ?? []), ...pagina.linhas] : pagina.linhas,
        );
        setTemMais(pagina.temMais);
      } catch (erro) {
        setFalha(erro instanceof Error ? erro.message : "Não foi possível ler o histórico.");
      } finally {
        setCarregando(false);
      }
    },
    [dias, cadastro, acao, busca],
  );

  useEffect(() => {
    const espera = setTimeout(() => void carregar(), 250);
    return () => clearTimeout(espera);
  }, [carregar]);

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2">
            <History className="h-4 w-4" /> Histórico de alterações
          </CardTitle>
          <CardDescription>
            Quem incluiu, alterou ou excluiu cada cadastro, quando, e os valores antes e depois.
            Guardado para sempre; ninguém consegue apagar nem alterar uma linha. Senhas e segredos
            aparecem só como &quot;(sigiloso)&quot;.
          </CardDescription>
        </div>
        <Button variant="outline" size="sm" onClick={() => void carregar()} disabled={carregando}>
          <RefreshCw className={cn(carregando && "animate-spin")} /> Atualizar
        </Button>
      </CardHeader>
      <CardContent className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Pilulas rotulo="Período" valor={dias} opcoes={PERIODOS} onChange={setDias} />
          <Pilulas rotulo="Ação" valor={acao} opcoes={ACOES} onChange={setAcao} />
          <select
            value={cadastro}
            onChange={(evento) => setCadastro(evento.target.value)}
            aria-label="Cadastro"
            className="h-[26px] rounded-full border bg-background px-2.5 text-xs"
          >
            <option value="">Todos os cadastros</option>
            {Object.entries(CADASTROS_HISTORICO).map(([chave, rotulo]) => (
              <option key={chave} value={chave}>
                {rotulo}
              </option>
            ))}
          </select>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={busca}
              onChange={(evento) => setBusca(evento.target.value)}
              placeholder="Buscar por registro, usuário ou valor"
              className="w-80 rounded-full pl-7"
              aria-label="Buscar no histórico"
            />
          </div>
        </div>

        {falha && <p className="text-sm text-destructive">{falha}</p>}

        {linhas && linhas.length === 0 && !carregando && (
          <div className="rounded-lg border border-dashed px-6 py-10 text-center text-sm text-muted-foreground">
            Nenhuma alteração com esses filtros.
          </div>
        )}

        {linhas && linhas.length > 0 && (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-xs" data-historico>
              <thead className="bg-muted/40 text-left text-muted-foreground">
                <tr>
                  <th className="w-6 px-2 py-2" />
                  <th className="px-2 py-2 font-medium">Quando</th>
                  <th className="px-2 py-2 font-medium">Usuário</th>
                  <th className="px-2 py-2 font-medium">Ação</th>
                  <th className="px-2 py-2 font-medium">Cadastro</th>
                  <th className="px-2 py-2 font-medium">Registro</th>
                  <th className="px-2 py-2 font-medium">O que mudou</th>
                </tr>
              </thead>
              <tbody>
                {linhas.map((linha) => {
                  const abrir = aberto === linha.id;
                  return (
                    <Fragment key={linha.id}>
                      <tr
                        data-acao={linha.acao}
                        className="cursor-pointer border-t hover:bg-muted/30"
                        onClick={() => setAberto(abrir ? null : linha.id)}
                      >
                        <td className="px-2 py-0.5 text-muted-foreground">
                          {abrir ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                        </td>
                        <td className="whitespace-nowrap px-2 py-0.5 tabular-nums">
                          {fmt(linha.quando)}
                        </td>
                        <td
                          className="whitespace-nowrap px-2 py-0.5"
                          title={linha.usuarioLogin ?? ""}
                        >
                          {linha.usuarioNome ?? linha.usuarioLogin ?? "Sistema"}
                        </td>
                        <td className="px-2 py-0.5">
                          <span
                            className={cn(
                              "rounded-full px-1.5 py-px font-medium",
                              COR_ACAO[linha.acao],
                            )}
                          >
                            {ROTULO_ACAO[linha.acao]}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-2 py-0.5">
                          {rotuloCadastro(linha.cadastro)}
                        </td>
                        <td
                          className="max-w-[18rem] truncate px-2 py-0.5"
                          title={linha.descricao ?? linha.registroId}
                        >
                          {linha.descricao ?? linha.registroId}
                        </td>
                        <td className="max-w-[24rem] truncate px-2 py-0.5 text-muted-foreground">
                          {linha.campos.map((campo) => rotuloCampo(campo.campo)).join(", ")}
                        </td>
                      </tr>
                      {abrir && (
                        <tr className="border-t bg-muted/20">
                          <td />
                          <td colSpan={6} className="px-3 py-2">
                            <Detalhe linha={linha} />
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

        {temMais && linhas && (
          <div className="flex justify-center">
            <Button
              variant="outline"
              size="sm"
              disabled={carregando}
              onClick={() => void carregar(linhas[linhas.length - 1]?.id)}
            >
              Carregar mais antigas
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** A linha aberta: cada campo com o valor antes e o valor depois. */
function Detalhe({ linha }: { linha: LinhaHistorico }) {
  return (
    <div className="space-y-2">
      <p className="text-muted-foreground">
        {ROTULO_ACAO[linha.acao]} em {rotuloCadastro(linha.cadastro)} por{" "}
        {linha.usuarioNome ?? linha.usuarioLogin ?? "Sistema"}
        {linha.usuarioLogin && linha.usuarioNome && ` (${linha.usuarioLogin})`}, em{" "}
        {fmt(linha.quando)}
        {linha.origem && ` — ${ROTULO_ORIGEM[linha.origem] ?? linha.origem}`}. Registro{" "}
        <span className="font-mono">{linha.registroId}</span>.
      </p>
      {linha.campos.length === 0 ? (
        <p className="text-muted-foreground">Sem campos registrados.</p>
      ) : (
        <table className="w-full max-w-4xl text-xs" data-campos>
          <thead className="text-left text-muted-foreground">
            <tr>
              <th className="w-48 py-1 pr-3 font-medium">Campo</th>
              {linha.acao !== "inclusao" && <th className="py-1 pr-3 font-medium">Antes</th>}
              {linha.acao !== "exclusao" && <th className="py-1 font-medium">Depois</th>}
            </tr>
          </thead>
          <tbody>
            {linha.campos.map((campo) => (
              <tr key={campo.campo} className="border-t align-top">
                <td className="py-1 pr-3 font-medium">{rotuloCampo(campo.campo)}</td>
                {linha.acao !== "inclusao" && (
                  <td className="py-1 pr-3">
                    {campo.lista && <RotuloLista texto="Saíram" />}
                    <Valor
                      valor={campo.antes}
                      riscado={linha.acao === "alteracao" && !campo.lista}
                    />
                  </td>
                )}
                {linha.acao !== "exclusao" && (
                  <td className="py-1">
                    {campo.lista && <RotuloLista texto="Entraram" />}
                    <Valor valor={campo.depois} />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
