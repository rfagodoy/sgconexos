import { useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  ScrollText, Download, Upload, Table as TableIcon,
  Bookmark, Save, Trash2, Search, History, Copy, Undo2, Users, X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { usePermissions } from "@/lib/auth/permissions";

// ─── STORES E TIPOS ──────────────────────────────────────────────────────────
import { useConexos, useConexosAudit, updateConexo, createConexoManual, duplicarConexos, deleteConexo, gerarEstorno } from "@/lib/conexos/store";
import { ORIGEM_CONEXO_LABEL } from "@/lib/conexos/types";
import type { Conexo } from "@/lib/conexos/types";
import { useProdutos, getProduto, updateProduto } from "@/lib/produtos/store";
import { usePessoas, createPessoa, updatePessoa } from "@/lib/pessoas/store";
import { upsertPessoa } from "@/lib/pessoas/actions";
import { useContratos, updateContrato } from "@/lib/contratos/store";
import {
  funcoesStore, moedasStore, paisesStore, orcamentoStore,
  indicesReajusteStore, origemDespesaStore, tiposSolicitacaoStore, situacoesPagamentoStore,
  tiposObraStore,
} from "@/lib/lookups/stores";
import { buildRows, type ConexoRow } from "@/lib/conexos/derive";

// ─── COMPONENTES ─────────────────────────────────────────────────────────────
import { DataTable, type ColumnDef, type FilterValue } from "@/components/conexos/data-table";
import { RateioHerdeirosDialog } from "@/components/conexos/manual-actions";
import { ColumnsManagerButton, type NativeColumnMeta } from "@/components/conexos/columns-manager";
import { EmptyState } from "@/components/ui/empty-state";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent,
  DropdownMenuLabel, DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

// ─── EXPORT / IMPORT XLS ─────────────────────────────────────────────────────
import { downloadConexosXLSX } from "@/lib/conexos/export-xlsx";
import { parseAndImportXLSX, type ImportResult, type PessoaToCreate } from "@/lib/conexos/import-xlsx";

// ─── GERENCIADOR DE COLUNAS CUSTOMIZADAS ─────────────────────────────────────
import {
  useColumnsConfig, effectiveLabel, effectiveVisible, tipoToColumnType,
  type CampoTipo, type EntidadeVinculada,
} from "@/lib/conexos/custom-columns";

// ─── CONSTANTES ──────────────────────────────────────────────────────────────

const PAGE_SIZES = [50, 100, 250, 500];
const PAGE_SIZE_ALL = Number.MAX_SAFE_INTEGER;
const STORAGE_COLS   = "conexos:cols:v1";
const STORAGE_ORDER  = "conexos:cols:order:v1";
const STORAGE_PINNED = "conexos:cols:pinned:v1";
const STORAGE_VIEWS  = "conexos:views:v1";


// ─── ROTA ────────────────────────────────────────────────────────────────────

export const Route = createFileRoute("/_app/conexos")({
  component: ConexosPage,
});

// ─── TIPOS LOCAIS ────────────────────────────────────────────────────────────

interface SavedView {
  id: string;
  nome: string;
  filters: Record<string, FilterValue | undefined>;
  visibleCols: Record<string, boolean>;
}

// ─── UTILITÁRIOS ─────────────────────────────────────────────────────────────

function fmtDateTime(iso: string) {
  return new Date(iso).toLocaleString("pt-BR");
}

// ─── COMPONENTE PRINCIPAL ────────────────────────────────────────────────────

function ConexosPage() {
  const { has } = usePermissions();
  const canEditar           = has("conexos.editar");
  const canExportar         = has("conexos.exportar");
  const canImportar         = has("conexos.importar");
  const canGerenciarColunas = has("conexos.gerenciar_colunas");

  // ── Dados dos stores ──────────────────────────────────────────────────────
  const conexos     = useConexos();
  const audit       = useConexosAudit();
  const produtos    = useProdutos();
  const pessoas     = usePessoas();
  const contratos   = useContratos();
  const funcoes     = funcoesStore.use();
  const tiposObra   = tiposObraStore.use();
  const moedas      = moedasStore.use();
  const paises      = paisesStore.use();
  const orcamentos  = orcamentoStore.use();
  const indices     = indicesReajusteStore.use();
  const origens     = origemDespesaStore.use();
  const tiposSol    = tiposSolicitacaoStore.use();
  const situacoes   = situacoesPagamentoStore.use();
  const columnsCfg  = useColumnsConfig();

  // ── Estado da página ──────────────────────────────────────────────────────
  const [busca, setBusca]           = useState("");
  const [pageSize, setPageSize]     = useState(50);
  const [selected, setSelected]     = useState<Set<string>>(new Set());
  const [clipboardIds, setClipboardIds] = useState<string[]>([]);

  // Diálogos
  const [rateioFor, setRateioFor]               = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [estornoDialogOpen, setEstornoDialogOpen] = useState(false);
  const [estornoMotivo, setEstornoMotivo]         = useState("Estorno de pagamento a maior");

  // Visões salvas
  const [saveViewOpen, setSaveViewOpen] = useState(false);
  const [saveViewName, setSaveViewName] = useState("");
  const [views, setViews] = useState<SavedView[]>(() => {
    if (typeof window === "undefined") return [];
    try { return JSON.parse(window.localStorage.getItem(STORAGE_VIEWS) ?? "[]") as SavedView[]; }
    catch { return []; }
  });

  // Filtros e exportação
  const [filters, setFilters]         = useState<Record<string, FilterValue | undefined>>({});
  const [filteredRows, setFilteredRows] = useState<ConexoRow[]>([]);

  // Importação XLS
  const [importResult, setImportResult]     = useState<ImportResult | null>(null);
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [importApplying, setImportApplying]   = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ── Linhas derivadas (buildRows consome todos os stores) ──────────────────
  const rows = useMemo<ConexoRow[]>(
    () =>
      buildRows(conexos, {
        produtos, contratos, pessoas, funcoes, tiposObra,
        moedas, paises, orcamentos, indices,
        origemDespesa: origens,
        tiposSolicitacao: tiposSol,
        situacoes,
      }),
    [conexos, produtos, contratos, pessoas, funcoes, tiposObra, moedas, paises, orcamentos, indices, origens, tiposSol, situacoes],
  );

  // ── DEFINIÇÃO DE COLUNAS ──────────────────────────────────────────────────
  //
  // Cada bloco abaixo representa uma entidade. Adicionamos um bloco por vez,
  // validamos, e só então avançamos para a próxima entidade.
  //
  const allColumns = useMemo<ColumnDef<ConexoRow>[]>(() => {

    const cols: ColumnDef<ConexoRow>[] = [

      // ── CONEXO ───────────────────────────────────────────────────────────
      { id: "id",                   header: "ID",                    type: "text",   accessor: (r) => r.id,                   width: 110, sticky: true },

      // ── PRODUTO ───────────────────────────────────────────────────────────
      { id: "tipoObra",             header: "Tipo de obra",          type: "enum",   accessor: (r) => r.tipoObra,             width: 160, editable: true, editOptions: tiposObra.map((t) => ({ value: t.id, label: t.nome })), editOptionsRequired: true },
      { id: "produto",              header: "Título da obra",        type: "text",   accessor: (r) => r.produto,              width: 220, sticky: true, editable: true },
      { id: "numeroCapitulos",      header: "Número de capítulos",   type: "number", accessor: (r) => r.numeroCapitulos,      width: 140, editable: true },
      { id: "totalPagoElenco",      header: "Total pago ao elenco",  type: "money",  accessor: (r) => r.totalPagoElenco,      width: 170, editable: true },
      { id: "dataInicioGravacao",   header: "Início da gravação",    type: "date",   accessor: (r) => r.dataInicioGravacao,   width: 140, editable: true },
      { id: "dataFimGravacao",      header: "Final da gravação",     type: "date",   accessor: (r) => r.dataFimGravacao,      width: 140, editable: true },
      { id: "dataInicioExibicao",   header: "Início da exibição",    type: "date",   accessor: (r) => r.dataInicioExibicao,   width: 140, editable: true },
      { id: "dataFimExibicao",      header: "Término da exibição",   type: "date",   accessor: (r) => r.dataFimExibicao,      width: 150, editable: true },

      // ── CONTRATO SA ───────────────────────────────────────────────────────
      { id: "numeroContrato",    header: "Instrumento de prestação de serviços artísticos",           type: "text", accessor: (r) => r.numeroContrato,    width: 280, editable: true },
      { id: "numeroContratoSUse", header: "Cadastro sUse - Contrato de prestação de serviços e/ou Cadastro SAP", type: "text", accessor: (r) => r.numeroContratoSUse, width: 320, editable: true },

      // ── PESSOA / ELENCO ───────────────────────────────────────────────────
      { id: "participante",         header: "Participante",          type: "text",   accessor: (r) => r.participante,         width: 200, sticky: true, editable: true },
      { id: "funcao",               header: "Função",                type: "enum",   accessor: (r) => r.funcao,               width: 160, editable: true, editOptions: funcoes.map((f) => ({ value: f.id, label: f.nome })) },
      { id: "papel",                header: "Papel",                 type: "text",   accessor: (r) => r.papel,                width: 160, editable: true },

      // ── CONTRATO VENDA ────────────────────────────────────────────────────
      { id: "contratoVendaInstrumento",  header: "Instrumento de licenciamento",        type: "text", accessor: (r) => r.contratoVendaInstrumento,  width: 220, editable: true },
      { id: "contratoVendaNumeroSUse",   header: "Cadastro sUse — Contrato licenciamento", type: "text", accessor: (r) => r.contratoVendaNumeroSUse, width: 240, editable: true },

      // ── LICENCIAMENTO ─────────────────────────────────────────────────────
      { id: "licenciamentoOrcamento",    header: "Orçamento (Venda)",                  type: "enum", accessor: (r) => r.licenciamentoOrcamento,    width: 180, editable: true, editOptions: orcamentos.map((o) => ({ value: o.id, label: `${o.codigo} — ${o.nome}` })) },
      { id: "licenciamentoOrdem",        header: "Ordem",                              type: "text", accessor: (r) => r.licenciamentoOrdem,        width: 100, editable: true },
      { id: "licenciamentoDataBase",     header: "Data base (Licenciamento)",          type: "date", accessor: (r) => r.licenciamentoDataBase,     width: 180, editable: true },
      { id: "licenciamentoObservacoes",  header: "Observações (Licenciamento)",        type: "text", accessor: (r) => r.licenciamentoObservacoes,  width: 220, editable: true },

      // ── REEXIBIÇÃO ────────────────────────────────────────────────────────
      { id: "dataReexibicao",            header: "Data da reexibição",                 type: "date",   accessor: (r) => r.dataReexibicao,           width: 160, editable: true },
      { id: "reexibicaoDataBase",        header: "Data base (Reexibição)",             type: "date",   accessor: (r) => r.reexibicaoDataBase,        width: 180, editable: true },
      { id: "reexibicaoOrcamento",       header: "Orçamento (Reexibição)",             type: "enum",   accessor: (r) => r.reexibicaoOrcamento,       width: 200, editable: true, editOptions: orcamentos.map((o) => ({ value: o.id, label: `${o.codigo} — ${o.nome}` })) },
      { id: "reexibicaoOrdem",           header: "Ordem",                              type: "text",   accessor: (r) => r.reexibicaoOrdem,           width: 100, editable: true },
      { id: "capitulosReexibidos",       header: "Capítulos reexibidos",               type: "number", accessor: (r) => r.capitulosReexibidos,       width: 160, editable: true },
      { id: "reexibicaoObservacoes",     header: "Observações (Reexibição)",           type: "text",   accessor: (r) => r.reexibicaoObservacoes,     width: 220, editable: true },

    ];

    // Aplica overrides de rótulo
    const withOverrides = cols.map((c) => ({
      ...c,
      header: effectiveLabel(c.id, c.header, columnsCfg.overrides),
    }));

    // Colunas customizadas criadas pelo usuário
    const customCols: ColumnDef<ConexoRow>[] = columnsCfg.custom
      .filter((cc) => cc.visible)
      .map((cc) => ({
        id: `cf:${cc.technicalName}`,
        header: cc.label,
        type: tipoToColumnType(cc.type),
        accessor: (r: ConexoRow) => r._raw.customFields?.[cc.technicalName],
        width: 160,
        enumOptions:
          cc.type === "lista" ? cc.opcoes
          : cc.type === "checkbox" ? ["Sim", "Não"]
          : undefined,
        tooltip: `Campo customizado (${cc.entidade}) — ${cc.technicalName}`,
      }));

    return [...withOverrides, ...customCols];
  }, [columnsCfg, tiposObra, funcoes, orcamentos]);

  // ── METADADOS PARA O GERENCIADOR DE COLUNAS ───────────────────────────────
  //
  // A regex de cada entidade deve incluir todos os ids de colunas daquela entidade.
  // Atualizar aqui sempre que adicionar novas colunas.
  //
  const nativeMeta = useMemo<NativeColumnMeta[]>(() => {
    const ENTIDADE_BY_PREFIX: Array<[RegExp, EntidadeVinculada]> = [
      [/^(produto|tipoObra|numeroCapitulos|totalPagoElenco|dataInicioGravacao|dataFimGravacao|dataInicioExibicao|dataFimExibicao)$/, "PRODUTO"],
      [/^(numeroContrato|numeroContratoSUse)$/, "CONTRATO"],
      [/^(participante)$/, "PESSOA"],
      [/^(funcao|papel)$/, "ELENCO"],
      [/^(contratoVendaInstrumento|contratoVendaNumeroSUse|licenciamentoOrcamento|licenciamentoOrdem|licenciamentoDataBase|licenciamentoObservacoes)$/, "LICENCIAMENTO"],
      [/^(dataReexibicao|reexibicaoDataBase|reexibicaoOrcamento|reexibicaoOrdem|capitulosReexibidos|reexibicaoObservacoes)$/, "REEXIBICAO"],
    ];
    const TYPE_MAP: Record<string, CampoTipo> = {
      text: "texto", number: "numero", money: "valor",
      percent: "numero", date: "data", enum: "lista",
    };
    return allColumns
      .filter((c) => !c.id.startsWith("cf:"))
      .map<NativeColumnMeta>((c) => {
        const entidade =
          ENTIDADE_BY_PREFIX.find(([re]) => re.test(c.id))?.[1] ?? "MANUTENCAO_CONEXOS";
        const type = TYPE_MAP[c.type] ?? "texto";
        return {
          id: c.id,
          technicalName: c.id,
          defaultLabel: c.header,
          type,
          entidade,
          defaultMaxLength: type === "texto" ? 255 : type === "numero" || type === "valor" ? 18 : undefined,
          defaultSticky: c.sticky ?? false,
        };
      });
  }, [allColumns]);

  // ── VISIBILIDADE E ORDENAÇÃO DAS COLUNAS ──────────────────────────────────

  const [visibleCols, setVisibleCols] = useState<Record<string, boolean>>(() => {
    if (typeof window === "undefined") return {};
    try { return JSON.parse(window.localStorage.getItem(STORAGE_COLS) ?? "{}"); }
    catch { return {}; }
  });

  const [colOrder, setColOrderState] = useState<Record<string, number>>(() => {
    if (typeof window === "undefined") return {};
    try { return JSON.parse(window.localStorage.getItem(STORAGE_ORDER) ?? "{}"); }
    catch { return {}; }
  });

  const [colPinned, setColPinnedState] = useState<Record<string, boolean>>(() => {
    if (typeof window === "undefined") return {};
    try { return JSON.parse(window.localStorage.getItem(STORAGE_PINNED) ?? "{}"); }
    catch { return {}; }
  });

  const toggleCol = (id: string, v: boolean) => {
    setVisibleCols((p) => {
      const next = { ...p, [id]: v };
      try { window.localStorage.setItem(STORAGE_COLS, JSON.stringify(next)); } catch {/* ignore */}
      return next;
    });
  };

  const setColOrder = (id: string, order: number | undefined) => {
    setColOrderState((p) => {
      const next = { ...p };
      if (order === undefined) delete next[id]; else next[id] = order;
      try { window.localStorage.setItem(STORAGE_ORDER, JSON.stringify(next)); } catch {/* ignore */}
      return next;
    });
  };

  const toggleColPin = (id: string, pinned: boolean) => {
    setColPinnedState((p) => {
      const next = { ...p, [id]: pinned };
      try { window.localStorage.setItem(STORAGE_PINNED, JSON.stringify(next)); } catch {/* ignore */}
      return next;
    });
  };

  const handleColumnReorder = (fromId: string, toId: string) => {
    setColOrderState((prev) => {
      // Build ordered list of all visible column ids (excluding "id" which is always first)
      const allIds = allColumns.map((c) => c.id).filter((id) => id !== "id");
      const sorted = [...allIds].sort((a, b) => {
        const oa = prev[a] ?? Infinity;
        const ob = prev[b] ?? Infinity;
        return oa - ob;
      });
      const fromIdx = sorted.indexOf(fromId);
      const toIdx = sorted.indexOf(toId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      sorted.splice(fromIdx, 1);
      sorted.splice(toIdx, 0, fromId);
      const next: Record<string, number> = {};
      sorted.forEach((id, idx) => { next[id] = idx + 1; });
      try { window.localStorage.setItem(STORAGE_ORDER, JSON.stringify(next)); } catch {/* ignore */}
      return next;
    });
  };

  const isVisible = (id: string) =>
    visibleCols[id] !== false && effectiveVisible(id, true, columnsCfg.overrides);

  const columns = useMemo(
    () =>
      allColumns
        .filter((c) => isVisible(c.id))
        .map((c) => ({
          ...c,
          sticky: colPinned[c.id] !== undefined ? colPinned[c.id] : (c.sticky ?? false),
        }))
        .sort((a, b) => {
          const oa = a.id === "id" ? -Infinity : (colOrder[a.id] ?? Infinity);
          const ob = b.id === "id" ? -Infinity : (colOrder[b.id] ?? Infinity);
          return oa - ob;
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allColumns, visibleCols, columnsCfg.overrides, colOrder, colPinned],
  );


  // ── EDIÇÃO INLINE ─────────────────────────────────────────────────────────
  const onCellEdit = (rowId: string, colId: string, value: string) => {
    const row = rows.find((r) => r.id === rowId);
    if (!row) return;
    const raw = row._raw;
    const num = (v: string) => (v === "" ? undefined : Number(v));
    const str = (v: string) => v || undefined;

    // ── PRODUTO ───────────────────────────────────────────────────────────────
    if (colId === "produto")            { updateProduto(raw.produtoId, { titulo: value }); return; }
    if (colId === "numeroCapitulos")    { updateProduto(raw.produtoId, { numeroCapitulos: num(value) ?? 0 }); return; }
    if (colId === "totalPagoElenco")    { updateProduto(raw.produtoId, { totalPagoElenco: num(value) }); return; }
    if (colId === "dataInicioGravacao") { updateProduto(raw.produtoId, { dataInicioGravacao: value }); return; }
    if (colId === "dataFimGravacao")    { updateProduto(raw.produtoId, { dataFimGravacao: value }); return; }
    if (colId === "dataInicioExibicao") { updateProduto(raw.produtoId, { dataInicioExibicao: value }); return; }
    if (colId === "dataFimExibicao")    { updateProduto(raw.produtoId, { dataFimExibicao: value }); return; }
    if (colId === "tipoObra") {
      if (value) updateProduto(raw.produtoId, { tipoObraId: value });
      return;
    }

    // ── CONTRATO SA ───────────────────────────────────────────────────────────
    if (colId === "numeroContrato")    { updateContrato(raw.contratoId, { numeroContrato: value }); return; }
    if (colId === "numeroContratoSUse") { updateContrato(raw.contratoId, { numeroContratoSUse: str(value) }); return; }

    // ── PESSOA ────────────────────────────────────────────────────────────────
    if (colId === "participante") { updatePessoa(raw.pessoaId, { nome: value }); return; }

    // ── ELENCO ────────────────────────────────────────────────────────────────
    if (colId === "papel") { updateConexo(rowId, { papel: str(value) ?? "" }); return; }
    if (colId === "funcao") {
      updateConexo(rowId, { funcaoId: (value as string) || undefined });
      return;
    }

    // ── CONTRATO VENDA ────────────────────────────────────────────────────────
    if (colId === "contratoVendaInstrumento" || colId === "contratoVendaNumeroSUse") {
      const produto = getProduto(raw.produtoId);
      const lic = produto?.licenciamentos.find((l) => l.id === raw.licenciamentoId);
      if (lic?.contratoId) {
        const patch = colId === "contratoVendaInstrumento"
          ? { instrumentoLicenciamento: str(value) }
          : { numeroContratoSUseLicenciamento: str(value) };
        updateContrato(lic.contratoId, patch);
      }
      return;
    }

    // ── LICENCIAMENTO ─────────────────────────────────────────────────────────
    if (["licenciamentoOrdem", "licenciamentoDataBase", "licenciamentoObservacoes", "licenciamentoOrcamento"].includes(colId)) {
      const produto = getProduto(raw.produtoId);
      if (produto && raw.licenciamentoId) {
        const updatedLics = produto.licenciamentos.map((l) => {
          if (l.id !== raw.licenciamentoId) return l;
          if (colId === "licenciamentoOrdem")         return { ...l, ordem: str(value) };
          if (colId === "licenciamentoDataBase")      return { ...l, dataBase: str(value) };
          if (colId === "licenciamentoObservacoes")   return { ...l, observacoes: str(value) };
          if (colId === "licenciamentoOrcamento") {
            return { ...l, orcamentoId: (value as string) || undefined };
          }
          return l;
        });
        updateProduto(raw.produtoId, { licenciamentos: updatedLics });
      }
      return;
    }

    // ── REEXIBIÇÃO ────────────────────────────────────────────────────────────
    if (["dataReexibicao", "reexibicaoDataBase", "reexibicaoOrdem", "reexibicaoObservacoes", "reexibicaoOrcamento", "capitulosReexibidos"].includes(colId)) {
      const produto = getProduto(raw.produtoId);
      if (produto && raw.reexibicaoId) {
        const updatedRx = produto.reexibicoes.map((r) => {
          if (r.id !== raw.reexibicaoId) return r;
          if (colId === "dataReexibicao")        return { ...r, data: value };
          if (colId === "reexibicaoDataBase")    return { ...r, dataBase: str(value) };
          if (colId === "reexibicaoOrdem")       return { ...r, ordem: str(value) };
          if (colId === "reexibicaoObservacoes") return { ...r, observacoes: str(value) };
          if (colId === "capitulosReexibidos")   return { ...r, capitulosReexibidos: num(value) ?? undefined };
          if (colId === "reexibicaoOrcamento") {
            return { ...r, orcamentoId: (value as string) || undefined };
          }
          return r;
        });
        updateProduto(raw.produtoId, { reexibicoes: updatedRx });
      }
      return;
    }
  };

  // ── EXPORTAÇÃO XLS ────────────────────────────────────────────────────────
  const exportar = async () => {
    const data = filteredRows.length ? filteredRows : rows;
    await downloadConexosXLSX(
      `conexos-${new Date().toISOString().slice(0, 10)}.xlsx`,
      data,
      columns.map((c) => ({ id: c.id, header: c.header, getValue: c.accessor, editable: c.editable === true })),
    );
  };

  // ── IMPORTAÇÃO XLS ────────────────────────────────────────────────────────
  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    const buffer = await file.arrayBuffer();
    const result = await parseAndImportXLSX(buffer, {
      conexos, produtos, pessoas,
      tiposSolicitacao: tiposSol, situacoes, origemDespesa: origens, indices,
      createLookup: {
        tiposSolicitacao: (nome) => tiposSolicitacaoStore.create({ nome }),
        situacoes:        (nome) => situacoesPagamentoStore.create({ nome }),
        origemDespesa:    (nome) => origemDespesaStore.create({ nome }),
        indices:          (nome) => indicesReajusteStore.create({ nome }),
      },
    });
    setImportResult(result);
    if (result.errorBuffer) {
      const blob = new Blob([result.errorBuffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `conexos-erros-${new Date().toISOString().slice(0, 10)}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      toast.error(`${result.issues.length} erro(s) encontrado(s). Arquivo com destaques baixado.`);
    } else if (result.toCreate.length > 0 || result.toUpdate.length > 0) {
      setImportDialogOpen(true);
    } else {
      toast.info("Nenhuma alteração encontrada no arquivo.");
    }
  };

  const handleImportConfirm = async () => {
    if (!importResult) return;
    setImportApplying(true);

    // 1. Cria participantes novos em memória e aguarda o save no banco
    //    antes de criar conexos — evita FK violation por race condition.
    const pessoaIdByName = new Map<string, string>();
    const pessoaSaves: Promise<unknown>[] = [];
    for (const c of importResult.toCreate) {
      if (!c.pessoaToCreate) continue;
      const nameLower = c.participante.toLowerCase();
      if (pessoaIdByName.has(nameLower)) continue;
      const nova = createPessoa({
        ...(c.pessoaToCreate as Omit<PessoaToCreate, never>),
        codigoSap: "",
        email: "",
        telefonesCelular: [],
        telefonesFixo: [],
        status: "ATIVO",
      });
      pessoaIdByName.set(nameLower, nova.id);
      pessoaSaves.push(upsertPessoa({ data: nova }));
    }
    if (pessoaSaves.length > 0) await Promise.allSettled(pessoaSaves);

    // 2. Cria conexos com FK garantida
    let criados = 0; let atualizados = 0;
    for (const c of importResult.toCreate) {
      const pessoaId = c.pessoaToCreate
        ? (pessoaIdByName.get(c.participante.toLowerCase()) ?? "")
        : c.pessoaId;
      createConexoManual({ produtoId: c.produtoId, pessoaId, origem: c.origem, ...c.fields });
      criados++;
    }
    for (const u of importResult.toUpdate) {
      updateConexo(u.id, u.changes);
      atualizados++;
    }

    setImportApplying(false);
    setImportDialogOpen(false);
    setImportResult(null);

    const pessoasCriadas = pessoaIdByName.size;
    let msg = `Importação concluída: ${criados} conexo(s) criado(s), ${atualizados} atualizado(s)`;
    if (pessoasCriadas > 0) msg += `, ${pessoasCriadas} participante(s) novo(s) cadastrado(s)`;
    toast.success(msg + ".");
  };

  // ── VISÕES SALVAS ─────────────────────────────────────────────────────────
  const persistViews = (next: SavedView[]) => {
    setViews(next);
    try { window.localStorage.setItem(STORAGE_VIEWS, JSON.stringify(next)); } catch {/* ignore */}
  };

  const salvarVisao = () => { setSaveViewName(""); setSaveViewOpen(true); };

  const handleSaveView = () => {
    const nome = saveViewName.trim();
    if (!nome) return;
    persistViews([...views, { id: `v-${Date.now().toString(36)}`, nome, filters, visibleCols }]);
    setSaveViewOpen(false);
    setSaveViewName("");
    toast.success("Visão salva.");
  };

  const carregarVisao = (v: SavedView) => { setFilters(v.filters); setVisibleCols(v.visibleCols); };
  const removerVisao  = (id: string)   => persistViews(views.filter((v) => v.id !== id));

  // ── AÇÕES EM LOTE ─────────────────────────────────────────────────────────
  const handleDelete = () => {
    let removidos = 0; let elencoRem = 0;
    for (const id of selected) {
      const r = deleteConexo(id);
      if (r.excluido) removidos++;
      if (r.elencoRemovido) elencoRem++;
    }
    setSelected(new Set());
    setConfirmDeleteOpen(false);
    toast.success(`${removidos} conexo(s) excluído(s).${elencoRem ? ` ${elencoRem} item(ns) de elenco removido(s).` : ""}`);
  };

  const handleEstorno = () => {
    const id = [...selected][0];
    if (!id) return;
    const novo = gerarEstorno(id, estornoMotivo.trim() || undefined);
    if (novo) {
      toast.success(`Estorno gerado: ${novo.id}`);
      setSelected(new Set([novo.id]));
    }
    setEstornoDialogOpen(false);
    setEstornoMotivo("Estorno de pagamento a maior");
  };

  // ── JSX ───────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-6">

      {/* Cabeçalho da página */}
      <div className="flex flex-wrap items-end justify-between gap-3 border-b pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary/10 text-primary">
              <TableIcon className="h-4 w-4" />
            </div>
            <h1 className="text-2xl font-semibold tracking-tight">Conexos</h1>
          </div>
          <p className="text-sm text-muted-foreground">
            Tela central de consulta e manutenção de direitos conexos gerados por venda, reexibição ou importação.
          </p>
        </div>
      </div>

      <Tabs defaultValue="consulta" className="space-y-4">
        <TabsList>
          <TabsTrigger value="consulta"><TableIcon className="mr-2 h-4 w-4" /> Consulta</TabsTrigger>
          <TabsTrigger value="auditoria"><ScrollText className="mr-2 h-4 w-4" /> Auditoria</TabsTrigger>
        </TabsList>

        {/* ── ABA CONSULTA ────────────────────────────────────────────────── */}
        <TabsContent value="consulta" className="space-y-3">

          {/* Toolbar unificada */}
          <Card className="border-muted-foreground/10 shadow-sm">
            {/* Linha principal: busca, paginação, export/import, colunas, visões */}
            <CardContent className="flex flex-wrap items-center gap-2 py-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Busca global..."
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  className="h-9 w-72 pl-7"
                />
              </div>

              <Select
                value={pageSize === PAGE_SIZE_ALL ? "all" : String(pageSize)}
                onValueChange={(v) => setPageSize(v === "all" ? PAGE_SIZE_ALL : Number(v))}
              >
                <SelectTrigger className="h-9 w-32"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PAGE_SIZES.map((n) => (
                    <SelectItem key={n} value={String(n)}>{n} / página</SelectItem>
                  ))}
                  <SelectItem value="all">Todos</SelectItem>
                </SelectContent>
              </Select>

              {canExportar && (
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button variant="outline" size="sm" className="h-9" onClick={exportar}>
                        <Download className="mr-1 h-4 w-4" /> Exportar XLS
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>
                      <p>Exporta os registros visíveis. Células brancas são editáveis; cinzas são somente leitura. Use "Importar XLS" para reimportar com alterações.</p>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              )}

              {canImportar && (
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button variant="outline" size="sm" className="h-9" onClick={() => fileInputRef.current?.click()}>
                        <Upload className="mr-1 h-4 w-4" /> Importar XLS
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>
                      <p>Reimporta planilha exportada. ID vazio cria novo registro; ID existente atualiza. Apenas células brancas são aplicadas.</p>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              )}

              <input ref={fileInputRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={handleImportFile} />

              {canGerenciarColunas && (
                <ColumnsManagerButton
                  nativeColumns={nativeMeta}
                  colOrder={colOrder}
                  colPinned={colPinned}
                  onToggleVisible={toggleCol}
                  onSetOrder={setColOrder}
                  onTogglePin={toggleColPin}
                />
              )}

              {/* Visões salvas */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="h-9">
                    <Bookmark className="mr-1 h-4 w-4" /> Visões
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-72">
                  <DropdownMenuLabel>Visões salvas</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {views.length === 0 && (
                    <div className="px-2 py-1.5 text-xs text-muted-foreground">Nenhuma visão salva.</div>
                  )}
                  {views.map((v) => (
                    <div key={v.id} className="flex items-center gap-1 px-1">
                      <button
                        type="button"
                        onClick={() => carregarVisao(v)}
                        className="flex-1 truncate rounded px-2 py-1 text-left text-xs hover:bg-muted"
                      >
                        {v.nome}
                      </button>
                      <button
                        type="button"
                        onClick={() => removerVisao(v.id)}
                        className="rounded p-1 text-muted-foreground hover:text-destructive"
                        title="Remover"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                  <DropdownMenuSeparator />
                  <button
                    type="button"
                    onClick={salvarVisao}
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-muted"
                  >
                    <Save className="h-3 w-3" /> Salvar visão atual…
                  </button>
                </DropdownMenuContent>
              </DropdownMenu>
            </CardContent>

            {/* Barra de ações — sempre reserva espaço, conteúdo anima ao selecionar */}
            <div className="border-t border-muted-foreground/10 flex min-h-[40px] flex-wrap items-center gap-2 px-4 py-2">
              {selected.size > 0 ? (
                <div className="animate-in fade-in slide-in-from-top-1 duration-150 flex flex-wrap items-center gap-2 w-full">
                  <span className="text-xs font-medium text-muted-foreground shrink-0">
                    {selected.size} selecionado(s)
                  </span>
                  <div className="h-4 w-px bg-border shrink-0" />
                  <Button
                    size="sm" variant="outline"
                    onClick={() => { setClipboardIds([...selected]); toast.success(`${selected.size} linha(s) copiada(s).`); }}
                    title="Copiar linhas selecionadas"
                  >
                    <Copy className="mr-1 h-4 w-4" /> Copiar
                  </Button>
                  <Button
                    size="sm" variant="outline"
                    disabled={clipboardIds.length === 0}
                    onClick={() => {
                      const novos = duplicarConexos(clipboardIds);
                      toast.success(`${novos.length} linha(s) coladas como novos registros.`);
                      setSelected(new Set(novos.map((n) => n.id)));
                    }}
                    title="Colar como novas linhas"
                  >
                    Colar {clipboardIds.length > 0 && `(${clipboardIds.length})`}
                  </Button>
                  <Button
                    size="sm" variant="outline"
                    disabled={selected.size !== 1}
                    onClick={() => setEstornoDialogOpen(true)}
                    title="Gera registro com valores negativos para ajuste"
                  >
                    <Undo2 className="mr-1 h-4 w-4" /> Estorno
                  </Button>
                  <Button
                    size="sm" variant="outline"
                    disabled={selected.size !== 1}
                    onClick={() => setRateioFor([...selected][0] ?? null)}
                  >
                    <Users className="mr-1 h-4 w-4" /> Rateio herdeiros
                  </Button>
                  <Button
                    size="sm" variant="destructive"
                    onClick={() => setConfirmDeleteOpen(true)}
                  >
                    <Trash2 className="mr-1 h-4 w-4" /> Excluir
                  </Button>
                  <button
                    type="button"
                    className="ml-auto rounded p-1 text-muted-foreground hover:text-foreground"
                    title="Limpar seleção"
                    onClick={() => setSelected(new Set())}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <span className="text-xs text-muted-foreground">
                  Selecione linhas para habilitar ações em lote
                </span>
              )}
            </div>
          </Card>

          {/* Tabela principal */}
          <DataTable<ConexoRow>
            rows={rows}
            columns={columns}
            search={busca}
            pageSize={pageSize}
            getRowId={(r) => r.id}
            filters={filters}
            onFiltersChange={setFilters}
            onFilteredRowsChange={setFilteredRows}
            selected={selected}
            onSelectedChange={setSelected}
            onCellEdit={canEditar ? onCellEdit : undefined}
            onColumnReorder={handleColumnReorder}
            containerHeight="calc(100vh - 16rem)"
          />
        </TabsContent>

        {/* ── ABA AUDITORIA ────────────────────────────────────────────────── */}
        <TabsContent value="auditoria">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Auditoria de gerações</CardTitle>
              <CardDescription>Histórico das execuções da ação "Gerar conexos".</CardDescription>
            </CardHeader>
            <CardContent className={audit.length === 0 ? "" : "p-0"}>
              {audit.length === 0 ? (
                <EmptyState
                  icon={History}
                  title="Sem registros de auditoria"
                  description='Quando você executar "Gerar conexos" em um produto, o histórico será exibido aqui.'
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Quando</TableHead>
                      <TableHead>Quem</TableHead>
                      <TableHead>Produto</TableHead>
                      <TableHead>Origem</TableHead>
                      <TableHead className="text-right">Qtd.</TableHead>
                      <TableHead>Detalhes</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {audit.map((a) => {
                      const prod = produtos.find((p) => p.id === a.produtoId);
                      return (
                        <TableRow key={a.id}>
                          <TableCell className="text-xs tabular-nums">{fmtDateTime(a.criadoEm)}</TableCell>
                          <TableCell className="text-sm">
                            {a.usuarioNome ?? a.usuario ?? <span className="text-muted-foreground">—</span>}
                          </TableCell>
                          <TableCell>{prod?.titulo ?? a.produtoId}</TableCell>
                          <TableCell>{ORIGEM_CONEXO_LABEL[a.origem]}</TableCell>
                          <TableCell className="text-right tabular-nums">{a.quantidade}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">{a.detalhes}</TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* ── PAINÉIS E DIÁLOGOS ──────────────────────────────────────────────── */}


      <RateioHerdeirosDialog
        conexoId={rateioFor}
        onClose={() => setRateioFor(null)}
      />

      {/* Confirmar exclusão */}
      <AlertDialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir {selected.size} conexo(s)?</AlertDialogTitle>
            <AlertDialogDescription>
              Os IDs não poderão ser reutilizados. Participantes correspondentes serão removidos
              do elenco do produto quando aplicável. Esta ação é permanente.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Salvar visão */}
      <Dialog open={saveViewOpen} onOpenChange={setSaveViewOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Salvar visão</DialogTitle>
            <DialogDescription>A visão salva preserva os filtros e colunas visíveis atuais.</DialogDescription>
          </DialogHeader>
          <Input
            placeholder="Nome da visão"
            value={saveViewName}
            onChange={(e) => setSaveViewName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleSaveView()}
            autoFocus
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setSaveViewOpen(false)}>Cancelar</Button>
            <Button onClick={handleSaveView} disabled={!saveViewName.trim()}>Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Preview de importação */}
      <Dialog open={importDialogOpen} onOpenChange={setImportDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Confirmar importação</DialogTitle>
            <DialogDescription>Revise as operações antes de aplicar.</DialogDescription>
          </DialogHeader>
          {importResult && (() => {
            const pessoasNovas = [...new Map(
              importResult.toCreate
                .filter(c => c.pessoaToCreate)
                .map(c => [c.participante.toLowerCase(), c.participante])
            ).values()];
            return (
            <div className="space-y-3">
              <div className="space-y-1.5 rounded-md border p-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Linhas processadas:</span>
                  <span className="font-medium">{importResult.totalRows}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Novos conexos:</span>
                  <span className="font-medium text-green-600">{importResult.toCreate.length}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Atualizações:</span>
                  <span className="font-medium text-blue-600">{importResult.toUpdate.length}</span>
                </div>
                {pessoasNovas.length > 0 && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Participantes novos a cadastrar:</span>
                    <span className="font-medium text-amber-600">{pessoasNovas.length}</span>
                  </div>
                )}
              </div>
              {pessoasNovas.length > 0 && (
                <div className="space-y-1">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Participantes novos</p>
                  <div className="max-h-28 overflow-auto rounded border text-xs">
                    {pessoasNovas.map((nome, i) => (
                      <div key={i} className="flex items-center gap-2 px-2 py-1.5 even:bg-muted/30">
                        <span className="font-bold text-amber-600">+</span>
                        <span>{nome}</span>
                        <span className="ml-auto text-muted-foreground">será cadastrado</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {importResult.toCreate.length > 0 && (
                <div className="space-y-1">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">A criar</p>
                  <div className="max-h-40 overflow-auto rounded border text-xs">
                    {importResult.toCreate.map((c, i) => (
                      <div key={i} className="flex items-center gap-2 px-2 py-1.5 even:bg-muted/30">
                        <span className="font-bold text-green-600">+</span>
                        <span className="font-medium">{c.produto}</span>
                        <span className="text-muted-foreground">·</span>
                        <span>{c.participante}</span>
                        <span className="text-muted-foreground">·</span>
                        <span>{c.origemLabel}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {importResult.toUpdate.length > 0 && (
                <div className="space-y-1">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">A atualizar</p>
                  <div className="max-h-40 overflow-auto rounded border text-xs">
                    {importResult.toUpdate.map((u, i) => (
                      <div key={i} className="flex items-center gap-2 px-2 py-1.5 even:bg-muted/30">
                        <span className="font-bold text-blue-600">~</span>
                        <span className="font-medium">ID {u.id}</span>
                        <span className="text-muted-foreground">— {u.changedFields.length} campo(s) alterado(s)</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
          })()}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setImportDialogOpen(false)}>Cancelar</Button>
            <Button onClick={handleImportConfirm} disabled={importApplying}>
              {importApplying ? "Aplicando…" : "Confirmar importação"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Motivo do estorno */}
      <Dialog open={estornoDialogOpen} onOpenChange={setEstornoDialogOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Gerar estorno</DialogTitle>
            <DialogDescription>
              Será criado um registro com valores negativos para ajuste de pagamento a maior.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="estorno-motivo">Motivo</Label>
            <Input
              id="estorno-motivo"
              value={estornoMotivo}
              onChange={(e) => setEstornoMotivo(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleEstorno()}
            />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEstornoDialogOpen(false)}>Cancelar</Button>
            <Button onClick={handleEstorno}>Gerar estorno</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </div>
  );
}
