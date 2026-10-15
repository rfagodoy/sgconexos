/**
 * Aba Auditoria da tela de Conexos: as cargas, gerações e alterações, com a
 * planilha anexada e o Desfazer de uma carga.
 *
 * Saiu de `_app.conexos.tsx` na 1.2 (issue #30). Não divide estado com a
 * grade: tudo vem de `useConexosAudit()`.
 */
import { useCallback, useMemo, useState } from "react";
import { Download, History, Loader2, Search, Undo2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { usePermissions } from "@/lib/auth/permissions";
import { useConexosAudit, reloadAudit } from "@/lib/conexos/store";
import type { ConexoAudit } from "@/lib/conexos/types";
import { getConexoAuditArquivo } from "@/lib/conexos/actions";
import { desfazerImportacao } from "@/lib/conexos/import-actions";
import { invalidarProdutos } from "@/lib/produtos/store";
import { invalidarPessoas } from "@/lib/pessoas/store";
import { invalidarContratos } from "@/lib/contratos/store";
import { DataTable, type ColumnDef } from "@/components/conexos/data-table";
import { PAGE_SIZES, PAGE_SIZE_ALL } from "@/lib/conexos/tamanhos-pagina";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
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
function fmtBytes(n?: number): string {
  if (!n || n <= 0) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

// Acima deste tamanho o conteúdo da planilha NÃO é guardado (só nome+hash) —
// evita estourar o corpo do POST e inchar o banco. Ajuste conforme necessário.
const CARGA_ARQUIVO_CAP_BYTES = 25 * 1024 * 1024;

/** base64 → Blob para disparar o download do arquivo guardado na auditoria. */
function base64ToBlob(b64: string, type: string): Blob {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type });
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
function motivoParaNaoDesfazer(a: ConexoAudit): string | null {
  if (a.tipo !== "IMPORTACAO" && a.tipo !== "ATUALIZACAO")
    return "Só cargas de importação deixam rastro para desfazer.";
  if (!a.importId)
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
      [...new Set(audit.map((a) => a.usuarioNome ?? a.usuario ?? "").filter(Boolean))].sort(
        (a, b) => a.localeCompare(b, "pt-BR"),
      ),
    [audit],
  );
  const auditFiltrada = useMemo(() => {
    const dias = PERIODOS_AUDITORIA.find((p) => p.valor === filtroPeriodo)?.dias ?? null;
    let desde = 0;
    if (dias !== null) {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - (dias - 1));
      desde = d.getTime();
    }
    return audit.filter(
      (a) =>
        (filtroQuem === "todos" || (a.usuarioNome ?? a.usuario ?? "") === filtroQuem) &&
        (filtroTipo === "todos" || a.tipo === filtroTipo) &&
        (dias === null || new Date(a.criadoEm).getTime() >= desde),
    );
  }, [audit, filtroQuem, filtroTipo, filtroPeriodo]);
  const [auditPageSize, setAuditPageSize] = useState(50);
  const { has } = usePermissions();
  const canImportar = has("conexos.importar");
  const [desfazerAlvo, setDesfazerAlvo] = useState<ConexoAudit | null>(null);
  const [desfazendo, setDesfazendo] = useState(false);

  // Baixa a planilha guardada de uma carga (blob no banco → download local).
  const baixarArquivo = useCallback(async (a: ConexoAudit) => {
    try {
      const res = await getConexoAuditArquivo({ data: { auditId: a.id } });
      if (!res) {
        toast.error("Planilha não encontrada para este registro.");
        return;
      }
      const blob = base64ToBlob(
        res.conteudoBase64,
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = res.nome || a.arquivoNome || "carga.xlsx";
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error("[auditoria] falha ao baixar planilha:", err);
      toast.error("Falha ao baixar a planilha.");
    }
  }, []);

  const auditColumns = useMemo<ColumnDef<ConexoAudit>[]>(
    () => [
      {
        id: "quando",
        header: "Quando",
        type: "text",
        accessor: (a) => a.criadoEm,
        width: 160,
        render: (a) => <span className="tabular-nums">{fmtDateTime(a.criadoEm)}</span>,
      },
      {
        id: "quem",
        header: "Quem",
        type: "text",
        accessor: (a) => a.usuarioNome ?? a.usuario ?? "",
        width: 200,
        // Registro anterior à 1.1.12: o nome não foi gravado e não volta.
        render: (a) =>
          a.usuario === SEM_REGISTRO ? (
            <span
              className="italic text-muted-foreground"
              title="Registro anterior à versão 1.1.12, quando quem fez a operação não era gravado."
            >
              {a.usuarioNome}
            </span>
          ) : (
            <span>{a.usuarioNome ?? a.usuario}</span>
          ),
      },
      {
        id: "tipo",
        header: "Tipo",
        type: "enum",
        accessor: (a) => a.tipo ?? "",
        width: 130,
        enumOptions: ["GERACAO", "IMPORTACAO", "COMPLEMENTO", "ATUALIZACAO", "NUMERACAO"],
        render: (a) => <span>{a.tipo ? TIPO_AUDITORIA[a.tipo] : ""}</span>,
      },
      {
        id: "duracao",
        header: "Duração",
        type: "text",
        accessor: (a) => a.duracaoMs ?? "",
        width: 110,
        render: (a) =>
          a.duracaoMs == null ? (
            // Carga anterior à migration 007, ou ação que não é importação
            // (geração/complemento): não há tempo a mostrar, e exibir "0s"
            // faria parecer instantâneo.
            <span className="text-muted-foreground">—</span>
          ) : (
            <span className="tabular-nums">{fmtDuracao(a.duracaoMs)}</span>
          ),
      },
      {
        id: "quantidade",
        header: "Qtd.",
        type: "number",
        accessor: (a) => a.quantidade,
        width: 90,
      },
      {
        id: "arquivo",
        header: "Arquivo",
        type: "text",
        accessor: (a) => a.arquivoNome ?? "",
        width: 240,
        render: (a) => {
          if (!a.arquivoNome) return <span className="text-muted-foreground">—</span>;
          const temBlob =
            !!a.arquivoHash && (a.arquivoTamanho ?? Infinity) <= CARGA_ARQUIVO_CAP_BYTES;
          return (
            <span className="flex items-center gap-1.5">
              {temBlob ? (
                <button
                  type="button"
                  onClick={() => baixarArquivo(a)}
                  title={`Baixar planilha da carga${a.arquivoHash ? `\nSHA-256: ${a.arquivoHash}` : ""}`}
                  className="inline-flex items-center gap-1 text-primary hover:underline"
                >
                  <Download className="h-3.5 w-3.5 shrink-0" />
                  <span className="max-w-[150px] truncate">{a.arquivoNome}</span>
                </button>
              ) : (
                <span
                  className="max-w-[150px] truncate"
                  title={a.arquivoHash ? `SHA-256: ${a.arquivoHash}` : undefined}
                >
                  {a.arquivoNome}
                </span>
              )}
              {a.arquivoTamanho ? (
                <span className="shrink-0 text-xs text-muted-foreground">
                  {fmtBytes(a.arquivoTamanho)}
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
        accessor: (a) => a.detalhes ?? "",
        width: 460,
      },
      {
        id: "desfazer",
        header: "Desfazer",
        type: "text",
        accessor: (a) => (a.desfeitoEm ? "desfeita" : a.importId ? "disponível" : ""),
        width: 210,
        render: (a) => {
          const motivo = motivoParaNaoDesfazer(a);
          if (a.desfeitoEm) {
            return (
              <span className="text-xs text-muted-foreground">
                Desfeita em {fmtDateTime(a.desfeitoEm)}
                {a.desfeitoPor && a.desfeitoPor !== SEM_REGISTRO
                  ? ` por ${a.desfeitoPorNome ?? a.desfeitoPor}`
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
              onClick={() => setDesfazerAlvo(a)}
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
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Busca na auditoria..."
            value={auditBusca}
            onChange={(e) => setAuditBusca(e.target.value)}
            className="h-8 w-56 pl-7 text-sm"
          />
        </div>
        <Select
          value={auditPageSize === PAGE_SIZE_ALL ? "all" : String(auditPageSize)}
          onValueChange={(v) => setAuditPageSize(v === "all" ? PAGE_SIZE_ALL : Number(v))}
        >
          <SelectTrigger className="h-8 w-28 text-sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PAGE_SIZES.map((n) => (
              <SelectItem key={n} value={String(n)}>
                {n} / página
              </SelectItem>
            ))}
            <SelectItem value="all">Todos</SelectItem>
          </SelectContent>
        </Select>
        <Select value={filtroQuem} onValueChange={setFiltroQuem}>
          <SelectTrigger className="h-8 w-52 text-sm" aria-label="Filtrar por quem fez">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Quem: todos</SelectItem>
            {pessoasDaAuditoria.map((p) => (
              <SelectItem key={p} value={p}>
                {p}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={filtroTipo} onValueChange={setFiltroTipo}>
          <SelectTrigger className="h-8 w-48 text-sm" aria-label="Filtrar por tipo">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Tipo: todos</SelectItem>
            {(Object.keys(TIPO_AUDITORIA) as Array<keyof typeof TIPO_AUDITORIA>).map((t) => (
              <SelectItem key={t} value={t}>
                {TIPO_AUDITORIA[t]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={filtroPeriodo} onValueChange={setFiltroPeriodo}>
          <SelectTrigger className="h-8 w-40 text-sm" aria-label="Filtrar por período">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PERIODOS_AUDITORIA.map((p) => (
              <SelectItem key={p.valor} value={p.valor}>
                {p.rotulo}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="ml-auto text-xs text-muted-foreground">
          Histórico de gerações, importações e alterações de conexos (1.000 mais recentes).
        </span>
      </div>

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
              onClick={async (e) => {
                e.preventDefault();
                if (!desfazerAlvo) return;
                setDesfazendo(true);
                const tid = toast.loading("Desfazendo a importação…");
                try {
                  const r = await desfazerImportacao({ data: { auditId: desfazerAlvo.id } });
                  toast.dismiss(tid);
                  if (!r.ok) {
                    toast.error(r.recusa ?? "Não foi possível desfazer esta carga.");
                    return;
                  }
                  const partes = [
                    r.conexos ? `${r.conexos.toLocaleString("pt-BR")} conexo(s)` : null,
                    r.produtos ? `${r.produtos} obra(s)` : null,
                    r.contratos ? `${r.contratos} contrato(s)` : null,
                    r.pessoas ? `${r.pessoas} pessoa(s)` : null,
                  ].filter(Boolean);
                  toast.success(
                    `Importação desfeita: ${partes.join(", ") || "nada a remover"}` +
                      (r.camposRestaurados
                        ? ` — ${r.camposRestaurados} campo(s) restaurado(s)`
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
          getRowId={(a) => a.id}
          fill
        />
      )}
    </>
  );
}
