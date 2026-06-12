import { useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  Sparkles, ScrollText, Download, Upload, Table as TableIcon,
  Bookmark, Save, Trash2, Search, History, Plus, Copy, Undo2, Users, X,
} from "lucide-react";
import { toast } from "sonner";

// ─── STORES E TIPOS ──────────────────────────────────────────────────────────
import { useConexos, useConexosAudit, updateConexo, createConexoManual, duplicarConexos, deleteConexo, gerarEstorno } from "@/lib/conexos/store";
import { ORIGEM_CONEXO_LABEL } from "@/lib/conexos/types";
import type { Conexo } from "@/lib/conexos/types";
import { useProdutos } from "@/lib/produtos/store";
import { usePessoas } from "@/lib/pessoas/store";
import { useContratos } from "@/lib/contratos/store";
import {
  funcoesStore, moedasStore, paisesStore, orcamentoStore,
  indicesReajusteStore, origemDespesaStore, tiposSolicitacaoStore, situacoesPagamentoStore,
  tiposObraStore,
} from "@/lib/lookups/stores";
import { buildRows, type ConexoRow } from "@/lib/conexos/derive";

// ─── COMPONENTES ─────────────────────────────────────────────────────────────
import { DataTable, type ColumnDef, type FilterValue } from "@/components/conexos/data-table";
import { ConexoDetailSheet } from "@/components/conexos/conexo-detail-sheet";
import { NovoConexoDialog, RateioHerdeirosDialog } from "@/components/conexos/manual-actions";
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
import { parseAndImportXLSX, type ImportResult } from "@/lib/conexos/import-xlsx";

// ─── GERENCIADOR DE COLUNAS CUSTOMIZADAS ─────────────────────────────────────
import {
  useColumnsConfig, effectiveLabel, effectiveVisible, tipoToColumnType,
  type CampoTipo, type EntidadeVinculada,
} from "@/lib/conexos/custom-columns";

// ─── CONSTANTES ──────────────────────────────────────────────────────────────

const PAGE_SIZES = [25, 50, 100, 200];
const STORAGE_COLS   = "conexos:cols:v1";
const STORAGE_ORDER  = "conexos:cols:order:v1";
const STORAGE_PINNED = "conexos:cols:pinned:v1";
const STORAGE_VIEWS  = "conexos:views:v1";

/**
 * Mapeamento coluna → campo do Conexo para edição inline.
 * Cada entidade adicionada à tabela contribui com seus campos editáveis aqui.
 */
const CELL_EDIT_MAP: Partial<Record<string, keyof Conexo>> = {
  // === MANUTENÇÃO DE CONEXOS (campos operacionais editáveis) ===
  // (será preenchido conforme adicionamos cada bloco de colunas)
};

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
  const [editing, setEditing]       = useState<Conexo | null>(null);
  const [selected, setSelected]     = useState<Set<string>>(new Set());
  const [clipboardIds, setClipboardIds] = useState<string[]>([]);

  // Diálogos
  const [novoOpen, setNovoOpen]                 = useState(false);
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
  const [dcMesAno, setDcMesAno]       = useState<string>("");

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

      // ── CONEXO (campos próprios) ──────────────────────────────────────────
      { id: "id",             header: "ID",              type: "text",   accessor: (r) => r.id,             width: 110, sticky: true },
      { id: "origemLabel",    header: "Origem",          type: "enum",   accessor: (r) => r.origemLabel,    width: 110, sticky: true, computed: true,
        enumOptions: ["Venda", "Reexibição", "Importação"] },
      { id: "origemUnificada", header: "Origem unificada", type: "text", accessor: (r) => r.origemUnificada, width: 320, computed: true },

      // ── PRODUTO ───────────────────────────────────────────────────────────
      { id: "produto",            header: "Produto",               type: "text",   accessor: (r) => r.produto,            width: 200, sticky: true },
      { id: "tipoObra",           header: "Tipo de obra",          type: "text",   accessor: (r) => r.tipoObra,           width: 160, computed: true },
      { id: "numeroCapitulos",    header: "Nº capítulos",          type: "number", accessor: (r) => r.numeroCapitulos,    width: 110, computed: true },
      { id: "totalPagoElenco",    header: "Total pago ao elenco",  type: "money",  accessor: (r) => r.totalPagoElenco,    width: 160, computed: true },
      { id: "dataInicioGravacao", header: "Início da gravação",    type: "date",   accessor: (r) => r.dataInicioGravacao, width: 140, computed: true },
      { id: "dataFimGravacao",    header: "Fim da gravação",       type: "date",   accessor: (r) => r.dataFimGravacao,    width: 130, computed: true },
      { id: "dataInicioExibicao", header: "Início da exibição",    type: "date",   accessor: (r) => r.dataInicioExibicao, width: 140, computed: true },
      { id: "dataFimExibicao",    header: "Fim da exibição",       type: "date",   accessor: (r) => r.dataFimExibicao,    width: 130, computed: true },

      // ── ELENCO ────────────────────────────────────────────────────────────
      { id: "funcao",            header: "Função",            type: "text", accessor: (r) => r.funcao,            width: 160, computed: true },
      { id: "papel",             header: "Papel",             type: "text", accessor: (r) => r.papel,             width: 160 },
      { id: "formaParticipacao", header: "Forma participação", type: "text", accessor: (r) => r.formaParticipacao, width: 200 },

      // ── CONTRATO (Serviços Artísticos) ────────────────────────────────────
      { id: "numeroContrato",          header: "Nº contrato SA",         type: "text",    accessor: (r) => r.numeroContrato,          width: 160 },
      { id: "numeroContratoSUse",      header: "Nº SUsE (SA)",           type: "text",    accessor: (r) => r.numeroContratoSUse,      width: 150 },
      { id: "dataAssinatura",          header: "Data assinatura (SA)",    type: "date",    accessor: (r) => r.dataAssinatura,          width: 160 },
      { id: "contratoInicioVigencia",  header: "Vigência início (SA)",    type: "date",    accessor: (r) => r.contratoInicioVigencia,  width: 160, computed: true },
      { id: "contratoTerminoVigencia", header: "Vigência término (SA)",   type: "date",    accessor: (r) => r.contratoTerminoVigencia, width: 160, computed: true },
      { id: "contratoObservacoes",     header: "Observações (SA)",        type: "text",    accessor: (r) => r.contratoObservacoes,     width: 200, computed: true },
      { id: "percSobreReexibicao",     header: "% sobre reexibição",      type: "percent", accessor: (r) => r.percSobreReexibicao,     width: 150 },
      { id: "percSobreReexibicaoParcial", header: "% reexibição parcial", type: "percent", accessor: (r) => r.percSobreReexibicaoParcial, width: 160 },
      { id: "indiceReajuste",          header: "Índice de reajuste",      type: "text",    accessor: (r) => r.indiceReajuste,          width: 140, computed: true },
      { id: "valorRetribuicaoMensal",  header: "Retribuição mensal",      type: "money",   accessor: (r) => r.valorRetribuicaoMensal,  width: 160 },

      // ── PESSOA (participante) ─────────────────────────────────────────────
      { id: "participante",       header: "Participante",      type: "text", accessor: (r) => r.participante,       width: 200, sticky: true },
      { id: "pessoaDocumento",    header: "CPF/Documento",     type: "text", accessor: (r) => r.pessoaDocumento,    width: 150, computed: true },
      { id: "pessoaEmail",        header: "E-mail",            type: "text", accessor: (r) => r.pessoaEmail,        width: 200, computed: true },
      { id: "pessoaDataNascimento", header: "Data de nascimento", type: "date", accessor: (r) => r.pessoaDataNascimento, width: 150, computed: true },
      { id: "pessoaTipoCadastro", header: "Tipo de cadastro",  type: "text", accessor: (r) => r.pessoaTipoCadastro, width: 160, computed: true },
      { id: "pessoaCodigoSap",    header: "Código SAP",        type: "text", accessor: (r) => r.pessoaCodigoSap,   width: 120, computed: true },
      { id: "pessoaTelefone",     header: "Telefone",          type: "text", accessor: (r) => r.pessoaTelefone,    width: 140, computed: true },

      // ── LICENCIAMENTO (Venda) ─────────────────────────────────────────────
      { id: "descritivoOrcamento",    header: "Orçamento",              type: "text", accessor: (r) => r.descritivoOrcamento,    width: 160, computed: true },
      { id: "ordem",                  header: "Ordem",                  type: "text", accessor: (r) => r.ordem,                  width: 100 },
      { id: "licenciamentoDataBase",  header: "Data base (licen.)",     type: "date", accessor: (r) => r.licenciamentoDataBase,  width: 150, computed: true },
      { id: "licenciamentoObservacoes", header: "Observações (licen.)", type: "text", accessor: (r) => r.licenciamentoObservacoes, width: 200, computed: true },

      // ── CONTRATO VENDA ────────────────────────────────────────────────────
      { id: "contratoVendaNumero",          header: "Nº contrato (venda)",       type: "text",    accessor: (r) => r.contratoVendaNumero,          width: 180, computed: true },
      { id: "contratoVendaNumeroSUse",      header: "Nº SUsE (licenciamento)",   type: "text",    accessor: (r) => r.contratoVendaNumeroSUse,      width: 180, computed: true },
      { id: "contratoVendaInstrumento",     header: "Instrumento de licen.",      type: "text",    accessor: (r) => r.contratoVendaInstrumento,     width: 180, computed: true },
      { id: "contratoVendaInicioVigencia",  header: "Vigência início (venda)",   type: "date",    accessor: (r) => r.contratoVendaInicioVigencia,  width: 160, computed: true },
      { id: "contratoVendaTerminoVigencia", header: "Vigência término (venda)",  type: "date",    accessor: (r) => r.contratoVendaTerminoVigencia, width: 160, computed: true },
      { id: "contratoVendaDataAssinatura",  header: "Assinatura (venda)",        type: "date",    accessor: (r) => r.contratoVendaDataAssinatura,  width: 150, computed: true },
      { id: "contratoVendaObservacoes",     header: "Observações (venda)",       type: "text",    accessor: (r) => r.contratoVendaObservacoes,     width: 200, computed: true },
      { id: "contratoVendaVendaBruta",      header: "Venda bruta",               type: "money",   accessor: (r) => r.contratoVendaVendaBruta,      width: 150, computed: true },
      { id: "contratoVendaTaxaConversao",   header: "Taxa de conversão",         type: "number",  accessor: (r) => r.contratoVendaTaxaConversao,   width: 150, computed: true },
      { id: "contratoVendaDeducoes",        header: "Deduções (venda)",          type: "money",   accessor: (r) => r.contratoVendaDeducoes,        width: 150, computed: true },
      { id: "contratoVendaValorBruto",      header: "Valor bruto contrato",      type: "money",   accessor: (r) => r.contratoVendaValorBruto,      width: 160, computed: true },
      { id: "contratoVendaValorLiquido",    header: "Valor líquido repasse",     type: "money",   accessor: (r) => r.contratoVendaValorLiquido,    width: 160, computed: true },
      { id: "contratoVendaPercSobreVenda",  header: "% sobre venda",             type: "percent", accessor: (r) => r.contratoVendaPercSobreVenda,  width: 130, computed: true },
      { id: "cliente",    header: "Cliente",       type: "text", accessor: (r) => r.cliente,    width: 200, computed: true },
      { id: "paisOrigem", header: "País de origem", type: "text", accessor: (r) => r.paisOrigem, width: 140, computed: true },
      { id: "moeda",      header: "Moeda",          type: "text", accessor: (r) => r.moeda,      width: 100, computed: true },

      // ── REEXIBIÇÃO ────────────────────────────────────────────────────────
      { id: "dataReexibicao",       header: "Data da reexibição",     type: "date",   accessor: (r) => r.dataReexibicao,       width: 150, computed: true },
      { id: "capitulosReexibidos",  header: "Capítulos reexibidos",   type: "number", accessor: (r) => r.capitulosReexibidos,  width: 160, computed: true },
      { id: "reexibicaoDataBase",   header: "Data base (reexibição)", type: "date",   accessor: (r) => r.reexibicaoDataBase,   width: 160, computed: true },
      { id: "reexibicaoObservacoes", header: "Observações (reexib.)", type: "text",   accessor: (r) => r.reexibicaoObservacoes, width: 200, computed: true },
      { id: "reexibicaoCanal",      header: "Canal",                  type: "text",   accessor: (r) => r.reexibicaoCanal,      width: 140, computed: true },
      { id: "reexibicaoHorario",    header: "Horário",                type: "text",   accessor: (r) => r.reexibicaoHorario,    width: 110, computed: true },

    ];

    // Aplica overrides de rótulo e tooltip padrão
    const withOverrides = cols.map((c) => ({
      ...c,
      header: effectiveLabel(c.id, c.header, columnsCfg.overrides),
      tooltip: c.computed
        ? "Preenchido automaticamente pelo sistema"
        : "Preenchido manualmente",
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
  }, [columnsCfg]);

  // ── METADADOS PARA O GERENCIADOR DE COLUNAS ───────────────────────────────
  //
  // A regex de cada entidade deve incluir todos os ids de colunas daquela entidade.
  // Atualizar aqui sempre que adicionar novas colunas.
  //
  const nativeMeta = useMemo<NativeColumnMeta[]>(() => {
    const ENTIDADE_BY_PREFIX: Array<[RegExp, EntidadeVinculada]> = [
      [/^(produto|tipoObra|numeroCapitulos|totalPagoElenco|dataInicioGravacao|dataFimGravacao|dataInicioExibicao|dataFimExibicao|origemUnificada)$/, "PRODUTO"],
      [/^(funcao|papel|formaParticipacao)$/, "ELENCO"],
      [/^(numeroContrato|numeroContratoSUse|dataAssinatura|contratoInicioVigencia|contratoTerminoVigencia|contratoObservacoes|percSobreReexibicao|percSobreReexibicaoParcial|indiceReajuste|valorRetribuicaoMensal)$/, "CONTRATO"],
      [/^(participante|pessoaDocumento|pessoaEmail|pessoaDataNascimento|pessoaTipoCadastro|pessoaCodigoSap|pessoaTelefone)$/, "PESSOA"],
      [/^(descritivoOrcamento|ordem|licenciamentoDataBase|licenciamentoObservacoes|contratoVenda.*|cliente|paisOrigem|moeda)$/, "LICENCIAMENTO"],
      [/^(dataReexibicao|capitulosReexibidos|reexibicaoDataBase|reexibicaoObservacoes|reexibicaoCanal|reexibicaoHorario)$/, "REEXIBICAO"],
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

  // ── FILTRO DC (mês/ano sobre dataSolicitacao) ─────────────────────────────
  const effectiveFilters = useMemo<Record<string, FilterValue | undefined>>(() => {
    if (!dcMesAno) return filters;
    const [y, m] = dcMesAno.split("-").map(Number);
    if (!y || !m) return filters;
    const first = `${y}-${String(m).padStart(2, "0")}-01`;
    const lastDay = new Date(y, m, 0).getDate();
    const last = `${y}-${String(m).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
    return { ...filters, dataSolicitacao: { kind: "date", op: "between", a: first, b: last } };
  }, [filters, dcMesAno]);

  // ── EDIÇÃO INLINE ─────────────────────────────────────────────────────────
  const onCellEdit = (rowId: string, colId: string, value: string) => {
    const field = CELL_EDIT_MAP[colId];
    if (!field) return;
    const numericCols = new Set(["valorPago", "dcBruto", "dcPagos", "percSobreVenda", "percSobreReexibicao", "totalPagarReexibicao", "totalPagarVenda"]);
    const parsed = numericCols.has(colId)
      ? (value === "" ? undefined : Number(value))
      : (value || undefined);
    updateConexo(rowId, { [field]: parsed } as Partial<Conexo>);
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

  const handleImportConfirm = () => {
    if (!importResult) return;
    setImportApplying(true);
    let criados = 0; let atualizados = 0;
    for (const c of importResult.toCreate) {
      createConexoManual({ produtoId: c.produtoId, pessoaId: c.pessoaId, origem: c.origem, ...c.fields });
      criados++;
    }
    for (const u of importResult.toUpdate) {
      updateConexo(u.id, u.changes);
      atualizados++;
    }
    setImportApplying(false);
    setImportDialogOpen(false);
    setImportResult(null);
    toast.success(`Importação concluída: ${criados} criado(s), ${atualizados} atualizado(s).`);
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
        <div className="flex items-center gap-2">
          <ColumnsManagerButton
            nativeColumns={nativeMeta}
            colOrder={colOrder}
            colPinned={colPinned}
            onToggleVisible={toggleCol}
            onSetOrder={setColOrder}
            onTogglePin={toggleColPin}
          />
        </div>
      </div>

      <Tabs defaultValue="consulta" className="space-y-4">
        <TabsList>
          <TabsTrigger value="consulta"><TableIcon className="mr-2 h-4 w-4" /> Consulta</TabsTrigger>
          <TabsTrigger value="auditoria"><ScrollText className="mr-2 h-4 w-4" /> Auditoria</TabsTrigger>
        </TabsList>

        {/* ── ABA CONSULTA ────────────────────────────────────────────────── */}
        <TabsContent value="consulta" className="space-y-3">

          {/* Barra de ferramentas: busca, filtros rápidos, export/import, visões */}
          <Card className="border-muted-foreground/10 shadow-sm">
            <CardContent className="flex flex-wrap items-center gap-2 pt-4">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Busca global..."
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  className="h-9 w-72 pl-7"
                />
              </div>

              <Select value={String(pageSize)} onValueChange={(v) => setPageSize(Number(v))}>
                <SelectTrigger className="h-9 w-32"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PAGE_SIZES.map((n) => (
                    <SelectItem key={n} value={String(n)}>{n} / página</SelectItem>
                  ))}
                </SelectContent>
              </Select>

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

              <input ref={fileInputRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={handleImportFile} />

              {/* Filtro rápido: DC por mês/ano */}
              <div className="flex items-center gap-1.5">
                <Label htmlFor="dc-mes" className="whitespace-nowrap text-xs text-muted-foreground">
                  DC até:
                </Label>
                <Input
                  id="dc-mes"
                  type="month"
                  className="h-9 w-36"
                  value={dcMesAno}
                  onChange={(e) => setDcMesAno(e.target.value)}
                />
                {dcMesAno && (
                  <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" onClick={() => setDcMesAno("")} title="Limpar filtro de DC">
                    <X className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>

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

              <div className="ml-auto text-xs text-muted-foreground">
                <Sparkles className="mr-1 inline h-3 w-3" />
                Clique na linha para abrir manutenção
              </div>
            </CardContent>
          </Card>

          {/* Barra de ações em lote */}
          <Card className="border-muted-foreground/10 shadow-sm">
            <CardContent className="flex flex-wrap items-center gap-2 py-3">
              <span className="text-xs font-medium text-muted-foreground">Manutenção:</span>

              <Button size="sm" variant="default" onClick={() => setNovoOpen(true)}>
                <Plus className="mr-1 h-4 w-4" /> Novo conexo
              </Button>

              <Button
                size="sm" variant="outline"
                disabled={selected.size === 0}
                onClick={() => { setClipboardIds([...selected]); toast.success(`${selected.size} linha(s) copiada(s).`); }}
                title="Copiar linhas selecionadas"
              >
                <Copy className="mr-1 h-4 w-4" /> Copiar ({selected.size})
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
                Colar ({clipboardIds.length})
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
                disabled={selected.size === 0}
                onClick={() => setConfirmDeleteOpen(true)}
              >
                <Trash2 className="mr-1 h-4 w-4" /> Excluir
              </Button>

              <span className="ml-auto text-xs text-muted-foreground">
                {selected.size > 0
                  ? `${selected.size} selecionado(s)`
                  : "Selecione linhas para habilitar ações em lote"}
              </span>
            </CardContent>
          </Card>

          {/* Tabela principal */}
          <DataTable<ConexoRow>
            rows={rows}
            columns={columns}
            search={busca}
            pageSize={pageSize}
            getRowId={(r) => r.id}
            onRowClick={(r) => setEditing(r._raw)}
            filters={effectiveFilters}
            onFiltersChange={setFilters}
            onFilteredRowsChange={setFilteredRows}
            selected={selected}
            onSelectedChange={setSelected}
            onCellEdit={onCellEdit}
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

      <ConexoDetailSheet conexo={editing} onClose={() => setEditing(null)} />

      <NovoConexoDialog
        open={novoOpen}
        onClose={() => setNovoOpen(false)}
        onCreated={(c) => setEditing(c)}
      />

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
          {importResult && (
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
              </div>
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
          )}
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
