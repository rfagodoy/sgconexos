/**
 * Conexos › aba Conferências (1.1.15): a conferência com o SharePoint.
 *
 * Desenhada para quem usa o sistema no dia a dia (decisão de 15/10/2026,
 * "Modelo 1 · Passo a passo"): a tela responde, nesta ordem, os números batem?,
 * por que não batem? e o que eu faço? Sem "insumo", sem "Δ"; todo motivo vem
 * com um conexo real de exemplo e o passo a passo para corrigir.
 *
 * Na barra, o histórico (um seletor); embaixo, a conferência escolhida — ou o
 * começo de uma nova. O andamento chega por consulta a cada 2 s enquanto ela roda.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { FileSpreadsheet, History, Plus, Scale } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BarraAcoes } from "@/components/ui/barra-acoes";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { Conferencia, ItemHistorico } from "@/lib/conexos/conferencia/acoes";
import { NovaConferencia } from "./nova-conferencia";
import { PerguntaColunas } from "./pergunta-colunas";
import { AndamentoConferencia } from "./andamento-conferencia";
import { AcoesDaConferencia, ResultadoConferencia } from "./resultado-conferencia";
import { SeletorDensidade } from "@/components/ui/seletor-densidade";
import { usePreferenciaPersistida } from "@/lib/preferences/persistido";
import { densidadeValida, type Densidade } from "@/lib/densidade";
import type { ColunaDoModelo } from "@/lib/conexos/conferencia/protocolo";

const EM_ANDAMENTO = new Set(["LENDO", "COMPARANDO"]);

const fmtData = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

/** A situação de uma conferência, em uma palavra, para o seletor do histórico. */
const situacao = (conferencia: ItemHistorico) =>
  conferencia.status === "PRONTA"
    ? conferencia.motivos === 0
      ? "Tudo bate"
      : `${conferencia.motivos} ${conferencia.motivos === 1 ? "motivo" : "motivos"}`
    : conferencia.status === "ERRO"
      ? "Não terminou"
      : conferencia.status === "COLUNAS"
        ? "Aguarda as colunas"
        : "Conferindo…";

/**
 * `layoutModelo`: as colunas do modelo de importação (id técnico e título),
 * para a planilha de correção de uma conferência da base inteira (1.2.2).
 * Os títulos só existem na tela; a de uma carga usa o layout da carga.
 */
export function AbaConferencias({ layoutModelo }: { layoutModelo: ColunaDoModelo[] }) {
  const [lista, setLista] = useState<ItemHistorico[] | null>(null);
  const [selecionada, setSelecionada] = useState<string | null>(null);
  const [conf, setConf] = useState<Conferencia | null>(null);
  const [nova, setNova] = useState(false);
  /** Muda para recarregar a escolhida (depois de responder as colunas). */
  const [versao, setVersao] = useState(0);
  const pedido = useRef(0);
  /** Compacta, Média ou Alta (1.2.3): do usuário, como a da grade. */
  const [densidadeGuardada, setDensidade] = usePreferenciaPersistida<Densidade>(
    "conferencias.densidade",
    "compacta",
  );
  const densidade = densidadeValida(densidadeGuardada);
  const pronta = !nova && conf?.status === "PRONTA" && !!conf.resumo;

  const recarregarLista = useCallback(async () => {
    const { listarConferencias } = await import("@/lib/conexos/conferencia/acoes");
    const conferencias = await listarConferencias();
    setLista(conferencias);
    return conferencias;
  }, []);

  useEffect(() => {
    void recarregarLista().then((conferencias) => {
      if (conferencias.length) setSelecionada(conferencias[0].id);
      else setNova(true);
    });
  }, [recarregarLista]);

  // Carrega a escolhida e, enquanto ela roda, pergunta de novo a cada 2 s.
  useEffect(() => {
    if (!selecionada || nova) return;
    const meu = ++pedido.current;
    let parar = false;
    let espera: ReturnType<typeof setTimeout>;
    const ler = async () => {
      try {
        const { obterConferencia } = await import("@/lib/conexos/conferencia/acoes");
        const conferencia = await obterConferencia({ data: { id: selecionada } });
        if (parar || meu !== pedido.current) return;
        setConf(conferencia);
        if (conferencia && EM_ANDAMENTO.has(conferencia.status))
          espera = setTimeout(() => void ler(), 2000);
        else if (conferencia) void recarregarLista();
      } catch {
        if (!parar) espera = setTimeout(() => void ler(), 4000);
      }
    };
    setConf(null);
    void ler();
    return () => {
      parar = true;
      clearTimeout(espera);
    };
  }, [selecionada, nova, versao, recarregarLista]);

  const abrir = (id: string) => {
    setNova(false);
    setSelecionada(id);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5">
      {/*
        O histórico saiu da coluna lateral (1.2.1): era uma coluna da altura da
        tela, quase sempre com duas ou três conferências. Virou um seletor na
        barra de ações, e o resultado ganhou a largura toda.
      */}
      <BarraAcoes className="print:hidden">
        <Button size="sm" variant="outline" onClick={() => setNova(true)} disabled={nova}>
          <Plus /> Nova conferência
        </Button>
        <Select
          value={!nova && selecionada ? selecionada : ""}
          onValueChange={(id) => abrir(id)}
          disabled={!lista?.length}
        >
          <SelectTrigger
            className="w-[22rem] min-w-56 shrink justify-start rounded-full [&>span]:truncate [&>svg:last-child]:ml-auto"
            aria-label="Conferências feitas"
          >
            <History className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <SelectValue
              placeholder={
                lista === null
                  ? "Carregando…"
                  : lista.length === 0
                    ? "Nenhuma conferência feita ainda"
                    : "Conferências feitas"
              }
            />
          </SelectTrigger>
          <SelectContent>
            {(lista ?? []).map((conferencia) => (
              <SelectItem key={conferencia.id} value={conferencia.id}>
                {fmtData(conferencia.criadoEm)} ·{" "}
                {conferencia.alcance === "CARGA"
                  ? `Importação: ${conferencia.cargaNome ?? "—"}`
                  : "Os conexos do sistema"}{" "}
                · {situacao(conferencia)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <BarraAcoes.Espaco />
        <SeletorDensidade valor={densidade} onChange={setDensidade} />
        {pronta && conf && (
          <>
            <span aria-hidden className="mx-0.5 h-4 w-px bg-border" />
            <AcoesDaConferencia conferencia={conf} layoutModelo={layoutModelo} />
          </>
        )}
      </BarraAcoes>

      <main className="min-h-0 overflow-auto">
        {nova ? (
          <NovaConferencia
            onCriada={(id) => {
              void recarregarLista();
              abrir(id);
            }}
            onCancelar={lista?.length ? () => abrir(selecionada ?? lista[0].id) : undefined}
          />
        ) : !conf ? (
          <div className="flex h-40 items-center justify-center text-sm text-muted-foreground">
            <Scale className="mr-2 h-4 w-4" /> Carregando a conferência…
          </div>
        ) : conf.status === "COLUNAS" && conf.colunasPendentes ? (
          <PerguntaColunas
            conferencia={conf}
            onRespondido={() => setVersao((anterior) => anterior + 1)}
            onCancelado={() => {
              void recarregarLista().then((conferencias) =>
                conferencias.length ? abrir(conferencias[0].id) : setNova(true),
              );
            }}
          />
        ) : EM_ANDAMENTO.has(conf.status) || conf.status === "COLUNAS" ? (
          <AndamentoConferencia conferencia={conf} densidade={densidade} />
        ) : conf.status === "ERRO" ? (
          <div className="rounded-xl border border-destructive/40 bg-[var(--vidro-cartao)] p-3">
            <h3 className="flex items-center gap-2 text-[13.5px] font-semibold">
              <FileSpreadsheet className="h-4 w-4 text-destructive" /> A conferência não terminou
            </h3>
            <p className="mt-1 max-w-prose text-xs text-muted-foreground">{conf.mensagem}</p>
            <Button size="sm" className="mt-2" onClick={() => setNova(true)}>
              Tentar de novo
            </Button>
          </div>
        ) : (
          <ResultadoConferencia
            conferencia={conf}
            onAbrir={abrir}
            layoutModelo={layoutModelo}
            densidade={densidade}
          />
        )}
      </main>
    </div>
  );
}
