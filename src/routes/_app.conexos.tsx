import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  ScrollText,
  Download,
  Upload,
  Table as TableIcon,
  Bookmark,
  Save,
  Trash2,
  Search,
  History,
  Copy,
  Undo2,
  Users,
  X,
  FileSpreadsheet,
  Loader2,
  PlusCircle,
  Plus,
  PencilLine,
  PackagePlus,
  UserPlus,
  CheckCircle2,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { usePermissions } from "@/lib/auth/permissions";
import { useAuth } from "@/lib/auth";

// ─── STORES E TIPOS ──────────────────────────────────────────────────────────
import {
  useConexosAudit,
  duplicarConexos,
  deleteConexos,
  gerarEstorno,
  reloadAudit,
} from "@/lib/conexos/store";
import { ORIGEM_CONEXO_LABEL } from "@/lib/conexos/types";
import type { Conexo, ConexoAudit } from "@/lib/conexos/types";
import {
  bulkInsertConexos,
  bulkInsertAudit,
  saveConexoAuditArquivo,
  getConexoAuditArquivo,
  listConexos,
  listConexosPage,
  reserveConexoIds,
  getConexoById,
  updateConexoFields,
} from "@/lib/conexos/actions";
import {
  useProdutos,
  getProduto,
  patchProdutoFields,
  patchLicenciamentoFields,
  patchReexibicaoFields,
  reloadProdutos,
} from "@/lib/produtos/store";
import { bulkInsertProdutos } from "@/lib/produtos/actions";
import type { ElencoItem, LicenciamentoItem, ReexibicaoItem, Produto } from "@/lib/produtos/types";
import { usePessoas, updatePessoa, reloadPessoas } from "@/lib/pessoas/store";
import { bulkInsertPessoas, updatePessoaFields } from "@/lib/pessoas/actions";
import type { Pessoa } from "@/lib/pessoas/types";
import { useContratos, updateContrato, reloadContratos } from "@/lib/contratos/store";
import type { Contrato, ParteContrato } from "@/lib/contratos/types";
import { calcValorBruto, calcValorLiquido } from "@/lib/contratos/types";
import { bulkInsertContratos } from "@/lib/contratos/actions";
import {
  upsertMoeda,
  upsertFuncao,
  upsertTipoObra,
  upsertPais,
  upsertIndiceReajuste,
  upsertOrcamento,
} from "@/lib/lookups/actions";
import type { LookupItem } from "@/lib/lookups/types";
import {
  funcoesStore,
  moedasStore,
  paisesStore,
  orcamentoStore,
  indicesReajusteStore,
  origemDespesaStore,
  tiposSolicitacaoStore,
  situacoesPagamentoStore,
  tiposObraStore,
  CONSIDERAR_FUNCAO_OPTIONS,
} from "@/lib/lookups/stores";
import { buildRows, type ConexoRow } from "@/lib/conexos/derive";

// ─── COMPONENTES ─────────────────────────────────────────────────────────────
import { DataTable, type ColumnDef, type FilterValue } from "@/components/conexos/data-table";
import { RateioHerdeirosDialog } from "@/components/conexos/manual-actions";
import { ColumnsManagerButton, type NativeColumnMeta } from "@/components/conexos/columns-manager";
import { EmptyState } from "@/components/ui/empty-state";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import { Label } from "@/components/ui/label";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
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
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

// ─── EXPORT / IMPORT XLS ─────────────────────────────────────────────────────
import { downloadConexosXLSX } from "@/lib/conexos/export-xlsx";
import {
  parseAndImportXLSX,
  type ImportResult,
  type PessoaImport,
  type PessoaResolution,
} from "@/lib/conexos/import-xlsx";
import { parseNumberBR, parseDateISO } from "@/lib/conexos/import";

// ─── GERENCIADOR DE COLUNAS CUSTOMIZADAS ─────────────────────────────────────
import {
  useColumnsConfig,
  effectiveLabel,
  effectiveVisible,
  tipoToColumnType,
  type CampoTipo,
  type EntidadeVinculada,
} from "@/lib/conexos/custom-columns";

// ─── CONSTANTES ──────────────────────────────────────────────────────────────

const PAGE_SIZES = [50, 100, 250, 500];
// "Todos": limite alto e concreto (validável no servidor; cabe 200k+ com folga).
const PAGE_SIZE_ALL = 1_000_000;
const STORAGE_COLS = "conexos:cols:v1";
const STORAGE_ORDER = "conexos:cols:order:v1";
const STORAGE_PINNED = "conexos:cols:pinned:v1";
const STORAGE_VIEWS = "conexos:views:v1";

// Colunas calculadas (RF007) — recebem o ícone de calculadora no cabeçalho
// (mesmo indicador das colunas "Valor bruto"/"Valor líquido" do contrato).
const RF007_CALC_IDS = new Set([
  "origemUnificada",
  "tipoParticipacao",
  "valorBrutoReais",
  "valorLiquidoRepasse",
  "percCalculado",
  "valorPagarVendaElenco",
  "valorPagarVendaDirCriacao",
  "valorPagarReexibicao",
  "valorPagarReexibicaoMedia",
  "valorPagarReexibicaoParcial",
  "totalPagarReexibicao",
  "totalPagarVenda",
  "valorVariacaoReexibicao",
  "valorVariacaoVenda",
  "valorAtualizadoReexibicao",
  "valorAtualizadoVenda",
  "dcOriginal",
  "dcEmAberto",
  "dcPagos",
]);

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

/** SHA-256 (hex) de um ArrayBuffer via Web Crypto — impressão digital da carga. */
async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** ArrayBuffer → base64 (em blocos, p/ não estourar a pilha em arquivos grandes). */
function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** base64 → Blob para disparar o download do arquivo guardado na auditoria. */
function base64ToBlob(b64: string, type: string): Blob {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type });
}

/** Normaliza "Considerar função" (aceita rótulo ou código) → valor canônico. */
function mapConsiderar(s?: string): string | undefined {
  const v = (s ?? "").trim().toLowerCase();
  if (!v) return undefined;
  // "Direção/criação – Base elenco" contém "elenco" E "dire": testar primeiro.
  if (v === "direcao_criacao_base_elenco" || (v.includes("base") && v.includes("elenco")))
    return "DIRECAO_CRIACAO_BASE_ELENCO";
  if (v === "elenco_artistico" || v.includes("elenco")) return "ELENCO_ARTISTICO";
  if (v === "direcao_criacao" || v.includes("dire") || v.includes("cria")) return "DIRECAO_CRIACAO";
  return undefined;
}

/**
 * Colunas (somente leitura) dos campos do cadastro de uma pessoa (participante
 * ou empresa contratada). Os valores vêm do JOIN com `pessoas` na grade.
 */
function pessoaColumnDefs(prefix: string, label: string): ColumnDef<ConexoRow>[] {
  const get = (suffix: string) => (r: ConexoRow) =>
    (r as unknown as Record<string, string>)[`${prefix}${suffix}`] ?? "";
  return [
    {
      id: `${prefix}TipoCadastro`,
      header: `Tipo de cadastro (${label})`,
      type: "enum",
      accessor: get("TipoCadastro"),
      width: 160,
    },
    {
      id: `${prefix}Cnpj`,
      header: `CNPJ (${label})`,
      type: "text",
      accessor: get("Cnpj"),
      width: 160,
    },
    {
      id: `${prefix}Cpf`,
      header: `CPF (${label})`,
      type: "text",
      accessor: get("Cpf"),
      width: 150,
    },
    {
      id: `${prefix}NumeroIdentificacao`,
      header: `Nº de identificação (${label})`,
      type: "text",
      accessor: get("NumeroIdentificacao"),
      width: 180,
    },
    {
      id: `${prefix}CodigoSap`,
      header: `Código SAP (${label})`,
      type: "text",
      accessor: get("CodigoSap"),
      width: 140,
    },
    {
      id: `${prefix}Email`,
      header: `E-mail (${label})`,
      type: "text",
      accessor: get("Email"),
      width: 220,
    },
    {
      id: `${prefix}DataNascimento`,
      header: `Data de nascimento (${label})`,
      type: "date",
      accessor: get("DataNascimento"),
      width: 170,
    },
    {
      id: `${prefix}Falecido`,
      header: `Participante falecido (${label})`,
      type: "text",
      accessor: get("Falecido"),
      width: 180,
    },
    {
      id: `${prefix}TelefoneCelular`,
      header: `Telefone celular (${label})`,
      type: "text",
      accessor: get("TelefoneCelular"),
      width: 170,
    },
    {
      id: `${prefix}TelefoneFixo`,
      header: `Telefone fixo (${label})`,
      type: "text",
      accessor: get("TelefoneFixo"),
      width: 170,
    },
  ];
}

// ─── COMPONENTE PRINCIPAL ────────────────────────────────────────────────────

function ConexosPage() {
  const { has } = usePermissions();
  const { user } = useAuth();
  const canEditar = has("conexos.editar");
  const canExportar = has("conexos.exportar");
  const canImportar = has("conexos.importar");
  const canGerenciarColunas = has("conexos.gerenciar_colunas");

  // ── Dados dos stores ──────────────────────────────────────────────────────
  // Conexos NÃO são mais carregados em massa: a grade é paginada no servidor
  // (listConexosPage). Os demais stores seguem (editOptions, onCellEdit, import).
  const produtos = useProdutos();
  const pessoas = usePessoas();
  const contratos = useContratos();
  const funcoes = funcoesStore.use();
  const tiposObra = tiposObraStore.use();
  const moedas = moedasStore.use();
  const paises = paisesStore.use();
  const orcamentos = orcamentoStore.use();
  const indices = indicesReajusteStore.use();
  const origens = origemDespesaStore.use();
  const tiposSol = tiposSolicitacaoStore.use();
  const situacoes = situacoesPagamentoStore.use();
  const columnsCfg = useColumnsConfig();

  // ── Estado da página ──────────────────────────────────────────────────────
  const [busca, setBusca] = useState("");
  const [pageSize, setPageSize] = useState(50);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [clipboard, setClipboard] = useState<Conexo[]>([]);

  // Diálogos
  const [rateioFor, setRateioFor] = useState<Conexo | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [estornoDialogOpen, setEstornoDialogOpen] = useState(false);
  const [estornoMotivo, setEstornoMotivo] = useState("Estorno de pagamento a maior");

  // Visões salvas
  const [saveViewOpen, setSaveViewOpen] = useState(false);
  const [saveViewName, setSaveViewName] = useState("");
  const [views, setViews] = useState<SavedView[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      return JSON.parse(window.localStorage.getItem(STORAGE_VIEWS) ?? "[]") as SavedView[];
    } catch {
      return [];
    }
  });

  // Filtros e estado da grade (paginada no servidor)
  const [filters, setFilters] = useState<Record<string, FilterValue | undefined>>({});
  const [sort, setSort] = useState<{ id: string; dir: "asc" | "desc" } | null>(null);
  const [pageData, setPageData] = useState<{
    rows: ConexoRow[];
    total: number;
    totals: Record<string, number>;
  }>({ rows: [], total: 0, totals: {} });
  const [loadingPage, setLoadingPage] = useState(false);
  const reqIdRef = useRef(0);
  const lastQueryRef = useRef<{
    page: number;
    pageSize: number;
    search: string;
    sort: { id: string; dir: "asc" | "desc" } | null;
    filters: Record<string, FilterValue | undefined>;
  } | null>(null);
  const refetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Importação XLS
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [importApplying, setImportApplying] = useState(false);
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(
    null,
  );
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Página atual de linhas (vinda do servidor).
  const rows = pageData.rows;

  // Deps para derivar linhas a partir de um conjunto de conexos buscado sob
  // demanda (usado só na importação, que ainda precisa do dataset completo).
  const deriveDeps = useMemo(
    () => ({
      produtos,
      contratos,
      pessoas,
      funcoes,
      tiposObra,
      moedas,
      paises,
      orcamentos,
      indices,
      origemDespesa: origens,
      tiposSolicitacao: tiposSol,
      situacoes,
    }),
    [
      produtos,
      contratos,
      pessoas,
      funcoes,
      tiposObra,
      moedas,
      paises,
      orcamentos,
      indices,
      origens,
      tiposSol,
      situacoes,
    ],
  );

  // Tipos das colunas customizadas (para o servidor saber filtrar/ordenar cf:).
  const customColTypes = useMemo(() => {
    const out: Record<string, string> = {};
    for (const cc of columnsCfg.custom) out[`cf:${cc.technicalName}`] = tipoToColumnType(cc.type);
    return out;
  }, [columnsCfg.custom]);

  // ── Busca paginada no servidor ────────────────────────────────────────────
  // Ids das colunas visíveis, enviados em toda consulta. Atualizado durante o
  // render (logo após `columns`) porque o primeiro fetch parte de um efeito da
  // DataTable — que roda ANTES dos efeitos desta tela.
  const visibleColsRef = useRef<string[]>([]);
  type Query = {
    page: number;
    pageSize: number;
    search: string;
    sort: { id: string; dir: "asc" | "desc" } | null;
    filters: Record<string, FilterValue | undefined>;
  };
  // "Todos" carrega em blocos deste tamanho. Cada bloco é um JSON pequeno —
  // serializar tudo de uma vez estoura o limite de tamanho de string do V8
  // (~512 MB). Blocos MENORES também reduzem o pico de memória do navegador
  // (string + parse transitórios): 50k chegou a derrubar a aba em 220k; 20k é
  // o equilíbrio validado. A otimização real de escala é enxugar as linhas.
  const LOAD_ALL_CHUNK = 20000;
  // Blocos do "Todos" buscados em paralelo. O gargalo é o servidor calculando as
  // colunas; enquanto um bloco é montado no SQL Server, os outros já estão a
  // caminho. Acima de ~4 a fila do pool de conexões passa a ser o limite e o
  // pico de memória do navegador cresce sem ganho de tempo.
  const LOAD_ALL_PARALELO = 4;
  type PageRes = { rows: ConexoRow[]; total: number; totals: Record<string, number> };
  const fetchPage = async (q: Query) => {
    lastQueryRef.current = q;
    setSort(q.sort);
    const myReq = ++reqIdRef.current;
    setLoadingPage(true);
    const cleanFilters = Object.fromEntries(
      Object.entries(q.filters).filter(([, v]) => !!v),
    ) as Record<string, FilterValue>;
    const base = {
      search: q.search,
      sort: q.sort,
      filters: cleanFilters,
      customColTypes,
      totalizerCols: [] as string[],
      // Só as colunas visíveis: o servidor não calcula nem serializa o resto.
      cols: visibleColsRef.current,
    };
    try {
      if (q.pageSize > LOAD_ALL_CHUNK) {
        // Primeiro bloco isolado: traz o total, que define quantos faltam.
        const first = (await listConexosPage({
          data: { ...base, page: 0, pageSize: LOAD_ALL_CHUNK, withMeta: true },
        })) as PageRes;
        if (myReq !== reqIdRef.current) return; // resposta obsoleta
        const { total, totals } = first;
        const partes: (ConexoRow[] | undefined)[] = [first.rows];
        setPageData({ rows: first.rows.slice(), total, totals });

        const nBlocos = Math.ceil(total / LOAD_ALL_CHUNK);
        // Publica o maior prefixo contíguo já recebido — a grade cresce em
        // ordem mesmo que um bloco posterior chegue antes de um anterior.
        const publicar = () => {
          const pronto: ConexoRow[] = [];
          for (let i = 0; i < nBlocos; i++) {
            const parte = partes[i];
            if (!parte) break;
            pronto.push(...parte);
          }
          setPageData({ rows: pronto, total, totals });
        };

        let proximo = 1;
        const worker = async () => {
          for (;;) {
            const bloco = proximo++;
            if (bloco >= nBlocos || myReq !== reqIdRef.current) return;
            const res = (await listConexosPage({
              data: { ...base, page: bloco, pageSize: LOAD_ALL_CHUNK, withMeta: false },
            })) as PageRes;
            if (myReq !== reqIdRef.current) return;
            partes[bloco] = res.rows;
            publicar();
          }
        };
        await Promise.all(Array.from({ length: Math.min(LOAD_ALL_PARALELO, nBlocos - 1) }, worker));
        if (myReq !== reqIdRef.current) return;
      } else {
        const res = (await listConexosPage({
          data: { ...base, page: q.page, pageSize: q.pageSize },
        })) as PageRes;
        if (myReq === reqIdRef.current) setPageData(res);
      }
    } catch (err) {
      console.error("[conexos] falha ao carregar página:", err);
    } finally {
      if (myReq === reqIdRef.current) setLoadingPage(false);
    }
  };
  const refetchPage = () => {
    if (lastQueryRef.current) fetchPage(lastQueryRef.current);
  };
  const scheduleRefetch = () => {
    if (refetchTimerRef.current) clearTimeout(refetchTimerRef.current);
    refetchTimerRef.current = setTimeout(refetchPage, 350);
  };

  // ── DEFINIÇÃO DE COLUNAS ──────────────────────────────────────────────────
  //
  // Cada bloco abaixo representa uma entidade. Adicionamos um bloco por vez,
  // validamos, e só então avançamos para a próxima entidade.
  //
  const allColumns = useMemo<ColumnDef<ConexoRow>[]>(() => {
    const cols: ColumnDef<ConexoRow>[] = [
      // ── CONEXO ───────────────────────────────────────────────────────────
      { id: "id", header: "ID", type: "text", accessor: (r) => r.id, width: 110, sticky: true },
      {
        id: "origemDespesa",
        header: "Origem",
        type: "text",
        accessor: (r) => r.origemDespesa,
        width: 140,
      },

      // ── PRODUTO ───────────────────────────────────────────────────────────
      {
        id: "tipoObra",
        header: "Tipo de obra",
        type: "enum",
        accessor: (r) => r.tipoObra,
        width: 160,
        editable: true,
        editOptions: tiposObra.map((t) => ({ value: t.id, label: t.nome })),
        editOptionsRequired: true,
      },
      {
        id: "produto",
        header: "Título da obra",
        type: "text",
        accessor: (r) => r.produto,
        width: 220,
        sticky: true,
        editable: true,
      },
      {
        id: "numeroCapitulos",
        header: "Número de capítulos",
        type: "number",
        accessor: (r) => r.numeroCapitulos,
        width: 140,
        editable: true,
      },
      {
        id: "totalPagoElenco",
        header: "Total pago ao elenco",
        type: "money",
        accessor: (r) => r.totalPagoElenco,
        width: 170,
        editable: true,
      },
      {
        id: "dataInicioGravacao",
        header: "Início da gravação",
        type: "date",
        accessor: (r) => r.dataInicioGravacao,
        width: 140,
        editable: true,
      },
      {
        id: "dataFimGravacao",
        header: "Final da gravação",
        type: "date",
        accessor: (r) => r.dataFimGravacao,
        width: 140,
        editable: true,
      },
      {
        id: "dataInicioExibicao",
        header: "Início da exibição",
        type: "date",
        accessor: (r) => r.dataInicioExibicao,
        width: 140,
        editable: true,
      },
      {
        id: "dataFimExibicao",
        header: "Término da exibição",
        type: "date",
        accessor: (r) => r.dataFimExibicao,
        width: 150,
        editable: true,
      },

      // ── CONTRATO SA ───────────────────────────────────────────────────────
      {
        id: "numeroContrato",
        header: "Instrumento de prestação de serviços artísticos",
        type: "text",
        accessor: (r) => r.numeroContrato,
        width: 280,
        editable: true,
      },
      {
        id: "numeroContratoSUse",
        header: "Cadastro sUse - Contrato de prestação de serviços e/ou Cadastro SAP",
        type: "text",
        accessor: (r) => r.numeroContratoSUse,
        width: 320,
        editable: true,
      },
      {
        id: "contratoSaTipo",
        header: "Tipo de contrato (SA)",
        type: "enum",
        accessor: (r) => r.contratoSaTipo,
        width: 160,
      },
      {
        // Cliente = contratante (parte CONTRATANTE) do contrato — prioriza o
        // contrato de venda/licenciamento. Renomeado de "Contratante" p/
        // "Cliente" a pedido; o id técnico permanece estável (import/export/SQL).
        id: "contratante",
        header: "Cliente",
        type: "text",
        accessor: (r) => r.contratante,
        width: 200,
      },
      {
        id: "contratada",
        header: "Contratada",
        type: "text",
        accessor: (r) => r.contratada,
        width: 200,
      },
      {
        id: "interveniente",
        header: "Interveniente",
        type: "text",
        accessor: (r) => r.interveniente,
        width: 200,
      },
      {
        id: "contratoSaInicioVigencia",
        header: "Início da vigência (SA)",
        type: "date",
        accessor: (r) => r.contratoSaInicioVigencia,
        width: 170,
        editable: true,
      },
      {
        id: "contratoSaTerminoVigencia",
        header: "Término da vigência (SA)",
        type: "date",
        accessor: (r) => r.contratoSaTerminoVigencia,
        width: 180,
        editable: true,
      },
      {
        id: "contratoSaDataAssinatura",
        header: "Data de assinatura (SA)",
        type: "date",
        accessor: (r) => r.contratoSaDataAssinatura,
        width: 180,
        editable: true,
      },
      {
        id: "contratoSaMoeda",
        header: "Moeda (SA)",
        type: "enum",
        accessor: (r) => r.contratoSaMoeda,
        width: 140,
        editable: true,
        editOptions: moedas.map((m) => ({ value: m.id, label: m.nome })),
      },
      {
        id: "contratoSaIndice",
        header: "Índice de reajuste (SA)",
        type: "enum",
        accessor: (r) => r.contratoSaIndice,
        width: 180,
        editable: true,
        editOptions: indices.map((x) => ({ value: x.id, label: x.nome })),
      },
      {
        id: "contratoSaPais",
        header: "País de origem (SA)",
        type: "enum",
        accessor: (r) => r.contratoSaPais,
        width: 160,
        editable: true,
        editOptions: paises.map((x) => ({ value: x.id, label: x.nome })),
      },
      {
        id: "contratoSaPercReexibicao",
        header: "% sobre reexibição (SA)",
        type: "percent",
        accessor: (r) => r.contratoSaPercReexibicao,
        width: 180,
        editable: true,
      },
      {
        id: "contratoSaPercReexibicaoParcial",
        header: "% sobre reexibição parcial (SA)",
        type: "percent",
        accessor: (r) => r.contratoSaPercReexibicaoParcial,
        width: 210,
        editable: true,
      },
      {
        id: "contratoSaObservacoes",
        header: "Observações (Contrato SA)",
        type: "text",
        accessor: (r) => r.contratoSaObservacoes,
        width: 240,
        editable: true,
      },

      // ── PESSOA / ELENCO ───────────────────────────────────────────────────
      {
        id: "participante",
        header: "Participante",
        type: "text",
        accessor: (r) => r.participante,
        width: 200,
        sticky: true,
        editable: true,
      },
      {
        id: "funcao",
        header: "Função",
        type: "enum",
        accessor: (r) => r.funcao,
        width: 160,
        editable: true,
        editOptions: funcoes.map((f) => ({ value: f.id, label: f.nome })),
        editOptionsRequired: true,
      },
      {
        id: "considerarFuncao",
        header: "Considerar função",
        type: "enum",
        accessor: (r) => r.considerarFuncao,
        width: 170,
        editable: true,
        editOptions: CONSIDERAR_FUNCAO_OPTIONS,
        editOptionsRequired: true,
      },
      {
        id: "papel",
        header: "Papel",
        type: "text",
        accessor: (r) => r.papel,
        width: 160,
        editable: true,
      },
      ...pessoaColumnDefs("participante", "Participante"),

      // ── EMPRESA CONTRATADA ────────────────────────────────────────────────
      {
        id: "empresaContratada",
        header: "Empresa contratada",
        type: "text",
        accessor: (r) => r.empresaContratada,
        width: 220,
      },
      ...pessoaColumnDefs("empresaContratada", "Empresa contratada"),

      // ── CONTRATO VENDA ────────────────────────────────────────────────────
      {
        id: "contratoVendaInstrumento",
        header: "Instrumento de licenciamento",
        type: "text",
        accessor: (r) => r.contratoVendaInstrumento,
        width: 220,
        editable: true,
      },
      {
        id: "contratoVendaNumeroSUse",
        header: "Cadastro sUse — Contrato licenciamento",
        type: "text",
        accessor: (r) => r.contratoVendaNumeroSUse,
        width: 240,
        editable: true,
      },
      {
        id: "contratoVendaTipo",
        header: "Tipo de contrato (Venda)",
        type: "enum",
        accessor: (r) => r.contratoVendaTipo,
        width: 170,
      },
      {
        id: "contratoVendaInicioVigencia",
        header: "Início da vigência (Venda)",
        type: "date",
        accessor: (r) => r.contratoVendaInicioVigencia,
        width: 180,
        editable: true,
      },
      {
        id: "contratoVendaTerminoVigencia",
        header: "Término da vigência (Venda)",
        type: "date",
        accessor: (r) => r.contratoVendaTerminoVigencia,
        width: 190,
        editable: true,
      },
      {
        id: "contratoVendaDataAssinatura",
        header: "Data de assinatura (Venda)",
        type: "date",
        accessor: (r) => r.contratoVendaDataAssinatura,
        width: 190,
        editable: true,
      },
      {
        id: "contratoVendaMoeda",
        header: "Moeda (Venda)",
        type: "enum",
        accessor: (r) => r.contratoVendaMoeda,
        width: 150,
        editable: true,
        editOptions: moedas.map((m) => ({ value: m.id, label: m.nome })),
      },
      {
        id: "contratoVendaIndice",
        header: "Índice de reajuste (Venda)",
        type: "enum",
        accessor: (r) => r.contratoVendaIndice,
        width: 190,
        editable: true,
        editOptions: indices.map((x) => ({ value: x.id, label: x.nome })),
      },
      {
        id: "contratoVendaPais",
        header: "País de origem (Venda)",
        type: "enum",
        accessor: (r) => r.contratoVendaPais,
        width: 170,
        editable: true,
        editOptions: paises.map((x) => ({ value: x.id, label: x.nome })),
      },
      {
        id: "contratoVendaVendaBruta",
        header: "Venda bruta",
        type: "money",
        accessor: (r) => r.contratoVendaVendaBruta,
        width: 150,
        editable: true,
      },
      {
        id: "contratoVendaTaxaConversao",
        header: "Taxa de conversão",
        type: "number",
        accessor: (r) => r.contratoVendaTaxaConversao,
        width: 150,
        editable: true,
      },
      {
        id: "contratoVendaDeducoes",
        header: "Deduções",
        type: "money",
        accessor: (r) => r.contratoVendaDeducoes,
        width: 140,
        editable: true,
      },
      {
        id: "contratoVendaValorBruto",
        header: "Valor bruto do contrato",
        type: "money",
        accessor: (r) => r.contratoVendaValorBruto,
        width: 190,
        computed: true,
        tooltip: "Campo calculado pelo sistema: Venda bruta × (BRL ? 1 : Taxa de conversão).",
      },
      {
        id: "contratoVendaValorLiquido",
        header: "Valor líquido (Repasse)",
        type: "money",
        accessor: (r) => r.contratoVendaValorLiquido,
        width: 190,
        computed: true,
        tooltip: "Campo calculado pelo sistema: Valor bruto do contrato − Deduções.",
      },
      {
        id: "contratoVendaPercVenda",
        header: "% sobre venda",
        type: "percent",
        accessor: (r) => r.contratoVendaPercVenda,
        width: 150,
        editable: true,
      },
      {
        id: "contratoVendaPercVendaParcial",
        header: "% sobre venda parcial",
        type: "percent",
        accessor: (r) => r.contratoVendaPercVendaParcial,
        width: 180,
        editable: true,
      },
      {
        id: "contratoVendaObservacoes",
        header: "Observações (Contrato Venda)",
        type: "text",
        accessor: (r) => r.contratoVendaObservacoes,
        width: 250,
        editable: true,
      },

      // ── LICENCIAMENTO ─────────────────────────────────────────────────────
      {
        id: "licenciamentoOrcamento",
        header: "Orçamento (Venda)",
        type: "enum",
        accessor: (r) => r.licenciamentoOrcamento,
        width: 180,
        editable: true,
        editOptions: orcamentos.map((o) => ({ value: o.id, label: `${o.codigo} — ${o.nome}` })),
      },
      {
        id: "licenciamentoOrdem",
        header: "Ordem (Venda)",
        type: "text",
        accessor: (r) => r.licenciamentoOrdem,
        width: 130,
        editable: true,
      },
      {
        id: "licenciamentoDataBase",
        header: "Data base (Licenciamento)",
        type: "date",
        accessor: (r) => r.licenciamentoDataBase,
        width: 180,
        editable: true,
      },
      {
        id: "licenciamentoObservacoes",
        header: "Observações (Licenciamento)",
        type: "text",
        accessor: (r) => r.licenciamentoObservacoes,
        width: 220,
        editable: true,
      },

      // ── REEXIBIÇÃO ────────────────────────────────────────────────────────
      {
        id: "dataReexibicao",
        header: "Data da reexibição",
        type: "date",
        accessor: (r) => r.dataReexibicao,
        width: 160,
        editable: true,
      },
      {
        id: "reexibicaoDataBase",
        header: "Data base (Reexibição)",
        type: "date",
        accessor: (r) => r.reexibicaoDataBase,
        width: 180,
        editable: true,
      },
      {
        id: "reexibicaoOrcamento",
        header: "Orçamento (Reexibição)",
        type: "enum",
        accessor: (r) => r.reexibicaoOrcamento,
        width: 200,
        editable: true,
        editOptions: orcamentos.map((o) => ({ value: o.id, label: `${o.codigo} — ${o.nome}` })),
      },
      {
        id: "reexibicaoOrdem",
        header: "Ordem (Reexibição)",
        type: "text",
        accessor: (r) => r.reexibicaoOrdem,
        width: 150,
        editable: true,
      },
      {
        id: "capitulosReexibidos",
        header: "Capítulos reexibidos",
        type: "number",
        decimals: 9,
        accessor: (r) => r.capitulosReexibidos,
        width: 160,
        editable: true,
      },
      {
        id: "reexibicaoObservacoes",
        header: "Observações (Reexibição)",
        type: "text",
        accessor: (r) => r.reexibicaoObservacoes,
        width: 220,
        editable: true,
      },

      // ── MANUTENÇÃO DO CONEXO ──────────────────────────────────────────────
      {
        id: "situacao",
        header: "Situação de pagamento",
        type: "enum",
        accessor: (r) => r.situacao,
        width: 190,
        editable: true,
        editOptions: situacoes.map((s) => ({ value: s.id, label: s.nome })),
        editOptionsRequired: true,
      },
      {
        id: "tipoSolicitacao",
        header: "Tipo de solicitação",
        type: "enum",
        accessor: (r) => r.tipoSolicitacao,
        width: 190,
        editable: true,
        editOptions: tiposSol.map((t) => ({ value: t.id, label: t.nome })),
        editOptionsRequired: true,
      },
      {
        id: "totalMediaAplicacaoPeriodo",
        header: "Total/Média – Aplicação/Período contratual",
        type: "money",
        accessor: (r) => r.totalMediaAplicacaoPeriodo,
        width: 240,
        editable: true,
      },
      {
        id: "territorioExibicao",
        header: "Território de exibição",
        type: "enum",
        accessor: (r) => r.territorioExibicao,
        width: 190,
        editable: true,
        editOptions: paises.map((x) => ({ value: x.id, label: x.nome })),
      },
      {
        id: "dataBaseAtualizacao",
        header: "Data base - Atualização",
        type: "date",
        accessor: (r) => r.dataBaseAtualizacao,
        width: 170,
        editable: true,
      },
      {
        id: "aplicacaoInicio",
        header: "Aplicação - Início",
        type: "date",
        accessor: (r) => r.aplicacaoInicio,
        width: 160,
        editable: true,
      },
      {
        id: "aplicacaoTermino",
        header: "Aplicação - Término",
        type: "date",
        accessor: (r) => r.aplicacaoTermino,
        width: 160,
        editable: true,
      },
      {
        id: "variacao",
        header: "Variação",
        type: "percent",
        decimals: 9,
        accessor: (r) => r.variacao,
        width: 120,
        editable: true,
      },
      {
        id: "mediaUltimas12",
        header: "Média Últimas 12 Retribuições - Aplicação",
        type: "money",
        accessor: (r) => r.mediaUltimas12,
        width: 260,
        editable: true,
      },
      {
        id: "valorRetribuicaoMensal",
        header: "Valor Retribuição Mensal",
        type: "money",
        accessor: (r) => r.valorRetribuicaoMensal,
        width: 190,
        editable: true,
      },

      // ── RF007: COLUNAS CALCULADAS (read-only; motor em calculados.ts) ──────
      {
        id: "origemUnificada",
        header: "Origem Unificada",
        type: "text",
        accessor: (r) => r.origemUnificada,
        width: 320,
      },
      {
        id: "tipoParticipacao",
        header: "Tipo de Participação",
        type: "text",
        accessor: (r) => r.tipoParticipacao,
        width: 150,
      },
      {
        id: "valorBrutoReais",
        header: "Valor Bruto - R$",
        type: "money",
        accessor: (r) => r.valorBrutoReais,
        width: 150,
      },
      {
        id: "valorLiquidoRepasse",
        header: "Valor Líquido - Repasse",
        type: "money",
        accessor: (r) => r.valorLiquidoRepasse,
        width: 180,
      },
      {
        id: "percCalculado",
        header: "Perc. Calculado",
        type: "number",
        decimals: 9,
        accessor: (r) => r.percCalculado,
        width: 130,
      },
      {
        id: "valorPagarVendaElenco",
        header: "Valor a Pagar - Venda (Elenco)",
        type: "money",
        accessor: (r) => r.valorPagarVendaElenco,
        width: 210,
      },
      {
        id: "valorPagarVendaDirCriacao",
        header: "Valor a Pagar - Venda (Dir / Criação)",
        type: "money",
        accessor: (r) => r.valorPagarVendaDirCriacao,
        width: 230,
      },
      {
        id: "valorPagarReexibicao",
        header: "Valor a Pagar - Reexibição",
        type: "money",
        accessor: (r) => r.valorPagarReexibicao,
        width: 200,
      },
      {
        id: "valorPagarReexibicaoMedia",
        header: "Valor a Pagar - Reexibição (Média)",
        type: "money",
        accessor: (r) => r.valorPagarReexibicaoMedia,
        width: 230,
      },
      {
        id: "valorPagarReexibicaoParcial",
        header: "Valor a Pagar - Reexibição (Parcial)",
        type: "money",
        accessor: (r) => r.valorPagarReexibicaoParcial,
        width: 230,
      },
      {
        id: "totalPagarReexibicao",
        header: "Total a Pagar - Reexibição",
        type: "money",
        accessor: (r) => r.totalPagarReexibicao,
        width: 200,
      },
      {
        id: "totalPagarVenda",
        header: "Total a Pagar - Venda",
        type: "money",
        accessor: (r) => r.totalPagarVenda,
        width: 180,
      },
      {
        id: "valorVariacaoReexibicao",
        header: "Valor da Variação - Reexibição",
        type: "money",
        accessor: (r) => r.valorVariacaoReexibicao,
        width: 210,
      },
      {
        id: "valorVariacaoVenda",
        header: "Valor da Variação - Venda",
        type: "money",
        accessor: (r) => r.valorVariacaoVenda,
        width: 190,
      },
      {
        id: "valorAtualizadoReexibicao",
        header: "Valor Atualizado - Reexibição",
        type: "money",
        accessor: (r) => r.valorAtualizadoReexibicao,
        width: 210,
      },
      {
        id: "valorAtualizadoVenda",
        header: "Valor Atualizado - Venda",
        type: "money",
        accessor: (r) => r.valorAtualizadoVenda,
        width: 190,
      },
      {
        id: "dcOriginal",
        header: "D.C. Original",
        type: "money",
        accessor: (r) => r.dcOriginal,
        width: 150,
      },
      {
        id: "dcEmAberto",
        header: "D.C. em Aberto",
        type: "money",
        accessor: (r) => r.dcEmAberto,
        width: 150,
      },
      {
        id: "dcPagos",
        header: "D.C. Pagos",
        type: "money",
        accessor: (r) => r.dcPagos,
        width: 150,
      },
    ];

    // Aplica overrides de rótulo
    const withOverrides = cols.map((c) => ({
      ...c,
      header: effectiveLabel(c.id, c.header, columnsCfg.overrides),
      computed: c.computed || RF007_CALC_IDS.has(c.id),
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
          cc.type === "lista" ? cc.opcoes : cc.type === "checkbox" ? ["Sim", "Não"] : undefined,
        tooltip: `Campo customizado (${cc.entidade}) — ${cc.technicalName}`,
      }));

    return [...withOverrides, ...customCols];
  }, [columnsCfg, tiposObra, funcoes, orcamentos, moedas, paises, indices, situacoes, tiposSol]);

  // ── METADADOS PARA O GERENCIADOR DE COLUNAS ───────────────────────────────
  //
  // A regex de cada entidade deve incluir todos os ids de colunas daquela entidade.
  // Atualizar aqui sempre que adicionar novas colunas.
  //
  const nativeMeta = useMemo<NativeColumnMeta[]>(() => {
    const ENTIDADE_BY_PREFIX: Array<[RegExp, EntidadeVinculada]> = [
      [
        /^(produto|tipoObra|numeroCapitulos|totalPagoElenco|dataInicioGravacao|dataFimGravacao|dataInicioExibicao|dataFimExibicao)$/,
        "PRODUTO",
      ],
      [
        /^(numeroContrato|numeroContratoSUse|contratante|contratada|interveniente|contratoSaTipo|contratoSaInicioVigencia|contratoSaTerminoVigencia|contratoSaDataAssinatura|contratoSaMoeda|contratoSaIndice|contratoSaPais|contratoSaPercReexibicao|contratoSaPercReexibicaoParcial|contratoSaObservacoes)$/,
        "CONTRATO",
      ],
      [/^(participante)$/, "PESSOA"],
      [/^(funcao|considerarFuncao|papel)$/, "ELENCO"],
      [
        /^(contratoVendaInstrumento|contratoVendaNumeroSUse|contratoVendaTipo|contratoVendaInicioVigencia|contratoVendaTerminoVigencia|contratoVendaDataAssinatura|contratoVendaMoeda|contratoVendaIndice|contratoVendaPais|contratoVendaVendaBruta|contratoVendaTaxaConversao|contratoVendaDeducoes|contratoVendaValorBruto|contratoVendaValorLiquido|contratoVendaPercVenda|contratoVendaPercVendaParcial|contratoVendaObservacoes|licenciamentoOrcamento|licenciamentoOrdem|licenciamentoDataBase|licenciamentoObservacoes)$/,
        "LICENCIAMENTO",
      ],
      [
        /^(dataReexibicao|reexibicaoDataBase|reexibicaoOrcamento|reexibicaoOrdem|capitulosReexibidos|reexibicaoObservacoes)$/,
        "REEXIBICAO",
      ],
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
          ENTIDADE_BY_PREFIX.find(([re]) => re.test(c.id))?.[1] ?? "MANUTENCAO_CONEXOS";
        const type = TYPE_MAP[c.type] ?? "texto";
        return {
          id: c.id,
          technicalName: c.id,
          defaultLabel: c.header,
          type,
          entidade,
          defaultMaxLength:
            type === "texto" ? 255 : type === "numero" || type === "valor" ? 18 : undefined,
          defaultSticky: c.sticky ?? false,
        };
      });
  }, [allColumns]);

  // ── VISIBILIDADE E ORDENAÇÃO DAS COLUNAS ──────────────────────────────────

  const [visibleCols, setVisibleCols] = useState<Record<string, boolean>>(() => {
    if (typeof window === "undefined") return {};
    try {
      return JSON.parse(window.localStorage.getItem(STORAGE_COLS) ?? "{}");
    } catch {
      return {};
    }
  });

  const [colOrder, setColOrderState] = useState<Record<string, number>>(() => {
    if (typeof window === "undefined") return {};
    try {
      return JSON.parse(window.localStorage.getItem(STORAGE_ORDER) ?? "{}");
    } catch {
      return {};
    }
  });

  const [colPinned, setColPinnedState] = useState<Record<string, boolean>>(() => {
    if (typeof window === "undefined") return {};
    try {
      return JSON.parse(window.localStorage.getItem(STORAGE_PINNED) ?? "{}");
    } catch {
      return {};
    }
  });

  const toggleCol = (id: string, v: boolean) => {
    setVisibleCols((p) => {
      const next = { ...p, [id]: v };
      try {
        window.localStorage.setItem(STORAGE_COLS, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  // Reordena colunas a partir de uma lista densa de ids (1..N) vinda do
  // gerenciador de colunas (botões mover acima/abaixo). "id" fica sempre
  // primeiro e não entra na lista — a ordem é calculada pelo sistema, sem
  // o usuário precisar digitar números.
  const reorderColumns = (orderedNonIdKeys: string[]) => {
    const next: Record<string, number> = {};
    orderedNonIdKeys.forEach((id, idx) => {
      next[id] = idx + 1;
    });
    setColOrderState(next);
    try {
      window.localStorage.setItem(STORAGE_ORDER, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };

  // Lista completa de chaves de coluna (nativas + custom, incl. ocultas) na
  // MESMA ordem do grid — fonte única de verdade passada ao gerenciador de
  // colunas, garantindo que a ordem exibida lá bata com a tela.
  const managedColumnKeys = useMemo(() => {
    const keys = [
      ...nativeMeta.map((m) => m.id),
      ...columnsCfg.custom.map((c) => `cf:${c.technicalName}`),
    ];
    const rank = (k: string) =>
      k === "id"
        ? -Infinity
        : colOrder[k] !== undefined
          ? colOrder[k]
          : k === "origemDespesa"
            ? -Number.MAX_SAFE_INTEGER
            : Infinity;
    return keys
      .map((key, idx) => ({ key, idx }))
      .sort((a, b) => {
        const d = rank(a.key) - rank(b.key);
        return d !== 0 ? d : a.idx - b.idx;
      })
      .map((x) => x.key);
  }, [nativeMeta, columnsCfg.custom, colOrder]);

  const toggleColPin = (id: string, pinned: boolean) => {
    setColPinnedState((p) => {
      const next = { ...p, [id]: pinned };
      try {
        window.localStorage.setItem(STORAGE_PINNED, JSON.stringify(next));
      } catch {
        /* ignore */
      }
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
      sorted.forEach((id, idx) => {
        next[id] = idx + 1;
      });
      try {
        window.localStorage.setItem(STORAGE_ORDER, JSON.stringify(next));
      } catch {
        /* ignore */
      }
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
          // "id" sempre primeiro; "Origem" logo em seguida por padrão (a menos
          // que o usuário a reordene explicitamente); demais seguem colOrder.
          const rank = (c: ColumnDef<ConexoRow>) =>
            c.id === "id"
              ? -Infinity
              : colOrder[c.id] !== undefined
                ? colOrder[c.id]
                : c.id === "origemDespesa"
                  ? -Number.MAX_SAFE_INTEGER
                  : Infinity;
          return rank(a) - rank(b);
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allColumns, visibleCols, columnsCfg.overrides, colOrder, colPinned],
  );

  const visibleColIds = useMemo(() => columns.map((c) => c.id), [columns]);
  visibleColsRef.current = visibleColIds;

  // Mostrar uma coluna nova exige buscar o dado dela; esconder não — o que já
  // veio continua em memória. Assim mexer na visibilidade não recarrega a
  // grade inteira à toa.
  const loadedColsRef = useRef<string[] | null>(null);
  useEffect(() => {
    const anterior = loadedColsRef.current;
    loadedColsRef.current = visibleColIds;
    if (anterior && visibleColIds.some((id) => !anterior.includes(id))) scheduleRefetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleColIds]);

  // ── EDIÇÃO INLINE ─────────────────────────────────────────────────────────
  // Aplica uma edição de célula. `rowsSource` permite à importação aplicar
  // edições sobre um conjunto de linhas buscado sob demanda (não só a página).
  const applyEdit = (
    rowId: string,
    colId: string,
    value: string,
    rowsSource: ConexoRow[] = rows,
  ) => {
    const row = rowsSource.find((r) => r.id === rowId);
    if (!row) return;
    const raw = row._raw;
    const num = (v: string) => (v === "" ? undefined : Number(v));
    const str = (v: string) => v || undefined;

    // Resolve o id do contrato de VENDA do conexo (via licenciamento), no mesmo
    // caminho usado pelas colunas de instrumento/sUse de venda.
    const vendaContratoId = (): string | undefined => {
      const produto = getProduto(raw.produtoId);
      return produto?.licenciamentos.find((l) => l.id === raw.licenciamentoId)?.contratoId;
    };
    // Mescla um campo de financeiro de Serviços Artísticos (% reexibição) no
    // contrato e persiste — updateContrato faz merge raso, então reconstruímos
    // o objeto aninhado a partir do atual.
    const patchFinServicos = (
      cid: string,
      key: "percentualSobreReexibicao" | "percentualSobreReexibicaoParcial",
      n: number | undefined,
    ) => {
      const c = contratos.find((x) => x.id === cid);
      const fs = { ...(c?.financeiroServicos ?? { percentualSobreReexibicao: 0 }) };
      if (key === "percentualSobreReexibicaoParcial") fs.percentualSobreReexibicaoParcial = n;
      else fs.percentualSobreReexibicao = n ?? 0;
      updateContrato(cid, { financeiroServicos: fs });
    };
    // Idem para financeiro de Venda, recalculando os campos derivados (valor
    // bruto e valor líquido) como faz o cadastro de contrato.
    const patchFinVenda = (
      cid: string,
      key:
        | "vendaBruta"
        | "taxaConversao"
        | "deducoes"
        | "percentualSobreVenda"
        | "percentualSobreVendaParcial",
      n: number | undefined,
    ) => {
      const c = contratos.find((x) => x.id === cid);
      const fv = {
        vendaBruta: 0,
        taxaConversao: 0,
        deducoes: 0,
        valorBrutoContrato: 0,
        valorLiquidoRepasse: 0,
        percentualSobreVenda: 0,
        ...(c?.financeiroVenda ?? {}),
      };
      if (key === "percentualSobreVendaParcial") fv.percentualSobreVendaParcial = n;
      else fv[key] = n ?? 0;
      const moeda = c ? moedas.find((m) => m.id === c.moedaId) : undefined;
      const isBRL = (moeda?.codigo ?? "").toUpperCase() === "BRL";
      fv.valorBrutoContrato = calcValorBruto(fv.vendaBruta, fv.taxaConversao, isBRL);
      fv.valorLiquidoRepasse = calcValorLiquido(fv.valorBrutoContrato, fv.deducoes);
      updateContrato(cid, { financeiroVenda: fv });
    };

    // ── PRODUTO ───────────────────────────────────────────────────────────────
    if (colId === "produto") {
      return patchProdutoFields(raw.produtoId, { titulo: value });
    }
    if (colId === "numeroCapitulos") {
      return patchProdutoFields(raw.produtoId, { numeroCapitulos: num(value) ?? 0 });
    }
    if (colId === "totalPagoElenco") {
      return patchProdutoFields(raw.produtoId, { totalPagoElenco: num(value) });
    }
    if (colId === "dataInicioGravacao") {
      return patchProdutoFields(raw.produtoId, { dataInicioGravacao: value });
    }
    if (colId === "dataFimGravacao") {
      return patchProdutoFields(raw.produtoId, { dataFimGravacao: value });
    }
    if (colId === "dataInicioExibicao") {
      return patchProdutoFields(raw.produtoId, { dataInicioExibicao: value });
    }
    if (colId === "dataFimExibicao") {
      return patchProdutoFields(raw.produtoId, { dataFimExibicao: value });
    }
    if (colId === "tipoObra") {
      if (value) return patchProdutoFields(raw.produtoId, { tipoObraId: value });
      return;
    }

    // ── CONTRATO SA ───────────────────────────────────────────────────────────
    if (colId === "numeroContrato") {
      updateContrato(raw.contratoId, { numeroContrato: value });
      return;
    }
    if (colId === "numeroContratoSUse") {
      updateContrato(raw.contratoId, { numeroContratoSUse: str(value) });
      return;
    }
    if (colId === "contratoSaInicioVigencia") {
      updateContrato(raw.contratoId, { inicioVigencia: value });
      return;
    }
    if (colId === "contratoSaTerminoVigencia") {
      updateContrato(raw.contratoId, { terminoVigencia: value });
      return;
    }
    if (colId === "contratoSaDataAssinatura") {
      updateContrato(raw.contratoId, { dataAssinatura: value });
      return;
    }
    if (colId === "contratoSaMoeda") {
      if (value) updateContrato(raw.contratoId, { moedaId: value });
      return;
    }
    if (colId === "contratoSaIndice") {
      updateContrato(raw.contratoId, { indiceReajusteId: (value as string) || undefined });
      return;
    }
    if (colId === "contratoSaPais") {
      updateContrato(raw.contratoId, { paisOrigemId: (value as string) || undefined });
      return;
    }
    if (colId === "contratoSaObservacoes") {
      updateContrato(raw.contratoId, { observacoes: str(value) });
      return;
    }
    if (colId === "contratoSaPercReexibicao") {
      patchFinServicos(raw.contratoId, "percentualSobreReexibicao", num(value));
      return;
    }
    if (colId === "contratoSaPercReexibicaoParcial") {
      patchFinServicos(raw.contratoId, "percentualSobreReexibicaoParcial", num(value));
      return;
    }

    // ── PESSOA ────────────────────────────────────────────────────────────────
    if (colId === "participante") {
      updatePessoa(raw.pessoaId, { nome: value });
      return;
    }

    // ── ELENCO / CONEXO (campos do próprio conexo) ────────────────────────────
    // Update parcial por id — não exige o conexo completo (linhas enxutas).
    const saveConexo = (patch: Record<string, unknown>) =>
      updateConexoFields({ data: { id: raw.id, patch } }).catch((e) =>
        console.error("[conexos] falha ao salvar conexo", raw.id, e),
      );
    if (colId === "papel") {
      saveConexo({ papel: str(value) ?? "" });
      return;
    }
    if (colId === "funcao") {
      saveConexo({ funcaoId: (value as string) || null });
      return;
    }
    // "Considerar função" é atributo da própria função (lookup); a edição
    // atualiza o cadastro de Funções, refletindo em todos os conexos da função.
    if (colId === "considerarFuncao") {
      if (raw.funcaoId && value)
        funcoesStore.update(raw.funcaoId, { extra: { considerar: value } });
      return;
    }
    if (colId === "origemDespesa") {
      saveConexo({ origemDespesaId: (value as string) || null });
      return;
    }
    if (colId === "situacao") {
      saveConexo({ situacaoPagamentoId: (value as string) || null });
      return;
    }
    if (colId === "tipoSolicitacao") {
      saveConexo({ tipoSolicitacaoId: (value as string) || null });
      return;
    }
    if (colId === "totalMediaAplicacaoPeriodo") {
      saveConexo({ totalMediaAplicacaoPeriodo: value === "" ? null : Number(value) });
      return;
    }
    if (colId === "territorioExibicao") {
      saveConexo({ territorioExibicaoId: (value as string) || null });
      return;
    }
    if (colId === "dataBaseAtualizacao") {
      saveConexo({ dataBaseAtualizacao: str(value) ?? null });
      return;
    }
    if (colId === "aplicacaoInicio") {
      saveConexo({ aplicacaoInicio: str(value) ?? null });
      return;
    }
    if (colId === "aplicacaoTermino") {
      saveConexo({ aplicacaoTermino: str(value) ?? null });
      return;
    }
    if (colId === "variacao") {
      // Exibida como % (× 100); grava como fração (÷ 100). Ex.: 20,71 → 0,2071.
      saveConexo({ variacao: value === "" ? null : Number(value) / 100 });
      return;
    }
    if (colId === "mediaUltimas12") {
      saveConexo({ mediaUltimas12: value === "" ? null : Number(value) });
      return;
    }
    if (colId === "valorRetribuicaoMensal") {
      saveConexo({ valorRetribuicaoMensal: value === "" ? null : Number(value) });
      return;
    }

    // ── CONTRATO VENDA ────────────────────────────────────────────────────────
    if (colId === "contratoVendaInstrumento" || colId === "contratoVendaNumeroSUse") {
      const produto = getProduto(raw.produtoId);
      const lic = produto?.licenciamentos.find((l) => l.id === raw.licenciamentoId);
      if (lic?.contratoId) {
        const patch =
          colId === "contratoVendaInstrumento"
            ? { instrumentoLicenciamento: str(value) }
            : { numeroContratoSUseLicenciamento: str(value) };
        updateContrato(lic.contratoId, patch);
      }
      return;
    }
    if (
      [
        "contratoVendaInicioVigencia",
        "contratoVendaTerminoVigencia",
        "contratoVendaDataAssinatura",
        "contratoVendaMoeda",
        "contratoVendaIndice",
        "contratoVendaPais",
        "contratoVendaObservacoes",
        "contratoVendaVendaBruta",
        "contratoVendaTaxaConversao",
        "contratoVendaDeducoes",
        "contratoVendaPercVenda",
        "contratoVendaPercVendaParcial",
      ].includes(colId)
    ) {
      const cid = vendaContratoId();
      if (!cid) return;
      switch (colId) {
        case "contratoVendaInicioVigencia":
          updateContrato(cid, { inicioVigencia: value });
          return;
        case "contratoVendaTerminoVigencia":
          updateContrato(cid, { terminoVigencia: value });
          return;
        case "contratoVendaDataAssinatura":
          updateContrato(cid, { dataAssinatura: value });
          return;
        case "contratoVendaMoeda":
          if (value) updateContrato(cid, { moedaId: value });
          return;
        case "contratoVendaIndice":
          updateContrato(cid, { indiceReajusteId: (value as string) || undefined });
          return;
        case "contratoVendaPais":
          updateContrato(cid, { paisOrigemId: (value as string) || undefined });
          return;
        case "contratoVendaObservacoes":
          updateContrato(cid, { observacoes: str(value) });
          return;
        case "contratoVendaVendaBruta":
          patchFinVenda(cid, "vendaBruta", num(value));
          return;
        case "contratoVendaTaxaConversao":
          patchFinVenda(cid, "taxaConversao", num(value));
          return;
        case "contratoVendaDeducoes":
          patchFinVenda(cid, "deducoes", num(value));
          return;
        case "contratoVendaPercVenda":
          patchFinVenda(cid, "percentualSobreVenda", num(value));
          return;
        case "contratoVendaPercVendaParcial":
          patchFinVenda(cid, "percentualSobreVendaParcial", num(value));
          return;
      }
      return;
    }

    // ── LICENCIAMENTO ─────────────────────────────────────────────────────────
    if (
      [
        "licenciamentoOrdem",
        "licenciamentoDataBase",
        "licenciamentoObservacoes",
        "licenciamentoOrcamento",
      ].includes(colId)
    ) {
      if (!raw.licenciamentoId) return;
      const patch =
        colId === "licenciamentoOrdem"
          ? { ordem: str(value) }
          : colId === "licenciamentoDataBase"
            ? { dataBase: str(value) }
            : colId === "licenciamentoObservacoes"
              ? { observacoes: str(value) }
              : { orcamentoId: (value as string) || undefined };
      return patchLicenciamentoFields(raw.produtoId, raw.licenciamentoId, patch);
    }

    // ── REEXIBIÇÃO ────────────────────────────────────────────────────────────
    if (
      [
        "dataReexibicao",
        "reexibicaoDataBase",
        "reexibicaoOrdem",
        "reexibicaoObservacoes",
        "reexibicaoOrcamento",
        "capitulosReexibidos",
      ].includes(colId)
    ) {
      if (!raw.reexibicaoId) return;
      const patch =
        colId === "dataReexibicao"
          ? { data: value }
          : colId === "reexibicaoDataBase"
            ? { dataBase: str(value) }
            : colId === "reexibicaoOrdem"
              ? { ordem: str(value) }
              : colId === "reexibicaoObservacoes"
                ? { observacoes: str(value) }
                : colId === "capitulosReexibidos"
                  ? { capitulosReexibidos: num(value) ?? undefined }
                  : { orcamentoId: (value as string) || undefined };
      return patchReexibicaoFields(raw.produtoId, raw.reexibicaoId, patch);
    }
  };

  // Edição interativa na grade: persiste no cadastro correspondente e recarrega
  // a página (campos derivados/relacionados podem mudar em várias linhas).
  // Aguarda a gravação antes do refetch (debounced) para a alteração refletir.
  const onCellEdit = async (rowId: string, colId: string, value: string) => {
    await applyEdit(rowId, colId, value);
    scheduleRefetch();
  };

  // ── APLICAÇÃO DE CÉLULA IMPORTADA ─────────────────────────────────────────
  //
  // Reaproveita onCellEdit (mesma rota de gravação da edição em tela), mas:
  //  - colunas de lista chegam como NOME na planilha → resolve para id;
  //  - números e datas são validados/normalizados antes de aplicar;
  //  - células vazias são ignoradas (não limpam o valor atual).
  const NUMBER_IMPORT_COLS = new Set([
    "numeroCapitulos",
    "totalPagoElenco",
    "capitulosReexibidos",
    "contratoSaPercReexibicao",
    "contratoSaPercReexibicaoParcial",
    "contratoVendaVendaBruta",
    "contratoVendaTaxaConversao",
    "contratoVendaDeducoes",
    "contratoVendaPercVenda",
    "contratoVendaPercVendaParcial",
  ]);
  const DATE_IMPORT_COLS = new Set([
    "dataInicioGravacao",
    "dataFimGravacao",
    "dataInicioExibicao",
    "dataFimExibicao",
    "licenciamentoDataBase",
    "reexibicaoDataBase",
    "dataReexibicao",
    "contratoSaInicioVigencia",
    "contratoSaTerminoVigencia",
    "contratoSaDataAssinatura",
    "contratoVendaInicioVigencia",
    "contratoVendaTerminoVigencia",
    "contratoVendaDataAssinatura",
  ]);

  const applyImportedCell = (
    rowId: string,
    colId: string,
    rawValue: string,
    rowsSource: ConexoRow[],
  ) => {
    const value = (rawValue ?? "").trim();
    if (!value) return;
    // Resolve por descrição (case-insensitive) ou CRIA o lookup (retroalimentação).
    // Usa store.list() — reflete itens recém-criados de forma síncrona, dedupando
    // dentro do mesmo lote sem duplicar descrição.
    const resolveOrCreate = (store: {
      list: () => Array<{ id: string; nome: string }>;
      create: (i: { nome: string }) => { id: string };
    }): string => {
      const ex = store.list().find((x) => x.nome.toLowerCase() === value.toLowerCase());
      return ex ? ex.id : store.create({ nome: value }).id;
    };

    // Colunas de lista (a planilha traz o nome → resolve/cria e converte para id)
    if (colId === "tipoObra") {
      applyEdit(rowId, "tipoObra", resolveOrCreate(tiposObraStore), rowsSource);
      return;
    }
    if (colId === "funcao") {
      // Função NOVA exige "Considerar função" (classificação) — só disponível no
      // fluxo de criação. Na atualização, resolve apenas funções já existentes.
      const id = funcoes.find((x) => x.nome.toLowerCase() === value.toLowerCase())?.id;
      if (id) applyEdit(rowId, "funcao", id, rowsSource);
      return;
    }
    if (colId === "considerarFuncao") {
      const v = mapConsiderar(value);
      if (v) applyEdit(rowId, "considerarFuncao", v, rowsSource);
      return;
    }
    if (colId === "licenciamentoOrcamento" || colId === "reexibicaoOrcamento") {
      applyEdit(rowId, colId, resolveOrCreate(orcamentoStore), rowsSource);
      return;
    }
    if (colId === "origemDespesa") {
      applyEdit(rowId, "origemDespesa", resolveOrCreate(origemDespesaStore), rowsSource);
      return;
    }
    if (colId === "situacao") {
      applyEdit(rowId, "situacao", resolveOrCreate(situacoesPagamentoStore), rowsSource);
      return;
    }
    if (colId === "tipoSolicitacao") {
      applyEdit(rowId, "tipoSolicitacao", resolveOrCreate(tiposSolicitacaoStore), rowsSource);
      return;
    }
    if (colId === "contratoSaMoeda" || colId === "contratoVendaMoeda") {
      applyEdit(rowId, colId, resolveOrCreate(moedasStore), rowsSource);
      return;
    }
    if (colId === "contratoSaIndice" || colId === "contratoVendaIndice") {
      applyEdit(rowId, colId, resolveOrCreate(indicesReajusteStore), rowsSource);
      return;
    }
    if (colId === "contratoSaPais" || colId === "contratoVendaPais") {
      applyEdit(rowId, colId, resolveOrCreate(paisesStore), rowsSource);
      return;
    }

    // Números (valida e normaliza)
    if (NUMBER_IMPORT_COLS.has(colId)) {
      const n = parseNumberBR(value);
      if (Number.isFinite(n)) applyEdit(rowId, colId, String(n), rowsSource);
      return;
    }
    // Datas (normaliza para ISO)
    if (DATE_IMPORT_COLS.has(colId)) {
      const iso = parseDateISO(value);
      if (iso) applyEdit(rowId, colId, iso, rowsSource);
      return;
    }
    // Texto: aplica direto
    applyEdit(rowId, colId, value, rowsSource);
  };

  // ── EXPORTAÇÃO XLS ────────────────────────────────────────────────────────
  // Exporta TODAS as linhas do filtro atual (não só a página) — buscadas no
  // servidor com o mesmo filtro/ordenação da grade.
  const exportar = async () => {
    const cleanFilters = Object.fromEntries(
      Object.entries(filters).filter(([, v]) => !!v),
    ) as Record<string, FilterValue>;
    // Busca todas as linhas do filtro em blocos (mesmo motivo do "Todos":
    // um único JSON com centenas de milhares de linhas estoura o limite de
    // tamanho de string do V8).
    const base = {
      search: busca,
      sort,
      filters: cleanFilters,
      customColTypes,
      totalizerCols: [] as string[],
      // A planilha leva exatamente as colunas visíveis — não adianta o servidor
      // calcular as demais.
      cols: visibleColsRef.current,
    };
    const data: ConexoRow[] = [];
    for (let chunk = 0; ; chunk++) {
      const res = (await listConexosPage({
        data: { ...base, page: chunk, pageSize: LOAD_ALL_CHUNK, withMeta: false },
      })) as PageRes;
      data.push(...res.rows);
      if (res.rows.length < LOAD_ALL_CHUNK) break;
    }
    await downloadConexosXLSX(
      `conexos-${new Date().toISOString().slice(0, 10)}.xlsx`,
      data,
      columns.map((c) => ({
        id: c.id,
        header: c.header,
        getValue: c.accessor,
        editable: c.editable === true,
        computed: c.computed === true,
        type: c.type,
      })),
    );
  };

  // ── IMPORTAÇÃO XLS ────────────────────────────────────────────────────────
  // Cronômetro (diagnóstico): tempo de leitura da planilha e de listConexos,
  // exibidos junto do tempo de aplicar no toast final.
  const importTimingRef = useRef({ readMs: 0, listMs: 0 });
  // Arquivo da carga capturado na leitura (nome, tamanho, hash e bytes) — usado
  // ao gravar o log de auditoria e guardar a planilha para download posterior.
  const importFileRef = useRef<{
    name: string;
    size: number;
    hashHex: string;
    buffer: ArrayBuffer;
  } | null>(null);
  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    // Feedback durante a LEITURA da planilha (a barra de progresso só aparece na
    // fase de aplicar). Sem isto, arquivos grandes parecem "travados".
    const mb = (file.size / 1024 / 1024).toFixed(1);
    const tid = toast.loading(`Processando planilha "${file.name}" (${mb} MB)…`);
    try {
      const buffer = await file.arrayBuffer();
      // Impressão digital da carga (auditoria): guarda nome, tamanho, hash e
      // bytes; persistidos junto do log só na confirmação da importação.
      importFileRef.current = {
        name: file.name,
        size: file.size,
        hashHex: await sha256Hex(buffer),
        buffer,
      };
      // A importação ainda precisa do dataset completo para dedup/matching —
      // buscado sob demanda (não fica em memória reativa). Entrega 4 move isto
      // inteiramente para o servidor.
      const tList0 = performance.now();
      const conexos = await listConexos();
      const listMs = performance.now() - tList0;
      const tRead0 = performance.now();
      const result = await parseAndImportXLSX(buffer, {
        conexos,
        produtos,
        pessoas,
        tiposSolicitacao: tiposSol,
        situacoes,
        origemDespesa: origens,
        indices,
        tiposObra,
        createLookup: {
          tiposSolicitacao: (nome) => tiposSolicitacaoStore.create({ nome }),
          situacoes: (nome) => situacoesPagamentoStore.create({ nome }),
          origemDespesa: (nome) => origemDespesaStore.create({ nome }),
          indices: (nome) => indicesReajusteStore.create({ nome }),
        },
      });
      const readMs = performance.now() - tRead0;
      importTimingRef.current = { readMs, listMs };
      console.log(
        `[import] leitura planilha: ${(readMs / 1000).toFixed(1)}s | listConexos: ${(listMs / 1000).toFixed(1)}s`,
      );
      toast.dismiss(tid);
      setImportResult(result);
      if (result.errorBuffer) {
        const blob = new Blob([result.errorBuffer], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `conexos-erros-${new Date().toISOString().slice(0, 10)}.xlsx`;
        a.click();
        URL.revokeObjectURL(url);
        toast.error(
          `${result.issues.length} erro(s) encontrado(s). Arquivo com destaques baixado.`,
        );
      } else if (result.toCreate.length > 0 || result.toUpdate.length > 0) {
        setImportDialogOpen(true);
      } else {
        toast.info("Nenhuma alteração encontrada no arquivo.");
      }
    } catch (err) {
      toast.dismiss(tid);
      console.error("[import] falha ao processar planilha:", err);
      toast.error(
        "Falha ao processar a planilha (arquivo muito grande ou fora do formato). " +
          "Divida em arquivos menores e tente novamente.",
      );
    }
  };

  const handleImportConfirm = async () => {
    if (!importResult) return;
    setImportApplying(true);
    const tApply0 = performance.now();

    const nowISO = new Date().toISOString();
    let idSeq = 0;
    const genId = (p: string) =>
      `${p}-${Date.now().toString(36)}-${(idSeq++).toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    type CreateRow = (typeof importResult.toCreate)[number];

    try {
      const toCreate = importResult.toCreate;
      const toUpdate = importResult.toUpdate;

      // ── 0. VALIDAÇÃO: função NOVA exige "Considerar função" ─────────────────
      // (regra obrigatória: sem classificação não criamos a função no import)
      {
        const funcExistentes = new Set(funcoes.map((f) => f.nome.toLowerCase()));
        const semConsiderar = new Set<string>();
        for (const c of toCreate) {
          const fn = (c.cells?.funcao ?? "").trim();
          if (
            fn &&
            !funcExistentes.has(fn.toLowerCase()) &&
            !mapConsiderar(c.cells?.considerarFuncao)
          )
            semConsiderar.add(fn);
        }
        if (semConsiderar.size > 0) {
          setImportApplying(false);
          toast.error(
            `Importação cancelada: informe "Considerar função" (Elenco artístico / Direção/criação / Direção/criação – Base elenco) ` +
              `para a(s) função(ões) nova(s): ${[...semConsiderar].join(", ")}.`,
          );
          return;
        }
      }

      // ── 1. PESSOAS (participante + empresa contratada): dedupe por documento ─
      // pessoaIdByName é usado APENAS pelas partes do contrato (resolvePartePessoaId).
      const pessoaIdByName = new Map<string, string>();
      const pessoasNovas: Pessoa[] = [];
      const pessoaIdByKey = new Map<string, string>(); // dedupKey → id final
      const pessoasUpdates = new Map<string, Partial<Pessoa>>(); // id existente → merge

      // Patch de atualização: só os campos PREENCHIDOS (não apaga dado bom).
      const toPessoaPatch = (d: PessoaImport): Partial<Pessoa> => {
        const patch: Partial<Pessoa> = {};
        if (d.nome) patch.nome = d.nome;
        if (d.tipoCadastro) patch.tipoCadastro = d.tipoCadastro;
        if (d.cnpj) patch.cnpj = d.cnpj;
        if (d.cpf) patch.cpf = d.cpf;
        if (d.numeroIdentificacao) patch.numeroIdentificacao = d.numeroIdentificacao;
        if (d.codigoSap) patch.codigoSap = d.codigoSap;
        if (d.email) patch.email = d.email;
        if (d.dataNascimento) patch.dataNascimento = d.dataNascimento;
        if (d.participanteFalecido) patch.participanteFalecido = d.participanteFalecido;
        if (d.telefonesCelular?.length) patch.telefonesCelular = d.telefonesCelular;
        if (d.telefonesFixo?.length) patch.telefonesFixo = d.telefonesFixo;
        return patch;
      };

      // Existe → atualiza (merge). Não existe → cria (campos completos, vazios OK).
      const resolveImportPessoa = (res: PessoaResolution | undefined): void => {
        if (!res) return;
        if (pessoaIdByKey.has(res.dedupKey)) return;
        if (res.matchedId) {
          pessoaIdByKey.set(res.dedupKey, res.matchedId);
          if (!pessoasUpdates.has(res.matchedId))
            pessoasUpdates.set(res.matchedId, toPessoaPatch(res.data));
          return;
        }
        const pid = genId("p");
        pessoaIdByKey.set(res.dedupKey, pid);
        const d = res.data;
        pessoasNovas.push({
          id: pid,
          tipoCadastro: d.tipoCadastro ?? "PJ_BRASILEIRA",
          nome: d.nome,
          numeroIdentificacao: d.numeroIdentificacao,
          cnpj: d.cnpj,
          cpf: d.cpf,
          dataNascimento: d.dataNascimento,
          participanteFalecido: d.participanteFalecido,
          codigoSap: d.codigoSap ?? "",
          email: d.email ?? "",
          telefonesCelular: d.telefonesCelular ?? [],
          telefonesFixo: d.telefonesFixo ?? [],
          status: "ATIVO",
          criadoEm: nowISO,
          atualizadoEm: nowISO,
        } as Pessoa);
      };

      for (const c of toCreate) {
        resolveImportPessoa(c.participantePessoa);
        if (c.empresaPessoa) resolveImportPessoa(c.empresaPessoa);
      }

      // ── 2. LOOKUPS (moeda/funções/tipos) — poucos: cria via store + coleta p/ salvar ──
      const lookupSaves: Promise<unknown>[] = [];
      let moedaPadraoId = moedas[0]?.id;
      if (!moedaPadraoId) {
        const m = moedasStore.create({ nome: "Real", codigo: "BRL" });
        moedaPadraoId = m.id;
        lookupSaves.push(upsertMoeda({ data: m }));
      }
      const funcaoIdByNome = new Map<string, string>();
      const resolveFuncaoId = (nome?: string, considerar?: string): string | undefined => {
        const n = (nome ?? "").trim();
        if (!n) return undefined;
        const low = n.toLowerCase();
        const ex = funcoes.find((f) => f.nome.toLowerCase() === low);
        if (ex) return ex.id;
        if (funcaoIdByNome.has(low)) return funcaoIdByNome.get(low);
        const cons = mapConsiderar(considerar);
        const nova = funcoesStore.create({
          nome: n,
          extra: cons ? { considerar: cons } : undefined,
        });
        funcaoIdByNome.set(low, nova.id);
        lookupSaves.push(upsertFuncao({ data: nova }));
        return nova.id;
      };
      const tipoObraIdByNome = new Map<string, string>();
      const resolveTipoObraId = (nome: string): string => {
        // Sem Tipo de obra na planilha → cria o produto sem tipo (id vazio, que
        // o backend grava como NULL). Não cria um tipo de obra em branco.
        if (!nome.trim()) return "";
        const low = nome.toLowerCase();
        const ex = tiposObra.find((t) => t.nome.toLowerCase() === low);
        if (ex) return ex.id;
        if (tipoObraIdByNome.has(low)) return tipoObraIdByNome.get(low)!;
        const nova = tiposObraStore.create({ nome });
        tipoObraIdByNome.set(low, nova.id);
        lookupSaves.push(upsertTipoObra({ data: nova }));
        return nova.id;
      };
      // Orçamento: resolve por descrição ou CRIA (código sequencial automático).
      const orcamentoIdByNome = new Map<string, string>();
      const resolveOrcamentoId = (nome?: string): string | undefined => {
        const n = (nome ?? "").trim();
        if (!n) return undefined;
        const low = n.toLowerCase();
        const ex = orcamentos.find((o) => o.nome.toLowerCase() === low);
        if (ex) return ex.id;
        if (orcamentoIdByNome.has(low)) return orcamentoIdByNome.get(low);
        const nova = orcamentoStore.create({ nome: n });
        orcamentoIdByNome.set(low, nova.id);
        lookupSaves.push(upsertOrcamento({ data: nova }));
        return nova.id;
      };
      // Moeda/País/Índice por nome (cria se faltar) — para retroalimentar os
      // campos de contrato vindos da planilha.
      const moedaIdByNome = new Map<string, string>();
      const resolveMoedaId = (nome?: string): string | undefined => {
        const n = (nome ?? "").trim();
        if (!n) return undefined;
        const low = n.toLowerCase();
        const ex = moedas.find((m) => m.nome.toLowerCase() === low);
        if (ex) return ex.id;
        if (moedaIdByNome.has(low)) return moedaIdByNome.get(low);
        const nova = moedasStore.create({ nome: n });
        moedaIdByNome.set(low, nova.id);
        lookupSaves.push(upsertMoeda({ data: nova }));
        return nova.id;
      };
      const paisIdByNome = new Map<string, string>();
      const resolvePaisId = (nome?: string): string | undefined => {
        const n = (nome ?? "").trim();
        if (!n) return undefined;
        const low = n.toLowerCase();
        const ex = paises.find((p) => p.nome.toLowerCase() === low);
        if (ex) return ex.id;
        if (paisIdByNome.has(low)) return paisIdByNome.get(low);
        const nova = paisesStore.create({ nome: n });
        paisIdByNome.set(low, nova.id);
        lookupSaves.push(upsertPais({ data: nova }));
        return nova.id;
      };
      // Território de exibição: só CASA um país já cadastrado por nome. NÃO cria
      // país novo — país é lookup de código manual (codigo NOT NULL); criar a
      // partir de um texto livre falharia a persistência e quebraria a FK do
      // conexo. Sem correspondência → conexo fica sem território.
      const matchPaisId = (nome?: string): string | undefined => {
        const n = (nome ?? "").trim().toLowerCase();
        if (!n) return undefined;
        return paises.find((p) => p.nome.toLowerCase() === n)?.id;
      };
      const indiceIdByNome = new Map<string, string>();
      const resolveIndiceId = (nome?: string): string | undefined => {
        const n = (nome ?? "").trim();
        if (!n) return undefined;
        const low = n.toLowerCase();
        const ex = indices.find((i) => i.nome.toLowerCase() === low);
        if (ex) return ex.id;
        if (indiceIdByNome.has(low)) return indiceIdByNome.get(low);
        const nova = indicesReajusteStore.create({ nome: n });
        indiceIdByNome.set(low, nova.id);
        lookupSaves.push(upsertIndiceReajuste({ data: nova }));
        return nova.id;
      };
      // Pessoa de uma parte do contrato (Contratante/Contratada/Interveniente):
      // usa a existente por nome, senão cria (entra em pessoasNovas → persiste
      // antes dos contratos). Sem documento na planilha, assume PJ por padrão.
      const resolvePartePessoaId = (nome?: string): string | undefined => {
        const n = (nome ?? "").trim();
        if (!n) return undefined;
        const low = n.toLowerCase();
        const ex = pessoas.find((p) => p.nome.toLowerCase() === low);
        if (ex) return ex.id;
        if (pessoaIdByName.has(low)) return pessoaIdByName.get(low);
        const pid = genId("p");
        pessoaIdByName.set(low, pid);
        pessoasNovas.push({
          id: pid,
          tipoCadastro: "PJ_BRASILEIRA",
          nome: n,
          codigoSap: "",
          email: "",
          telefonesCelular: [],
          telefonesFixo: [],
          status: "ATIVO",
          criadoEm: nowISO,
          atualizadoEm: nowISO,
        } as Pessoa);
        return pid;
      };

      // Conversores tolerantes (planilha BR) para os escalares do contrato.
      const toNum = (s?: string): number | undefined => {
        const v = (s ?? "").trim();
        if (!v) return undefined;
        const n = parseNumberBR(v);
        return Number.isFinite(n) ? n : undefined;
      };
      const toDate = (s?: string): string | undefined =>
        parseDateISO((s ?? "").trim()) ?? undefined;

      // Monta os campos comuns (vigências, datas, moeda, índice, país, partes,
      // observações) a partir das células de um grupo de contrato.
      const buildExtrasComuns = (
        cells: Record<string, string>,
        grp: "contratoSa" | "contratoVenda",
      ): Partial<Contrato> => {
        const g = (suf: string) => cells[`${grp}${suf}`];
        const extras: Partial<Contrato> = {};
        const iniV = toDate(g("InicioVigencia"));
        if (iniV) extras.inicioVigencia = iniV;
        const fimV = toDate(g("TerminoVigencia"));
        if (fimV) extras.terminoVigencia = fimV;
        const dataAss = toDate(g("DataAssinatura"));
        if (dataAss) extras.dataAssinatura = dataAss;
        const moedaId = resolveMoedaId(g("Moeda"));
        if (moedaId) extras.moedaId = moedaId;
        const indiceId = resolveIndiceId(g("Indice"));
        if (indiceId) extras.indiceReajusteId = indiceId;
        const paisId = resolvePaisId(g("Pais"));
        if (paisId) extras.paisOrigemId = paisId;
        const obs = (g("Observacoes") ?? "").trim();
        if (obs) extras.observacoes = obs;
        // Partes vêm de colunas UNIFICADAS (uma só Contratante/Contratada/
        // Interveniente). CONTRATADA/INTERVENIENTE valem para os dois contratos
        // (a produtora contratada é parte legítima do SA e do Venda). Já o
        // "Cliente" (CONTRATANTE) é o COMPRADOR da venda — pertence SÓ ao
        // contrato de Venda. Aplicá-lo também ao contrato de Serviços
        // Artísticos faria o cliente vazar para conexos de reexibição que
        // compartilham o MESMO nº de contrato SA (dedup por número), pois a
        // grade cai no contratante do SA quando não há contrato de Venda.
        const partes: ParteContrato[] = [];
        const addParte = (nome: string | undefined, papel: ParteContrato["papel"]) => {
          const pid = resolvePartePessoaId(nome);
          if (pid) partes.push({ pessoaId: pid, papel });
        };
        if (grp === "contratoVenda") addParte(cells.contratante, "CONTRATANTE");
        addParte(cells.contratada, "CONTRATADA");
        addParte(cells.interveniente, "INTERVENIENTE");
        if (partes.length) extras.partes = partes;
        return extras;
      };

      // ── 3. CONTRATOS novos (montados em memória) ────────────────────────────
      const contratoIdByChave = new Map<string, string>();
      const contratosNovos: Contrato[] = [];
      // Completa campos de um contrato já criado no lote sem sobrescrever
      // valores bons — a planilha repete o MESMO contrato em várias linhas, e um
      // campo pode só vir preenchido numa linha POSTERIOR (ex.: o contrato SA é
      // criado por uma linha de Venda com o Índice em branco, e o Índice só
      // aparece na linha de Reexibição seguinte). O backfill vale para o
      // financeiro E para os demais escalares/partes: preenche só o que estava
      // vazio, nunca troca um valor já presente.
      const mergeContrato = (alvo: Contrato, extras: Partial<Contrato>) => {
        if (extras.financeiroServicos) {
          const cur = alvo.financeiroServicos;
          alvo.financeiroServicos = {
            percentualSobreReexibicao:
              cur?.percentualSobreReexibicao ||
              extras.financeiroServicos.percentualSobreReexibicao ||
              0,
            percentualSobreReexibicaoParcial:
              cur?.percentualSobreReexibicaoParcial ??
              extras.financeiroServicos.percentualSobreReexibicaoParcial,
          };
        }
        if (extras.financeiroVenda && !alvo.financeiroVenda) {
          alvo.financeiroVenda = extras.financeiroVenda;
        }
        // Índice de reajuste, país, vigências, data de assinatura e observações:
        // só preenche quando ainda estão vazios no contrato do lote.
        if (extras.indiceReajusteId && !alvo.indiceReajusteId)
          alvo.indiceReajusteId = extras.indiceReajusteId;
        if (extras.paisOrigemId && !alvo.paisOrigemId) alvo.paisOrigemId = extras.paisOrigemId;
        if (extras.inicioVigencia && !alvo.inicioVigencia)
          alvo.inicioVigencia = extras.inicioVigencia;
        if (extras.terminoVigencia && !alvo.terminoVigencia)
          alvo.terminoVigencia = extras.terminoVigencia;
        if (extras.dataAssinatura && !alvo.dataAssinatura)
          alvo.dataAssinatura = extras.dataAssinatura;
        if (extras.observacoes && !alvo.observacoes) alvo.observacoes = extras.observacoes;
        // Moeda tem DEFAULT (moedaPadraoId) na criação; só troca se ainda for o
        // default e a linha posterior trouxer uma moeda real.
        if (extras.moedaId && (!alvo.moedaId || alvo.moedaId === moedaPadraoId))
          alvo.moedaId = extras.moedaId;
        // Partes: preenche apenas quando o contrato ainda não tinha nenhuma.
        if (extras.partes?.length && !alvo.partes?.length) alvo.partes = extras.partes;
      };
      // "s/n" (e variações) NÃO identificam um contrato — vários contratos
      // distintos usam esse placeholder. Nesses casos deduplicamos pelo CONTEÚDO
      // (instrumento/financeiro/vigências), senão contratos diferentes seriam
      // fundidos (ex.: dois contratos de venda "s/n" com valores diferentes).
      const isPlaceholderNum = (n: string) =>
        /^s\s*\/?\s*n\.?(º|o)?$/i.test(n) || n.toLowerCase() === "sn" || n === "-";
      const contratoContentKey = (tipo: string, extras: Partial<Contrato>) =>
        `${tipo}|@conteudo|` +
        JSON.stringify({
          i: extras.instrumentoLicenciamento ?? "",
          s: extras.numeroContratoSUseLicenciamento ?? "",
          iv: extras.inicioVigencia ?? "",
          tv: extras.terminoVigencia ?? "",
          da: extras.dataAssinatura ?? "",
          m: extras.moedaId ?? "",
          p: extras.paisOrigemId ?? "",
          ir: extras.indiceReajusteId ?? "",
          fv: extras.financeiroVenda
            ? [
                extras.financeiroVenda.vendaBruta,
                extras.financeiroVenda.taxaConversao,
                extras.financeiroVenda.deducoes,
                extras.financeiroVenda.percentualSobreVenda,
                extras.financeiroVenda.percentualSobreVendaParcial,
              ]
            : null,
          fs: extras.financeiroServicos
            ? [
                extras.financeiroServicos.percentualSobreReexibicao,
                extras.financeiroServicos.percentualSobreReexibicaoParcial,
              ]
            : null,
        });
      const resolveContratoId = (
        tipo: "SERVICOS_ARTISTICOS" | "VENDA",
        numero: string | undefined,
        extras: Partial<Contrato>,
      ): string | undefined => {
        const num = (numero ?? "").trim();
        if (!num) return undefined;
        const placeholder = isPlaceholderNum(num);
        const chave = placeholder
          ? contratoContentKey(tipo, extras)
          : `${tipo}|${num.toLowerCase()}`;
        // Só casa contrato existente por número quando há número REAL — um
        // placeholder ("s/n") não identifica um contrato específico.
        const ex = placeholder
          ? undefined
          : contratos.find(
              (c) =>
                c.tipoContrato === tipo && c.numeroContrato.toLowerCase() === num.toLowerCase(),
            );
        if (ex) return ex.id;
        if (contratoIdByChave.has(chave)) {
          const cid = contratoIdByChave.get(chave)!;
          const existing = contratosNovos.find((c) => c.id === cid);
          if (existing) mergeContrato(existing, extras);
          return cid;
        }
        const cid = genId("c");
        contratoIdByChave.set(chave, cid);
        contratosNovos.push({
          id: cid,
          tipoContrato: tipo,
          numeroContrato: num,
          partes: [],
          inicioVigencia: "",
          terminoVigencia: "",
          moedaId: moedaPadraoId!,
          dataAssinatura: "",
          status: "ATIVO",
          criadoEm: nowISO,
          atualizadoEm: nowISO,
          ...extras,
        } as Contrato);
        return cid;
      };

      // ── 4. PRODUTOS novos (elenco + licenciamentos + reexibições) + refs ─────
      const elencoItemIdByRow = new Map<CreateRow, string>();
      const licenciamentoIdByRow = new Map<CreateRow, string>();
      const reexibicaoIdByRow = new Map<CreateRow, string>();
      const contratoSAIdByRow = new Map<CreateRow, string | undefined>();
      const funcaoIdByRow = new Map<CreateRow, string | undefined>();
      const produtoIdByName = new Map<string, string>();
      const produtosNovos: Produto[] = [];

      const gruposNovos = new Map<string, CreateRow[]>();
      for (const c of toCreate) {
        if (!c.produtoToCreate) continue;
        const key = c.produto.toLowerCase();
        const arr = gruposNovos.get(key) ?? [];
        arr.push(c);
        gruposNovos.set(key, arr);
      }

      for (const [key, rows] of gruposNovos) {
        const pc = rows[0].produtoToCreate!;
        const tipoObraId = resolveTipoObraId(pc.tipoObraNome);
        const elenco: ElencoItem[] = [];
        const licenciamentos: LicenciamentoItem[] = [];
        const licIdByChave = new Map<string, string>();
        const reexibicoes: ReexibicaoItem[] = [];
        const reexIdByChave = new Map<string, string>();

        for (const row of rows) {
          const cells = row.cells ?? {};
          const pessoaId = pessoaIdByKey.get(row.participantePessoa.dedupKey) ?? "";

          // Financeiro de Serviços (% sobre reexibição) retroalimentado da planilha.
          const saPercReex = toNum(cells.contratoSaPercReexibicao);
          const saPercReexParcial = toNum(cells.contratoSaPercReexibicaoParcial);
          const contratoSAId = resolveContratoId("SERVICOS_ARTISTICOS", cells.numeroContrato, {
            numeroContratoSUse: cells.numeroContratoSUse,
            ...buildExtrasComuns(cells, "contratoSa"),
            ...(saPercReex != null || saPercReexParcial != null
              ? {
                  financeiroServicos: {
                    percentualSobreReexibicao: saPercReex ?? 0,
                    percentualSobreReexibicaoParcial: saPercReexParcial,
                  },
                }
              : {}),
          });
          contratoSAIdByRow.set(row, contratoSAId);

          const funcaoId = resolveFuncaoId(cells.funcao, cells.considerarFuncao);
          funcaoIdByRow.set(row, funcaoId);

          if (contratoSAId && pessoaId && funcaoId) {
            const eid = genId("el");
            elenco.push({
              id: eid,
              contratoId: contratoSAId,
              pessoaId,
              funcaoId,
              papel: cells.papel ?? "",
            });
            elencoItemIdByRow.set(row, eid);
          }

          const vendaExtras = buildExtrasComuns(cells, "contratoVenda");
          // Financeiro de Venda retroalimentado: monta e recalcula derivados.
          const vb = toNum(cells.contratoVendaVendaBruta);
          const tc = toNum(cells.contratoVendaTaxaConversao);
          const ded = toNum(cells.contratoVendaDeducoes);
          const pv = toNum(cells.contratoVendaPercVenda);
          const pvp = toNum(cells.contratoVendaPercVendaParcial);
          if ([vb, tc, ded, pv, pvp].some((x) => x != null)) {
            const moedaObj = moedas.find((m) => m.id === vendaExtras.moedaId);
            const moedaNome = (cells.contratoVendaMoeda ?? "").trim().toLowerCase();
            const isBRL =
              (moedaObj?.codigo ?? "").toUpperCase() === "BRL" ||
              moedaNome === "brl" ||
              moedaNome.includes("real");
            const vendaBruta = vb ?? 0;
            const taxaConversao = tc ?? 0;
            const deducoes = ded ?? 0;
            const valorBrutoContrato = calcValorBruto(vendaBruta, taxaConversao, isBRL);
            const valorLiquidoRepasse = calcValorLiquido(valorBrutoContrato, deducoes);
            vendaExtras.financeiroVenda = {
              vendaBruta,
              taxaConversao,
              deducoes,
              valorBrutoContrato,
              valorLiquidoRepasse,
              percentualSobreVenda: pv ?? 0,
              percentualSobreVendaParcial: pvp,
            };
          }
          const vendaContratoId = resolveContratoId("VENDA", cells.contratoVendaInstrumento, {
            instrumentoLicenciamento: cells.contratoVendaInstrumento,
            numeroContratoSUseLicenciamento: cells.contratoVendaNumeroSUse,
            ...vendaExtras,
          });
          const orcamentoId = resolveOrcamentoId(cells.licenciamentoOrcamento);
          const ordem = cells.licenciamentoOrdem || undefined;
          const dataBase = cells.licenciamentoDataBase
            ? (parseDateISO(cells.licenciamentoDataBase) ?? undefined)
            : undefined;
          const observacoes = cells.licenciamentoObservacoes || undefined;
          if (vendaContratoId || orcamentoId || ordem || dataBase || observacoes) {
            const lk = [vendaContratoId, orcamentoId, ordem, dataBase, observacoes].join("|");
            let lid = licIdByChave.get(lk);
            if (!lid) {
              lid = genId("lc");
              licenciamentos.push({
                id: lid,
                contratoId: vendaContratoId,
                orcamentoId,
                ordem,
                dataBase,
                observacoes,
              });
              licIdByChave.set(lk, lid);
            }
            licenciamentoIdByRow.set(row, lid);
          }

          // Reexibição: cria a partir das colunas da planilha quando há Data da
          // reexibição (obrigatória). Espelha o bloco de licenciamento; o conexo
          // desta linha passa a apontar para a reexibição (reexibicaoIdByRow),
          // preenchendo Data/Ordem/Orçamento/Capítulos/Data base na grade.
          const rxData = cells.dataReexibicao
            ? (parseDateISO(cells.dataReexibicao) ?? undefined)
            : undefined;
          if (rxData) {
            const rxOrcamentoId = resolveOrcamentoId(cells.reexibicaoOrcamento);
            const rxOrdem = cells.reexibicaoOrdem || undefined;
            const rxDataBase = cells.reexibicaoDataBase
              ? (parseDateISO(cells.reexibicaoDataBase) ?? undefined)
              : undefined;
            const rxCap = toNum(cells.capitulosReexibidos);
            const rk = [rxData, rxOrdem, rxOrcamentoId, rxDataBase, rxCap].join("|");
            let rid = reexIdByChave.get(rk);
            if (!rid) {
              rid = genId("rx");
              reexibicoes.push({
                id: rid,
                data: rxData,
                orcamentoId: rxOrcamentoId,
                ordem: rxOrdem,
                dataBase: rxDataBase,
                capitulosReexibidos: rxCap ?? undefined,
              });
              reexIdByChave.set(rk, rid);
            }
            reexibicaoIdByRow.set(row, rid);
          }
        }

        const pid = genId("pr");
        produtoIdByName.set(key, pid);
        produtosNovos.push({
          id: pid,
          tipoObraId,
          titulo: pc.titulo,
          numeroCapitulos: pc.numeroCapitulos,
          dataInicioGravacao: pc.dataInicioGravacao,
          dataFimGravacao: pc.dataFimGravacao,
          dataInicioExibicao: pc.dataInicioExibicao,
          dataFimExibicao: pc.dataFimExibicao,
          totalPagoElenco: pc.totalPagoElenco,
          elenco,
          licenciamentos,
          reexibicoes,
          status: "ATIVO",
          criadoEm: nowISO,
          atualizadoEm: nowISO,
        } as Produto);
      }

      // ── 5. CONEXOS + AUDITORIA (montados em memória) ────────────────────────
      // IDs reservados em lote via SEQUENCE (substitui o nextConexoId em memória).
      const reservedIds = await reserveConexoIds({ data: { count: toCreate.length } });
      let ridx = 0;
      const conexosNovos: Conexo[] = [];
      for (const c of toCreate) {
        const pessoaId = pessoaIdByKey.get(c.participantePessoa.dedupKey) ?? "";
        const empresaContratadaId = c.empresaPessoa
          ? (pessoaIdByKey.get(c.empresaPessoa.dedupKey) ?? undefined)
          : undefined;
        const produtoId = c.produtoToCreate
          ? (produtoIdByName.get(c.produto.toLowerCase()) ?? "")
          : c.produtoId;
        if (!produtoId) continue;
        const cid = reservedIds[ridx++];
        conexosNovos.push({
          ...c.fields,
          produtoId,
          pessoaId,
          empresaContratadaId,
          origem: c.origem,
          contratoId: contratoSAIdByRow.get(c) ?? "",
          elencoItemId: elencoItemIdByRow.get(c) ?? "",
          funcaoId: funcaoIdByRow.get(c) ?? "",
          papel: c.fields.papel ?? "",
          licenciamentoId: licenciamentoIdByRow.get(c),
          reexibicaoId: reexibicaoIdByRow.get(c),
          // Território: casa país existente por nome (match-only, sem criar).
          territorioExibicaoId: matchPaisId(c.cells?.territorioExibicao),
          id: cid,
          criadoEm: nowISO,
        } as Conexo);
      }
      // Uma única entrada de auditoria resume a importação — evita gerar
      // centenas de milhares de linhas de auditoria (uma por conexo).
      // Anexa a planilha da carga (nome/tamanho/hash) para material de
      // auditoria; o conteúdo (blob) é guardado após inserir o log.
      const arq = importFileRef.current;
      const guardarArquivo = !!arq && arq.size <= CARGA_ARQUIVO_CAP_BYTES;
      const auditId = genId("au");
      const auditNova: ConexoAudit[] = conexosNovos.length
        ? [
            {
              id: auditId,
              produtoId: "",
              origem: "IMPORTACAO",
              quantidade: conexosNovos.length,
              detalhes:
                `Importação em massa: ${conexosNovos.length} conexo(s) criado(s)` +
                (arq ? ` — planilha "${arq.name}"` : "") +
                (arq && !guardarArquivo
                  ? ` (arquivo não anexado: ${fmtBytes(arq.size)} excede o limite)`
                  : ""),
              criadoEm: nowISO,
              usuario: user?.username,
              usuarioNome: user?.displayName,
              tipo: "IMPORTACAO",
              arquivoNome: arq?.name,
              arquivoTamanho: arq?.size,
              arquivoHash: arq?.hashHex,
            },
          ]
        : [];

      // ── 6. Persistência em LOTE, na ordem das chaves estrangeiras ───────────
      const totalUnidades =
        pessoasNovas.length +
        contratosNovos.length +
        produtosNovos.length +
        conexosNovos.length +
        auditNova.length;
      let feito = 0;
      setImportProgress({ done: 0, total: totalUnidades });
      const bump = (n: number) => {
        feito += n;
        setImportProgress({ done: feito, total: totalUnidades });
      };

      const split = <T,>(arr: T[], size: number): T[][] => {
        const out: T[][] = [];
        for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
        return out;
      };
      // Dispara os blocos com concorrência limitada (acelera sem sobrecarregar o pool).
      const runPool = async <T,>(
        blocks: T[][],
        worker: (b: T[]) => Promise<void>,
        concurrency = 4,
      ) => {
        let i = 0;
        const next = async (): Promise<void> => {
          const k = i++;
          if (k >= blocks.length) return;
          await worker(blocks[k]);
          bump(blocks[k].length);
          return next();
        };
        await Promise.all(Array.from({ length: Math.min(concurrency, blocks.length) }, next));
      };

      // Lookups (moeda/funções/tipos) — FK de contratos/produtos/conexos
      if (lookupSaves.length > 0) await Promise.allSettled(lookupSaves);

      // Ordem entre tabelas mantida (FK); blocos de cada tabela em paralelo.
      await runPool(split(pessoasNovas, 4000), (b) => bulkInsertPessoas({ data: b }));
      // Atualiza (merge) as pessoas existentes que casaram por documento/nome.
      {
        const upd = [...pessoasUpdates.entries()];
        for (let i = 0; i < upd.length; i += 8) {
          await Promise.all(
            upd.slice(i, i + 8).map(([id, patch]) => updatePessoaFields({ data: { id, patch } })),
          );
        }
      }
      await runPool(split(contratosNovos, 2000), (b) => bulkInsertContratos({ data: b }));
      await runPool(split(produtosNovos, 500), (b) => bulkInsertProdutos({ data: b }));
      await runPool(split(conexosNovos, 10000), (b) => bulkInsertConexos({ data: b }), 2);
      await runPool(split(auditNova, 4000), (b) => bulkInsertAudit({ data: b }));

      // Guarda o conteúdo da planilha (blob) ligado ao log — só depois do log
      // existir (FK). Falha aqui não invalida a importação: apenas avisa e o
      // log fica com os metadados (nome/tamanho/hash), sem o arquivo.
      if (auditNova.length && guardarArquivo && arq) {
        try {
          await saveConexoAuditArquivo({
            data: { auditId, conteudoBase64: arrayBufferToBase64(arq.buffer) },
          });
        } catch (err) {
          console.error("[import] falha ao guardar a planilha na auditoria:", err);
          toast.warning("Conexos importados, mas não foi possível anexar a planilha à auditoria.");
        }
      }
      importFileRef.current = null;

      // ── 7. Re-sincroniza os stores auxiliares (produtos/pessoas/contratos) ──
      await Promise.all([reloadProdutos(), reloadPessoas(), reloadContratos()]);

      // ── 8. Atualizações (toUpdate) — aplicadas sobre o dataset completo ─────
      // Busca todos os conexos uma vez e deriva as linhas para resolver `_raw`
      // (as linhas a atualizar não estão necessariamente na página atual).
      let atualizados = 0;
      if (toUpdate.length) {
        const allRows = buildRows(await listConexos(), deriveDeps);
        for (const u of toUpdate) {
          for (const [colId, value] of Object.entries(u.cells))
            applyImportedCell(u.id, colId, value, allRows);
          atualizados++;
        }
      }

      // Recarrega a auditoria e a página atual da grade.
      await reloadAudit();
      refetchPage();

      setImportProgress(null);
      setImportApplying(false);
      setImportDialogOpen(false);
      setImportResult(null);

      let msg = `Importação concluída: ${conexosNovos.length} conexo(s) criado(s), ${atualizados} atualizado(s)`;
      if (produtosNovos.length > 0) msg += `, ${produtosNovos.length} produto(s) novo(s)`;
      if (pessoasNovas.length > 0) msg += `, ${pessoasNovas.length} pessoa(s) nova(s)`;
      const applyMs = performance.now() - tApply0;
      const { readMs, listMs } = importTimingRef.current;
      const s = (ms: number) => (ms / 1000).toFixed(0);
      console.log(
        `[import] TEMPOS — leitura: ${s(readMs)}s | listConexos: ${s(listMs)}s | aplicar: ${s(applyMs)}s`,
      );
      toast.success(
        `${msg}. Tempos → leitura ${s(readMs)}s · aplicar ${s(applyMs)}s` +
          (listMs > 1000 ? ` · listar ${s(listMs)}s` : ""),
        { duration: 15000 },
      );
    } catch (err) {
      console.error("[import] falha ao aplicar:", err);
      setImportProgress(null);
      setImportApplying(false);
      toast.error(
        "Falha ao aplicar a importação. Nenhuma alteração parcial deve ser considerada — verifique e tente novamente.",
      );
    }
  };

  // ── VISÕES SALVAS ─────────────────────────────────────────────────────────
  const persistViews = (next: SavedView[]) => {
    setViews(next);
    try {
      window.localStorage.setItem(STORAGE_VIEWS, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };

  const salvarVisao = () => {
    setSaveViewName("");
    setSaveViewOpen(true);
  };

  const handleSaveView = () => {
    const nome = saveViewName.trim();
    if (!nome) return;
    persistViews([...views, { id: `v-${Date.now().toString(36)}`, nome, filters, visibleCols }]);
    setSaveViewOpen(false);
    setSaveViewName("");
    toast.success("Visão salva.");
  };

  const carregarVisao = (v: SavedView) => {
    setFilters(v.filters);
    setVisibleCols(v.visibleCols);
  };
  const removerVisao = (id: string) => persistViews(views.filter((v) => v.id !== id));

  // ── AÇÕES EM LOTE ─────────────────────────────────────────────────────────
  // A seleção é sempre da página atual → o _raw das linhas está em pageData.
  const selectedRaws = () => rows.filter((r) => selected.has(r.id)).map((r) => r._raw);

  const handleDelete = async () => {
    const targets = selectedRaws();
    if (!targets.length) return;
    const r = await deleteConexos(targets);
    setSelected(new Set());
    setConfirmDeleteOpen(false);
    toast.success(
      `${r.excluidos} conexo(s) excluído(s).${r.elencoRemovidos ? ` ${r.elencoRemovidos} item(ns) de elenco removido(s).` : ""}`,
    );
    refetchPage();
  };

  const handleEstorno = async () => {
    const id = [...selected][0];
    if (!id) return;
    // Estorno inverte os valores financeiros → precisa do conexo completo.
    const target = await getConexoById({ data: { id } });
    if (!target) return;
    const novo = await gerarEstorno(target, estornoMotivo.trim() || undefined);
    toast.success(`Estorno gerado: ${novo.id}`);
    setSelected(new Set());
    setEstornoDialogOpen(false);
    setEstornoMotivo("Estorno de pagamento a maior");
    refetchPage();
  };

  // ── JSX ───────────────────────────────────────────────────────────────────
  return (
    <div className="flex h-full flex-col">
      <Tabs defaultValue="consulta" className="flex h-full min-h-0 flex-col gap-3">
        {/* Cabeçalho no padrão do sistema: título compacto + abas à direita */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold tracking-tight title-gradient">Conexos</h1>
            <p className="text-xs text-muted-foreground">
              Tela central de consulta e manutenção de direitos conexos gerados por venda,
              reexibição ou importação.
            </p>
          </div>
          <TabsList>
            <TabsTrigger value="consulta">
              <TableIcon className="mr-2 h-4 w-4" /> Consulta
            </TabsTrigger>
            <TabsTrigger value="auditoria">
              <ScrollText className="mr-2 h-4 w-4" /> Auditoria
            </TabsTrigger>
          </TabsList>
        </div>

        {/* ── ABA CONSULTA ────────────────────────────────────────────────── */}
        <TabsContent value="consulta" className="mt-0 flex min-h-0 flex-1 flex-col gap-3">
          {/* Toolbar inline (padrão do sistema) */}
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Busca global..."
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                className="h-8 w-56 pl-7 text-sm"
              />
            </div>

            <Select
              value={pageSize === PAGE_SIZE_ALL ? "all" : String(pageSize)}
              onValueChange={(v) => setPageSize(v === "all" ? PAGE_SIZE_ALL : Number(v))}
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

            {canExportar && (
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button variant="outline" size="sm" onClick={exportar}>
                      <Download className="mr-1 h-4 w-4" /> Exportar XLS
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    <p>
                      Exporta os registros visíveis. Células brancas são editáveis; cinzas são
                      somente leitura. Use "Importar XLS" para reimportar com alterações.
                    </p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )}

            {canImportar && (
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Upload className="mr-1 h-4 w-4" /> Importar XLS
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    <p>
                      Reimporta planilha exportada. ID vazio cria novo registro; ID existente
                      atualiza. Apenas células brancas são aplicadas.
                    </p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls"
              className="hidden"
              onChange={handleImportFile}
            />

            {canGerenciarColunas && (
              <ColumnsManagerButton
                nativeColumns={nativeMeta}
                orderedKeys={managedColumnKeys}
                colPinned={colPinned}
                onToggleVisible={toggleCol}
                onReorderColumns={reorderColumns}
                onTogglePin={toggleColPin}
              />
            )}

            {/* Visões salvas */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm">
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
          </div>

          {/* Barra de ações em lote — aparece apenas quando há seleção */}
          {selected.size > 0 && (
            <div className="flex shrink-0 flex-wrap items-center gap-2 rounded-md border bg-muted/30 px-3 py-1.5 animate-in fade-in slide-in-from-top-1 duration-150">
              <span className="shrink-0 text-xs font-medium text-muted-foreground">
                {selected.size} selecionado(s)
              </span>
              <div className="h-4 w-px shrink-0 bg-border" />
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setClipboard(selectedRaws());
                  toast.success(`${selected.size} linha(s) copiada(s).`);
                }}
                title="Copiar linhas selecionadas"
              >
                <Copy className="mr-1 h-4 w-4" /> Copiar
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={clipboard.length === 0}
                onClick={async () => {
                  // Duplicar copia TODOS os campos → busca o conexo completo por
                  // id (o clipboard guarda só o _raw enxuto).
                  const fulls = (
                    await Promise.all(clipboard.map((c) => getConexoById({ data: { id: c.id } })))
                  ).filter((c): c is Conexo => c !== null);
                  if (!fulls.length) return;
                  const novos = await duplicarConexos(fulls);
                  toast.success(`${novos.length} linha(s) coladas como novos registros.`);
                  setSelected(new Set());
                  refetchPage();
                }}
                title="Colar como novas linhas"
              >
                Colar {clipboard.length > 0 && `(${clipboard.length})`}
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
                onClick={async () => {
                  // Rateio escala os valores → precisa do conexo completo.
                  const id = [...selected][0];
                  if (id) setRateioFor(await getConexoById({ data: { id } }));
                }}
              >
                <Users className="mr-1 h-4 w-4" /> Rateio herdeiros
              </Button>
              <Button size="sm" variant="destructive" onClick={() => setConfirmDeleteOpen(true)}>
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
          )}

          {/* Tabela principal */}
          <DataTable<ConexoRow>
            rows={rows}
            columns={columns}
            search={busca}
            pageSize={pageSize}
            getRowId={(r) => r.id}
            filters={filters}
            onFiltersChange={setFilters}
            serverMode
            serverTotal={pageData.total}
            serverTotals={pageData.totals}
            serverLoading={loadingPage}
            onServerChange={fetchPage}
            selected={selected}
            onSelectedChange={setSelected}
            onCellEdit={canEditar ? onCellEdit : undefined}
            onColumnReorder={handleColumnReorder}
            fill
          />
        </TabsContent>

        {/* ── ABA AUDITORIA ────────────────────────────────────────────────── */}
        <TabsContent value="auditoria" className="mt-0 flex min-h-0 flex-1 flex-col gap-3">
          {/* Conteúdo num componente próprio: a auditoria só é carregada do
              banco quando esta aba é aberta (o Radix desmonta abas inativas). */}
          <AuditoriaTab />
        </TabsContent>
      </Tabs>

      {/* ── PAINÉIS E DIÁLOGOS ──────────────────────────────────────────────── */}

      <RateioHerdeirosDialog conexo={rateioFor} onClose={() => setRateioFor(null)} />

      {/* Confirmar exclusão */}
      <AlertDialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir {selected.size} conexo(s)?</AlertDialogTitle>
            <AlertDialogDescription>
              Os IDs não poderão ser reutilizados. Participantes correspondentes serão removidos do
              elenco do produto quando aplicável. Esta ação é permanente.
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
            <Button variant="ghost" onClick={() => setSaveViewOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={handleSaveView} disabled={!saveViewName.trim()}>
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Preview de importação */}
      <Dialog
        open={importDialogOpen}
        onOpenChange={(o) => {
          if (!importApplying) setImportDialogOpen(o);
        }}
      >
        <DialogContent className="flex h-[90vh] max-h-[920px] w-[96vw] max-w-5xl flex-col gap-0 overflow-hidden p-0">
          {/* Cabeçalho com faixa */}
          <div className="shrink-0 border-b bg-gradient-to-br from-primary/[0.07] via-primary/[0.03] to-transparent px-6 py-5">
            <DialogHeader>
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/20">
                  <FileSpreadsheet className="h-5 w-5" />
                </div>
                <div className="space-y-0.5">
                  <DialogTitle className="text-lg">Confirmar importação</DialogTitle>
                  <DialogDescription>
                    Revise o que será aplicado. Nada é gravado até você confirmar.
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>
          </div>

          {importResult &&
            (() => {
              const pessoasNovas = [
                ...new Map(
                  importResult.toCreate
                    .flatMap((c) => [c.participantePessoa, c.empresaPessoa])
                    .filter((r): r is PessoaResolution => !!r && !r.matchedId)
                    .map((r) => [r.dedupKey, r.data.nome] as const),
                ).values(),
              ];
              const produtosNovos = [
                ...new Map(
                  importResult.toCreate
                    .filter((c) => c.produtoToCreate)
                    .map((c) => [c.produto.toLowerCase(), c.produto]),
                ).values(),
              ];
              const toCreate = importResult.toCreate;
              const toUpdate = importResult.toUpdate;
              const totalAcoes = toCreate.length + toUpdate.length;
              const CAP = 120;

              const origemBadge = (label: string) => {
                const base =
                  "inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-medium ";
                if (label === "Venda") return base + "bg-emerald-500/10 text-emerald-600";
                if (label === "Reexibição") return base + "bg-violet-500/10 text-violet-600";
                return base + "bg-muted text-muted-foreground";
              };
              const novoBadge = (
                <span className="inline-flex items-center rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase leading-none tracking-wide text-amber-600">
                  novo
                </span>
              );

              return (
                <>
                  <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
                    {/* Cartões de estatística */}
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                      <div className="rounded-xl border bg-card p-4 transition-shadow hover:shadow-sm">
                        <div className="flex items-center justify-between">
                          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600">
                            <PlusCircle className="h-5 w-5" />
                          </span>
                          <span className="text-3xl font-bold tabular-nums">{toCreate.length}</span>
                        </div>
                        <p className="mt-2 text-sm font-medium">Novos conexos</p>
                        <p className="text-xs text-muted-foreground">serão incluídos</p>
                      </div>
                      <div className="rounded-xl border bg-card p-4 transition-shadow hover:shadow-sm">
                        <div className="flex items-center justify-between">
                          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-500/10 text-blue-600">
                            <PencilLine className="h-5 w-5" />
                          </span>
                          <span className="text-3xl font-bold tabular-nums">{toUpdate.length}</span>
                        </div>
                        <p className="mt-2 text-sm font-medium">Atualizações</p>
                        <p className="text-xs text-muted-foreground">registros existentes</p>
                      </div>
                      <div className="rounded-xl border bg-card p-4 transition-shadow hover:shadow-sm">
                        <div className="flex items-center justify-between">
                          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500/10 text-amber-600">
                            <PackagePlus className="h-5 w-5" />
                          </span>
                          <span className="text-3xl font-bold tabular-nums">
                            {produtosNovos.length}
                          </span>
                        </div>
                        <p className="mt-2 text-sm font-medium">Produtos novos</p>
                        <p className="text-xs text-muted-foreground">serão cadastrados</p>
                      </div>
                      <div className="rounded-xl border bg-card p-4 transition-shadow hover:shadow-sm">
                        <div className="flex items-center justify-between">
                          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500/10 text-amber-600">
                            <UserPlus className="h-5 w-5" />
                          </span>
                          <span className="text-3xl font-bold tabular-nums">
                            {pessoasNovas.length}
                          </span>
                        </div>
                        <p className="mt-2 text-sm font-medium">Pessoas novas</p>
                        <p className="text-xs text-muted-foreground">participante + empresa</p>
                      </div>
                    </div>

                    {/* Contexto */}
                    <div className="flex flex-wrap gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-full border bg-muted/40 px-2.5 py-1 text-xs font-medium text-muted-foreground">
                        {importResult.totalRows} linha(s) processada(s)
                      </span>
                    </div>

                    {/* Lista: a criar */}
                    {toCreate.length > 0 && (
                      <div className="space-y-2">
                        <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          <Plus className="h-3.5 w-3.5 text-emerald-600" /> A criar
                          <span className="ml-1 rounded-full bg-emerald-500/10 px-1.5 text-[11px] font-semibold text-emerald-600">
                            {toCreate.length}
                          </span>
                        </p>
                        <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                          {toCreate.slice(0, CAP).map((c, i) => (
                            <div
                              key={i}
                              className="flex items-center gap-3 rounded-lg border bg-card px-3 py-2 transition-colors hover:bg-muted/40"
                            >
                              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600">
                                <Plus className="h-3.5 w-3.5" />
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate text-sm font-medium">{c.produto}</span>
                                  {c.produtoToCreate && novoBadge}
                                </div>
                                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                  <span className="truncate">{c.participante}</span>
                                  {!c.participantePessoa.matchedId && novoBadge}
                                </div>
                              </div>
                              <span className={origemBadge(c.origemLabel)}>{c.origemLabel}</span>
                            </div>
                          ))}
                          {toCreate.length > CAP && (
                            <div className="col-span-full rounded-lg border border-dashed bg-muted/20 px-3 py-2 text-center text-xs text-muted-foreground">
                              + {toCreate.length - CAP} outro(s) conexo(s) não exibido(s)…
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Lista: a atualizar */}
                    {toUpdate.length > 0 && (
                      <div className="space-y-2">
                        <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          <PencilLine className="h-3.5 w-3.5 text-blue-600" /> A atualizar
                          <span className="ml-1 rounded-full bg-blue-500/10 px-1.5 text-[11px] font-semibold text-blue-600">
                            {toUpdate.length}
                          </span>
                        </p>
                        <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                          {toUpdate.slice(0, CAP).map((u, i) => (
                            <div
                              key={i}
                              className="flex items-center gap-3 rounded-lg border bg-card px-3 py-2 transition-colors hover:bg-muted/40"
                            >
                              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-500/10 text-blue-600">
                                <PencilLine className="h-3.5 w-3.5" />
                              </span>
                              <span className="text-sm font-medium">Conexo {u.id}</span>
                              <span className="ml-auto text-xs text-muted-foreground">
                                {u.changedFields.length} coluna(s)
                              </span>
                            </div>
                          ))}
                          {toUpdate.length > CAP && (
                            <div className="col-span-full rounded-lg border border-dashed bg-muted/20 px-3 py-2 text-center text-xs text-muted-foreground">
                              + {toUpdate.length - CAP} outra(s) atualização(ões) não exibida(s)…
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Barra de progresso (durante a gravação em massa) */}
                  {importApplying && importProgress && (
                    <div className="shrink-0 border-t px-6 py-3">
                      <div className="mb-1.5 flex items-center justify-between text-xs">
                        <span className="flex items-center gap-1.5 font-medium text-foreground">
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" /> Gravando no
                          banco…
                        </span>
                        <span className="tabular-nums text-muted-foreground">
                          {importProgress.done.toLocaleString("pt-BR")} /{" "}
                          {importProgress.total.toLocaleString("pt-BR")}
                          {importProgress.total > 0
                            ? ` (${Math.round((importProgress.done / importProgress.total) * 100)}%)`
                            : ""}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-primary transition-all duration-300"
                          style={{
                            width: `${importProgress.total > 0 ? Math.round((importProgress.done / importProgress.total) * 100) : 0}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Rodapé */}
                  <div className="flex shrink-0 items-center justify-between gap-3 border-t bg-muted/30 px-6 py-4">
                    <p className="text-xs text-muted-foreground">
                      {totalAcoes} {totalAcoes === 1 ? "ação" : "ações"} no total
                    </p>
                    <div className="flex gap-2">
                      <Button
                        variant="ghost"
                        onClick={() => setImportDialogOpen(false)}
                        disabled={importApplying}
                      >
                        Cancelar
                      </Button>
                      <Button
                        onClick={handleImportConfirm}
                        disabled={importApplying || totalAcoes === 0}
                        className="min-w-[170px]"
                      >
                        {importApplying ? (
                          <>
                            <Loader2 className="mr-1 h-4 w-4 animate-spin" /> Aplicando…
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="mr-1 h-4 w-4" /> Confirmar
                            {totalAcoes > 0 ? ` (${totalAcoes})` : ""}
                          </>
                        )}
                      </Button>
                    </div>
                  </div>
                </>
              );
            })()}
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
            <Button variant="ghost" onClick={() => setEstornoDialogOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={handleEstorno}>Gerar estorno</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ── ABA AUDITORIA ────────────────────────────────────────────────────────────
// Componente próprio para que `useConexosAudit()` (e portanto o fetch da
// auditoria) só rode quando a aba é aberta — o Radix desmonta abas inativas.
function AuditoriaTab() {
  const audit = useConexosAudit();
  const [auditBusca, setAuditBusca] = useState("");
  const [auditPageSize, setAuditPageSize] = useState(50);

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
        width: 180,
      },
      {
        id: "tipo",
        header: "Tipo",
        type: "enum",
        accessor: (a) => a.tipo ?? "",
        width: 130,
        enumOptions: ["GERACAO", "IMPORTACAO", "COMPLEMENTO", "ATUALIZACAO"],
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
    ],
    [baixarArquivo],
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
        <span className="ml-auto text-xs text-muted-foreground">
          Histórico de gerações, importações e alterações de conexos (1.000 mais recentes).
        </span>
      </div>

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
          rows={audit}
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
