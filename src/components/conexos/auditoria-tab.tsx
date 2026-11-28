/**
 * Aba Auditoria da tela de Conexos: as cargas, gerações e alterações, com a
 * planilha anexada e o Desfazer de uma carga.
 *
 * Saiu de `_app.conexos.tsx` na 1.2 (issue #30). Não divide estado com a
 * grade: tudo vem de `useConexosAudit()`.
 */
import { useCallback, useMemo, useState } from "react";
import { Download, History, Loader2, Undo2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { usePermissions } from "@/lib/auth/permissions";
import { useConexosAudit, reloadAudit } from "@/lib/conexos/store";
import type { ConexoAudit } from "@/lib/conexos/types";
import { CAMINHO_PLANILHA_AUDITORIA } from "@/lib/conexos/protocolo-planilha";
import { desfazerImportacao } from "@/lib/conexos/import-actions";
import { invalidarProdutos } from "@/lib/produtos/store";
import { invalidarPessoas } from "@/lib/pessoas/store";
import { invalidarContratos } from "@/lib/contratos/store";
import { DataTable, type ColumnDef } from "@/components/conexos/data-table";
import { PAGE_SIZES, PAGE_SIZE_ALL } from "@/lib/conexos/tamanhos-pagina";
import { EmptyState } from "@/components/ui/empty-state";
import { BarraAcoes } from "@/components/ui/barra-acoes";
import { Button } from "@/components/ui/button";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

/**
 * Duração legível a partir de milissegundos. Importação vai de menos de um
 * segundo (planilha de gabarito) a dezenas de minutos (200 mil linhas), então a
 * unidade acompanha a grandeza em vez de despejar milissegundos crus.
 */
function fmtDuracao(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  const seg = ms / 1000;
  if (seg < 60) return `${seg.toFixed(1)}s`;
  const min = Math.floor(seg / 60);
  const resto = Math.round(seg % 60);
  if (min < 60) return `${min}min ${String(resto).padStart(2, "0")}s`;
  return `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, "0")}min`;
}

function fmtDateTime(iso: string) {
  return new Date(iso).toLocaleString("pt-BR");
}

/** Tamanho legível (B/KB/MB) para exibir o arquivo da carga na auditoria. */
function fmtBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// ── ABA AUDITORIA ────────────────────────────────────────────────────────────
// Componente próprio para que `useConexosAudit()` (e portanto o fetch da
// auditoria) só rode quando a aba é aberta — o Radix desmonta abas inativas.
/**
 * Por que uma carga não pode ser desfeita pela tela. `null` = pode.
 *
 * O servidor refaz estas checagens antes de agir — a tela pode estar com dado
 * velho, e desfazer é destrutivo e sem volta. Aqui elas existem para não
 * oferecer um botão que vai recusar.
 */
function motivoParaNaoDesfazer(registro: ConexoAudit): string | null {
  if (registro.tipo !== "IMPORTACAO" && registro.tipo !== "ATUALIZACAO")
    return "Só cargas de importação deixam rastro para desfazer.";
  if (!registro.importId)
    return "Carga anterior ao registro do vínculo com a importação — não há rastro para desfazer.";
  return null;
}

/** Nome de cada tipo de registro para o filtro e a coluna (1.1.12). */
const TIPO_AUDITORIA: Record<NonNullable<ConexoAudit["tipo"]>, string> = {
  GERACAO: "Geração",
  IMPORTACAO: "Importação",
  COMPLEMENTO: "Estorno / rateio",
  ATUALIZACAO: "Alteração / exclusão",
  NUMERACAO: "Numeração",
};

/** O login que a migração 026 deu aos registros sem usuário. */
const SEM_REGISTRO = "(sem registro)";

const PERIODOS_AUDITORIA: Array<{ valor: string; rotulo: string; dias: number | null }> = [
  { valor: "todos", rotulo: "Todo o período", dias: null },
  { valor: "1", rotulo: "Hoje", dias: 1 },
  { valor: "7", rotulo: "Últimos 7 dias", dias: 7 },
  { valor: "30", rotulo: "Últimos 30 dias", dias: 30 },
  { valor: "90", rotulo: "Últimos 90 dias", dias: 90 },
];

export function AuditoriaTab() {
  const audit = useConexosAudit();
  const [auditBusca, setAuditBusca] = useState("");
  // Filtros por quem, tipo e período (1.1.12). Aplicados aqui, antes da
  // grade: a lista já está inteira na memória (as 1.000 mais recentes).
  const [filtroQuem, setFiltroQuem] = useState("todos");
  const [filtroTipo, setFiltroTipo] = useState("todos");
  const [filtroPeriodo, setFiltroPeriodo] = useState("todos");
  const pessoasDaAuditoria = useMemo(
    () =>
      [
        ...new Set(
          audit.map((registro) => registro.usuarioNome ?? registro.usuario ?? "").filter(Boolean),
        ),
      ].sort((nomeA, nomeB) => nomeA.localeCompare(nomeB, "pt-BR")),
    [audit],
  );
  const auditFiltrada = useMemo(() => {
    const dias =
      PERIODOS_AUDITORIA.find((periodo) => periodo.valor === filtroPeriodo)?.dias ?? null;
    let desde = 0;
    if (dias !== null) {
      const inicio = new Date();
      inicio.setHours(0, 0, 0, 0);
      inicio.setDate(inicio.getDate() - (dias - 1));
      desde = inicio.getTime();
    }
    return audit.filter(
      (registro) =>
        (filtroQuem === "todos" ||
          (registro.usuarioNome ?? registro.usuario ?? "") === filtroQuem) &&
        (filtroTipo === "todos" || registro.tipo === filtroTipo) &&
        (dias === null || new Date(registro.criadoEm).getTime() >= desde),
    );
  }, [audit, filtroQuem, filtroTipo, filtroPeriodo]);
  const [auditPageSize, setAuditPageSize] = useState(50);
  const { has } = usePermissions();
  const canImportar = has("conexos.importar");
  const [desfazerAlvo, setDesfazerAlvo] = useState<ConexoAudit | null>(null);
  const [desfazendo, setDesfazendo] = useState(false);

  // Baixa a planilha guardada de uma carga. Desde a 1.1.15 vem como ARQUIVO
  // pela rota `CAMINHO_PLANILHA_AUDITORIA`; antes vinha em base64 dentro de um
  // JSON, ~33% maior e montado inteiro na memória dos dois lados.
  const baixarArquivo = useCallback(async (registro: ConexoAudit) => {
    try {
      const resposta = await fetch(
        `${CAMINHO_PLANILHA_AUDITORIA}?id=${encodeURIComponent(registro.id)}`,
        {
          credentials: "same-origin",
        },
      );
      if (!resposta.ok) throw new Error((await resposta.text()) || `HTTP ${resposta.status}`);
      const url = URL.createObjectURL(await resposta.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = registro.arquivoNome || "carga.xlsx";
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error("[auditoria] falha ao baixar planilha:", err);
      toast.error(`Falha ao baixar a planilha: ${(err as Error).message}`);
    }
  }, []);

  const auditColumns = useMemo<ColumnDef<ConexoAudit>[]>(
    () => [
      {
        id: "quando",
        header: "Quando",
        type: "text",
        accessor: (registro) => registro.criadoEm,
        width: 160,
        render: (registro) => (
          <span className="tabular-nums">{fmtDateTime(registro.criadoEm)}</span>
        ),
      },
      {
        id: "quem",
        header: "Quem",
        type: "text",
        accessor: (registro) => registro.usuarioNome ?? registro.usuario ?? "",
        width: 200,
        // Registro anterior à 1.1.12: o nome não foi gravado e não volta.
        render: (registro) =>
          registro.usuario === SEM_REGISTRO ? (
            <span
              className="italic text-muted-foreground"
              title="Registro anterior à versão 1.1.12, quando quem fez a operação não era gravado."
            >
              {registro.usuarioNome}
            </span>
          ) : (
            <span>{registro.usuarioNome ?? registro.usuario}</span>
          ),
      },
      {
        id: "tipo",
        header: "Tipo",
        type: "enum",
        accessor: (registro) => registro.tipo ?? "",
        width: 130,
        enumOptions: ["GERACAO", "IMPORTACAO", "COMPLEMENTO", "ATUALIZACAO", "NUMERACAO"],
        render: (registro) => <span>{registro.tipo ? TIPO_AUDITORIA[registro.tipo] : ""}</span>,
      },
      {
        id: "duracao",
        header: "Duração",
        type: "text",
        accessor: (registro) => registro.duracaoMs ?? "",
        width: 110,
        render: (registro) =>
          registro.duracaoMs == null ? (
            // Carga anterior à migration 007, ou ação que não é importação
            // (geração/complemento): não há tempo a mostrar, e exibir "0s"
            // faria parecer instantâneo.
            <span className="text-muted-foreground">—</span>
          ) : (
            <span className="tabular-nums">{fmtDuracao(registro.duracaoMs)}</span>
          ),
      },
      {
        id: "quantidade",
        header: "Qtd.",
        type: "number",
        accessor: (registro) => registro.quantidade,
        width: 90,
      },
      {
        id: "arquivo",
        header: "Arquivo",
        type: "text",
        accessor: (registro) => registro.arquivoNome ?? "",
        width: 240,
        render: (registro) => {
          if (!registro.arquivoNome) return <span className="text-muted-foreground">—</span>;
          // O servidor diz se a planilha está guardada (1.1.15). Antes a tela
          // deduzia pelo tamanho, e toda carga acima de 25 MB ficava sem link.
          // Baixar a planilha original exige `conexos.importar` (1.4.28); sem
          // ela, fica só o nome do arquivo.
          const temBlob = !!registro.temArquivo && canImportar;
          return (
            <span className="flex items-center gap-1.5">
              {temBlob ? (
                <button
                  type="button"
                  onClick={() => baixarArquivo(registro)}
                  title={`Baixar planilha da carga${registro.arquivoHash ? `\nSHA-256: ${registro.arquivoHash}` : ""}`}
                  className="inline-flex items-center gap-1 text-primary hover:underline"
                >
                  <Download className="h-3.5 w-3.5 shrink-0" />
                  <span className="max-w-[150px] truncate">{registro.arquivoNome}</span>
                </button>
              ) : (
                <span
                  className="max-w-[150px] truncate"
                  title={registro.arquivoHash ? `SHA-256: ${registro.arquivoHash}` : undefined}
                >
                  {registro.arquivoNome}
                </span>
              )}
              {registro.arquivoTamanho ? (
                <span className="shrink-0 text-xs text-muted-foreground">
                  {fmtBytes(registro.arquivoTamanho)}
                </span>
              ) : null}
            </span>
          );
        },
      },
      {
        id: "detalhes",
        header: "Detalhes",
        type: "text",
        accessor: (registro) => registro.detalhes ?? "",
        width: 460,
      },
      {
        id: "desfazer",
        header: "Desfazer",
        type: "text",
        accessor: (registro) =>
          registro.desfeitoEm ? "desfeita" : registro.importId ? "disponível" : "",
        width: 210,
        render: (registro) => {
          const motivo = motivoParaNaoDesfazer(registro);
          if (registro.desfeitoEm) {
            return (
              <span className="text-xs text-muted-foreground">
                Desfeita em {fmtDateTime(registro.desfeitoEm)}
                {registro.desfeitoPor && registro.desfeitoPor !== SEM_REGISTRO
                  ? ` por ${registro.desfeitoPorNome ?? registro.desfeitoPor}`
                  : ""}
              </span>
            );
          }
          if (!canImportar) return null;
          if (motivo) {
            return (
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="text-xs text-muted-foreground">indisponível</span>
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs">
                    <p>{motivo}</p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            );
          }
          return (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-xs text-amber-700 hover:text-amber-800 dark:text-amber-400"
              onClick={() => setDesfazerAlvo(registro)}
            >
              <Undo2 className="mr-1 h-3.5 w-3.5" /> Desfazer
            </Button>
          );
        },
      },
    ],
    [baixarArquivo, canImportar],
  );

  return (
    <>
      <BarraAcoes>
        <BarraAcoes.Busca
          placeholder="Busca na auditoria..."
          value={auditBusca}
          onChange={(evento) => setAuditBusca(evento.target.value)}
        />
        <Select
          value={auditPageSize === PAGE_SIZE_ALL ? "all" : String(auditPageSize)}
          onValueChange={(valor) =>
            setAuditPageSize(valor === "all" ? PAGE_SIZE_ALL : Number(valor))
          }
        >
          <SelectTrigger className="w-[108px] rounded-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PAGE_SIZES.map((tamanho) => (
              <SelectItem key={tamanho} value={String(tamanho)}>
                {tamanho} / página
              </SelectItem>
            ))}
            <SelectItem value="all">Todos</SelectItem>
          </SelectContent>
        </Select>
        <Select value={filtroQuem} onValueChange={setFiltroQuem}>
          <SelectTrigger className="w-48 rounded-full" aria-label="Filtrar por quem fez">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Quem: todos</SelectItem>
            {pessoasDaAuditoria.map((pessoa) => (
              <SelectItem key={pessoa} value={pessoa}>
                {pessoa}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={filtroTipo} onValueChange={setFiltroTipo}>
          <SelectTrigger className="w-44 rounded-full" aria-label="Filtrar por tipo">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Tipo: todos</SelectItem>
            {(Object.keys(TIPO_AUDITORIA) as Array<keyof typeof TIPO_AUDITORIA>).map((tipo) => (
              <SelectItem key={tipo} value={tipo}>
                {TIPO_AUDITORIA[tipo]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={filtroPeriodo} onValueChange={setFiltroPeriodo}>
          <SelectTrigger className="w-36 rounded-full" aria-label="Filtrar por período">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PERIODOS_AUDITORIA.map((periodo) => (
              <SelectItem key={periodo.valor} value={periodo.valor}>
                {periodo.rotulo}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <BarraAcoes.Espaco />
        <span
          className="px-2 text-[11px] text-muted-foreground"
          title="Histórico de gerações, importações e alterações de conexos."
        >
          os 1.000 mais recentes
        </span>
      </BarraAcoes>

      <AlertDialog
        open={!!desfazerAlvo}
        onOpenChange={(aberto) => {
          if (!aberto && !desfazendo) setDesfazerAlvo(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Desfazer esta importação?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                <p>
                  A carga de{" "}
                  <strong>{desfazerAlvo ? fmtDateTime(desfazerAlvo.criadoEm) : ""}</strong>
                  {desfazerAlvo?.arquivoNome ? (
                    <>
                      , do arquivo <strong>{desfazerAlvo.arquivoNome}</strong>
                    </>
                  ) : null}
                  , afetou{" "}
                  <strong>
                    {(desfazerAlvo?.quantidade ?? 0).toLocaleString("pt-BR")} conexo(s)
                  </strong>
                  .
                </p>
                <p>
                  Serão <strong>apagados</strong> os registros que ela criou — conexos, obras,
                  contratos, pessoas e tabelas auxiliares — e <strong>restaurados</strong> os
                  valores anteriores dos campos que ela alterou.
                </p>
                {/* Alterar cadastro compartilhado alcança conexos que nunca
                    estiveram na planilha; desfazer também. */}
                <p className="text-amber-700 dark:text-amber-400">
                  Se a carga alterou obra, contrato, pessoa ou função, o valor anterior volta para{" "}
                  <strong>todos</strong> os conexos que compartilham esse cadastro, não só os da
                  planilha. Não há como desfazer o desfazer.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={desfazendo}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={desfazendo}
              onClick={async (evento) => {
                evento.preventDefault();
                if (!desfazerAlvo) return;
                setDesfazendo(true);
                const tid = toast.loading("Desfazendo a importação…");
                try {
                  const resultado = await desfazerImportacao({
                    data: { auditId: desfazerAlvo.id },
                  });
                  toast.dismiss(tid);
                  if (!resultado.ok) {
                    toast.error(resultado.recusa ?? "Não foi possível desfazer esta carga.");
                    return;
                  }
                  const partes = [
                    resultado.conexos
                      ? `${resultado.conexos.toLocaleString("pt-BR")} conexo(s)`
                      : null,
                    resultado.produtos ? `${resultado.produtos} obra(s)` : null,
                    resultado.contratos ? `${resultado.contratos} contrato(s)` : null,
                    resultado.pessoas ? `${resultado.pessoas} pessoa(s)` : null,
                  ].filter(Boolean);
                  // O que a carga criou e ficou, por estar em uso por
                  // outros registros (1.4.33).
                  const ficaram = [
                    resultado.mantidos?.produtos ? `${resultado.mantidos.produtos} obra(s)` : null,
                    resultado.mantidos?.contratos
                      ? `${resultado.mantidos.contratos} contrato(s)`
                      : null,
                    resultado.mantidos?.pessoas ? `${resultado.mantidos.pessoas} pessoa(s)` : null,
                  ].filter(Boolean);
                  toast.success(
                    `Importação desfeita: ${partes.join(", ") || "nada a remover"}` +
                      (resultado.camposRestaurados
                        ? ` — ${resultado.camposRestaurados} campo(s) restaurado(s)`
                        : "") +
                      (ficaram.length
                        ? `. Ficaram ${ficaram.join(", ")} em uso por outros registros.`
                        : ""),
                    { duration: 12000 },
                  );
                  setDesfazerAlvo(null);
                  // O desfazer removeu cadastros: o cache das telas deles fica
                  // velho. Ver a mesma invalidação depois da importação.
                  invalidarProdutos();
                  invalidarPessoas();
                  invalidarContratos();
                  await reloadAudit();
                } catch (err) {
                  toast.dismiss(tid);
                  console.error("[auditoria] falha ao desfazer:", err);
                  toast.error("Falha ao desfazer a importação.");
                } finally {
                  setDesfazendo(false);
                }
              }}
            >
              {desfazendo ? (
                <>
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" /> Desfazendo…
                </>
              ) : (
                "Desfazer importação"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {audit.length === 0 ? (
        <div className="rounded-md border">
          <EmptyState
            icon={History}
            title="Sem registros de auditoria"
            description="Quando você gerar ou importar conexos, o histórico será exibido aqui."
          />
        </div>
      ) : (
        <DataTable<ConexoAudit>
          gridId="conexos-auditoria"
          rows={auditFiltrada}
          columns={auditColumns}
          search={auditBusca}
          pageSize={auditPageSize}
          getRowId={(registro) => registro.id}
          fill
        />
      )}
    </>
  );
}
