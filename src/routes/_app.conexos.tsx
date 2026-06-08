import { useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Sparkles, ScrollText, Download, Columns3, Table as TableIcon, BarChart3, Bookmark, Save, Trash2, FileSpreadsheet, Upload, RefreshCcw, Search, History, Plus, Copy, Undo2, Users, X } from "lucide-react";
import { NovoConexoDialog, RateioHerdeirosDialog } from "@/components/conexos/manual-actions";
import { duplicarConexos, deleteConexo, gerarEstorno } from "@/lib/conexos/store";
import { TemplateLayoutDownload } from "@/components/conexos/template-download";
import { ColumnsManagerButton, type NativeColumnMeta } from "@/components/conexos/columns-manager";
import {
  useColumnsConfig,
  effectiveLabel,
  effectiveVisible,
  tipoToColumnType,
  type CampoTipo,
  type EntidadeVinculada,
} from "@/lib/conexos/custom-columns";
import { EmptyState } from "@/components/ui/empty-state";



import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuCheckboxItem,
} from "@/components/ui/dropdown-menu";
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
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { useConexos, useConexosAudit, atualizarConexosEmMassa } from "@/lib/conexos/store";
import { ORIGEM_CONEXO_LABEL } from "@/lib/conexos/types";
import { useAuth } from "@/lib/auth";
import {
  generateUpdateTemplate,
  parseAndValidateUpdate,
  type UpdateParseResult,
} from "@/lib/conexos/bulk-update";

import { useProdutos } from "@/lib/produtos/store";
import { usePessoas } from "@/lib/pessoas/store";
import { useContratos } from "@/lib/contratos/store";
import {
  funcoesStore,
  moedasStore,
  paisesStore,
  orcamentoStore,
  indicesReajusteStore,
  origemDespesaStore,
  tiposSolicitacaoStore,
  situacoesPagamentoStore,
} from "@/lib/lookups/stores";
import { buildRows, type ConexoRow } from "@/lib/conexos/derive";
import { CONEXO_FIELD_SOURCES } from "@/lib/conexos/field-sources";
import { DataTable, type ColumnDef, type FilterValue } from "@/components/conexos/data-table";
import { ConexoDetailSheet } from "@/components/conexos/conexo-detail-sheet";
import { toCSV, downloadCSV } from "@/lib/conexos/export-csv";
import { updateConexo } from "@/lib/conexos/store";
import type { Conexo } from "@/lib/conexos/types";

const NUMBER_EDIT_COLS = new Set([
  "valorPago", "dcBruto", "dcPagos", "percSobreVenda", "percSobreReexibicao",
  "totalPagarReexibicao", "totalPagarVenda",
]);

const CELL_EDIT_MAP: Partial<Record<string, keyof Conexo>> = {
  situacao:             "situacaoPagamentoId",
  tipoSolicitacao:      "tipoSolicitacaoId",
  origemDespesa:        "origemDespesaId",
  indiceReajuste:       "indiceReajusteId",
  dataSolicitacao:      "dataSolicitacao",
  dataBaseAtualizacao:  "dataBaseAtualizacao",
  numeroAP:             "numeroAP",
  cnpjCpf:              "cnpjCpf",
  observacoes:          "observacoes",
  valorPago:            "valorPago",
  dcBruto:              "dcBruto",
  dcPagos:              "dcPagos",
  dcAbertoAte:          "dcAbertoAte",
  percSobreVenda:       "percSobreVenda",
  percSobreReexibicao:  "percSobreReexibicao",
  totalPagarReexibicao: "totalPagarReexibicao",
  totalPagarVenda:      "totalPagarVenda",
};

export const Route = createFileRoute("/_app/conexos")({
  component: ConexosPage,
});

function fmtDateTime(iso: string) {
  return new Date(iso).toLocaleString("pt-BR");
}

const STORAGE_COLS = "conexos:cols:v1";
const STORAGE_VIEWS = "conexos:views:v1";
const PAGE_SIZES = [25, 50, 100, 200];

interface SavedView {
  id: string;
  nome: string;
  filters: Record<string, FilterValue | undefined>;
  visibleCols: Record<string, boolean>;
}


function ConexosPage() {
  const conexos = useConexos();
  const audit = useConexosAudit();
  const produtos = useProdutos();
  const pessoas = usePessoas();
  const contratos = useContratos();
  const funcoes = funcoesStore.use();
  const moedas = moedasStore.use();
  const paises = paisesStore.use();
  const orcamentos = orcamentoStore.use();
  const indices = indicesReajusteStore.use();
  const origens = origemDespesaStore.use();
  const tiposSol = tiposSolicitacaoStore.use();
  const situacoes = situacoesPagamentoStore.use();
  const columnsCfg = useColumnsConfig();

  const [busca, setBusca] = useState("");
  const [pageSize, setPageSize] = useState(50);
  const [editing, setEditing] = useState<Conexo | null>(null);
  const { user } = useAuth();
  const [updatePreview, setUpdatePreview] = useState<UpdateParseResult | null>(null);
  const [updateFileName, setUpdateFileName] = useState<string>("");
  const updateInputRef = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [clipboardIds, setClipboardIds] = useState<string[]>([]);
  const [novoOpen, setNovoOpen] = useState(false);
  const [rateioFor, setRateioFor] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [saveViewOpen, setSaveViewOpen] = useState(false);
  const [saveViewName, setSaveViewName] = useState("");
  const [estornoDialogOpen, setEstornoDialogOpen] = useState(false);
  const [estornoMotivo, setEstornoMotivo] = useState("Estorno de pagamento a maior");

  const onCellEdit = (rowId: string, colId: string, value: string) => {
    const field = CELL_EDIT_MAP[colId];
    if (!field) return;
    const parsed = NUMBER_EDIT_COLS.has(colId)
      ? (value === "" ? undefined : Number(value))
      : (value || undefined);
    updateConexo(rowId, { [field]: parsed } as Partial<Conexo>);
  };

  const [filters, setFilters] = useState<Record<string, FilterValue | undefined>>({});
  const [filteredRows, setFilteredRows] = useState<ConexoRow[]>([]);
  const [views, setViews] = useState<SavedView[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = window.localStorage.getItem(STORAGE_VIEWS);
      return raw ? (JSON.parse(raw) as SavedView[]) : [];
    } catch {
      return [];
    }
  });
  const persistViews = (next: SavedView[]) => {
    setViews(next);
    try { window.localStorage.setItem(STORAGE_VIEWS, JSON.stringify(next)); } catch {/* ignore */}
  };

  // Filtro especial: DC em aberto até (mês/ano sobre Data de solicitação).
  const [dcMesAno, setDcMesAno] = useState<string>(""); // formato "YYYY-MM"


  const rows = useMemo<ConexoRow[]>(
    () =>
      buildRows(conexos, {
        produtos,
        contratos,
        pessoas,
        funcoes,
        moedas,
        paises,
        orcamentos,
        indices,
        origemDespesa: origens,
        tiposSolicitacao: tiposSol,
        situacoes,
      }),
    [
      conexos,
      produtos,
      contratos,
      pessoas,
      funcoes,
      moedas,
      paises,
      orcamentos,
      indices,
      origens,
      tiposSol,
      situacoes,
    ],
  );

  const allColumns = useMemo<ColumnDef<ConexoRow>[]>(
    () => {
      const cols: ColumnDef<ConexoRow>[] = [
        { id: "id", header: "ID", type: "text", accessor: (r) => r.id, width: 110, sticky: true },
        {
          id: "origemLabel",
          header: "Origem",
          type: "enum",
          accessor: (r) => r.origemLabel,
          enumOptions: ["Venda", "Reexibição", "Importação"],
          width: 110,
          sticky: true,
        },
        {
          id: "origemUnificada",
          header: "Origem unificada",
          type: "text",
          accessor: (r) => r.origemUnificada,
          width: 320,
        },
        { id: "descritivoOrcamento", header: "Descritivo orçamento", type: "text", accessor: (r) => r.descritivoOrcamento, width: 180 },
        { id: "produto", header: "Produto", type: "text", accessor: (r) => r.produto, width: 200, sticky: true },
        { id: "capitulosReexibidos", header: "Capítulos reexibidos", type: "number", accessor: (r) => r.capitulosReexibidos, totalizer: true, width: 140 },
        { id: "dataFimGravacao", header: "Data final da gravação", type: "date", accessor: (r) => r.dataFimGravacao, width: 140 },
        { id: "numeroCapitulos", header: "Número de capítulos", type: "number", accessor: (r) => r.numeroCapitulos, width: 130 },
        { id: "origemDespesa", header: "Origem da despesa", type: "enum", accessor: (r) => r.origemDespesa, enumOptions: ["Venda", "Reexibição", ...origens.map((o) => o.nome)].filter((v, i, a) => v && a.indexOf(v) === i), width: 140, editable: true, editOptions: origens.map((o) => ({ value: o.id, label: o.nome })) },
        { id: "numeroContratoSUse", header: "Nº contrato (sUse)", type: "text", accessor: (r) => r.numeroContratoSUse, width: 140 },
        { id: "numeroContrato", header: "Número do contrato", type: "text", accessor: (r) => r.numeroContrato, width: 160 },
        { id: "dataAssinatura", header: "Data de assinatura", type: "date", accessor: (r) => r.dataAssinatura, width: 140 },
        { id: "participante", header: "Participante", type: "text", accessor: (r) => r.participante, width: 200, sticky: true },
        { id: "formaParticipacao", header: "Forma de participação", type: "text", accessor: (r) => r.formaParticipacao, width: 200 },
        { id: "totalPagoAplicacao", header: "Total pago aplicação", type: "money", accessor: (r) => r.totalPagoAplicacao, totalizer: true, width: 150 },
        { id: "totalPagoAplicacaoElenco", header: "Total pago aplicação (Elenco)", type: "money", accessor: (r) => r.totalPagoAplicacaoElenco, totalizer: true, width: 180 },
        { id: "baseCalculo", header: "Base de cálculo", type: "money", accessor: (r) => r.baseCalculo, totalizer: true, width: 140 },
        { id: "mediaCriacaoDirecao", header: "Média Criação/Direção", type: "money", accessor: (r) => r.mediaCriacaoDirecao, totalizer: true, width: 150 },
        { id: "percSobreReexibicaoLabel", header: "% sobre Reexibição (label)", type: "text", accessor: (r) => r.percSobreReexibicaoLabel, width: 160 },
        { id: "ordem", header: "Ordem", type: "text", accessor: (r) => r.ordem, width: 100 },
        { id: "paisOrigem", header: "País de origem", type: "enum", accessor: (r) => r.paisOrigem, enumOptions: paises.map((p) => p.nome), width: 140 },
        { id: "cliente", header: "Cliente", type: "text", accessor: (r) => r.cliente, width: 180 },
        { id: "dataReexibicao", header: "Data da reexibição", type: "date", accessor: (r) => r.dataReexibicao, width: 140 },
        { id: "valorBrutoContrato", header: "Valor bruto do contrato", type: "money", accessor: (r) => r.valorBrutoContrato, totalizer: true, width: 160 },
        { id: "moeda", header: "Moeda", type: "enum", accessor: (r) => r.moeda, enumOptions: moedas.map((m) => m.nome), width: 110 },
        { id: "deducoes", header: "Deduções", type: "money", accessor: (r) => r.deducoes, totalizer: true, width: 130 },
        { id: "valorLiquidoRepasse", header: "Valor líquido (Repasse)", type: "money", accessor: (r) => r.valorLiquidoRepasse, totalizer: true, width: 160 },
        { id: "taxaConversao", header: "Taxa de conversão", type: "number", accessor: (r) => r.taxaConversao, width: 130 },
        { id: "percCalculado", header: "% Calculado", type: "percent", accessor: (r) => r.percCalculado, width: 120 },
        { id: "percSobreVenda", header: "% sobre venda", type: "percent", accessor: (r) => r.percSobreVenda, width: 120, editable: true },
        { id: "percSobreReexibicao", header: "% sobre reexibição", type: "percent", accessor: (r) => r.percSobreReexibicao, width: 130, editable: true },
        { id: "mediaUltimas12", header: "Média 12 retribuições", type: "money", accessor: (r) => r.mediaUltimas12, totalizer: true, width: 160 },
        { id: "percSobreReexibicaoParcial", header: "% sobre reexibição (parcial)", type: "percent", accessor: (r) => r.percSobreReexibicaoParcial, width: 160 },
        { id: "valorRetribuicaoMensal", header: "Valor retribuição mensal", type: "money", accessor: (r) => r.valorRetribuicaoMensal, totalizer: true, width: 160 },
        { id: "indiceReajuste", header: "Índice de reajuste", type: "enum", accessor: (r) => r.indiceReajuste, enumOptions: indices.map((i) => i.nome), width: 140, editable: true, editOptions: indices.map((i) => ({ value: i.id, label: i.nome })) },
        { id: "totalPagarReexibicao", header: "Total a pagar – Reexibição", type: "money", accessor: (r) => r.totalPagarReexibicao, totalizer: true, width: 160, editable: true },
        { id: "totalPagarVenda", header: "Total a pagar – Venda", type: "money", accessor: (r) => r.totalPagarVenda, totalizer: true, width: 160, editable: true },
        { id: "valorPagarReexibicaoDirCriacao", header: "Reexibição – Dir/Criação", type: "money", accessor: (r) => r.valorPagarReexibicaoDirCriacao, totalizer: true, width: 170 },
        { id: "valorPagarReexibicaoElenco", header: "Reexibição – Elenco", type: "money", accessor: (r) => r.valorPagarReexibicaoElenco, totalizer: true, width: 170 },
        { id: "valorPagarVendaDirCriacao", header: "Venda – Dir/Criação", type: "money", accessor: (r) => r.valorPagarVendaDirCriacao, totalizer: true, width: 170 },
        { id: "valorPagarVendaElenco", header: "Venda – Elenco", type: "money", accessor: (r) => r.valorPagarVendaElenco, totalizer: true, width: 170 },
        { id: "valorPago", header: "Valor pago", type: "money", accessor: (r) => r.valorPago, totalizer: true, width: 140, editable: true },
        { id: "valorAtualizadoReexibicao", header: "Atualizado – Reexibição", type: "money", accessor: (r) => r.valorAtualizadoReexibicao, totalizer: true, width: 170 },
        { id: "valorAtualizadoReexibicaoMesCorrente", header: "Atualizado – Reex. (mês corrente)", type: "money", accessor: (r) => r.valorAtualizadoReexibicaoMesCorrente, totalizer: true, width: 200 },
        { id: "valorAtualizadoVenda", header: "Atualizado – Venda", type: "money", accessor: (r) => r.valorAtualizadoVenda, totalizer: true, width: 170 },
        { id: "valorVariacaoReexibicao", header: "Variação – Reexibição", type: "money", accessor: (r) => r.valorVariacaoReexibicao, totalizer: true, width: 160 },
        { id: "valorVariacaoVenda", header: "Variação – Venda", type: "money", accessor: (r) => r.valorVariacaoVenda, totalizer: true, width: 160 },
        { id: "variacao", header: "Variação", type: "number", accessor: (r) => r.variacao, width: 110 },
        { id: "dcBruto", header: "DC Bruto", type: "money", accessor: (r) => r.dcBruto, totalizer: true, width: 130, editable: true },
        { id: "dcAbertoAte", header: "DC em aberto até", type: "date", accessor: (r) => r.dcAbertoAte, width: 140, editable: true },
        { id: "dcPagos", header: "DC Pagos", type: "money", accessor: (r) => r.dcPagos, totalizer: true, width: 130, editable: true },
        { id: "dataBaseAtualizacao", header: "Data base (atualização)", type: "date", accessor: (r) => r.dataBaseAtualizacao, width: 150, editable: true },
        { id: "dataSolicitacao", header: "Data de solicitação", type: "date", accessor: (r) => r.dataSolicitacao, width: 140, editable: true },
        { id: "numeroAP", header: "Número AP", type: "text", accessor: (r) => r.numeroAP, width: 130, editable: true },
        { id: "tipoSolicitacao", header: "Tipo de solicitação", type: "enum", accessor: (r) => r.tipoSolicitacao, enumOptions: tiposSol.map((t) => t.nome), width: 140, editable: true, editOptions: tiposSol.map((t) => ({ value: t.id, label: t.nome })) },
        { id: "situacao", header: "Situação", type: "enum", accessor: (r) => r.situacao, enumOptions: situacoes.map((s) => s.nome), width: 200, editable: true, editOptions: situacoes.map((s) => ({ value: s.id, label: s.nome })) },
        { id: "empresaContratada", header: "Empresa contratada", type: "text", accessor: (r) => r.empresaContratada, width: 200 },
        { id: "cnpjCpf", header: "CNPJ / CPF", type: "text", accessor: (r) => r.cnpjCpf, width: 150, editable: true },
        { id: "observacoes", header: "Observações", type: "text", accessor: (r) => r.observacoes, width: 240, editable: true },
      ];
      // Aplica overrides de rótulo (apenas exibição — o id técnico é preservado).
      const withOverrides = cols.map((c) => ({
        ...c,
        header: effectiveLabel(c.id, c.header, columnsCfg.overrides),
        tooltip: CONEXO_FIELD_SOURCES[c.id],
      }));
      // Anexa colunas criadas pelo usuário (com entidade = Manutenção de Conexos
      // ou marcadas como visíveis em qualquer entidade).
      const customCols: ColumnDef<ConexoRow>[] = columnsCfg.custom
        .filter((cc) => cc.visible)
        .map((cc) => ({
          id: `cf:${cc.technicalName}`,
          header: cc.label,
          type: tipoToColumnType(cc.type),
          accessor: (r: ConexoRow) => r._raw.customFields?.[cc.technicalName],
          width: 160,
          enumOptions: cc.type === "lista" ? cc.opcoes : cc.type === "checkbox" ? ["Sim", "Não"] : undefined,
          tooltip: `Campo customizado (${cc.entidade}) — ${cc.technicalName}`,
        }));
      return [...withOverrides, ...customCols];
    },
    [moedas, paises, indices, origens, tiposSol, situacoes, columnsCfg],
  );

  // Metadados das colunas nativas para o gerenciador.
  const nativeMeta = useMemo<NativeColumnMeta[]>(() => {
    const ENTIDADE_BY_PREFIX: Array<[RegExp, EntidadeVinculada]> = [
      [/^(produto|capitulosReexibidos|dataFimGravacao|numeroCapitulos|paisOrigem|cliente|dataReexibicao|descritivoOrcamento|ordem)$/, "PRODUTO"],
      [/^(numeroContrato|numeroContratoSUse|dataAssinatura|valorBrutoContrato|moeda|deducoes|valorLiquidoRepasse|taxaConversao)$/, "CONTRATO"],
      [/^(participante|cnpjCpf|empresaContratada)$/, "PESSOA"],
      [/^(formaParticipacao)$/, "ELENCO"],
    ];
    const TYPE_MAP: Record<string, CampoTipo> = {
      text: "texto",
      number: "numero",
      money: "valor",
      percent: "numero",
      date: "data",
      enum: "lista",
    };
    return allColumns
      .filter((c) => !c.id.startsWith("cf:"))
      .map<NativeColumnMeta>((c) => {
        const entidade =
          (ENTIDADE_BY_PREFIX.find(([re]) => re.test(c.id))?.[1]) ?? "MANUTENCAO_CONEXOS";
        const type = TYPE_MAP[c.type] ?? "texto";
        return {
          id: c.id,
          technicalName: c.id,
          defaultLabel: c.header,
          type,
          entidade,
          defaultMaxLength: type === "texto" ? 255 : type === "numero" || type === "valor" ? 18 : undefined,
        };
      });
  }, [allColumns]);

  const [visibleCols, setVisibleCols] = useState<Record<string, boolean>>(() => {
    if (typeof window === "undefined") return {};
    try {
      const raw = window.localStorage.getItem(STORAGE_COLS);
      if (raw) return JSON.parse(raw) as Record<string, boolean>;
    } catch {/* ignore */}
    return {};
  });

  const isVisible = (id: string) =>
    visibleCols[id] !== false && effectiveVisible(id, true, columnsCfg.overrides);

  const toggleCol = (id: string, v: boolean) => {
    setVisibleCols((p) => {
      const next = { ...p, [id]: v };
      try { window.localStorage.setItem(STORAGE_COLS, JSON.stringify(next)); } catch {/* ignore */}
      return next;
    });
  };

  const columns = useMemo(
    () => allColumns.filter((c) => isVisible(c.id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allColumns, visibleCols, columnsCfg.overrides],
  );

  // Compõe filtros do usuário + filtro especial DC mês/ano.
  const effectiveFilters = useMemo<Record<string, FilterValue | undefined>>(() => {
    if (!dcMesAno) return filters;
    const [y, m] = dcMesAno.split("-").map(Number);
    if (!y || !m) return filters;
    const first = `${y}-${String(m).padStart(2, "0")}-01`;
    const lastDay = new Date(y, m, 0).getDate();
    const last = `${y}-${String(m).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
    return {
      ...filters,
      dataSolicitacao: { kind: "date", op: "between", a: first, b: last },
    };
  }, [filters, dcMesAno]);

  const exportar = () => {
    const data = filteredRows.length ? filteredRows : rows;
    const csv = toCSV(
      data as unknown as Array<Record<string, unknown>>,
      columns.map((c) => ({ id: c.id, header: c.header })),
    );
    downloadCSV(`conexos-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  };

  const exportarTemplateAtualizacao = () => {
    const data = filteredRows.length ? filteredRows : rows;
    if (data.length === 0) {
      toast.error("Nenhum registro para exportar. Ajuste os filtros primeiro.");
      return;
    }
    const csv = generateUpdateTemplate(data);
    downloadCSV(`conexos-atualizacao-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  };

  const onUpdateFile = async (file: File) => {
    setUpdateFileName(file.name);
    const text = await file.text();
    const result = parseAndValidateUpdate(text, {
      conexos,
      tiposSolicitacao: tiposSol,
      situacoes: situacoes,
    });
    setUpdatePreview(result);
  };

  const aplicarAtualizacao = () => {
    if (!updatePreview || updatePreview.patches.length === 0) return;
    const { atualizados } = atualizarConexosEmMassa(updatePreview.patches, {
      arquivoNome: updateFileName,
      usuario: user?.username,
      usuarioNome: user?.displayName,
      avisos: updatePreview.issues.filter((i) => i.severity === "warning").length,
      erros: updatePreview.issues.filter((i) => i.severity === "error").length,
    });
    toast.success(`${atualizados} registro(s) atualizado(s) com sucesso.`);
    setUpdatePreview(null);
    setUpdateFileName("");
    if (updateInputRef.current) updateInputRef.current.value = "";
  };



  const salvarVisao = () => {
    setSaveViewName("");
    setSaveViewOpen(true);
  };

  const handleSaveView = () => {
    const nome = saveViewName.trim();
    if (!nome) return;
    persistViews([
      ...views,
      { id: `v-${Date.now().toString(36)}`, nome, filters, visibleCols },
    ]);
    setSaveViewOpen(false);
    setSaveViewName("");
    toast.success("Visão salva.");
  };

  const handleDelete = () => {
    let removidos = 0;
    let elencoRem = 0;
    for (const id of selected) {
      const r = deleteConexo(id);
      if (r.excluido) removidos++;
      if (r.elencoRemovido) elencoRem++;
    }
    setSelected(new Set());
    setConfirmDeleteOpen(false);
    toast.success(
      `${removidos} conexo(s) excluído(s).${elencoRem ? ` ${elencoRem} item(ns) de elenco removido(s).` : ""}`,
    );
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
  const carregarVisao = (v: SavedView) => {
    setFilters(v.filters);
    setVisibleCols(v.visibleCols);
  };
  const removerVisao = (id: string) =>
    persistViews(views.filter((v) => v.id !== id));


  // Resumo
  const resumo = useMemo(() => {
    const por = (origem: string) => rows.filter((r) => r.origemLabel === origem).length;
    const sum = (k: keyof ConexoRow) =>
      rows.reduce((acc, r) => acc + (typeof r[k] === "number" ? (r[k] as number) : 0), 0);
    return {
      total: rows.length,
      venda: por("Venda"),
      reexibicao: por("Reexibição"),
      importacao: por("Importação"),
      totalPagarReex: sum("totalPagarReexibicao"),
      totalPagarVenda: sum("totalPagarVenda"),
      valorPago: sum("valorPago"),
      dcAberto: sum("dcBruto") - sum("dcPagos"),
    };
  }, [rows]);

  return (
    <div className="space-y-6">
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
          <ColumnsManagerButton nativeColumns={nativeMeta} onToggleVisible={toggleCol} />
          <TemplateLayoutDownload />
        </div>
      </div>


      <Tabs defaultValue="consulta" className="space-y-4">
        <TabsList>
          <TabsTrigger value="consulta"><TableIcon className="mr-2 h-4 w-4" /> Consulta</TabsTrigger>
          <TabsTrigger value="atualizacao"><RefreshCcw className="mr-2 h-4 w-4" /> Atualização em massa</TabsTrigger>
          <TabsTrigger value="resumo"><BarChart3 className="mr-2 h-4 w-4" /> Resumo</TabsTrigger>
          <TabsTrigger value="auditoria"><ScrollText className="mr-2 h-4 w-4" /> Auditoria</TabsTrigger>

        </TabsList>

        <TabsContent value="consulta" className="space-y-3">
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
                <SelectTrigger className="h-9 w-32">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAGE_SIZES.map((n) => (
                    <SelectItem key={n} value={String(n)}>{n} / página</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="h-9">
                    <Columns3 className="mr-1 h-4 w-4" /> Colunas
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="max-h-96 w-72 overflow-y-auto">
                  <DropdownMenuLabel>Colunas visíveis</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {allColumns.map((c) => (
                    <DropdownMenuCheckboxItem
                      key={c.id}
                      checked={isVisible(c.id)}
                      onCheckedChange={(v) => toggleCol(c.id, !!v)}
                      onSelect={(e) => e.preventDefault()}
                    >
                      {c.header}
                    </DropdownMenuCheckboxItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
              <Button variant="outline" size="sm" className="h-9" onClick={exportar}>
                <Download className="mr-1 h-4 w-4" /> Exportar CSV
              </Button>
              <Button variant="outline" size="sm" className="h-9" onClick={exportarTemplateAtualizacao} title="Gera planilha de atualização periódica com os registros filtrados">
                <FileSpreadsheet className="mr-1 h-4 w-4" /> Exportar p/ atualização
              </Button>

              <div className="flex items-center gap-1.5">
                <Label htmlFor="dc-mes" className="text-xs text-muted-foreground whitespace-nowrap">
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
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-9 w-9 shrink-0"
                    onClick={() => setDcMesAno("")}
                    title="Limpar filtro de DC"
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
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
                    <div className="px-2 py-1.5 text-xs text-muted-foreground">
                      Nenhuma visão salva.
                    </div>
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

          <Card className="border-muted-foreground/10 shadow-sm">
            <CardContent className="flex flex-wrap items-center gap-2 py-3">
              <span className="text-xs font-medium text-muted-foreground">Manutenção:</span>
              <Button size="sm" variant="default" onClick={() => setNovoOpen(true)}>
                <Plus className="mr-1 h-4 w-4" /> Novo conexo
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={selected.size === 0}
                onClick={() => {
                  setClipboardIds([...selected]);
                  toast.success(`${selected.size} linha(s) copiada(s).`);
                }}
                title="Copiar linhas selecionadas"
              >
                <Copy className="mr-1 h-4 w-4" /> Copiar ({selected.size})
              </Button>
              <Button
                size="sm"
                variant="outline"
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
                size="sm"
                variant="outline"
                disabled={selected.size !== 1}
                onClick={() => setEstornoDialogOpen(true)}
                title="Gera registro com valores negativos para ajuste"
              >
                <Undo2 className="mr-1 h-4 w-4" /> Estorno
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={selected.size !== 1}
                onClick={() => setRateioFor([...selected][0] ?? null)}
              >
                <Users className="mr-1 h-4 w-4" /> Rateio herdeiros
              </Button>
              <Button
                size="sm"
                variant="destructive"
                disabled={selected.size === 0}
                onClick={() => setConfirmDeleteOpen(true)}
              >
                <Trash2 className="mr-1 h-4 w-4" /> Excluir
              </Button>
              <span className="ml-auto text-xs text-muted-foreground">
                {selected.size > 0 ? `${selected.size} selecionado(s)` : "Selecione linhas para habilitar ações em lote"}
              </span>
            </CardContent>
          </Card>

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

        <TabsContent value="atualizacao" className="space-y-3">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Atualização periódica em massa</CardTitle>
              <CardDescription>
                Exporte a planilha de atualização com os registros atualmente filtrados, edite os campos liberados e reimporte para aplicar.
                Registros com situação <strong>Pago</strong> (bloqueados) são ignorados — para registrar diferenças use a ação de
                “Conexo complementar” na manutenção individual.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="outline" onClick={exportarTemplateAtualizacao}>
                  <FileSpreadsheet className="mr-1 h-4 w-4" /> Baixar template ({(filteredRows.length || rows.length).toLocaleString("pt-BR")} linhas)
                </Button>
                <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-md border bg-background px-3 text-sm hover:bg-muted">
                  <Upload className="h-4 w-4" /> Carregar planilha atualizada
                  <input
                    ref={updateInputRef}
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void onUpdateFile(f);
                    }}
                  />
                </label>
                {updateFileName && (
                  <span className="text-xs text-muted-foreground">Arquivo: {updateFileName}</span>
                )}
              </div>

              {updatePreview && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
                    <ResumoCard title="Linhas lidas" value={updatePreview.totalLinhas.toLocaleString("pt-BR")} />
                    <ResumoCard title="A aplicar" value={updatePreview.patches.length.toLocaleString("pt-BR")} />
                    <ResumoCard title="Sem alteração" value={updatePreview.semAlteracao.toLocaleString("pt-BR")} />
                    <ResumoCard title="Bloqueadas" value={updatePreview.bloqueadas.toLocaleString("pt-BR")} />
                    <ResumoCard title="Erros" value={updatePreview.issues.filter((i) => i.severity === "error").length.toLocaleString("pt-BR")} />
                  </div>

                  {updatePreview.issues.length > 0 && (
                    <Card>
                      <CardHeader className="pb-2">
                        <CardTitle className="text-sm">Problemas encontrados</CardTitle>
                      </CardHeader>
                      <CardContent className="p-0">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead className="w-16">Linha</TableHead>
                              <TableHead className="w-24">Severidade</TableHead>
                              <TableHead>Mensagem</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {updatePreview.issues.slice(0, 50).map((i, idx) => (
                              <TableRow key={idx}>
                                <TableCell className="tabular-nums">{i.rowIndex}</TableCell>
                                <TableCell className={i.severity === "error" ? "text-destructive" : "text-amber-600"}>
                                  {i.severity === "error" ? "Erro" : "Aviso"}
                                </TableCell>
                                <TableCell className="text-xs">{i.message}</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </CardContent>
                    </Card>
                  )}

                  {updatePreview.patches.length > 0 && (
                    <Card>
                      <CardHeader className="pb-2">
                        <CardTitle className="text-sm">Pré-visualização das alterações</CardTitle>
                        <CardDescription>Mostrando até 20 registros.</CardDescription>
                      </CardHeader>
                      <CardContent className="p-0">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>ID</TableHead>
                              <TableHead>Produto</TableHead>
                              <TableHead>Participante</TableHead>
                              <TableHead>Campos alterados</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {updatePreview.patches.slice(0, 20).map((p) => (
                              <TableRow key={p.id}>
                                <TableCell className="font-mono text-xs">{p.id}</TableCell>
                                <TableCell className="text-xs">{p.produto}</TableCell>
                                <TableCell className="text-xs">{p.participante}</TableCell>
                                <TableCell className="text-xs text-muted-foreground">
                                  {p.changedFields.map((f) => `${f.field}: ${String(f.before ?? "—")} → ${String(f.after ?? "—")}`).join(" • ")}
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </CardContent>
                    </Card>
                  )}

                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      onClick={aplicarAtualizacao}
                      disabled={updatePreview.patches.length === 0}
                    >
                      Aplicar {updatePreview.patches.length} alteração(ões)
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => { setUpdatePreview(null); setUpdateFileName(""); if (updateInputRef.current) updateInputRef.current.value = ""; }}>
                      Cancelar
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>




        <TabsContent value="resumo" className="space-y-3">
          <div className="grid gap-3 md:grid-cols-4">
            <ResumoCard title="Total de conexos" value={resumo.total.toLocaleString("pt-BR")} />
            <ResumoCard title="Venda" value={resumo.venda.toLocaleString("pt-BR")} />
            <ResumoCard title="Reexibição" value={resumo.reexibicao.toLocaleString("pt-BR")} />
            <ResumoCard title="Importação" value={resumo.importacao.toLocaleString("pt-BR")} />
            <ResumoCard title="Total a pagar – Reexibição" value={fmtMoneyBR(resumo.totalPagarReex)} />
            <ResumoCard title="Total a pagar – Venda" value={fmtMoneyBR(resumo.totalPagarVenda)} />
            <ResumoCard title="Valor pago" value={fmtMoneyBR(resumo.valorPago)} />
            <ResumoCard title="DC em aberto" value={fmtMoneyBR(resumo.dcAberto)} />
          </div>
        </TabsContent>

        <TabsContent value="auditoria">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Auditoria de gerações</CardTitle>
              <CardDescription>Histórico das execuções da ação “Gerar conexos”.</CardDescription>
            </CardHeader>
            <CardContent className={audit.length === 0 ? "" : "p-0"}>
              {audit.length === 0 ? (
                <EmptyState
                  icon={History}
                  title="Sem registros de auditoria"
                  description="Quando você executar “Gerar conexos” em um produto, o histórico será exibido aqui com usuário, data e quantidade gerada."
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Quando</TableHead>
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
            <DialogDescription>
              A visão salva preserva os filtros e colunas visíveis atuais.
            </DialogDescription>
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

function ResumoCard({ title, value }: { title: string; value: string }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardDescription>{title}</CardDescription>
        <CardTitle className="text-xl tabular-nums">{value}</CardTitle>
      </CardHeader>
    </Card>
  );
}

function fmtMoneyBR(n: number) {
  return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
