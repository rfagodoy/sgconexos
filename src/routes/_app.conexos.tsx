import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { PermissionGuard } from "@/components/ui/permission-guard";
import { COLUNAS_DE_DOCUMENTO } from "@/lib/conexos/colunas-documento";
import {
  Scale,
  ScrollText,
  Upload,
  FileSpreadsheet,
  ChevronDown,
  Table as TableIcon,
  Bookmark,
  Check,
  Save,
  Trash2,
  Search,
  Copy,
  Undo2,
  Users,
  X,
  Calculator,
  ArrowLeftRight,
  History,
  SquarePlus,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { usePermissions } from "@/lib/auth/permissions";
import { useAuth } from "@/lib/auth";

// ─── STORES E TIPOS ──────────────────────────────────────────────────────────
import {
  duplicarConexos,
  deleteConexos,
  gerarEstorno,
  reloadAudit,
  recarregarAuditoriaSeAberta,
} from "@/lib/conexos/store";
import { BotaoDesfazer } from "@/components/conexos/botao-desfazer";
import type {
  AcaoDeLinhas,
  AcaoDesfazivel,
  ControleDesfazer,
  EstadoDaPilha,
} from "@/components/conexos/grade-planilha";
import type { Conexo } from "@/lib/conexos/types";
import {
  listConexosPage,
  getConexoById,
  listarValoresColuna,
  getInsumosCalculo,
  assinaturaConexos,
  deleteConexosByIds,
  desfazerInclusaoConexos,
  restaurarConexosExcluidos,
  iniciarExportacaoConexos,
} from "@/lib/conexos/actions";
import { acompanharExportacoes } from "@/lib/conexos/exportacao-cliente";
import { EXPORTAR_NO_NAVEGADOR_ATE } from "@/lib/conexos/protocolo-exportacao";
import { listarPessoasParaEscolha } from "@/lib/conexos/edicao-cadastros-actions";
import type { PessoaParaEscolha } from "@/lib/conexos/edicao-cadastros";
import type { AlvoTroca } from "@/lib/conexos/troca-participante-entradas";
import { TIPOS_PESSOA_FISICA } from "@/lib/pessoas/types";
import { lerConflito } from "@/lib/conexos/conflito";
import { lerRecusaSomenteConsulta } from "@/lib/auth/somente-consulta-regra";
import { usePresenca } from "@/lib/conexos/use-presenca";
import { CartaoImportacao } from "@/components/conexos/cartao-importacao";
import { temEtapaLayout } from "@/components/conexos/etapa-layout";
import { PresencaCabecalho } from "@/components/conexos/presenca-cabecalho";
import { AuditoriaTab } from "@/components/conexos/auditoria-tab";
import { AbasNoTopo } from "@/components/abas-no-topo";
import { AbaConferencias } from "@/components/conexos/conferencias/aba-conferencias";
import { DialogoImportacao } from "@/components/conexos/dialogo-importacao";
import { useTravaImportacao } from "@/hooks/use-trava-importacao";
import { useEdicaoCelula } from "@/hooks/use-edicao-celula";
import { textoGravado } from "@/lib/conexos/gravar-celula";
import { PAGE_SIZES, PAGE_SIZE_ALL } from "@/lib/conexos/tamanhos-pagina";
import { invalidarProdutos } from "@/lib/produtos/store";
import { invalidarPessoas } from "@/lib/pessoas/store";
import { invalidarContratos } from "@/lib/contratos/store";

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
import type { LookupItem } from "@/lib/lookups/types";
import { type ConexoRow } from "@/lib/conexos/derive";
import { decodificarLinha, type PaginaConexos } from "@/lib/conexos/pagina";
import { usePreferenciaPersistida } from "@/lib/preferences/persistido";
import { usePreferencesReady } from "@/lib/preferences/store";
import { GRID_CONEXOS, type VisaoSistema } from "@/lib/admin/visoes-actions";
import { EVENTO_JANELA_COLUNAS } from "@/lib/eventos/protocolo";
import type { JsonValue } from "@/db/schema";

// ─── COMPONENTES ─────────────────────────────────────────────────────────────
import {
  DataTable,
  type Agregado,
  type ColumnDef,
  type FilterValue,
  type AcaoDaCelula,
} from "@/components/conexos/data-table";
import { abrirEmNovaAba } from "@/lib/abas";
import { layoutPadraoConexos } from "@/lib/conexos/layout-padrao";
import { useDensidadeDaGrade } from "@/components/conexos/densidade-da-grade";
import {
  CorrigirNomeParticipanteDialog,
  type PedidoCorrecaoNome,
} from "@/components/conexos/corrigir-nome-participante";
import { RateioHerdeirosDialog } from "@/components/conexos/manual-actions";
import {
  HistoricoParticipanteDialog,
  TrocarParticipanteDialog,
  type PedidoTroca,
} from "@/components/conexos/trocar-participante";
import {
  IncluirPessoaDialog,
  type PedidoInclusaoPessoa,
} from "@/components/pessoas/incluir-pessoa-dialog";
import { ColumnsManagerButton, type NativeColumnMeta } from "@/components/conexos/columns-manager";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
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

// ─── EXPORT / IMPORT XLS ─────────────────────────────────────────────────────
import {
  downloadConexosXLSX,
  colunasDoModelo,
  comNomeDePessoa,
  type ExportCol,
  type ModoExport,
} from "@/lib/conexos/export-xlsx";
import {
  CONVENCOES,
  formulaDe,
  memoriaDe,
  type MemoriaCalculo,
} from "@/lib/conexos/formulas-didaticas";
import { migrarChavesUnificadas } from "@/lib/conexos/colunas-unificadas";
import {
  aplicarImportacao,
  andamentoImportacao,
  cancelarImportacao,
  retomarImportacao,
  type ResumoImportacao,
} from "@/lib/conexos/import-actions";

import type { ConclusaoParaCartao, EnvioParaCartao } from "@/components/conexos/cartao-importacao";

// ─── GERENCIADOR DE COLUNAS CUSTOMIZADAS ─────────────────────────────────────
import {
  useColumnsConfig,
  effectiveLabel,
  tipoToColumnType,
  ENTIDADE_LABEL,
  type CampoTipo,
  type EntidadeVinculada,
  useSincronizarColumnsConfig,
} from "@/lib/conexos/custom-columns";
import { sourceOf } from "@/lib/conexos/field-sources";
import {
  LAYOUT_MIGRADO,
  marcaExcecaoPct,
  RF007_CALC_IDS,
  SEM_OCULTAS,
  STORAGE_COLS,
  STORAGE_GRID,
  STORAGE_PINNED,
  STORAGE_VISAO_ATUAL,
  VISOES_COMPARTILHADAS,
} from "@/components/conexos/tela-conexos-constantes";
import {
  enviarPlanilhaComProgresso,
  type LayoutColunas,
  layoutDaVisao,
  opcoesDePessoas,
  retrato,
  type VisaoNoMenu,
  LAYOUT_VAZIO,
  pessoaColumnDefs,
} from "@/components/conexos/tela-conexos-apoio";

// O que este arquivo exportava antes da divisão (1.4.25) continua saindo daqui.

// O que este arquivo exportava antes da divisão (1.4.25) continua saindo daqui.

// ─── CONSTANTES ──────────────────────────────────────────────────────────────

export const Route = createFileRoute("/_app/conexos")({
  head: () => ({ meta: [{ title: "Conexos — Gestão de Conexos" }] }),
  component: ConexosRota,
});

// ─── TIPOS LOCAIS ────────────────────────────────────────────────────────────

/** Sem `conexos.visualizar` (1.4.28) a tela nem monta: o servidor recusaria tudo. */
function ConexosRota() {
  return (
    <PermissionGuard permission="conexos.visualizar">
      <ConexosPage />
    </PermissionGuard>
  );
}

function ConexosPage() {
  const { has, doPerfil } = usePermissions();
  const { user } = useAuth();
  const canEditar = has("conexos.editar");
  // Editar o cadastro da pessoa e as partes/tipo do contrato pela grade (1.1.7)
  // exige, além de editar conexos, a permissão que o SERVIDOR cobra em cada um.
  const podeEditarPessoa = canEditar && has("cadastros.pessoas.alterar");
  const verDocumentos = doPerfil("cadastros.pessoas.visualizar");
  const podeEditarContrato = canEditar && has("contratos.alterar");
  // Incluir pessoa sem sair da grade, para a troca de participante (1.4.0).
  const podeIncluirPessoa = canEditar && has("cadastros.pessoas.incluir");
  const [incluirPessoa, setIncluirPessoa] = useState<
    (PedidoInclusaoPessoa & { conexoIds: string[]; alvo: AlvoTroca }) | null
  >(null);
  // Pessoas para escolher Cliente / Contratada / Interveniente — e, desde a
  // 1.3.0, o Participante (troca só no conexo) — na célula. Carregada só para
  // quem pode editar — são ~2 mil nomes.
  const [pessoasEscolha, setPessoasEscolha] = useState<PessoaParaEscolha[]>([]);
  useEffect(() => {
    if (!canEditar) return;
    let vivo = true;
    listarPessoasParaEscolha()
      .then((pessoas) => {
        if (vivo) setPessoasEscolha(pessoas);
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, [canEditar]);
  const opcoesPessoa = useMemo(() => opcoesDePessoas(pessoasEscolha), [pessoasEscolha]);
  // A célula Participante só oferece pessoa física (1.4.13). As partes do
  // contrato (Cliente, Contratada, Interveniente) continuam com a lista toda.
  const opcoesParticipante = useMemo(
    () =>
      opcoesDePessoas(
        pessoasEscolha.filter((pessoa) => TIPOS_PESSOA_FISICA.includes(pessoa.tipoCadastro)),
      ),
    [pessoasEscolha],
  );

  /**
   * Edição colaborativa: quem está na grade e em que célula.
   *
   * Ligada só para quem pode EDITAR. Quem só consulta não reserva célula
   * nenhuma, então aparecer na lista de presentes seria ruído — e manteria um
   * `EventSource` e um sinal de vida abertos para nada.
   */
  const presenca = usePresenca(canEditar);
  const canExportar = has("conexos.exportar");
  const canImportar = has("conexos.importar");
  // Pelo perfil: o gerenciador também mostra, oculta e ordena, o que segue
  // valendo durante uma importação (1.4.7).
  const canGerenciarColunas = doPerfil("conexos.gerenciar_colunas");
  const canConferir = has("conexos.conferir_sharepoint");

  // ── Dados dos stores ──────────────────────────────────────────────────────
  // ⚠️ Esta tela NÃO carrega mais nenhum cadastro inteiro.
  //
  // Carregava três. Medido com 100 mil conexos, só para abrir a tela:
  //
  //     listProdutos() .... 11,35s   46,4 MB   (4 consultas sem WHERE)
  //     listPessoas() .....             5,9 MB
  //     listContratos() ...             2,2 MB
  //     ─────────────────────────────────────
  //     primeira página da grade ....  0,013s
  //
  // Nada disso era necessário: o array de produtos e o de pessoas só
  // alimentavam `deriveDeps`, que estava definido e nunca usado; o de contratos
  // servia a duas buscas por id. O que a edição precisa hoje vem por consulta
  // pontual (`getProdutoById`, `getContratoById`) e por atualização de campos
  // (`updateContratoFields`, `updatePessoaFields`), que não dependem de cache.
  // Ver F7.1 da auditoria.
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
  /** Conexo que originou o rateio recém-gerado: é o aviso de excluí-lo. */
  const [origemDoRateio, setOrigemDoRateio] = useState<string | null>(null);
  // Troca do participante (1.3.0): pela célula ou pela seleção.
  const [pedidoTroca, setPedidoTroca] = useState<PedidoTroca | null>(null);
  // O diálogo segue a densidade que o usuário escolheu na grade (1.4.1).
  const densidadeDaGrade = useDensidadeDaGrade("conexos");
  // Corrigir o NOME do participante no cadastro (1.4.1), pelo rodapé da célula.
  const [correcaoNome, setCorrecaoNome] = useState<PedidoCorrecaoNome | null>(null);
  const [historicoTrocaDe, setHistoricoTrocaDe] = useState<{
    conexoId: string;
    alvo: AlvoTroca;
  } | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [estornoDialogOpen, setEstornoDialogOpen] = useState(false);
  const [estornoMotivo, setEstornoMotivo] = useState("Estorno de pagamento a maior");

  // Visões salvas
  const [saveViewOpen, setSaveViewOpen] = useState(false);
  const [saveViewName, setSaveViewName] = useState("");
  // Traz a configuração de colunas (personalizadas + overrides) do banco para o
  // store de módulo. Sem isto ele fica vazio.
  useSincronizarColumnsConfig();

  // Visões — TODAS compartilhadas (tabela `visoes_sistema`, com o autor). A
  // visão pessoal, que ficava na preferência de cada um, deixou de existir: as
  // que havia foram publicadas pela migração (`migrarVisoesDoUsuario`).
  const [visoesSistema, setVisoesSistema] = useState<VisaoSistema[]>([]);
  /** Separa "não há visão" de "ainda não chegou". */
  const [visoesCarregadas, setVisoesCarregadas] = useState(false);
  const recarregarVisoes = useCallback(async (): Promise<VisaoSistema[]> => {
    try {
      const { listVisoesSistema } = await import("@/lib/admin/visoes-actions");
      const vs = (await listVisoesSistema({ data: { gridId: GRID_CONEXOS } })) as VisaoSistema[];
      setVisoesSistema(vs);
      return vs;
    } catch {
      // Sem visões a grade abre no layout do sistema. Não é motivo para
      // derrubar a tela inteira.
      return [];
    }
  }, []);
  useEffect(() => {
    let vivo = true;
    void recarregarVisoes().finally(() => {
      if (vivo) setVisoesCarregadas(true);
    });
    return () => {
      vivo = false;
    };
  }, [recarregarVisoes]);
  // Ao vivo: alguém criou, alterou ou apagou uma visão — o servidor avisa pelo
  // canal de eventos (o mesmo das colunas) e o menu relê sem F5.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const reler = () => void recarregarVisoes();
    window.addEventListener(EVENTO_JANELA_COLUNAS, reler);
    return () => window.removeEventListener(EVENTO_JANELA_COLUNAS, reler);
  }, [recarregarVisoes]);

  // Trava de importação: uma de cada vez, no sistema inteiro (ver o hook).
  const { travaImport, recarregarTrava } = useTravaImportacao(canImportar);

  // Filtros e estado da grade (paginada no servidor)
  const [filters, setFilters] = useState<Record<string, FilterValue | undefined>>({});
  const [sort, setSort] = useState<{ id: string; dir: "asc" | "desc" } | null>(null);
  const [pageData, setPageData] = useState<{
    rows: ConexoRow[];
    total: number;
    totals: Record<string, number | string>;
  }>({ rows: [], total: 0, totals: {} });
  const [loadingPage, setLoadingPage] = useState(false);
  /**
   * Conexos recém-incluídos por "colar como novas" (1.1.11), mostrados logo
   * abaixo da última linha copiada — e não onde a ordenação os poria (o fim
   * da lista, pelo ID). Valem até a consulta mudar (outra página, filtro,
   * ordem): aí as linhas voltam ao lugar natural. `chave` é a consulta em que
   * foram criados; a recarga depois de uma edição é a MESMA consulta e os
   * mantém.
   */
  const [recemCriadas, setRecemCriadas] = useState<
    { aposId: string; ids: string[]; linhas: ConexoRow[] }[]
  >([]);
  const recemChaveRef = useRef<string | null>(null);
  /** Cor e selo das linhas novas (verde) e restauradas (âmbar, alguns segundos). */
  const [marcas, setMarcas] = useState<Map<string, "novo" | "restaurado">>(() => new Map());
  /**
   * Progresso do carregamento "Todos", que vem em blocos. Uma página comum
   * chega numa consulta só (~60 ms) e não tem progresso a mostrar — por isso
   * isto é `null` fora do modo "Todos", em vez de derivar de `rows.length`, que
   * ali valeria 50 de 200.008 e assustaria à toa.
   */
  const [progressoTodos, setProgressoTodos] = useState<{
    recebidos: number;
    total: number;
  } | null>(null);
  const reqIdRef = useRef(0);
  /**
   * Cancela a consulta de página que está em voo (1.4.24). Quando a tela pede
   * outra coisa — filtro, ordem, página —, a anterior deixou de interessar: o
   * navegador a aborta e o servidor a cancela no banco, em vez de deixá-la
   * rodar até o fim para a resposta ser jogada fora.
   */
  const cancelarConsultaRef = useRef<AbortController | null>(null);
  const lastQueryRef = useRef<{
    page: number;
    pageSize: number;
    search: string;
    sort: { id: string; dir: "asc" | "desc" } | null;
    filters: Record<string, FilterValue | undefined>;
  } | null>(null);
  const refetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Promessa do refetch ainda não disparado — ver `scheduleRefetch`. */
  const refetchPendenteRef = useRef<{ promessa: Promise<void>; resolver: () => void } | null>(null);

  // Importação XLS
  const [importResumo, setImportResumo] = useState<ResumoImportacao | null>(null);
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [importApplying, setImportApplying] = useState(false);
  /**
   * A MINHA planilha subindo (1.1.15): só o navegador sabe quanto já foi. O
   * cartão de importação mostra o % enquanto isto existe.
   */
  const [envioImport, setEnvioImport] = useState<EnvioParaCartao | null>(null);
  /** O resultado da MINHA carga, no cartão, até a pessoa fechar (1.1.15). */
  const [conclusaoImport, setConclusaoImport] = useState<ConclusaoParaCartao | null>(null);
  /** Aba da tela — controlada para o "Ver na Auditoria" do cartão (1.1.15). */
  const [aba, setAba] = useState("consulta");
  /**
   * Em que passo do diálogo a carga está (1.1.14). "layout" só existe quando o
   * assistente achou coluna fora do lugar ou com conteúdo estranho.
   */
  const [etapaImport, setEtapaImport] = useState<"layout" | "conferencia">("conferencia");

  /**
   * Renova a trava enquanto o diálogo de conferência está aberto.
   *
   * A trava dura 15 minutos justamente para cair sozinha quando a aba morre.
   * Quem está conferindo de verdade uma carga grande passa disso com folga, e
   * sem esta renovação perderia a trava no meio da conferência — e descobriria
   * só ao confirmar. O intervalo é bem menor que o prazo para uma falha de rede
   * isolada não derrubar nada.
   *
   * Para de renovar assim que a aplicação começa: dali em diante o prazo já é o
   * que não expira, e quem manda é o servidor.
   */
  useEffect(() => {
    const id = importResumo?.importId;
    if (!importDialogOpen || !id || importApplying) return;
    const renovar = async () => {
      try {
        const { renovarImportacao } = await import("@/lib/conexos/import-actions");
        await renovarImportacao({ data: { importId: id } });
      } catch {
        // Uma renovação perdida não é problema: a próxima chega bem antes do
        // prazo. Insistir com aviso na tela só assustaria quem está conferindo.
      }
    };
    const intervalo = setInterval(() => void renovar(), 3 * 60 * 1000);
    return () => clearInterval(intervalo);
  }, [importDialogOpen, importResumo?.importId, importApplying]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Página atual de linhas (vinda do servidor).
  const rows = pageData.rows;

  /**
   * Os cadastros INATIVOS que são o valor atual de alguma linha carregada, por
   * coluna (1.4.31). As listas da edição oferecem só os ativos — escolher um
   * inativo é vínculo novo, e o servidor o recusa —, mas a DataTable lê a
   * célula pelo RÓTULO da lista (abrir o editor, o Ctrl+Z): sem o inativo da
   * linha na lista, a célula abriria em branco e o Ctrl+Z gravaria vazio no
   * lugar dele. Fica a concessão: esses poucos inativos aparecem na lista da
   * coluna enquanto a página os mostra; escolhê-los em OUTRA linha é recusado
   * pelo servidor, com a frase na tela.
   *
   * Chave em texto para `allColumns` só se refazer quando o conjunto muda — a
   * maioria das páginas não tem inativo nenhum.
   */
  const chaveInativosEmUso = useMemo(() => {
    const fontes: [string, LookupItem[]][] = [
      ["tipoObra", tiposObra],
      ["moeda", moedas],
      ["contratoSaIndice", indices],
      ["contratoSaPais", paises],
      ["contratoVendaPais", paises],
      ["territorioExibicao", paises],
      ["funcao", funcoes],
      ["orcamento", orcamentos],
      ["situacao", situacoes],
      ["tipoSolicitacao", tiposSol],
    ];
    const porColuna: Record<string, string[]> = {};
    for (const [colId, itens] of fontes) {
      const inativos = new Set(
        itens.filter((item) => item.status !== "ATIVO").map((item) => item.nome),
      );
      if (!inativos.size) continue;
      const vistos = new Set<string>();
      for (const linha of rows) {
        const valor = linha ? (linha as unknown as Record<string, unknown>)[colId] : undefined;
        if (typeof valor === "string" && inativos.has(valor)) vistos.add(valor);
      }
      if (vistos.size) porColuna[colId] = [...vistos].sort();
    }
    return JSON.stringify(porColuna);
  }, [rows, tiposObra, moedas, indices, paises, funcoes, orcamentos, situacoes, tiposSol]);
  const inativosEmUso = useMemo(
    () => JSON.parse(chaveInativosEmUso) as Record<string, string[]>,
    [chaveInativosEmUso],
  );

  // `deriveDeps` existia aqui — um objeto com os cadastros inteiros para derivar
  // linhas em memória, do tempo em que a importação montava tudo no navegador.
  // Estava DEFINIDO E NUNCA USADO: a importação passou a acontecer no servidor,
  // a partir do staging. Era ele que segurava `useProdutos()` vivo, e com ele a
  // tela pagava `listProdutos()` — 4 consultas sem WHERE, 11,35s e 46,4 MB — a
  // cada abertura, para nada. Ver F7.1 da auditoria.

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
  // Agregado escolhido por coluna (soma, média, mín/máx, preenchidos, vazios).
  // Quem manda é a DataTable (é ela que guarda a preferência, por `gridId`);
  // aqui só guardamos para mandar ao servidor, que é o único capaz de agregar o
  // conjunto FILTRADO inteiro — a tela tem em mãos, no máximo, a página.
  const totalizadoresRef = useRef<Record<string, Agregado>>({});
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

  // ── JANELA DESLIZANTE ("Todos") ───────────────────────────────────────────
  // Linhas por bloco. Medido com as 107 colunas: 200 linhas custam 0,28s, 500
  // custam 0,40s, 2.000 custam 1,06s — há ~0,2s de custo fixo por requisição,
  // então blocos pequenos demais desperdiçam ida-e-volta e grandes demais
  // atrasam a rolagem. 500 é o equilíbrio.
  const JANELA_BLOCO = 500;
  // Teto de blocos em memória (~12.000 linhas). É o que troca 1,2 GB de heap
  // por um consumo constante, independente do tamanho da base.
  const JANELA_MAX_BLOCOS = 24;
  // Blocos buscados além da faixa visível, para a rolagem não esperar.
  const JANELA_PREFETCH = 2;

  type Janela = {
    base: Record<string, unknown>;
    linhas: ConexoRow[]; // ESPARSO: tamanho = total, buracos = ainda não veio
    total: number;
    totals: Record<string, number | string>;
    req: number;
    /** Aborta quando esta janela é trocada por outra consulta. */
    sinal: AbortSignal;
    uso: Map<number, number>; // bloco → último acesso (para descartar o antigo)
    /** Blocos em voo, cada um cancelável sozinho quando sai da faixa. */
    buscando: Map<number, AbortController>;
  };
  const janelaRef = useRef<Janela | null>(null);
  // O servidor manda linha como ARRAY (ver pagina.ts); `decodificar` remonta a
  // linha da grade. Fazer isso aqui evita alocar 200 mil objetos de ~120
  // propriedades no JSON.parse, que é onde a aba engasgava.
  type PageRes = PaginaConexos;
  const decodificar = (res: PaginaConexos): ConexoRow[] =>
    res.rows.map((bruta) => decodificarLinha(bruta, res.cols));
  const fetchPage = async (consulta: Query) => {
    lastQueryRef.current = consulta;
    // Consulta nova (página, filtro, ordem): as linhas recém-incluídas voltam
    // ao lugar natural, e as marcas saem.
    if (recemChaveRef.current !== null && recemChaveRef.current !== JSON.stringify(consulta)) {
      recemChaveRef.current = null;
      setRecemCriadas([]);
      setMarcas(new Map());
    }
    setSort(consulta.sort);
    const myReq = ++reqIdRef.current;
    cancelarConsultaRef.current?.abort();
    const cancelar = new AbortController();
    cancelarConsultaRef.current = cancelar;
    setLoadingPage(true);
    const cleanFilters = Object.fromEntries(
      Object.entries(consulta.filters).filter(([, filtro]) => !!filtro),
    ) as Record<string, FilterValue>;
    const base = {
      search: consulta.search,
      sort: consulta.sort,
      filters: cleanFilters,
      customColTypes,
      totalizadores: totalizadoresRef.current,
      // Só as colunas visíveis: o servidor não calcula nem serializa o resto.
      cols: visibleColsRef.current,
    };
    try {
      if (consulta.pageSize > LOAD_ALL_CHUNK) {
        // ── "Todos": JANELA DESLIZANTE ──────────────────────────────────────
        // Antes esta ramificação baixava as 200 mil linhas em blocos de 20 mil
        // e as guardava todas em memória: 3min36 e 1,2 GB de heap, medido. Agora
        // carrega só o total (contagem barata) e o primeiro bloco; o resto vem
        // conforme a rolagem, por `carregarFaixa`. A grade continua mostrando
        // 200.008 registros e a barra de rolagem continua do tamanho certo —
        // `rows` é um array ESPARSO do tamanho total.
        const primeiro = (await listConexosPage({
          data: { ...base, page: 0, pageSize: JANELA_BLOCO, withMeta: true },
          signal: cancelar.signal,
        })) as PageRes;
        if (myReq !== reqIdRef.current) return; // resposta obsoleta
        const { total, totals } = primeiro;

        const linhas = new Array<ConexoRow>(total);
        const bloco0 = decodificar(primeiro);
        for (let i = 0; i < bloco0.length; i++) linhas[i] = bloco0[i];

        janelaRef.current = {
          base,
          linhas,
          total,
          totals,
          req: myReq,
          sinal: cancelar.signal,
          uso: new Map([[0, Date.now()]]),
          buscando: new Map(),
        };
        setPageData({ rows: linhas, total, totals });
      } else {
        janelaRef.current = null;
        const res = (await listConexosPage({
          data: { ...base, page: consulta.page, pageSize: consulta.pageSize },
          signal: cancelar.signal,
        })) as PageRes;
        if (myReq === reqIdRef.current)
          setPageData({ rows: decodificar(res), total: res.total, totals: res.totals });
      }
    } catch (err) {
      // Cancelada por uma consulta mais nova: não é falha.
      if (cancelar.signal.aborted) return;
      console.error("[conexos] falha ao carregar página:", err);
      if (myReq === reqIdRef.current)
        toast.error("Não foi possível carregar os conexos. Verifique a conexão e tente novamente.");
    } finally {
      if (myReq === reqIdRef.current) {
        setLoadingPage(false);
        setProgressoTodos(null);
      }
    }
  };
  /**
   * Garante que os blocos da faixa visível estejam carregados, e descarta os
   * mais antigos acima do teto. Chamada (por `carregarFaixa`) quando a rolagem
   * assenta.
   *
   * Idempotente e tolerante a corrida: blocos já em voo ficam em `buscando`, e
   * resposta de uma consulta antiga (`req` diferente) é ignorada. Bloco em voo
   * que saiu da faixa é cancelado (01/12/2026): ao arrastar a barra, o servidor
   * deixa de rodar consulta de trecho que o usuário já passou.
   */
  const buscarFaixa = useCallback(async (inicio: number, fim: number) => {
    const j = janelaRef.current;
    if (!j) return; // só existe no modo "Todos"

    const de = Math.max(0, Math.floor(inicio / JANELA_BLOCO) - JANELA_PREFETCH);
    const ate = Math.min(
      Math.ceil(j.total / JANELA_BLOCO) - 1,
      Math.floor(fim / JANELA_BLOCO) + JANELA_PREFETCH,
    );

    for (const [bloco, cancelar] of j.buscando) if (bloco < de || bloco > ate) cancelar.abort();

    const faltando: number[] = [];
    for (let bloco = de; bloco <= ate; bloco++) {
      j.uso.set(bloco, Date.now()); // visível agora → não é candidato a descarte
      if (j.buscando.has(bloco)) continue;
      if (j.linhas[bloco * JANELA_BLOCO] !== undefined) continue; // já carregado
      faltando.push(bloco);
    }
    if (!faltando.length) return;

    await Promise.all(
      faltando.map(async (bloco) => {
        // Sinal próprio do bloco, que também cai se a consulta inteira for trocada.
        const cancelar = new AbortController();
        if (j.sinal.aborted) cancelar.abort();
        else j.sinal.addEventListener("abort", () => cancelar.abort(), { once: true });
        j.buscando.set(bloco, cancelar);
        try {
          const res = (await listConexosPage({
            data: { ...j.base, page: bloco, pageSize: JANELA_BLOCO, withMeta: false },
            signal: cancelar.signal,
          })) as PageRes;
          if (janelaRef.current !== j || j.req !== reqIdRef.current) return; // obsoleto
          const linhas = decodificar(res);
          const off = bloco * JANELA_BLOCO;
          for (let i = 0; i < linhas.length; i++) j.linhas[off + i] = linhas[i];
        } catch (err) {
          if (!cancelar.signal.aborted)
            console.error("[conexos] falha ao carregar bloco", bloco, err);
        } finally {
          if (j.buscando.get(bloco) === cancelar) j.buscando.delete(bloco);
        }
      }),
    );
    if (janelaRef.current !== j || j.req !== reqIdRef.current) return;

    // Descarta os blocos menos usados — é o que mantém a memória constante.
    if (j.uso.size > JANELA_MAX_BLOCOS) {
      const porIdade = [...j.uso.entries()].sort((entradaA, entradaB) => entradaA[1] - entradaB[1]);
      for (const [bloco] of porIdade.slice(0, j.uso.size - JANELA_MAX_BLOCOS)) {
        const off = bloco * JANELA_BLOCO;
        const ate2 = Math.min(off + JANELA_BLOCO, j.total);
        for (let i = off; i < ate2; i++) delete j.linhas[i];
        j.uso.delete(bloco);
      }
    }
    // Referência nova para o React perceber; o array esparso não é copiado
    // valor a valor — `slice` preserva os buracos.
    setPageData({ rows: j.linhas.slice(), total: j.total, totals: j.totals });
  }, []);

  /**
   * Chamada pela grade a cada mudança de rolagem. Espera a rolagem assentar
   * antes de buscar (01/12/2026): arrastar a barra do topo ao fim disparava
   * 276 consultas em 1 s — 88 por segundo, perto do limite de 100 do WAF da
   * produção — por trechos que o usuário nem via. Na rolagem contínua, o teto
   * de espera garante que os blocos continuem chegando; na rolagem normal, os
   * blocos de folga (`JANELA_PREFETCH`) já estão carregados e a espera não
   * aparece.
   */
  const ESPERA_ROLAGEM_MS = 150;
  const ESPERA_ROLAGEM_MAX_MS = 500;
  const faixaPendenteRef = useRef<{
    inicio: number;
    fim: number;
    desde: number;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  const carregarFaixa = useCallback(
    (inicio: number, fim: number) => {
      const agora = Date.now();
      const pendente = faixaPendenteRef.current;
      if (pendente) clearTimeout(pendente.timer);
      const desde = pendente?.desde ?? agora;
      const espera = Math.max(
        0,
        Math.min(ESPERA_ROLAGEM_MS, desde + ESPERA_ROLAGEM_MAX_MS - agora),
      );
      faixaPendenteRef.current = {
        inicio,
        fim,
        desde,
        timer: setTimeout(() => {
          faixaPendenteRef.current = null;
          void buscarFaixa(inicio, fim);
        }, espera),
      };
    },
    [buscarFaixa],
  );
  useEffect(
    () => () => {
      if (faixaPendenteRef.current) clearTimeout(faixaPendenteRef.current.timer);
    },
    [],
  );

  const refetchPage = (): Promise<void> =>
    lastQueryRef.current ? fetchPage(lastQueryRef.current) : Promise.resolve();

  /**
   * Recarrega a página, com debounce, e DEVOLVE uma promessa que só resolve
   * quando a consulta termina.
   *
   * Quem edita uma célula precisa saber quando o dado ficou fresco: sem isso o
   * indicador de "salvando" some assim que o UPDATE volta, e a grade ainda passa
   * segundos exibindo o valor ANTIGO — que é exatamente a queixa (F7.2). Várias
   * edições seguidas compartilham a MESMA promessa, então o debounce continua
   * juntando as consultas em vez de disparar uma por tecla.
   */
  const scheduleRefetch = (): Promise<void> => {
    if (refetchTimerRef.current) clearTimeout(refetchTimerRef.current);
    if (!refetchPendenteRef.current) {
      let resolver!: () => void;
      const promessa = new Promise<void>((concluir) => (resolver = concluir));
      refetchPendenteRef.current = { promessa, resolver };
    }
    const pendente = refetchPendenteRef.current;
    refetchTimerRef.current = setTimeout(() => {
      refetchPendenteRef.current = null;
      void refetchPage().finally(pendente.resolver);
    }, 350);
    return pendente.promessa;
  };

  // A escolha de quais colunas totalizar é da DataTable (é ela que guarda a
  // preferência do usuário). Aqui só reagimos: guardamos para a próxima
  // consulta e pedimos os totais ao servidor. Função comum, não `useCallback`:
  // ela chama `fetchPage`, que é remontada a cada render e lê o estado atual —
  // uma closure memorizada mandaria a consulta com filtros velhos.
  const aoMudarTotalizadas = (porColuna: Record<string, Agregado>) => {
    if (JSON.stringify(totalizadoresRef.current) === JSON.stringify(porColuna)) return;
    totalizadoresRef.current = porColuna;
    scheduleRefetch();
  };

  // ── DEFINIÇÃO DE COLUNAS ──────────────────────────────────────────────────
  //
  // Cada bloco abaixo representa uma entidade. Adicionamos um bloco por vez,
  // validamos, e só então avançamos para a próxima entidade.
  //
  const allColumns = useMemo<ColumnDef<ConexoRow>[]>(() => {
    // Partes e tipo do contrato (1.1.7): editáveis para quem pode alterar
    // contrato. A troca vale para o CONTRATO — todos os conexos dele.
    const edicaoParte: Partial<ColumnDef<ConexoRow>> = podeEditarContrato
      ? {
          editable: true,
          editOptions: opcoesPessoa,
          avisoEdicao: "Troca a pessoa no contrato — vale para todos os conexos do contrato.",
        }
      : {};
    const edicaoTipoContrato: Partial<ColumnDef<ConexoRow>> = podeEditarContrato
      ? {
          editable: true,
          editOptions: [
            { value: "VENDA", label: "Venda" },
            { value: "SERVICOS_ARTISTICOS", label: "Serviços artísticos" },
          ],
          editOptionsRequired: true,
          avisoEdicao: "Altera o tipo do contrato — vale para todos os conexos do contrato.",
        }
      : {};
    const cols: ColumnDef<ConexoRow>[] = [
      // ── CONEXO ───────────────────────────────────────────────────────────
      {
        id: "id",
        header: "ID",
        type: "text",
        accessor: (linha) => linha.id,
        width: 110,
        sticky: true,
        // Do ID só se conta quantos registros há no filtro (1.1.15): somar
        // números de ID não quer dizer nada, e "em branco" seria sempre zero.
        agregados: ["preenchidos"],
        rotuloAgregado: { preenchidos: "Quantidade de registros" },
      },
      {
        id: "origemDespesa",
        header: "Origem",
        type: "text",
        accessor: (linha) => linha.origemDespesa,
        width: 140,
      },

      // ── PRODUTO ───────────────────────────────────────────────────────────
      {
        id: "tipoObra",
        header: "Tipo de obra",
        type: "enum",
        accessor: (linha) => linha.tipoObra,
        width: 160,
        editable: true,
        editOptions: opcoesDaEdicao(tiposObra, inativosEmUso.tipoObra),
        editOptionsRequired: true,
      },
      {
        id: "produto",
        header: "Título da obra",
        type: "text",
        accessor: (linha) => linha.produto,
        width: 220,
        sticky: true,
        editable: true,
      },
      {
        id: "numeroCapitulos",
        header: "Número de capítulos",
        type: "number",
        accessor: (linha) => linha.numeroCapitulos,
        width: 140,
        editable: true,
      },
      {
        id: "totalPagoElenco",
        header: "Total pago ao elenco",
        type: "money",
        accessor: (linha) => linha.totalPagoElenco,
        width: 170,
        // Do CONEXO desde a 1.3.0: cada linha tem o seu. Até a 1.2.4 era do
        // produto, e a célula marcava quando a linha tinha uma exceção.
        editable: true,
      },
      {
        id: "dataInicioGravacao",
        header: "Início da gravação",
        type: "date",
        accessor: (linha) => linha.dataInicioGravacao,
        width: 140,
        editable: true,
      },
      {
        id: "dataFimGravacao",
        header: "Final da gravação",
        type: "date",
        accessor: (linha) => linha.dataFimGravacao,
        width: 140,
        editable: true,
      },
      {
        id: "dataInicioExibicao",
        header: "Início da exibição",
        type: "date",
        accessor: (linha) => linha.dataInicioExibicao,
        width: 140,
        editable: true,
      },
      {
        id: "dataFimExibicao",
        header: "Término da exibição",
        type: "date",
        accessor: (linha) => linha.dataFimExibicao,
        width: 150,
        editable: true,
      },

      // ── CONTRATO SA ───────────────────────────────────────────────────────
      {
        id: "numeroContrato",
        header: "Instrumento de prestação de serviços artísticos",
        type: "text",
        accessor: (linha) => linha.numeroContrato,
        width: 280,
        editable: true,
      },
      {
        id: "numeroContratoSUse",
        header: "Cadastro sUse - Contrato de prestação de serviços e/ou Cadastro SAP",
        type: "text",
        accessor: (linha) => linha.numeroContratoSUse,
        width: 320,
        editable: true,
      },
      {
        id: "contratoSaTipo",
        header: "Tipo de contrato (SA)",
        type: "enum",
        accessor: (linha) => linha.contratoSaTipo,
        width: 160,
        ...edicaoTipoContrato,
      },
      {
        // Cliente = contratante (parte CONTRATANTE) do contrato — prioriza o
        // contrato de venda/licenciamento. Renomeado de "Contratante" p/
        // "Cliente" a pedido; o id técnico permanece estável (import/export/SQL).
        id: "contratante",
        header: "Cliente",
        type: "text",
        accessor: (linha) => linha.contratante,
        width: 200,
        ...edicaoParte,
      },
      {
        id: "contratada",
        header: "Contratada",
        type: "text",
        accessor: (linha) => linha.contratada,
        width: 200,
        // 1.4.13: como o Participante, escolher outra pessoa troca só neste conexo
        // (cessão de direitos), e `onCellEdit` abre o diálogo do motivo. O contrato
        // não muda. Aceita qualquer tipo de cadastro, inclusive pessoa jurídica.
        ...(canEditar
          ? {
              editable: true,
              editOptions: opcoesPessoa,
              foraDoDesfazer: true,
              avisoEdicao:
                "Escolher outra pessoa troca o contratado só deste conexo (o sistema pede o motivo). O contrato não muda." +
                (podeEditarPessoa
                  ? " Para corrigir a grafia do nome no cadastro, use “Corrigir o nome”, no rodapé da lista."
                  : ""),
              ...(podeEditarPessoa
                ? {
                    corrigirOpcao: {
                      rotulo: "Corrigir o nome",
                      aoCorrigir: (texto: string, rowId: string) =>
                        setCorrecaoNome({ conexoId: rowId, texto, alvo: "contratada" }),
                    },
                  }
                : {}),
              ...(podeIncluirPessoa
                ? {
                    incluirOpcao: {
                      rotulo: "Incluir nova pessoa",
                      aoIncluir: (texto: string, rowId: string) =>
                        setIncluirPessoa({
                          nome: texto,
                          conexoIds: [rowId],
                          alvo: "CONTRATADO",
                          // 1.4.19: como no herdeiro, SAP e e-mail podem ficar vazios.
                          sapEmailOpcionais: true,
                          depois: "Ao salvar, a troca do contratado abre já com ela.",
                        }),
                    },
                  }
                : {}),
            }
          : {}),
        render: (linha) =>
          linha.contratadaOriginal && linha.contratadaOriginal !== linha.contratada ? (
            <span
              className="inline-flex items-center gap-1.5"
              title={`Contratado trocado. Original: ${linha.contratadaOriginal}.`}
            >
              {linha.contratada}
              <span className="rounded-full bg-amber-100 px-1.5 text-[10px] font-semibold text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">
                trocado
              </span>
            </span>
          ) : (
            linha.contratada
          ),
      },
      {
        id: "contratadaOriginal",
        header: "Contratado original",
        type: "text",
        accessor: (linha) => linha.contratadaOriginal,
        width: 200,
        tooltip: "Quem era o contratado antes da primeira troca deste conexo.",
      },
      // O cadastro da contratada vem pendurado nela. Existia uma segunda
      // coluna, "Empresa contratada", que carregava esses mesmos documentos por
      // um caminho próprio (`conexos.empresa_contratada_id`) — nunca divergiu
      // desta e estava preenchida em 8 conexos de 125.008.
      ...pessoaColumnDefs("contratada", "Contratada", podeEditarPessoa),
      {
        id: "interveniente",
        header: "Interveniente",
        type: "text",
        accessor: (linha) => linha.interveniente,
        width: 200,
        ...edicaoParte,
      },
      {
        id: "contratoSaInicioVigencia",
        header: "Início da vigência (SA)",
        type: "date",
        accessor: (linha) => linha.contratoSaInicioVigencia,
        width: 170,
        editable: true,
      },
      {
        id: "contratoSaTerminoVigencia",
        header: "Término da vigência (SA)",
        type: "date",
        accessor: (linha) => linha.contratoSaTerminoVigencia,
        width: 180,
        editable: true,
      },
      {
        // Data de assinatura é atributo do CONTRATO, não do tipo: o cadastro
        // tem um campo só. Venda tem precedência; sem contrato de venda,
        // mostra a do SA. Mesma regra da Moeda, logo abaixo.
        id: "dataAssinatura",
        header: "Data de assinatura",
        type: "date",
        accessor: (linha) => linha.dataAssinatura,
        width: 180,
        editable: true,
      },
      {
        // Moeda é atributo do CONTRATO, não do tipo: o cadastro tem uma só.
        // Venda tem precedência; sem contrato de venda, mostra a do SA.
        id: "moeda",
        header: "Moeda",
        type: "enum",
        accessor: (linha) => linha.moeda,
        width: 140,
        editable: true,
        editOptions: opcoesDaEdicao(moedas, inativosEmUso.moeda),
      },
      {
        // Índice de reajuste existe SÓ em contrato de Serviços Artísticos — não
        // há coluna equivalente para o contrato de Venda, de propósito.
        id: "contratoSaIndice",
        header: "Índice de reajuste (SA)",
        type: "enum",
        accessor: (linha) => linha.contratoSaIndice,
        width: 180,
        editable: true,
        editOptions: opcoesDaEdicao(indices, inativosEmUso.contratoSaIndice),
      },
      {
        id: "contratoSaPais",
        header: "País de origem (SA)",
        type: "enum",
        accessor: (linha) => linha.contratoSaPais,
        width: 160,
        editable: true,
        editOptions: opcoesDaEdicao(paises, inativosEmUso.contratoSaPais),
      },
      {
        id: "contratoSaPercReexibicao",
        header: "% sobre reexibição (SA)",
        type: "percent",
        accessor: (linha) => linha.contratoSaPercReexibicao,
        width: 180,
        editable: true,
        // Efetivo: exceção do conexo, senão o do contrato (ver `marcaExcecaoPct`).
        render: (linha) =>
          marcaExcecaoPct(
            linha.contratoSaPercReexibicao,
            linha._raw.percSobreReexibicao,
            linha.percDoContrato?.reexibicao,
          ),
      },
      {
        id: "contratoSaPercReexibicaoParcial",
        header: "% sobre reexibição parcial (SA)",
        type: "percent",
        accessor: (linha) => linha.contratoSaPercReexibicaoParcial,
        width: 210,
        editable: true,
        // Efetivo: exceção do conexo, senão o do contrato (ver `marcaExcecaoPct`).
        render: (linha) =>
          marcaExcecaoPct(
            linha.contratoSaPercReexibicaoParcial,
            linha._raw.percSobreReexibicaoParcial,
            linha.percDoContrato?.reexibicaoParcial,
          ),
      },
      {
        id: "contratoSaObservacoes",
        header: "Observações (Contrato SA)",
        type: "text",
        accessor: (linha) => linha.contratoSaObservacoes,
        width: 240,
        editable: true,
      },

      // ── PESSOA / ELENCO ───────────────────────────────────────────────────
      {
        id: "participante",
        header: "Participante",
        type: "text",
        accessor: (linha) => linha.participante,
        width: 200,
        sticky: true,
        // 1.3.0: escolher outra pessoa TROCA o participante só deste conexo
        // (cessão, herança, correção) — `onCellEdit` abre o diálogo do motivo.
        // Até a 1.2.4, digitar aqui renomeava a pessoa no cadastro, em todos
        // os conexos dela.
        ...(canEditar
          ? {
              editable: true,
              editOptions: opcoesParticipante,
              foraDoDesfazer: true,
              avisoEdicao:
                "Escolher outra pessoa troca o participante só deste conexo (o sistema pede o motivo)." +
                (podeEditarPessoa
                  ? " Para corrigir a grafia do nome no cadastro, use “Corrigir o nome”, no rodapé da lista."
                  : ""),
              // 1.4.1: corrigir a grafia muda o CADASTRO (todos os conexos da
              // pessoa) — uma ação à parte, com confirmação, e não o que
              // acontece ao escolher na lista.
              ...(podeEditarPessoa
                ? {
                    corrigirOpcao: {
                      rotulo: "Corrigir o nome",
                      aoCorrigir: (texto: string, rowId: string) =>
                        setCorrecaoNome({ conexoId: rowId, texto }),
                    },
                  }
                : {}),
              // 1.4.0: quem recebe os direitos quase nunca está cadastrado.
              ...(podeIncluirPessoa
                ? {
                    incluirOpcao: {
                      rotulo: "Incluir nova pessoa",
                      aoIncluir: (texto: string, rowId: string) =>
                        setIncluirPessoa({
                          nome: texto,
                          conexoIds: [rowId],
                          alvo: "PARTICIPANTE",
                          tipoInicial: "PF_BRASILEIRA",
                          tiposPermitidos: TIPOS_PESSOA_FISICA,
                          depois: "Ao salvar, a troca do participante abre já com ela.",
                        }),
                    },
                  }
                : {}),
            }
          : {}),
        render: (linha) =>
          linha.participanteOriginal && linha.participanteOriginal !== linha.participante ? (
            <span
              className="inline-flex items-center gap-1.5"
              title={`Participante trocado. Original: ${linha.participanteOriginal}.`}
            >
              {linha.participante}
              <span className="rounded-full bg-amber-100 px-1.5 text-[10px] font-semibold text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">
                trocado
              </span>
            </span>
          ) : (
            linha.participante
          ),
      },
      {
        id: "participanteOriginal",
        header: "Participante original",
        type: "text",
        accessor: (linha) => linha.participanteOriginal,
        width: 200,
        tooltip: "Quem era o participante antes da primeira troca deste conexo.",
      },
      {
        id: "funcao",
        header: "Função",
        type: "enum",
        accessor: (linha) => linha.funcao,
        width: 160,
        editable: true,
        editOptions: opcoesDaEdicao(funcoes, inativosEmUso.funcao),
        editOptionsRequired: true,
      },
      {
        id: "considerarFuncao",
        header: "Considerar função",
        type: "enum",
        accessor: (linha) => linha.considerarFuncao,
        width: 170,
        editable: true,
        editOptions: CONSIDERAR_FUNCAO_OPTIONS,
        editOptionsRequired: true,
      },
      {
        id: "papel",
        header: "Papel",
        type: "text",
        accessor: (linha) => linha.papel,
        width: 160,
        editable: true,
      },
      ...pessoaColumnDefs("participante", "Participante", podeEditarPessoa),

      // ── CONTRATO VENDA ────────────────────────────────────────────────────
      {
        id: "contratoVendaInstrumento",
        header: "Instrumento de licenciamento",
        type: "text",
        accessor: (linha) => linha.contratoVendaInstrumento,
        width: 220,
        editable: true,
      },
      {
        id: "contratoVendaNumeroSUse",
        header: "Cadastro sUse — Contrato licenciamento",
        type: "text",
        accessor: (linha) => linha.contratoVendaNumeroSUse,
        width: 240,
        editable: true,
      },
      {
        id: "contratoVendaTipo",
        header: "Tipo de contrato (Venda)",
        type: "enum",
        accessor: (linha) => linha.contratoVendaTipo,
        width: 170,
        ...edicaoTipoContrato,
      },
      {
        id: "contratoVendaInicioVigencia",
        header: "Início da vigência (Venda)",
        type: "date",
        accessor: (linha) => linha.contratoVendaInicioVigencia,
        width: 180,
        editable: true,
      },
      {
        id: "contratoVendaTerminoVigencia",
        header: "Término da vigência (Venda)",
        type: "date",
        accessor: (linha) => linha.contratoVendaTerminoVigencia,
        width: 190,
        editable: true,
      },
      {
        id: "contratoVendaPais",
        header: "País de origem (Venda)",
        type: "enum",
        accessor: (linha) => linha.contratoVendaPais,
        width: 170,
        editable: true,
        editOptions: opcoesDaEdicao(paises, inativosEmUso.contratoVendaPais),
      },
      {
        id: "contratoVendaVendaBruta",
        header: "Venda bruta",
        type: "money",
        accessor: (linha) => linha.contratoVendaVendaBruta,
        width: 150,
        editable: true,
      },
      // Venda bruta (1.4.6), Taxa de conversão e Deduções (1.3.0) são do
      // CONEXO: cada linha tem a sua, e editar a célula muda só a linha.
      // Ficaram aqui, junto do contrato de venda, porque é com ele que se leem;
      // os ids são os de antes.
      {
        id: "contratoVendaTaxaConversao",
        header: "Taxa de conversão",
        type: "number",
        accessor: (linha) => linha.contratoVendaTaxaConversao,
        width: 150,
        editable: true,
      },
      {
        id: "contratoVendaDeducoes",
        header: "Deduções",
        type: "money",
        accessor: (linha) => linha.contratoVendaDeducoes,
        width: 140,
        editable: true,
      },
      {
        id: "contratoVendaPercVenda",
        header: "% sobre venda",
        type: "percent",
        accessor: (linha) => linha.contratoVendaPercVenda,
        width: 150,
        editable: true,
        // Efetivo: exceção do conexo, senão o do contrato (ver `marcaExcecaoPct`).
        render: (linha) =>
          marcaExcecaoPct(
            linha.contratoVendaPercVenda,
            linha._raw.percSobreVenda,
            linha.percDoContrato?.venda,
          ),
      },
      {
        id: "contratoVendaPercVendaParcial",
        header: "% sobre venda parcial",
        type: "percent",
        accessor: (linha) => linha.contratoVendaPercVendaParcial,
        width: 180,
        editable: true,
      },
      {
        id: "contratoVendaObservacoes",
        header: "Observações (Contrato Venda)",
        type: "text",
        accessor: (linha) => linha.contratoVendaObservacoes,
        width: 250,
        editable: true,
      },

      // ── LICENCIAMENTO / REEXIBIÇÃO (unificados pela origem) ───────────────
      // Uma coluna por conceito: conexo de venda lê do licenciamento, conexo de
      // reexibição lê da reexibição. A edição segue o mesmo caminho.
      {
        id: "orcamento",
        header: "Orçamento",
        type: "enum",
        accessor: (linha) => linha.orcamento,
        width: 200,
        editable: true,
        editOptions: opcoesDaEdicao(
          orcamentos,
          inativosEmUso.orcamento,
          (orcamento) => `${orcamento.codigo} — ${orcamento.nome}`,
        ),
      },
      {
        id: "ordem",
        header: "Ordem",
        type: "text",
        accessor: (linha) => linha.ordem,
        width: 130,
        editable: true,
      },
      {
        id: "dataBase",
        header: "Data base",
        type: "date",
        accessor: (linha) => linha.dataBase,
        width: 160,
        editable: true,
      },
      {
        id: "observacoes",
        header: "Observações",
        type: "text",
        accessor: (linha) => linha.observacoes,
        width: 220,
        editable: true,
      },

      // ── REEXIBIÇÃO (sem par do lado da venda) ─────────────────────────────
      {
        id: "dataReexibicao",
        header: "Data da reexibição",
        type: "date",
        accessor: (linha) => linha.dataReexibicao,
        width: 160,
        editable: true,
      },
      {
        // Do CONEXO desde a 1.3.0 (era da reexibição, igual para todos os
        // conexos dela). Fica aqui, junto da Data da reexibição.
        id: "capitulosReexibidos",
        header: "Capítulos reexibidos",
        type: "number",
        decimals: 9,
        accessor: (linha) => linha.capitulosReexibidos,
        width: 160,
        editable: true,
      },

      // ── MANUTENÇÃO DO CONEXO ──────────────────────────────────────────────
      {
        id: "situacao",
        header: "Situação de pagamento",
        type: "enum",
        accessor: (linha) => linha.situacao,
        width: 190,
        editable: true,
        editOptions: opcoesDaEdicao(situacoes, inativosEmUso.situacao),
        editOptionsRequired: true,
      },
      {
        id: "tipoSolicitacao",
        header: "Tipo de solicitação",
        type: "enum",
        accessor: (linha) => linha.tipoSolicitacao,
        width: 190,
        editable: true,
        editOptions: opcoesDaEdicao(tiposSol, inativosEmUso.tipoSolicitacao),
        editOptionsRequired: true,
      },
      {
        id: "totalMediaAplicacaoPeriodo",
        header: "Total/Média – Aplicação/Período contratual",
        type: "money",
        accessor: (linha) => linha.totalMediaAplicacaoPeriodo,
        width: 240,
        editable: true,
      },
      {
        id: "territorioExibicao",
        header: "Território de exibição",
        type: "enum",
        accessor: (linha) => linha.territorioExibicao,
        width: 190,
        editable: true,
        editOptions: opcoesDaEdicao(paises, inativosEmUso.territorioExibicao),
      },
      {
        id: "dataBaseAtualizacao",
        header: "Data base - Atualização",
        type: "date",
        accessor: (linha) => linha.dataBaseAtualizacao,
        width: 170,
        editable: true,
      },
      {
        id: "aplicacaoInicio",
        header: "Aplicação - Início",
        type: "date",
        accessor: (linha) => linha.aplicacaoInicio,
        width: 160,
        editable: true,
      },
      {
        id: "aplicacaoTermino",
        header: "Aplicação - Término",
        type: "date",
        accessor: (linha) => linha.aplicacaoTermino,
        width: 160,
        editable: true,
      },
      {
        id: "variacao",
        header: "Variação",
        type: "percent",
        decimals: 9,
        accessor: (linha) => linha.variacao,
        width: 120,
        editable: true,
      },
      {
        id: "mediaUltimas12",
        header: "Média Últimas 12 Retribuições - Aplicação",
        type: "money",
        accessor: (linha) => linha.mediaUltimas12,
        width: 260,
        editable: true,
      },
      {
        id: "valorRetribuicaoMensal",
        header: "Valor Retribuição Mensal",
        type: "money",
        accessor: (linha) => linha.valorRetribuicaoMensal,
        width: 190,
        editable: true,
      },

      // ── RF007: COLUNAS CALCULADAS (read-only; motor em calculados.ts) ──────
      {
        id: "origemUnificada",
        header: "Origem Unificada",
        type: "text",
        accessor: (linha) => linha.origemUnificada,
        width: 320,
      },
      {
        id: "tipoParticipacao",
        header: "Tipo de Participação",
        type: "text",
        accessor: (linha) => linha.tipoParticipacao,
        width: 150,
      },
      {
        id: "valorBrutoReais",
        header: "Valor Bruto - R$",
        type: "money",
        accessor: (linha) => linha.valorBrutoReais,
        width: 150,
      },
      {
        id: "valorLiquidoRepasse",
        header: "Valor Líquido - Repasse",
        type: "money",
        accessor: (linha) => linha.valorLiquidoRepasse,
        width: 180,
      },
      {
        id: "percCalculado",
        header: "Perc. Calculado",
        type: "number",
        decimals: 9,
        accessor: (linha) => linha.percCalculado,
        width: 130,
      },
      {
        id: "valorPagarVendaElenco",
        header: "Valor a Pagar - Venda (Elenco)",
        type: "money",
        accessor: (linha) => linha.valorPagarVendaElenco,
        width: 210,
      },
      {
        id: "valorPagarVendaDirCriacao",
        header: "Valor a Pagar - Venda (Dir / Criação)",
        type: "money",
        accessor: (linha) => linha.valorPagarVendaDirCriacao,
        width: 230,
      },
      {
        id: "valorPagarReexibicao",
        header: "Valor a Pagar - Reexibição",
        type: "money",
        accessor: (linha) => linha.valorPagarReexibicao,
        width: 200,
      },
      {
        id: "valorPagarReexibicaoMedia",
        header: "Valor a Pagar - Reexibição (Média)",
        type: "money",
        accessor: (linha) => linha.valorPagarReexibicaoMedia,
        width: 230,
      },
      {
        id: "valorPagarReexibicaoParcial",
        header: "Valor a Pagar - Reexibição (Parcial)",
        type: "money",
        accessor: (linha) => linha.valorPagarReexibicaoParcial,
        width: 230,
      },
      {
        id: "totalPagarReexibicao",
        header: "Total a Pagar - Reexibição",
        type: "money",
        accessor: (linha) => linha.totalPagarReexibicao,
        width: 200,
      },
      {
        id: "totalPagarVenda",
        header: "Total a Pagar - Venda",
        type: "money",
        accessor: (linha) => linha.totalPagarVenda,
        width: 180,
      },
      {
        id: "valorVariacaoReexibicao",
        header: "Valor da Variação - Reexibição",
        type: "money",
        accessor: (linha) => linha.valorVariacaoReexibicao,
        width: 210,
      },
      {
        id: "valorVariacaoVenda",
        header: "Valor da Variação - Venda",
        type: "money",
        accessor: (linha) => linha.valorVariacaoVenda,
        width: 190,
      },
      {
        id: "valorAtualizadoReexibicao",
        header: "Valor Atualizado - Reexibição",
        type: "money",
        accessor: (linha) => linha.valorAtualizadoReexibicao,
        width: 210,
      },
      {
        id: "valorAtualizadoVenda",
        header: "Valor Atualizado - Venda",
        type: "money",
        accessor: (linha) => linha.valorAtualizadoVenda,
        width: 190,
      },
      {
        id: "dcOriginal",
        header: "D.C. Original",
        type: "money",
        accessor: (linha) => linha.dcOriginal,
        width: 150,
      },
      {
        id: "dcEmAberto",
        header: "D.C. em Aberto",
        type: "money",
        accessor: (linha) => linha.dcEmAberto,
        width: 150,
      },
      {
        id: "dcPagos",
        header: "D.C. Pagos",
        type: "money",
        accessor: (linha) => linha.dcPagos,
        width: 150,
      },
    ];

    // Aplica overrides de rótulo. A explicação didática vem de
    // `formulas-didaticas.ts`, a mesma fonte que alimenta o comentário do
    // cabeçalho e a aba "Dicionário" da planilha exportada; a ORIGEM vem de
    // `field-sources.ts`, mantida em dia por `verificar-origens-colunas.ts`.
    const withOverrides = cols.map((coluna) => ({
      ...coluna,
      header: effectiveLabel(coluna.id, coluna.header, columnsCfg.rotulos),
      headerPadrao: coluna.header,
      computed: coluna.computed || RF007_CALC_IDS.has(coluna.id),
      explicacao: formulaDe(coluna.id),
      origem: sourceOf(coluna.id) || undefined,
    }));

    // Colunas customizadas criadas pelo usuário. TODAS entram aqui — mostrar ou
    // esconder é decisão da visão (`isVisible`), como nas nativas.
    const customCols: ColumnDef<ConexoRow>[] = columnsCfg.custom.map((cc) => ({
      id: `cf:${cc.technicalName}`,
      header: cc.label,
      type: tipoToColumnType(cc.type),
      accessor: (linha: ConexoRow) => linha._raw.customFields?.[cc.technicalName],
      width: 160,
      enumOptions:
        cc.type === "lista" ? cc.opcoes : cc.type === "checkbox" ? ["Sim", "Não"] : undefined,
      // Editáveis na grade desde a 1.1.7 — antes não eram, sem motivo: o valor
      // é do próprio conexo (`custom_fields`), como os demais campos dele.
      editable: true,
      editOptions:
        cc.type === "lista"
          ? (cc.opcoes ?? []).map((opcao) => ({ value: opcao, label: opcao }))
          : cc.type === "checkbox"
            ? [
                { value: "Sim", label: "Sim" },
                { value: "Não", label: "Não" },
              ]
            : undefined,
      tooltip: `Campo customizado (${cc.entidade}) — ${cc.technicalName}`,
      origem: `Coluna criada no gerenciador de colunas (${ENTIDADE_LABEL[cc.entidade] ?? cc.entidade}). Nome técnico: ${cc.technicalName}.`,
    }));

    // CPF, CNPJ e número de identificação só para quem tem
    // `cadastros.pessoas.visualizar` (1.4.28): o servidor já não os manda, e a
    // coluna ficaria vazia no seletor.
    const todas = [...withOverrides, ...customCols];
    return verDocumentos ? todas : todas.filter((coluna) => !COLUNAS_DE_DOCUMENTO.has(coluna.id));
  }, [
    verDocumentos,
    columnsCfg,
    tiposObra,
    funcoes,
    orcamentos,
    moedas,
    paises,
    indices,
    situacoes,
    tiposSol,
    inativosEmUso,
    podeEditarPessoa,
    podeEditarContrato,
    canEditar,
    opcoesPessoa,
    opcoesParticipante,
    podeIncluirPessoa,
  ]);

  // O modelo de importação para a planilha de correção da Conferência (1.2.2),
  // quando ela é da base inteira e não há o layout de uma carga: o ID e todas
  // as colunas que não são calculadas, na ordem da grade, com o título que a
  // tela mostra. Não depende da visão nem do perfil de quem baixa.
  const layoutModelo = useMemo(
    () =>
      allColumns
        .filter((coluna) => coluna.id === "id" || !coluna.computed)
        .map((coluna) => ({ id: coluna.id, rotulo: coluna.header })),
    [allColumns],
  );

  // ── METADADOS PARA O GERENCIADOR DE COLUNAS ───────────────────────────────
  //
  // A regex de cada entidade deve incluir todos os ids de colunas daquela entidade.
  // Atualizar aqui sempre que adicionar novas colunas.
  //
  // Total pago ao elenco, Taxa de conversão, Deduções e Capítulos reexibidos
  // são do próprio conexo desde a 1.3.0 e caem em MANUTENCAO_CONEXOS — os ids
  // continuam os de quando eram de produto, contrato e reexibição.
  //
  const nativeMeta = useMemo<NativeColumnMeta[]>(() => {
    const ENTIDADE_BY_PREFIX: Array<[RegExp, EntidadeVinculada]> = [
      [
        /^(produto|tipoObra|numeroCapitulos|dataInicioGravacao|dataFimGravacao|dataInicioExibicao|dataFimExibicao)$/,
        "PRODUTO",
      ],
      [
        /^(numeroContrato|numeroContratoSUse|contratante|contratada|interveniente|contratoSaTipo|contratoSaInicioVigencia|contratoSaTerminoVigencia|dataAssinatura|contratoSaIndice|contratoSaPais|contratoSaPercReexibicao|contratoSaPercReexibicaoParcial|contratoSaObservacoes)$/,
        "CONTRATO",
      ],
      [/^(participante)$/, "PESSOA"],
      [/^(funcao|considerarFuncao|papel)$/, "ELENCO"],
      [
        /^(contratoVendaInstrumento|contratoVendaNumeroSUse|contratoVendaTipo|contratoVendaInicioVigencia|contratoVendaTerminoVigencia|contratoVendaPais|moeda|contratoVendaPercVenda|contratoVendaPercVendaParcial|contratoVendaObservacoes)$/,
        "LICENCIAMENTO",
      ],
      [/^(dataReexibicao)$/, "REEXIBICAO"],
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
      .filter((coluna) => !coluna.id.startsWith("cf:"))
      .map<NativeColumnMeta>((coluna) => {
        const entidade =
          ENTIDADE_BY_PREFIX.find(([re]) => re.test(coluna.id))?.[1] ?? "MANUTENCAO_CONEXOS";
        const type = TYPE_MAP[coluna.type] ?? "texto";
        return {
          id: coluna.id,
          technicalName: coluna.id,
          // O nome ORIGINAL, e não o renomeado: é o que o gerenciador mostra
          // como "voltar ao nome original" e o que decide se o rótulo mudou.
          defaultLabel: coluna.headerPadrao ?? coluna.header,
          type,
          entidade,
          defaultMaxLength:
            type === "texto" ? 255 : type === "numero" || type === "valor" ? 18 : undefined,
          defaultSticky: coluna.sticky ?? false,
        };
      });
  }, [allColumns]);

  // ── LAYOUT DAS COLUNAS: é da VISÃO ────────────────────────────────────────
  //
  // Visibilidade, ordem, fixação e largura eram preferências de cada usuário:
  // o admin arrumava a grade para si e os outros continuavam vendo outra coisa
  // — a mesma coluna fora do lugar, ou sumida, conforme quem olhava. Agora o
  // layout é o da VISÃO em uso:
  //
  //   • visão do SISTEMA (a Padrão, para quem não aplicou outra): igual para
  //     todos e NÃO muda pela grade. Qualquer alteração de coluna fica pendente
  //     e o diálogo pede o nome de uma visão nova, que nasce com ela.
  //   • visão PESSOAL: a alteração vale na hora e a visão fica "(alterada)" até
  //     "Salvar alterações".
  //
  // O NOME da coluna fica fora disto: é da coluna, vale para todos.

  /** A última visão aplicada (id). Sobrevive ao F5: é onde a grade reabre. */
  const [visaoAtualId, setVisaoAtualId] = usePreferenciaPersistida<string | null>(
    STORAGE_VISAO_ATUAL,
    null,
  );
  /**
   * Como a visão estava quando foi aplicada — o nome sozinho MENTIRIA: quem
   * aplica "Elenco 2026" e depois mexe num filtro não está mais vendo aquela
   * visão. Com o retrato dá para dizer "· alterada".
   */
  const [aplicadaComo, setAplicadaComo] = useState<string | null>(null);
  /** Alterações de coluna ainda não salvas, na visão que a pessoa pode alterar. */
  const [edicao, setEdicao] = useState<LayoutColunas | null>(null);
  /** Alteração numa visão que a pessoa NÃO pode alterar, esperando virar visão nova. */
  const [pendente, setPendente] = useState<LayoutColunas | null>(null);
  /** Gerenciador de colunas aberto — controlado daqui para poder fechá-lo. */
  const [gerenciadorAberto, setGerenciadorAberto] = useState(false);

  const visaoPadraoSistema = useMemo(
    () => visoesSistema.find((visao) => visao.padrao) ?? null,
    [visoesSistema],
  );

  // ── Quem pode o quê (espelho da regra do servidor, `visoes-actions.ts`) ────
  // Criar: quem gerencia colunas. Alterar/apagar: quem criou, ou administrador.
  // O servidor confere de novo; aqui é só para a tela não oferecer o que ele
  // vai recusar.
  const podeCriarVisao = has("conexos.salvar_visao");
  const ehAdministrador = has("administracao.acessar");
  const podeAlterarVisao = useCallback(
    (visao: { criadoPor: string | null }) =>
      ehAdministrador || (!!user?.username && visao.criadoPor === user.username),
    [ehAdministrador, user?.username],
  );

  /** A visão em uso, se ela ainda existir. Sem nenhuma, vale a inicial. */
  const visaoEmUso = useMemo(() => {
    if (!visaoAtualId) return null;
    const visao = visoesSistema.find((candidata) => candidata.id === visaoAtualId);
    return visao ? { ...visao, layout: layoutDaVisao(visao) } : null;
  }, [visaoAtualId, visoesSistema]);

  /** O que o botão "Visões" anuncia: a visão em uso, ou a inicial. */
  const visaoAtual = useMemo(
    () =>
      visaoEmUso
        ? { id: visaoEmUso.id, nome: visaoEmUso.nome }
        : visaoPadraoSistema
          ? { id: visaoPadraoSistema.id, nome: visaoPadraoSistema.nome }
          : null,
    [visaoEmUso, visaoPadraoSistema],
  );

  /**
   * A visão na tela está TRAVADA para esta pessoa? Travada = não há visão
   * aplicada (vale a inicial ou o layout do sistema), ou é de outra pessoa e
   * ela não é administradora. Mexer nas colunas de uma visão travada não a
   * altera: pede para salvar como visão nova.
   */
  const visaoTravada = !visaoEmUso || !podeAlterarVisao(visaoEmUso);

  /**
   * O layout de quem não tem visão NENHUMA: o padrão do sistema, a visão
   * "Todos os itens" da homologação (1.4.19, `layout-padrao.ts`). Até a 1.4.18
   * era só a coluna ID. É o ponto de partida — cada um monta a sua visão a
   * partir dele. Coluna que não está na lista padrão (uma coluna de usuário
   * criada depois, por exemplo) começa oculta.
   *
   * ⚠️ O mapa marca TODAS as colunas, explicitamente. Numa visão, coluna sem
   * registro no mapa conta como VISÍVEL (é o que faz coluna nova aparecer nas
   * visões que já existem); se este padrão fosse só `{ id: true }`, a primeira
   * visão criada a partir dele nasceria com todas as colunas à mostra.
   */
  const layoutSemVisao = useMemo<LayoutColunas>(
    () => ({
      ...LAYOUT_VAZIO,
      ...(() => {
        const padrao = layoutPadraoConexos();
        return {
          colOrder: padrao.colOrder,
          colPinned: padrao.colPinned,
          visibleCols: Object.fromEntries(
            allColumns.map((coluna) => [
              coluna.id,
              coluna.id === "id" || padrao.visibleCols[coluna.id] === true,
            ]),
          ),
        };
      })(),
    }),
    [allColumns],
  );

  const layoutDaVisaoAtual = useMemo(
    () =>
      visaoEmUso?.layout ??
      (visaoPadraoSistema ? layoutDaVisao(visaoPadraoSistema) : layoutSemVisao),
    [visaoEmUso, visaoPadraoSistema, layoutSemVisao],
  );
  /** O layout na tela: a edição não salva, se houver; senão o da visão. */
  const layout = edicao ?? layoutDaVisaoAtual;
  const visibleColsBase = layout.visibleCols;
  const colOrder = layout.colOrder;
  const colPinned = layout.colPinned;

  /**
   * TODA alteração de coluna passa por aqui — visibilidade, ordem, fixação e
   * largura, pelo gerenciador, pelo cabeçalho ou pelo "Todas/Nenhuma".
   *
   * Visão travada + quem pode criar: pede o nome de uma visão nova. Visão
   * travada + quem NÃO pode criar: a mudança vale só na tela dele, como ajuste
   * temporário ("(alterada)"), e some ao trocar de visão — ele não tem onde
   * gravá-la, e bloquear até o arrastar de uma largura seria só atrapalhar.
   */
  const alterarLayout = (patch: Partial<LayoutColunas>) => {
    const proximo = { ...layout, ...patch };
    if (visaoTravada && podeCriarVisao) {
      setPendente(proximo);
      setSaveViewName("");
      setSaveViewOpen(true);
      return;
    }
    setEdicao(proximo);
  };

  // ── ABERTURA: migração + reabrir a última visão ───────────────────────────
  //
  // Roda UMA vez, quando as preferências e as visões já chegaram (antes disso
  // não dá para distinguir "não tem" de "ainda não carregou").
  //
  // Migração (uma vez por usuário, no servidor — `migrarVisoesDoUsuario`): as
  // visões PESSOAIS que existiam viram compartilhadas. E a configuração antiga
  // de colunas (visíveis, fixadas, larguras, escondidas pelo gerenciador) vira a
  // "Minha visão", já aplicada — ninguém perde o que montou. Esta tela só monta
  // o layout dessa "Minha visão", porque é a única que conhece todas as colunas.
  const prefsReady = usePreferencesReady();
  const [visibleColsAntigo] = usePreferenciaPersistida<Record<string, boolean>>(STORAGE_COLS, {});
  const [colPinnedAntigo] = usePreferenciaPersistida<Record<string, boolean>>(STORAGE_PINNED, {});
  const [gridAntigo] = usePreferenciaPersistida<{
    larguras?: Record<string, number>;
    // Formato antigo: lista de ids = soma. Ver `lerTotalizadas` na DataTable.
    totalizadas?: Record<string, Agregado> | string[];
  }>(STORAGE_GRID, {});
  const [layoutMigrado] = usePreferenciaPersistida<boolean>(LAYOUT_MIGRADO, false);
  const [visoesMigradas, setVisoesMigradas] = usePreferenciaPersistida<boolean>(
    VISOES_COMPARTILHADAS,
    false,
  );
  const aberturaFeitaRef = useRef(false);
  useEffect(() => {
    if (aberturaFeitaRef.current || !prefsReady || !visoesCarregadas) return;
    aberturaFeitaRef.current = true;

    void (async () => {
      let idInicial = visaoAtualId;
      let lista = visoesSistema;

      if (!visoesMigradas) {
        let minhaVisao: (LayoutColunas & { filters: Record<string, never> }) | null = null;
        if (!layoutMigrado) {
          // Colunas escondidas pelo gerenciador (o override por usuário) somam às
          // do mapa de visibilidade — eram duas fontes, e as duas escondiam.
          const escondidasNoGerenciador = Object.fromEntries(
            Object.entries(columnsCfg.overrides)
              .filter(([, override]) => override.visible === false)
              .map(([chave]) => [chave, false]),
          );
          const temVisibilidade =
            Object.keys(visibleColsAntigo).length > 0 ||
            Object.keys(escondidasNoGerenciador).length > 0;
          const temFixacao = Object.keys(colPinnedAntigo).length > 0;
          const temLargura = Object.keys(gridAntigo.larguras ?? {}).length > 0;
          // O formato antigo aceitava uma LISTA de ids, que valia como soma.
          const totaisAntigos: Record<string, Agregado> = Array.isArray(gridAntigo.totalizadas)
            ? Object.fromEntries(gridAntigo.totalizadas.map((id) => [id, "soma" as Agregado]))
            : (gridAntigo.totalizadas ?? {});
          const temTotais = Object.keys(totaisAntigos).length > 0;
          if (temVisibilidade || temFixacao || temLargura || temTotais) {
            const base = visaoPadraoSistema ? layoutDaVisao(visaoPadraoSistema) : layoutSemVisao;
            minhaVisao = {
              filters: {},
              visibleCols: migrarChavesUnificadas({
                ...(Object.keys(visibleColsAntigo).length > 0
                  ? visibleColsAntigo
                  : base.visibleCols),
                ...escondidasNoGerenciador,
              }),
              colOrder: base.colOrder,
              colPinned: temFixacao ? colPinnedAntigo : base.colPinned,
              larguras: temLargura ? (gridAntigo.larguras ?? {}) : base.larguras,
              // Os totalizadores que a pessoa já tinha entram na visão dela.
              // Sem isto, migrar apagaria o rodapé que ela montou — calado, que
              // é o pior jeito de perder configuração.
              totalizadores: temTotais ? totaisAntigos : base.totalizadores,
            };
          }
        }
        try {
          const { migrarVisoesDoUsuario } = await import("@/lib/admin/visoes-actions");
          const resultado = await migrarVisoesDoUsuario({
            data: { gridId: GRID_CONEXOS, minhaVisao },
          });
          // O servidor já gravou as marcas e a visão em uso; o espelho local
          // acompanha para esta aba não repetir a migração.
          setVisoesMigradas(true);
          idInicial = resultado.visaoAtual;
          setVisaoAtualId(resultado.visaoAtual);
          lista = await recarregarVisoes();
        } catch {
          // Falhou? Tenta de novo na próxima abertura; a grade segue no layout
          // do sistema enquanto isso.
        }
      }

      // Reabre na última visão aplicada (ou na inicial), com os filtros dela.
      const inicial =
        (idInicial && lista.find((visao) => visao.id === idInicial)) || visaoPadraoSistema;
      if (idInicial && inicial?.id !== idInicial) setVisaoAtualId(null); // foi apagada
      if (!inicial) return;
      const filtrosDaVisao = inicial.filters as Record<string, FilterValue | undefined>;
      setAplicadaComo(retrato(filtrosDaVisao, layoutDaVisao(inicial)));
      if (Object.keys(filtrosDaVisao).length === 0) return;
      // Não sobrescreve filtro que o usuário já tenha aplicado nesta sessão.
      setFilters((atuais) => (Object.keys(atuais).length > 0 ? atuais : filtrosDaVisao));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefsReady, visoesCarregadas]);

  const toggleCol = (id: string, visivel: boolean) =>
    alterarLayout({ visibleCols: { ...layout.visibleCols, [id]: visivel } });

  // Várias de uma vez ("Todas"/"Nenhuma" do gerenciador): uma alteração só —
  // senão a Padrão pediria uma visão nova por coluna.
  const toggleCols = (ids: string[], visivel: boolean) => {
    const next = { ...layout.visibleCols };
    for (const id of ids) next[id] = visivel;
    alterarLayout({ visibleCols: next });
  };

  // Reordena colunas a partir de uma lista densa de ids (1..N) vinda do
  // gerenciador de colunas ou do arraste no cabeçalho. "id" fica sempre
  // primeiro e não entra na lista.
  const reorderColumns = (orderedNonIdKeys: string[]) => {
    const next: Record<string, number> = {};
    orderedNonIdKeys.forEach((id, idx) => {
      next[id] = idx + 1;
    });
    alterarLayout({ colOrder: next });
  };

  // Lista completa de chaves de coluna (nativas + custom, incl. ocultas) na
  // MESMA ordem do grid — fonte única de verdade passada ao gerenciador de
  // colunas, garantindo que a ordem exibida lá bata com a tela.
  const managedColumnKeys = useMemo(() => {
    const keys = [
      ...nativeMeta.map((meta) => meta.id),
      ...columnsCfg.custom.map((coluna) => `cf:${coluna.technicalName}`),
    ];
    const rank = (chave: string) =>
      chave === "id"
        ? -Infinity
        : colOrder[chave] !== undefined
          ? colOrder[chave]
          : chave === "origemDespesa"
            ? -Number.MAX_SAFE_INTEGER
            : Infinity;
    return keys
      .map((key, idx) => ({ key, idx }))
      .sort((itemA, itemB) => {
        const diferenca = rank(itemA.key) - rank(itemB.key);
        return diferenca !== 0 ? diferenca : itemA.idx - itemB.idx;
      })
      .map((item) => item.key);
  }, [nativeMeta, columnsCfg.custom, colOrder]);

  const toggleColPin = (id: string, pinned: boolean) =>
    alterarLayout({ colPinned: { ...layout.colPinned, [id]: pinned } });

  // Arrastar no cabeçalho. Parte da MESMA lista ordenada que o gerenciador usa
  // (`managedColumnKeys`, com a regra da "Origem" logo após o ID), para as duas
  // formas de reordenar concordarem sobre onde cada coluna está.
  const handleColumnReorder = (fromId: string, toId: string) => {
    const sorted = managedColumnKeys.filter((id) => id !== "id");
    const fromIdx = sorted.indexOf(fromId);
    const toIdx = sorted.indexOf(toId);
    if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return;
    sorted.splice(fromIdx, 1);
    sorted.splice(toIdx, 0, fromId);
    reorderColumns(sorted);
  };

  /** Rótulo atual de uma coluna, para o "editando Papel" da presença. */
  const rotuloDaColuna = (colId: string) =>
    allColumns.find((coluna) => coluna.id === colId)?.header ?? colId;

  // Uma fonte só: o layout da visão. O override por usuário (`visible` do
  // gerenciador) deixou de valer — escondia colunas por fora da visão.
  const isVisible = (id: string) => visibleColsBase[id] !== false;

  // ── COLUNAS OCULTAS POR MIM (1.1.7) ───────────────────────────────────────
  // Uma camada POR CIMA da visão: esconder pelo botão direito não altera a
  // visão, não a marca como "(alterada)" e não pede para salvar uma nova.
  // Lembrada por usuário e por visão — trocar de visão traz as ocultas dela.
  const [ocultasPorVisao, setOcultasPorVisao] = usePreferenciaPersistida<Record<string, string[]>>(
    "conexos:ocultas:v1",
    {},
  );
  const chaveOcultas = visaoAtualId ?? "__sem-visao__";
  const ocultasAtuais = ocultasPorVisao[chaveOcultas] ?? SEM_OCULTAS;
  const definirOcultas = (ids: string[]) =>
    setOcultasPorVisao((anteriores) => ({ ...anteriores, [chaveOcultas]: ids }));

  const columns = useMemo(
    () =>
      allColumns
        .filter((coluna) => isVisible(coluna.id))
        .map((coluna) => ({
          ...coluna,
          sticky:
            colPinned[coluna.id] !== undefined ? colPinned[coluna.id] : (coluna.sticky ?? false),
        }))
        .sort((colunaA, colunaB) => {
          // "id" sempre primeiro; "Origem" logo em seguida por padrão (a menos
          // que o usuário a reordene explicitamente); demais seguem colOrder.
          const rank = (coluna: ColumnDef<ConexoRow>) =>
            coluna.id === "id"
              ? -Infinity
              : colOrder[coluna.id] !== undefined
                ? colOrder[coluna.id]
                : coluna.id === "origemDespesa"
                  ? -Number.MAX_SAFE_INTEGER
                  : Infinity;
          return rank(colunaA) - rank(colunaB);
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allColumns, visibleColsBase, colOrder, colPinned],
  );

  const visibleColIds = useMemo(() => columns.map((coluna) => coluna.id), [columns]);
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

  /** Linhas da grade pelo ID, ignorando filtro e página — com as colunas visíveis. */
  const buscarLinhasPorId = async (ids: string[]): Promise<ConexoRow[]> => {
    const extras: ConexoRow[] = [];
    for (let i = 0; i < ids.length; i += 2000) {
      const lote = ids.slice(i, i + 2000);
      const res = (await listConexosPage({
        data: {
          page: 0,
          pageSize: lote.length,
          withMeta: false,
          ids: lote,
          search: "",
          sort: null,
          filters: {},
          customColTypes,
          totalizadores: {},
          cols: visibleColsRef.current,
        },
      })) as PageRes;
      extras.push(...decodificar(res));
    }
    return extras;
  };

  // Gravação de célula: `gravar-celula.ts` (o quê vai para onde) e
  // `use-edicao-celula.ts` (uma ou várias células, conflito, recarga) — 1.2, #30.
  const edicaoCelula = useEdicaoCelula({
    rows,
    contexto: { moedas, colunasUsuario: columnsCfg.custom },
    buscarLinhasPorId,
    scheduleRefetch,
  });
  /**
   * As células "Participante" (1.3.0) e "Contratado e/ou favorecido" (1.4.13) não
   * gravam: abrem a troca, que pede o motivo e vale só para o conexo. Colar ou
   * desfazer nelas não troca ninguém — a troca precisa do motivo, e por isso passa
   * pelo diálogo.
   */
  const onCellEdit = async (rowId: string, colId: string, value: string) => {
    if (colId !== "participante" && colId !== "contratada") {
      return edicaoCelula.onCellEdit(rowId, colId, value);
    }
    if (!value) return;
    setPedidoTroca({
      conexoIds: [rowId],
      alvo: colId === "participante" ? "PARTICIPANTE" : "CONTRATADO",
      pessoaId: value,
      pessoaNome: pessoasEscolha.find((pessoa) => pessoa.id === value)?.nome,
    });
  };
  const aoDesfazer = () => setClipboard([]);
  /**
   * `desfazendo` (1.4.31) vem da DataTable no Ctrl+Z: o lote leva o valor
   * sobrescrito (`antes`), e o servidor aceita pôr de volta um cadastro hoje
   * inativo ou um valor da carga fora da regra.
   */
  const onCellsEdit = async (
    edits: { rowId: string; colId: string; value: string }[],
    opcoes?: { desfazendo?: boolean },
  ) => {
    const desfazendo = opcoes?.desfazendo ?? false;
    const resto = edits.filter(
      (alteracao) => alteracao.colId !== "participante" && alteracao.colId !== "contratada",
    );
    if (resto.length < edits.length)
      toast.info(
        'Participante e contratado não são trocados por colar nem por desfazer: use "Trocar participante…" ou "Trocar contratado…".',
      );
    return resto.length ? edicaoCelula.onCellsEdit(resto, { desfazendo }) : { conflitos: 0 };
  };

  /**
   * Valores da coluna para a lista do filtro (1.1.7), com a busca e os filtros
   * das OUTRAS colunas que estão valendo na grade.
   */
  const carregarValores = useCallback(
    (colId: string, busca: string, previa?: FilterValue, offset?: number) => {
      const consulta = lastQueryRef.current;
      const filtros = Object.fromEntries(
        Object.entries(consulta?.filters ?? {}).filter(([, filtro]) => !!filtro),
      ) as Record<string, FilterValue>;
      return listarValoresColuna({
        data: {
          colId,
          busca,
          previa,
          offset,
          search: consulta?.search ?? "",
          sort: null,
          filters: filtros,
          customColTypes,
        },
      });
    },
    [customColTypes],
  );

  // Endereço da célula na barra de valor — o "B7" do Excel. `produto` e
  // `participante` podem faltar quando a coluna está oculta (a página só traz
  // as colunas visíveis), e aí o detalhe mostra o que houver.
  const modoPlanilha = useMemo(
    () => ({
      descreverLinha: (linha: ConexoRow) => ({
        titulo: /^\d+$/.test(linha.id)
          ? `Conexo ${Number(linha.id).toLocaleString("pt-BR")}`
          : "Conexo",
        detalhe: [linha.produto, linha.participante].filter(Boolean).join(" · ") || undefined,
      }),
      acoesDaCelula: acoesDeAbaDaCelula,
    }),
    [],
  );

  // ── MEMÓRIA DE CÁLCULO (RF007) ────────────────────────────────────────────
  // Duplo clique numa célula calculada (ou o botão da barra de valor) abre a
  // conta daquela linha, com os números
  // reais. Os insumos vêm do servidor porque a grade só carrega as colunas
  // visíveis — os operandos podem não estar em tela.
  const [memoria, setMemoria] = useState<{
    colId: string;
    titulo: string;
    carregando: boolean;
    dados: MemoriaCalculo | null;
    erro?: string;
  } | null>(null);

  const abrirMemoriaCalculo = useCallback(async (rowId: string, colId: string) => {
    const formula = formulaDe(colId);
    if (!formula) return;
    setMemoria({ colId, titulo: formula.titulo, carregando: true, dados: null });
    try {
      const insumos = await getInsumosCalculo({ data: { id: rowId } });
      if (!insumos) {
        setMemoria({
          colId,
          titulo: formula.titulo,
          carregando: false,
          dados: null,
          erro: "Conexo não encontrado.",
        });
        return;
      }
      setMemoria({
        colId,
        titulo: formula.titulo,
        carregando: false,
        dados: memoriaDe(colId, insumos),
      });
    } catch {
      setMemoria({
        colId,
        titulo: formula.titulo,
        carregando: false,
        dados: null,
        erro: "Não foi possível carregar os insumos do cálculo.",
      });
    }
  }, []);

  // ── EXPORTAÇÃO XLS ────────────────────────────────────────────────────────
  //
  // Dois propósitos, dois arquivos. Quem decide inclusão x atualização na
  // reimportação é a coluna ID, e antes o mesmo arquivo trazia as duas coisas:
  // linhas reais com ID e dez linhas vazias no rodapé. Agora a intenção é
  // escolhida no menu.
  //
  //   "dados"  — as linhas do filtro atual, com ID, sem linha em branco.
  //   "modelo" — nenhuma linha, nenhuma coluna calculada, sem proteção.
  //
  const paraExportCol = (coluna: ColumnDef<ConexoRow>): ExportCol => ({
    id: coluna.id,
    header: coluna.header,
    // Variação vai para a planilha como PERCENTUAL (2,32 = 2,32%) desde a
    // 1.1.12 — o mesmo número que a grade mostra e que as duas importações
    // leem (e dividem por 100 para gravar a fração). Da 1.1.5 à 1.1.11 ia a
    // fração. O valor da grade já é o percentual exato (`c.variacao * 100` em
    // DECIMAL, no servidor).
    getValue: coluna.accessor,
    editable: coluna.editable === true,
    computed: coluna.computed === true,
    type: coluna.type,
  });

  // Linhas por bloco na EXPORTAÇÃO (1.4.26). O servidor recusa resposta acima
  // de 32 MB, e com a carga de 168 mil conexos e 77 colunas visíveis um bloco
  // de 20 mil linhas passava disso: a exportação parava no primeiro bloco, com
  // erro 500, sem aviso nenhum na tela. Medido nessa base, 20 mil linhas com
  // todas as colunas dão mais de 32 MB; 5 mil ficam com folga.
  const EXPORTAR_BLOCO = 5000;
  const exportarPlanilha = async (modo: ModoExport = "dados") => {
    const hoje = new Date().toISOString().slice(0, 10);

    const visiveis = columns.map(paraExportCol);
    const universo = allColumns.map(paraExportCol);

    // O modelo não leva dado nenhum — nem vale ir ao servidor buscar linha.
    if (modo === "modelo") {
      await downloadConexosXLSX(
        `modelo-conexos-${hoje}.xlsx`,
        [],
        comNomeDePessoa(colunasDoModelo(visiveis, universo), universo),
        "modelo",
      );
      return;
    }

    const cleanFilters = Object.fromEntries(
      Object.entries(filters).filter(([, filtro]) => !!filtro),
    ) as Record<string, FilterValue>;
    // Busca todas as linhas do filtro em blocos (mesmo motivo do "Todos":
    // um único JSON com centenas de milhares de linhas estoura o limite de
    // tamanho de string do V8).
    const base = {
      search: busca,
      sort,
      filters: cleanFilters,
      customColTypes,
      // A exportação não usa a barra de totais: agregar aqui seria uma conta
      // por bloco baixado, sem ninguém para ler o resultado.
      totalizadores: {} as Record<string, Agregado>,
      // A planilha leva exatamente as colunas visíveis — não adianta o servidor
      // calcular as demais.
      cols: visibleColsRef.current,
    };

    // Exportação grande vai para o SERVIDOR, em segundo plano (1.4.27): montar
    // a planilha aqui custa uns 39 MB de memória por mil linhas, e a base
    // inteira não termina. A pessoa continua usando o sistema e é avisada
    // quando o arquivo fica pronto (`exportacao-cliente.ts`).
    if (pageData.total > EXPORTAR_NO_NAVEGADOR_ATE) {
      await iniciarExportacaoConexos({
        data: {
          colunas: comNomeDePessoa(visiveis, universo).map((coluna) => ({
            id: coluna.id,
            header: coluna.header,
            editable: coluna.editable,
            computed: coluna.computed,
            type: coluna.type,
          })),
          search: busca,
          sort,
          filters: cleanFilters,
          customColTypes,
        },
      });
      acompanharExportacoes();
      return;
    }

    const data: ConexoRow[] = [];
    for (let chunk = 0; ; chunk++) {
      const res = (await listConexosPage({
        data: { ...base, page: chunk, pageSize: EXPORTAR_BLOCO, withMeta: false },
      })) as PageRes;
      // Laço, não spread: `push(...20k)` passa 20 mil ARGUMENTOS e raspa o
      // limite de pilha do V8.
      for (const linha of decodificar(res)) data.push(linha);
      if (res.rows.length < EXPORTAR_BLOCO) break;
    }
    await downloadConexosXLSX(
      `conexos-${hoje}.xlsx`,
      data,
      comNomeDePessoa(visiveis, universo),
      "dados",
    );
  };
  /** A exportação, com aviso quando falha (1.4.26): antes o erro ia só para o console. */
  const exportar = async (modo: ModoExport = "dados") => {
    try {
      await exportarPlanilha(modo);
    } catch (err) {
      console.error("[conexos] falha ao exportar:", err);
      toast.error(
        `Não foi possível exportar a planilha. ${err instanceof Error ? err.message : ""}`.trim(),
      );
    }
  };

  // ── IMPORTAÇÃO XLS ────────────────────────────────────────────────────────
  // Cronômetro (diagnóstico): tempo de leitura da planilha e de listConexos,
  // exibidos junto do tempo de aplicar no toast final.
  const importTimingRef = useRef({ readMs: 0, listMs: 0 });
  // Arquivo da carga (nome e tamanho) e de qual carga ele é. Até a 1.1.14
  // guardava também os BYTES, que o navegador reenviava no fim para a
  // Auditoria; desde a 1.1.15 quem guarda a planilha é o servidor, no envio.
  //
  // ⚠️ NÃO calcule o hash aqui. Havia um `sha256Hex` por `crypto.subtle`, que só
  // existe em CONTEXTO SEGURO (HTTPS ou localhost). Na instalação do cliente,
  // acessada por `http://servidor:3000`, `crypto.subtle` é `undefined` e a
  // chamada estourava ANTES do upload — derrubando toda a importação com a
  // mensagem genérica de "falha ao enviar". Em dev nunca aparecia, porque
  // `http://localhost` é contexto seguro. E o hash nem era usado: quem grava a
  // impressão digital da carga é o servidor, em `enviarPlanilhaImportacao`.
  const importFileRef = useRef<{
    name: string;
    size: number;
    /** De qual carga é este arquivo — preenchido quando o resumo chega. */
    importId?: string;
  } | null>(null);
  const handleImportFile = async (evento: React.ChangeEvent<HTMLInputElement>) => {
    const file = evento.target.files?.[0];
    if (!file) return;
    evento.target.value = "";

    // Recusa AQUI, antes de subir megabytes para o servidor só para ele falhar
    // na abertura. O caso real é o .xls antigo: o usuário exporta do sistema
    // legado, escolhe o arquivo, espera o envio e recebe um erro que não
    // menciona o formato. Esta mensagem diz o que fazer.
    if (!/\.xlsx$/i.test(file.name)) {
      const ext = file.name.includes(".") ? (file.name.split(".").pop() ?? "").toLowerCase() : "";
      toast.error(
        `"${file.name}" não é um arquivo .xlsx` +
          (ext ? ` (é .${ext})` : "") +
          ". A importação lê apenas planilhas do Excel no formato .xlsx — abra o " +
          "arquivo no Excel e use Salvar como → Pasta de Trabalho do Excel (.xlsx).",
        { duration: 15000 },
      );
      return;
    }

    // O andamento do envio e da leitura aparece no cartão de importação
    // (1.1.15); antes era um aviso "Enviando…" parado durante minutos.
    setConclusaoImport(null);
    setEnvioImport({ nome: file.name, tamanho: file.size, enviados: 0 });
    try {
      // A planilha vai INTEIRA para o servidor, que a lê em streaming direto
      // para uma área de staging no banco. Antes ela era aberta aqui no
      // navegador com o modelo de objetos do ExcelJS, que custa 25–29 KB por
      // linha: 200 mil linhas pediam ~5,9 GB e derrubavam a aba (teto ~4 GB).
      // Agora o pico do servidor fica em ~460 MB, independentemente do volume,
      // e o que volta é só um resumo de alguns kilobytes.
      importFileRef.current = { name: file.name, size: file.size };

      const t0 = performance.now();
      // A barra só anda de 1 em 1%: o `onprogress` dispara a cada pedaço, e
      // um re-render da tela inteira por pedaço pesaria à toa.
      let ultimoPct = -1;
      const resumo = await enviarPlanilhaComProgresso(file, (enviados) => {
        const pct = file.size ? Math.floor((enviados / file.size) * 100) : 100;
        if (pct === ultimoPct) return;
        ultimoPct = pct;
        setEnvioImport((anterior) => (anterior ? { ...anterior, enviados } : anterior));
      });
      const readMs = performance.now() - t0;
      importTimingRef.current = { readMs, listMs: 0 };
      console.log(`[import] envio + leitura no servidor: ${(readMs / 1000).toFixed(1)}s`);

      setEnvioImport(null);

      if (resumo.erro) {
        toast.error(resumo.erro);
        // `importId` vazio = a trava estava tomada e NENHUMA carga chegou a ser
        // criada. Não há staging para descartar, e pedir o cancelamento de um id
        // vazio só produziria uma chamada inútil.
        if (resumo.importId) await cancelarImportacao({ data: { importId: resumo.importId } });
        else void recarregarTrava();
        return;
      }
      // ID informado que não existe no banco deixou de ser erro: a linha é
      // INCLUÍDA preservando aquele número, que é o que a carga histórica
      // precisa. Informa, não alarma — quem alarma é o aviso de atualização,
      // logo adiante, porque ali sim há dado sendo sobrescrito.
      if (resumo.inclusoesComId > 0) {
        toast.info(
          `${resumo.inclusoesComId.toLocaleString("pt-BR")} linha(s) trazem ID que ainda não ` +
            `existe: serão INCLUÍDAS com esse mesmo ID.`,
          { duration: 12000 },
        );
      }
      if (resumo.totalLinhas === 0) {
        toast.info("Nenhuma linha encontrada na planilha.");
        await cancelarImportacao({ data: { importId: resumo.importId } });
        return;
      }
      importFileRef.current.importId = resumo.importId;
      setImportResumo(resumo);
      setEtapaImport(temEtapaLayout(resumo.layout) ? "layout" : "conferencia");
      setImportDialogOpen(true);
    } catch (err) {
      setEnvioImport(null);
      void recarregarTrava();
      console.error("[import] falha ao processar planilha:", err);
      // O detalhe VAI para a tela de propósito. Sem ele, qualquer falha aqui —
      // arquivo, rede, permissão, banco — vira a mesma frase, e quem está na
      // instalação do cliente não tem como saber qual das quatro aconteceu sem
      // abrir o log do servidor.
      const detalhe = err instanceof Error ? err.message : String(err ?? "");
      toast.error(
        "Falha ao enviar a planilha para o servidor. Verifique o arquivo e tente novamente." +
          (detalhe ? ` (detalhe: ${detalhe})` : ""),
      );
    }
  };

  /**
   * Descarta uma carga (a própria, ainda não aplicada) e solta a trava.
   * O servidor recusa o resto — `ok: false` é "não havia o que cancelar", e
   * aí não há o que anunciar.
   */
  const descartarCarga = async (importId: string) => {
    try {
      const resultado = await cancelarImportacao({ data: { importId } });
      if (resultado.ok) toast.info("Importação cancelada. Nenhum dado foi alterado.");
    } catch (err) {
      console.error("[import] falha ao cancelar:", err);
      toast.error(
        "Não foi possível cancelar a importação. Ela será liberada sozinha em até " +
          "15 minutos, ou por um administrador em Administração → Importação.",
      );
    } finally {
      void recarregarTrava();
    }
  };

  /**
   * Toda saída da conferência passa por aqui: X, "Cancelar" e o
   * `onOpenChange` do diálogo. Antes fechar só ESCONDIA a tela — a carga e a
   * trava ficavam no servidor, sem caminho de volta, e o sistema inteiro
   * ficava sem importar por até 15 minutos (homologação da 1.1.2).
   */
  const encerrarConferencia = async () => {
    if (importApplying) return;
    const id = importResumo?.importId;
    setImportDialogOpen(false);
    setImportResumo(null);
    importFileRef.current = null;
    if (id) await descartarCarga(id);
  };

  /**
   * Reabre a conferência da PRÓPRIA carga que ficou pendente (F5, aba que
   * caiu, navegador fechado). O resumo é remontado no servidor a partir do
   * staging; a planilha não é reenviada.
   */
  const retomarConferencia = async () => {
    const id = travaImport?.importId;
    if (!id) return;
    const tid = toast.loading("Retomando a conferência…");
    try {
      const resumo = await retomarImportacao({ data: { importId: id } });
      toast.dismiss(tid);
      if (resumo.erro) {
        toast.error(resumo.erro);
        void recarregarTrava();
        return;
      }
      // O arquivo em memória só vale se for DESTA carga. Depois de um F5 ele
      // não existe: a carga segue, só não leva a planilha anexada.
      if (importFileRef.current?.importId !== id) {
        importFileRef.current = null;
        toast.info(
          "Conferência retomada. Como a página foi recarregada, a planilha não será " +
            "anexada à Auditoria — o nome e a impressão digital do arquivo continuam registrados.",
        );
      }
      setImportResumo(resumo);
      setEtapaImport(temEtapaLayout(resumo.layout) ? "layout" : "conferencia");
      setImportDialogOpen(true);
    } catch (err) {
      toast.dismiss(tid);
      console.error("[import] falha ao retomar:", err);
      const detalhe = err instanceof Error ? err.message : String(err ?? "");
      toast.error(
        "Não foi possível retomar a conferência." + (detalhe ? ` (detalhe: ${detalhe})` : ""),
      );
    }
  };

  const handleImportConfirm = async () => {
    if (!importResumo) return;
    setImportApplying(true);
    const t0 = performance.now();
    try {
      // Toda a aplicação acontece NO SERVIDOR, a partir do staging: pessoas,
      // lookups, contratos, produtos (com elenco/licenciamentos/reexibições) e
      // conexos. Antes isto eram ~790 linhas que montavam tudo em memória aqui
      // — inviável no volume que a carga real tem.
      const importId = importResumo.importId;
      const disparo = await aplicarImportacao({ data: { importId } });

      if (!disparo.ok) {
        setImportApplying(false);
        toast.error(disparo.recusa ?? "Não foi possível aplicar a importação.");
        return;
      }

      // A aplicação roda em SEGUNDO PLANO no servidor (1.1.13): aqui só se
      // acompanha. Uma falha de rede numa consulta não decide nada — a
      // próxima tenta de novo; quem decide é o status gravado no banco.
      //
      // O diálogo FECHA aqui (1.1.15): quem importou acompanha pelo mesmo
      // cartão flutuante que os outros veem, e a tela fica livre durante os
      // vinte minutos de uma carga grande. Antes ficava presa no diálogo, com
      // uma barra fina no rodapé.
      setImportDialogOpen(false);
      void recarregarTrava();
      // A linha da Auditoria já existe, com a planilha para baixar.
      void reloadAudit();
      let resultado: typeof disparo = disparo;
      for (;;) {
        if (!disparo.emAndamento) break;
        await new Promise((ok) => setTimeout(ok, 2000));
        let andamento: Awaited<ReturnType<typeof andamentoImportacao>>;
        try {
          andamento = await andamentoImportacao({ data: { importId } });
        } catch {
          continue;
        }
        if (andamento.status === "APLICANDO") continue;
        if (andamento.status === "APLICADA" && andamento.resultado) {
          resultado = andamento.resultado;
          break;
        }
        setImportApplying(false);
        setImportResumo(null);
        importFileRef.current = null;
        void reloadAudit();
        refetchPage();
        toast.error(
          `A importação foi interrompida${andamento.mensagem ? `: ${andamento.mensagem}` : "."} ` +
            "A carga pode ter sido aplicada PARCIALMENTE — não repita a importação: use o " +
            "Desfazer dela na Auditoria antes de tentar de novo.",
          { duration: Infinity },
        );
        return;
      }

      // A carga criou/alterou produtos, pessoas e contratos. Esta tela não os
      // carrega mais (F7.1), mas as telas DELES leem um cache de módulo que
      // sobrevive à navegação — sem invalidar, quem abrisse Produtos depois da
      // importação veria a lista de antes. Invalidar não custa consulta nenhuma:
      // quem precisar busca na hora em que precisar.
      invalidarProdutos();
      invalidarPessoas();
      invalidarContratos();

      await reloadAudit();
      refetchPage();

      importFileRef.current = null;
      setImportApplying(false);
      setImportResumo(null);

      // O resultado vai para o cartão, que fica até a pessoa fechar (1.1.15):
      // um aviso de 15 s some enquanto ela está olhando outra coisa.
      setConclusaoImport({
        conexos: resultado.conexos,
        atualizados: resultado.atualizados,
        semMudanca: resultado.semMudanca,
        camposAtualizados: resultado.camposAtualizados,
        produtos: resultado.produtos,
        pessoas: resultado.pessoas,
        ignorados: resultado.ignorados,
        idsDesconhecidos: resultado.idsDesconhecidos,
        segundos: Math.round((performance.now() - t0) / 1000),
      });

      // Alterar cadastro compartilhado reflete em conexos que não estavam na
      // planilha — merece aviso separado, não uma linha no meio do sucesso.
      const compart =
        resultado.produtosAlterados + resultado.pessoasAlteradas + resultado.funcoesAlteradas;
      if (compart > 0)
        toast.warning(
          `A carga alterou cadastro compartilhado: ${resultado.produtosAlterados} obra(s), ` +
            `${resultado.pessoasAlteradas} pessoa(s), ${resultado.funcoesAlteradas} função(ões). ` +
            `Isso vale para todos os conexos que os utilizam.`,
          { duration: 20000 },
        );
    } catch (err) {
      console.error("[import] falha ao aplicar:", err);
      setImportApplying(false);
      toast.error(
        "Falha ao aplicar a importação. A carga pode ter sido aplicada PARCIALMENTE — não repita a importação: verifique na Auditoria e, se necessário, use o Desfazer da carga antes de tentar de novo.",
      );
    }
  };

  // ── VISÕES SALVAS ─────────────────────────────────────────────────────────
  /** Estado do menu de visões — controlado, para `carregarVisao` poder fechá-lo. */
  const [menuVisoesAberto, setMenuVisoesAberto] = useState(false);

  const salvarVisao = () => {
    setSaveViewName("");
    setSaveViewOpen(true);
    // O menu também sai da frente aqui: o diálogo de salvar abriria por cima
    // dele, e ao fechar o diálogo a lista reapareceria como se nada tivesse
    // sido salvo.
    setMenuVisoesAberto(false);
  };

  const handleSaveView = () => {
    const nome = saveViewName.trim();
    if (!nome) return;
    // O layout que vai para a visão: o PENDENTE, quando foi uma alteração de
    // coluna numa visão travada que abriu este diálogo; senão, o da tela.
    const layoutDaNova = pendente ?? layout;
    const veioDoPendente = pendente !== null;
    void (async () => {
      try {
        const { criarVisao } = await import("@/lib/admin/visoes-actions");
        const nova = await criarVisao({
          data: {
            gridId: GRID_CONEXOS,
            nome,
            filters: filters as Record<string, JsonValue>,
            ...layoutDaNova,
          },
        });
        await recarregarVisoes();
        // Salvar passa a visão nova a valer: é o que a pessoa está vendo.
        setVisaoAtualId(nova.id);
        setEdicao(null);
        // Se foi uma alteração no gerenciador que pediu esta visão, a tarefa
        // acabou: fecha o gerenciador para a pessoa ver a grade já com a
        // mudança. (Cancelar NÃO passa por aqui.)
        if (veioDoPendente) setGerenciadorAberto(false);
        setPendente(null);
        setAplicadaComo(retrato(filters, layoutDaNova));
        setSaveViewOpen(false);
        setSaveViewName("");
        toast.success(`Visão "${nova.nome}" salva — disponível para todos os usuários.`);
      } catch (erro) {
        // Nome repetido, sem permissão, servidor fora: o diálogo fica aberto
        // com o nome digitado, para a pessoa corrigir e tentar de novo.
        toast.error(erro instanceof Error ? erro.message : "Não foi possível salvar a visão.");
      }
    })();
  };

  /**
   * Grava o estado da tela na visão em uso — o "salvar" do "(alterada)". Só
   * quem criou a visão (ou um administrador) chega aqui; o servidor confere.
   */
  const salvarAlteracoesDaVisao = () => {
    if (!visaoEmUso || visaoTravada) return;
    const alvo = visaoEmUso;
    void (async () => {
      try {
        const { atualizarVisao } = await import("@/lib/admin/visoes-actions");
        await atualizarVisao({
          data: { id: alvo.id, filters: filters as Record<string, JsonValue>, ...layout },
        });
        await recarregarVisoes();
        setEdicao(null);
        setAplicadaComo(retrato(filters, layout));
        setMenuVisoesAberto(false);
        toast.success(`Visão "${alvo.nome}" atualizada para todos os usuários.`);
      } catch (erro) {
        toast.error(erro instanceof Error ? erro.message : "Não foi possível salvar a visão.");
      }
    })();
  };

  /**
   * Volta a tela ao estado SALVO da visão, jogando fora o que foi mexido e não
   * gravado — o "cancelar" do "(alterada)".
   *
   * Não precisa de servidor nem de banco: o estado salvo já está em memória, em
   * `visaoEmUso` (derivado de `visoesSistema`, que o evento ao vivo recarrega).
   * Por isso o descarte volta para a versão MAIS RECENTE da visão, e não para
   * como ela estava quando a pessoa a aplicou — que é o comportamento certo se
   * outra pessoa a alterou nesse meio-tempo.
   *
   * Vale para QUALQUER pessoa, inclusive quem não pode alterar a visão:
   * descartar joga fora apenas o rascunho de quem está na tela.
   *
   * ⚠️ Não restaura densidade nem ordenação — esses dois não fazem parte da
   * visão. Os TOTALIZADORES passaram a fazer, e são restaurados: eram a queixa
   * concreta ("descartei e o rodapé continuou errado"). A densidade ficou de
   * fora de propósito: é conforto de quem olha, e na visão a escolha de um
   * apertaria a tela dos outros.
   */
  const descartarAlteracoesDaVisao = () => {
    const base = visaoEmUso ?? visaoPadraoSistema;
    const layoutBase = base ? layoutDaVisao(base) : layoutSemVisao;
    const filtrosBase = (base?.filters ?? {}) as Record<string, FilterValue | undefined>;
    setEdicao(null);
    setPendente(null);
    setFilters(filtrosBase);
    setAplicadaComo(base ? retrato(filtrosBase, layoutBase) : null);
    setMenuVisoesAberto(false);
  };

  const carregarVisao = (visao: VisaoSistema) => {
    const filtros = visao.filters as Record<string, FilterValue | undefined>;
    setFilters(filtros);
    setVisaoAtualId(visao.id);
    // O layout passa a ser o da visão aplicada; o que estava mexido e não salvo
    // na visão anterior fica para trás, como os filtros.
    setEdicao(null);
    setAplicadaComo(retrato(filtros, layoutDaVisao(visao)));
    // Fecha o menu. Os itens são `<button>` cru e não `DropdownMenuItem` (cada
    // linha tem DOIS alvos: o nome e a lixeira), e o Radix só fecha sozinho no
    // segundo caso. Sem isto a lista ficava aberta por cima da grade recém
    // filtrada — a tela mudava atrás do menu e parecia que nada acontecera.
    setMenuVisoesAberto(false);
  };

  const removerVisao = (visao: VisaoSistema) => {
    if (!window.confirm(`Apagar a visão "${visao.nome}"? Ela some para TODOS os usuários.`)) return;
    void (async () => {
      try {
        const { removerVisao: remover } = await import("@/lib/admin/visoes-actions");
        await remover({ data: { id: visao.id } });
        await recarregarVisoes();
        // Apagar a visão que está valendo volta a grade para a inicial (ou o
        // layout do sistema). Os filtros continuam na tela; o retrato é refeito
        // com eles para não abrir "(alterada)" só porque a outra foi apagada.
        if (visaoAtualId === visao.id) {
          setVisaoAtualId(null);
          setEdicao(null);
          setAplicadaComo(
            visaoPadraoSistema && visaoPadraoSistema.id !== visao.id
              ? retrato(filters, layoutDaVisao(visaoPadraoSistema))
              : null,
          );
        }
        toast.success(`Visão "${visao.nome}" apagada.`);
      } catch (erro) {
        toast.error(erro instanceof Error ? erro.message : "Não foi possível apagar a visão.");
      }
    })();
  };

  /** A tela divergiu da visão aplicada? Compara o retrato com o estado atual. */
  const visaoAlterada = useMemo(
    () => aplicadaComo !== null && retrato(filters, layout) !== aplicadaComo,
    [aplicadaComo, filters, layout],
  );

  /**
   * Nome de quem criou a visão na tela, para dizer de quem ela é quando não dá
   * para gravar por cima. `null` quando é a própria pessoa ou quando não há
   * nome a exibir.
   *
   * `criadoPorNome` vem de um join com os usuários, então a visão "Padrão" —
   * cujo `criado_por` é a marca da migração 013, e não o login de ninguém — cai
   * naturalmente em `null`. É o que evita a tela anunciar "esta visão é de
   * migração 013".
   */
  const donoDaVisaoEmUso = useMemo(() => {
    if (!visaoEmUso) return null;
    if (user?.username && visaoEmUso.criadoPor === user.username) return null;
    return visaoEmUso.criadoPorNome ?? null;
  }, [visaoEmUso, user?.username]);

  /**
   * Menu de visões: todas são de todos. A inicial vem primeiro (é por onde
   * quem acabou de entrar começa); as demais na ordem da tabela.
   */
  const visoesDoMenu = useMemo<VisaoNoMenu[]>(
    () =>
      [...visoesSistema]
        .sort((visaoA, visaoB) => Number(visaoB.padrao) - Number(visaoA.padrao))
        .map((visao) => ({ ...visao, podeAlterar: podeAlterarVisao(visao) })),
    [visoesSistema, podeAlterarVisao],
  );

  // ── LINHAS INTEIRAS: COLAR COMO NOVAS, EXCLUIR E O CTRL+Z DELAS (1.1.11) ──
  //
  // A pilha do Ctrl+Z mora na DataTable (edições e colagens de célula); a tela
  // registra nela o que faz com linhas inteiras e é quem as desfaz e refaz,
  // pelo `voltarLinhas`. O lado do banco está em `exclusao-conexos.ts`.
  const desfazerControle = useRef<ControleDesfazer | null>(null);
  const [pilha, setPilha] = useState<EstadoDaPilha>({ desfazer: [], refazer: [] });
  /** A pergunta de quando outra pessoa mexeu numa linha incluída. */
  const [perguntaInclusao, setPerguntaInclusao] = useState<{
    alterados: string[];
    total: number;
    responder: (r: "manter" | "todos" | "naoAlterados") => void;
  } | null>(null);

  type DadosInclusao = {
    aposId: string;
    assinaturas: Record<string, string>;
    /** Onde a inclusão desfeita guardou as linhas — o Ctrl+Y as recria dali. */
    lote: string;
    produtoId: string;
    origem: Conexo["origem"];
  };
  type DadosExclusao = {
    lote: string;
    produtoId: string;
    origem: Conexo["origem"];
    /**
     * Linhas recém-incluídas que foram excluídas: a linha de onde vieram. O
     * Ctrl+Z as devolve ao MESMO lugar — no lugar natural elas cairiam no fim
     * da lista, em outra página, e a pessoa não veria a restauração.
     */
    voltarApos: Record<string, string[]>;
  };

  const marcar = (ids: string[], marca: "novo" | "restaurado" | null) =>
    setMarcas((anteriores) => {
      const novas = new Map(anteriores);
      for (const id of ids) {
        if (marca) novas.set(id, marca);
        else novas.delete(id);
      }
      return novas;
    });
  /** O âmbar das restauradas dura o bastante para achar onde voltaram, e sai. */
  const marcarRestauradas = (ids: string[]) => {
    marcar(ids, "restaurado");
    setTimeout(
      () =>
        setMarcas((anteriores) => {
          const novas = new Map(anteriores);
          for (const id of ids) if (novas.get(id) === "restaurado") novas.delete(id);
          return novas;
        }),
      6000,
    );
  };

  /** Põe as linhas novas logo abaixo de `aposId` (ver `recemCriadas`). */
  const mostrarNovas = async (aposId: string, ids: string[]) => {
    if (!ids.length) return;
    const linhas = await buscarLinhasPorId(ids);
    const ordem = new Map(ids.map((id, i) => [id, i]));
    linhas.sort((linhaA, linhaB) => (ordem.get(linhaA.id) ?? 0) - (ordem.get(linhaB.id) ?? 0));
    recemChaveRef.current = lastQueryRef.current ? JSON.stringify(lastQueryRef.current) : null;
    setRecemCriadas((gs) => [
      ...gs.filter((grupo) => !grupo.ids.some((id) => ordem.has(id))),
      { aposId, ids, linhas },
    ]);
    marcar(ids, "novo");
  };
  const esconderNovas = (ids: string[]) => {
    const fora = new Set(ids);
    setRecemCriadas((gs) =>
      gs
        .map((grupo) => ({
          ...grupo,
          ids: grupo.ids.filter((id) => !fora.has(id)),
          linhas: grupo.linhas.filter((linha) => !fora.has(linha.id)),
        }))
        .filter((grupo) => grupo.ids.length),
    );
    marcar(ids, null);
  };

  // As linhas novas não vêm na página (estão no fim da lista): a cada recarga —
  // depois de uma edição nelas, por exemplo — são buscadas de novo pelo ID.
  const recemCriadasRef = useRef(recemCriadas);
  recemCriadasRef.current = recemCriadas;
  useEffect(() => {
    const ids = recemCriadasRef.current.flatMap((grupo) => grupo.ids);
    if (!ids.length) return;
    let vivo = true;
    void buscarLinhasPorId(ids)
      .then((linhas) => {
        if (!vivo) return;
        const por = new Map(linhas.map((linha) => [linha.id, linha]));
        setRecemCriadas((gs) =>
          gs
            .map((grupo) => ({
              ...grupo,
              ids: grupo.ids.filter((id) => por.has(id)),
              linhas: grupo.ids.flatMap((id) => {
                const linha = por.get(id);
                return linha ? [linha] : [];
              }),
            }))
            .filter((grupo) => grupo.ids.length),
        );
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
    // Só a página nova dispara; `buscarLinhasPorId` lê o estado atual.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageData]);

  /**
   * As linhas que a grade mostra: a página, com as recém-incluídas logo abaixo
   * da linha de onde foram copiadas. No modo "Todos" a lista é ESPARSA e
   * indexada pela posição no servidor — inserir linhas ali deslocaria a
   * rolagem; as novas ficam no lugar natural, só com a cor.
   */
  const rowsExibidas = useMemo(() => {
    if (!recemCriadas.length || pageSize === PAGE_SIZE_ALL) return rows;
    const naPagina = new Set(rows.map((linha) => linha.id));
    const grupos = recemCriadas.filter((grupo) => naPagina.has(grupo.aposId));
    if (!grupos.length) return rows;
    const fora = new Set(grupos.flatMap((grupo) => grupo.ids));
    let out = rows.filter((linha) => !fora.has(linha.id));
    for (const grupo of grupos) {
      const i = out.findIndex((linha) => linha.id === grupo.aposId);
      if (i >= 0) out = [...out.slice(0, i + 1), ...grupo.linhas, ...out.slice(i + 1)];
    }
    return out;
  }, [rows, recemCriadas, pageSize]);

  /** "41238, 41239 e 41240" — e "e mais N" acima de 3. */
  const listaIds = (ids: string[]) =>
    ids.length <= 3
      ? ids.join(", ").replace(/, ([^,]*)$/, " e $1")
      : `${ids.slice(0, 3).join(", ")} e mais ${(ids.length - 3).toLocaleString("pt-BR")}`;
  const nConexos = (quantidade: number) =>
    quantidade === 1 ? "1 conexo" : `${quantidade.toLocaleString("pt-BR")} conexos`;

  /** O "Desfazer" de um aviso: só vale enquanto a ação é a próxima do Ctrl+Z. */
  const desfazerSeUltima = (acao: AcaoDesfazivel) => {
    const controle = desfazerControle.current;
    if (!controle) return;
    if (!controle.eUltima(acao)) {
      toast.info("Houve outra alteração depois desta. Use Ctrl+Z para desfazer na ordem.");
      return;
    }
    void controle.voltar("desfazer");
  };

  /** Teto do colar como novas: cada linha copiada é uma leitura do conexo inteiro. */
  const MAX_COLAR_NOVAS = 500;

  /**
   * Rateio entre herdeiros gravado (1.4.11): as linhas novas aparecem logo
   * abaixo da original, sem recarregar a tela, e o Ctrl+Z desfaz — como no
   * Colar como novas.
   */
  const concluirRateio = async (original: Conexo, novosIds: string[]) => {
    setRateioFor(null);
    // A linha de origem continua na grade e continuaria sendo paga: o aviso exige
    // um OK (1.4.13). A exclusão é da pessoa, como decidido na 1.4.11.
    setOrigemDoRateio(original.id);
    const assinaturas = await assinaturaConexos({ data: { ids: novosIds } });
    const acao: AcaoDesfazivel = {
      tipo: "inclusao",
      rotulo: `rateio do conexo ${original.id} (${listaIds(novosIds)})`,
      celulas: [],
      linhas: {
        tipo: "inclusao",
        ids: novosIds,
        dados: {
          aposId: original.id,
          assinaturas,
          lote: "",
          produtoId: original.produtoId,
          origem: original.origem,
        } satisfies DadosInclusao,
      },
    };
    desfazerControle.current?.registrar(acao);
    await mostrarNovas(original.id, novosIds);
    await refetchPage();
    setSelected(new Set());
    toast.success(
      novosIds.length === 1
        ? "1 conexo criado pelo rateio"
        : `${nConexos(novosIds.length)} criados pelo rateio`,
      {
        description: `${novosIds.length === 1 ? "ID" : "IDs"} ${listaIds(novosIds)}, a partir do conexo ${original.id}.`,
        duration: 8000,
        action: { label: "Desfazer", onClick: () => desfazerSeUltima(acao) },
      },
    );
    desfazerControle.current?.focar();
  };

  /** Colar como novas linhas (1.1.11): duplica os conexos copiados, todos os campos. */
  const inserirCopias = async (ids: string[], aposId: string) => {
    if (!canEditar || !ids.length) return;
    if (ids.length > MAX_COLAR_NOVAS) {
      toast.info(
        `Cole no máximo ${MAX_COLAR_NOVAS} linhas de uma vez. Para mais, use a importação da planilha.`,
      );
      return;
    }
    const carregando = toast.loading(`Incluindo ${nConexos(ids.length)}…`);
    try {
      // O servidor lê as linhas copiadas, monta as cópias e audita (1.4.31).
      // As que sumiram depois da cópia ficam de fora; se todas sumiram, a
      // recusa (409) traz a frase, mostrada no `catch` por `lerConflito`.
      const copia = await duplicarConexos(ids);
      const novosIds = copia.ids;
      const assinaturas = await assinaturaConexos({ data: { ids: novosIds } });
      const acao: AcaoDesfazivel = {
        tipo: "inclusao",
        rotulo: `inclusão de ${nConexos(novosIds.length)} (${listaIds(novosIds)})`,
        celulas: [],
        linhas: {
          tipo: "inclusao",
          ids: novosIds,
          dados: {
            aposId,
            assinaturas,
            lote: "",
            produtoId: copia.produtoId,
            origem: copia.origem,
          } satisfies DadosInclusao,
        },
      };
      desfazerControle.current?.registrar(acao);
      await mostrarNovas(aposId, novosIds);
      await refetchPage();
      toast.dismiss(carregando);
      toast.success(
        novosIds.length === 1 ? "1 conexo criado" : `${nConexos(novosIds.length)} criados`,
        {
          description: `${novosIds.length === 1 ? "ID" : "IDs"} ${listaIds(novosIds)} — ${
            copia.copiados.length === 1 ? "cópia" : "cópias"
          } de ${listaIds(copia.copiados)}.`,
          duration: 8000,
          action: { label: "Desfazer", onClick: () => desfazerSeUltima(acao) },
        },
      );
      desfazerControle.current?.focar();
    } catch (erro) {
      console.error("[conexos] falha ao colar como novas", erro);
      toast.dismiss(carregando);
      toast.error(lerConflito(erro) ?? "Não foi possível incluir as linhas copiadas.");
    }
  };

  /** Desfaz/refaz uma ação de linhas — o `desfazer.linhas` da DataTable. */
  const voltarLinhas = async (
    acaoDeLinhas: AcaoDeLinhas,
    sentido: "desfazer" | "refazer",
  ): Promise<{ feito: boolean; aviso?: string }> => {
    if (acaoDeLinhas.tipo === "exclusao") {
      const dadosExclusao = acaoDeLinhas.dados as DadosExclusao;
      if (sentido === "desfazer") {
        // A Auditoria é escrita pelo servidor, na própria restauração (1.4.31).
        const resultado = await restaurarConexosExcluidos({
          data: { lote: dadosExclusao.lote, contexto: "exclusao_desfeita" },
        });
        recarregarAuditoriaSeAberta();
        const voltaram = new Set(resultado.restaurados);
        for (const [aposId, ids] of Object.entries(dadosExclusao.voltarApos)) {
          await mostrarNovas(
            aposId,
            ids.filter((id) => voltaram.has(id)),
          );
        }
        marcarRestauradas(resultado.restaurados);
        await refetchPage();
        return {
          feito: true,
          aviso: resultado.jaExistiam.length
            ? `${nConexos(resultado.jaExistiam.length)} não voltaram: o número já é de outro conexo (${listaIds(resultado.jaExistiam)}).`
            : undefined,
        };
      }
      const exclusao = await deleteConexosByIds({
        data: { ids: acaoDeLinhas.ids, contexto: "refazer" },
      });
      dadosExclusao.lote = exclusao.lote;
      recarregarAuditoriaSeAberta();
      esconderNovas(exclusao.excluidos);
      await refetchPage();
      return { feito: true };
    }

    const dadosInclusao = acaoDeLinhas.dados as DadosInclusao;
    if (sentido === "desfazer") {
      const itens = acaoDeLinhas.ids.map((id) => ({
        id,
        assinatura: dadosInclusao.assinaturas[id] ?? "",
      }));
      let resultado = await desfazerInclusaoConexos({ data: { itens, modo: "conferir" } });
      if (resultado.alterados.length && !resultado.lote) {
        const alterados = resultado.alterados;
        const escolha = await new Promise<"manter" | "todos" | "naoAlterados">((responder) =>
          setPerguntaInclusao({ alterados, total: acaoDeLinhas.ids.length, responder }),
        );
        if (escolha === "manter") return { feito: false };
        resultado = await desfazerInclusaoConexos({ data: { itens, modo: escolha } });
      }
      dadosInclusao.lote = resultado.lote;
      esconderNovas(acaoDeLinhas.ids);
      recarregarAuditoriaSeAberta();
      await refetchPage();
      const mantidos = acaoDeLinhas.ids.length - resultado.desfeitos.length;
      return {
        feito: true,
        aviso: mantidos
          ? `${nConexos(mantidos)} ${mantidos === 1 ? "ficou" : "ficaram"}: alterado${
              mantidos === 1 ? "" : "s"
            } depois da inclusão, ou já excluído${mantidos === 1 ? "" : "s"}.`
          : undefined,
      };
    }
    if (!dadosInclusao.lote) return { feito: true };
    const restauracao = await restaurarConexosExcluidos({
      data: { lote: dadosInclusao.lote, contexto: "inclusao_refeita" },
    });
    dadosInclusao.assinaturas = {
      ...dadosInclusao.assinaturas,
      ...(await assinaturaConexos({ data: { ids: restauracao.restaurados } })),
    };
    recarregarAuditoriaSeAberta();
    await mostrarNovas(dadosInclusao.aposId, restauracao.restaurados);
    await refetchPage();
    return {
      feito: true,
      aviso: restauracao.jaExistiam.length
        ? `${nConexos(restauracao.jaExistiam.length)} não voltaram: o número já foi usado por outro conexo (${listaIds(restauracao.jaExistiam)}).`
        : undefined,
    };
  };

  // ── AÇÕES EM LOTE ─────────────────────────────────────────────────────────
  // A seleção é sempre da página atual → o _raw das linhas está em pageData.
  const selectedRaws = () =>
    rowsExibidas.filter((linha) => selected.has(linha.id)).map((linha) => linha._raw);

  const handleDelete = async () => {
    const targets = selectedRaws();
    if (!targets.length) return;
    const resultado = await deleteConexos(targets.map((alvo) => alvo.id));
    setSelected(new Set());
    setConfirmDeleteOpen(false);
    const excluidos = new Set(resultado.excluidos);
    const voltarApos: Record<string, string[]> = {};
    for (const grupo of recemCriadas) {
      const ids = grupo.ids.filter((id) => excluidos.has(id));
      if (ids.length) voltarApos[grupo.aposId] = ids;
    }
    esconderNovas(resultado.excluidos);
    // Excluir entra na pilha do Ctrl+Z (1.1.11): o servidor guardou as linhas.
    const acao: AcaoDesfazivel = {
      tipo: "exclusao",
      rotulo: `exclusão de ${nConexos(resultado.excluidos.length)} (${listaIds(resultado.excluidos)})`,
      celulas: [],
      linhas: {
        tipo: "exclusao",
        ids: resultado.excluidos,
        dados: {
          lote: resultado.lote,
          produtoId: targets[0].produtoId,
          origem: targets[0].origem,
          voltarApos,
        } satisfies DadosExclusao,
      },
    };
    desfazerControle.current?.registrar(acao);
    toast.success(
      resultado.excluidos.length === 1
        ? "1 conexo excluído"
        : `${nConexos(resultado.excluidos.length)} excluídos`,
      {
        description: `${listaIds(resultado.excluidos)}. Ctrl+Z traz de volta.`,
        duration: 8000,
        action: { label: "Desfazer", onClick: () => desfazerSeUltima(acao) },
      },
    );
    await refetchPage();
    desfazerControle.current?.focar();
  };

  const handleEstorno = async () => {
    const id = [...selected][0];
    if (!id) return;
    // O servidor lê o conexo, inverte os valores e audita (1.4.31). O conexo
    // que sumiu chega como conflito, com a frase do servidor.
    let novo: { id: string };
    try {
      novo = await gerarEstorno(id, estornoMotivo.trim() || undefined);
    } catch (erro) {
      toast.error(
        lerConflito(erro) ?? lerRecusaSomenteConsulta(erro) ?? "Não foi possível gerar o estorno.",
      );
      return;
    }
    toast.success(`Estorno gerado: ${novo.id}`);
    setSelected(new Set());
    setEstornoDialogOpen(false);
    setEstornoMotivo("Estorno de pagamento a maior");
    refetchPage();
  };

  // ── JSX ───────────────────────────────────────────────────────────────────
  return (
    <div className="flex h-full flex-col">
      {canImportar && (
        <CartaoImportacao
          trava={travaImport}
          oculto={importDialogOpen}
          envio={envioImport}
          conclusao={conclusaoImport}
          onVerAuditoria={() => {
            setConclusaoImport(null);
            setAba("auditoria");
          }}
          onFecharConclusao={() => setConclusaoImport(null)}
          onRetomar={() => void retomarConferencia()}
          onDescartar={() => {
            if (travaImport?.importId) void descartarCarga(travaImport.importId);
          }}
        />
      )}
      <Tabs value={aba} onValueChange={setAba} className="flex h-full min-h-0 flex-col gap-1.5">
        {/*
          O título e a descrição da tela saíram: com o cabeçalho flutuante logo
          acima já dizendo "Início › Conexos", eles repetiam a mesma informação
          duas vezes e custavam ~46px de altura da grade.

          ⚠️ A trilha do topo passa a ser a ÚNICA indicação de onde a pessoa
          está nesta tela. Se a trilha sumir do cabeçalho, isto aqui volta.
        */}
        {/* As abas sobem para o cabeçalho escuro (1.2.1): a faixa de ~40 px
            que elas ocupavam sozinhas vira grade. */}
        <AbasNoTopo>
          <TabsList>
            <TabsTrigger value="consulta">
              <TableIcon /> Consulta
            </TabsTrigger>
            <TabsTrigger value="auditoria">
              <ScrollText /> Auditoria
            </TabsTrigger>
            {canConferir && (
              <TabsTrigger value="conferencias">
                <Scale /> Conferências
              </TabsTrigger>
            )}
          </TabsList>
        </AbasNoTopo>

        {/* ── ABA CONSULTA ────────────────────────────────────────────────── */}
        <TabsContent value="consulta" className="mt-0 flex min-h-0 flex-1 flex-col gap-1.5">
          {/*
            Barra de ações (1.2.1): na largura toda, 34 px, com a busca e o que
            mexe na grade à esquerda e a planilha, as colunas e as visões à
            direita. É o mesmo componente visual das outras telas
            (`BarraAcoes`), escrito aqui por extenso porque esta barra tem
            peças que só ela usa.
          */}
          <div className="vidro flex shrink-0 flex-wrap items-center gap-[5px] rounded-[14px] bg-[var(--vidro-controle)] p-[3px]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Busca global..."
                value={busca}
                onChange={(evento) => setBusca(evento.target.value)}
                className="h-[26px] w-52 rounded-full pl-7"
              />
            </div>

            <Select
              value={pageSize === PAGE_SIZE_ALL ? "all" : String(pageSize)}
              onValueChange={(valor) =>
                setPageSize(valor === "all" ? PAGE_SIZE_ALL : Number(valor))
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

            {/*
              Quem está com esta grade aberta, eu incluído (1.1.15): até a
              1.1.14 só aparecia com duas pessoas ou mais. O próprio avatar
              vem marcado, para não sugerir companhia quando se está sozinho.
            */}
            {canEditar && presenca.pessoas.length > 0 && (
              <PresencaCabecalho
                meuId={presenca.meuId}
                pessoas={presenca.pessoas}
                corDe={presenca.corDe}
                celulaDe={presenca.celulaDe}
                rotuloDaColuna={rotuloDaColuna}
              />
            )}

            {canEditar && (
              <BotaoDesfazer
                pilha={pilha}
                onDesfazer={() => void desfazerControle.current?.voltar("desfazer")}
                onRefazer={() => void desfazerControle.current?.voltar("refazer")}
                onDesfazerAte={(i) => void desfazerControle.current?.desfazerAte(i)}
              />
            )}

            <span className="flex-1" />

            {/*
              Exportar e Importar viraram um botão só (1.2.1): os dois são "a
              planilha", e separados empurravam a barra para duas linhas em
              telas de 1.440 px.
            */}
            {(canExportar || canImportar) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" data-acao="planilha">
                    <FileSpreadsheet /> Planilha
                    <ChevronDown className="opacity-60" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-80">
                  <DropdownMenuLabel>Exportar</DropdownMenuLabel>
                  {/* Exportar DADOS é ver o conteúdo da base: exige permissão de
                      exportação. O modelo em branco não carrega dado nenhum —
                      é insumo de importação, e quem importa precisa dele. */}
                  {canExportar && (
                    <DropdownMenuItem
                      className="flex-col items-start gap-0.5"
                      onSelect={() => void exportar("dados")}
                    >
                      <span className="font-medium">Dados atuais — para atualizar</span>
                      <span className="text-muted-foreground text-xs">
                        Os registros do filtro atual, cada um com seu ID. Reimportar altera esses
                        registros; não cria novos.
                      </span>
                    </DropdownMenuItem>
                  )}
                  {canImportar && (
                    <DropdownMenuItem
                      className="flex-col items-start gap-0.5"
                      onSelect={() => void exportar("modelo")}
                    >
                      <span className="font-medium">Modelo em branco — para incluir</span>
                      <span className="text-muted-foreground text-xs">
                        Sem dados. Obrigatórias em laranja; calculadas em cinza, preenchidas pelo
                        sistema. Traz 1.000 linhas formatadas — dá para colar mais abaixo.
                      </span>
                    </DropdownMenuItem>
                  )}
                  {canImportar && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuLabel>Importar</DropdownMenuLabel>
                      {/* Desabilitado, o item diz POR QUÊ — era a dica do botão
                          "Importar XLS" antigo, que só aparecia passando o mouse. */}
                      <DropdownMenuItem
                        className="flex-col items-start gap-0.5"
                        data-acao="importar"
                        disabled={travaImport?.travada === true || !!envioImport}
                        onSelect={() => fileInputRef.current?.click()}
                      >
                        <span className="flex items-center gap-1.5 font-medium">
                          <Upload className="h-3.5 w-3.5" /> Importar planilha…
                        </span>
                        <span className="text-muted-foreground text-xs">
                          {travaImport?.travada
                            ? travaImport.texto
                            : "ID vazio cria um conexo; ID existente atualiza. Só as células brancas são aplicadas."}
                        </span>
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}

            {/*
              Os avisos de importação ("em andamento", "aguarda conferência")
              ficavam AQUI, dentro da pílula, e a faziam crescer e quebrar de
              linha. Desde a 1.1.14 eles são o `CartaoImportacao`, fora do
              fluxo da página. O motivo de o botão estar apagado continua na
              dica dele.
            */}
            {/*
              Só .xlsx. O leitor do servidor é `ExcelJS.stream.xlsx`, que abre um
              zip — o .xls antigo (OLE2) estoura com "invalid signature:
              0xe011cfd0". Oferecê-lo aqui era convidar o usuário a um erro que
              a tela não sabia explicar. O `accept` é só uma DICA do navegador
              (dá para escolher "todos os arquivos"), por isso `handleImportFile`
              confere a extensão de novo antes de enviar.
            */}
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx"
              className="hidden"
              data-acao="arquivo-importacao"
              onChange={handleImportFile}
            />

            {canGerenciarColunas && (
              <ColumnsManagerButton
                nativeColumns={nativeMeta}
                orderedKeys={managedColumnKeys}
                colPinned={colPinned}
                onToggleVisible={toggleCol}
                onToggleVisibleEmLote={toggleCols}
                onReorderColumns={reorderColumns}
                onTogglePin={toggleColPin}
                // Mesma função que a grade usa para decidir o que desenhar —
                // é o que garante que a numeração do gerenciador bata com a tela.
                colunaVisivel={isVisible}
                aberto={gerenciadorAberto}
                onAbertoChange={setGerenciadorAberto}
              />
            )}

            {/* Visões salvas */}
            <DropdownMenu open={menuVisoesAberto} onOpenChange={setMenuVisoesAberto}>
              <DropdownMenuTrigger asChild>
                {/*
                  A visão que está valendo é anunciada NO PRÓPRIO BOTÃO.
                  Foi o lugar escolhido por dois motivos: é o mesmo controle que
                  a troca, então quem lê o nome já sabe onde mudá-lo; e a barra
                  não tem folga para mais um elemento fixo ao lado dos sete que
                  já disputam espaço nela.
                  `max-w` + `truncate` seguram nome comprido: sem isso, uma
                  visão chamada "Elenco artístico — novelas 2026 revisão final"
                  empurraria o resto da barra para fora da tela.
                */}
                <Button variant="outline" size="sm" className="max-w-[18rem]">
                  <Bookmark className="mr-1 h-4 w-4 shrink-0" />
                  <span className="shrink-0">Visões</span>
                  {visaoAtual && (
                    <>
                      <span className="mx-1 shrink-0 text-muted-foreground">·</span>
                      <span className="truncate font-medium">{visaoAtual.nome}</span>
                      {visaoAlterada && (
                        <span
                          className="ml-1 shrink-0 text-muted-foreground"
                          title="Os filtros, as colunas ou a ordem mudaram depois que esta visão foi aplicada. No menu, use “Salvar alterações” para guardar o estado atual, ou “Descartar alterações” para voltar ao que estava salvo."
                        >
                          (alterada)
                        </span>
                      )}
                    </>
                  )}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-72">
                <DropdownMenuLabel>Visões salvas</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {visoesDoMenu.length === 0 && (
                  <div className="px-2 py-1.5 text-xs text-muted-foreground">
                    Nenhuma visão salva.
                  </div>
                )}
                {visoesDoMenu.map((visao) => (
                  <div key={visao.id} className="flex items-center gap-1 px-1">
                    <button
                      type="button"
                      onClick={() => carregarVisao(visao)}
                      className="flex flex-1 items-center gap-1.5 truncate rounded px-2 py-1 text-left text-xs hover:bg-muted"
                    >
                      {/*
                        A marca ocupa lugar mesmo quando invisível: sem isso os
                        nomes das visões não-ativas ficariam desalinhados em
                        relação à ativa, e a lista inteira tremeria a cada troca.
                      */}
                      <Check
                        className={cn(
                          "h-3 w-3 shrink-0",
                          visaoAtual?.id === visao.id ? "opacity-100" : "opacity-0",
                        )}
                        aria-hidden={visaoAtual?.id !== visao.id}
                      />
                      <span className="truncate">{visao.nome}</span>
                      {/* De quem é a visão: todas valem para todos, e o autor é
                          quem pode alterá-la — dizer isso evita a surpresa do
                          "salve como visão nova" ao mexer na de outra pessoa. */}
                      <span
                        className="ml-1.5 shrink-0 text-[10px] text-muted-foreground"
                        title={
                          visao.padrao
                            ? "Visão inicial — abre para quem ainda não escolheu uma visão"
                            : `Criada por ${visao.criadoPorNome ?? visao.criadoPor ?? "—"}`
                        }
                      >
                        {visao.padrao
                          ? "· inicial"
                          : visao.criadoPor === user?.username
                            ? "· sua"
                            : `· ${(visao.criadoPorNome ?? visao.criadoPor ?? "").split(/\s+/)[0]}`}
                      </span>
                    </button>
                    {/* Lixeira só para quem pode apagar: quem criou, ou um
                        administrador. Apagar tira a visão de TODOS. */}
                    {visao.podeAlterar && (
                      <button
                        type="button"
                        onClick={() => removerVisao(visao)}
                        className="rounded p-1 text-muted-foreground hover:text-destructive"
                        title="Apagar (para todos os usuários)"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                ))}
                <DropdownMenuSeparator />
                {/*
                  Visão de outra pessoa: o "Salvar alterações" não aparece — e
                  sumir CALADO parecia defeito ("mexi e agora não tenho onde
                  salvar"). A tarja diz de quem é a visão e qual é a saída.
                  Também cobre quem não pode criar visão: para essa pessoa o
                  ajuste é mesmo temporário, e é melhor dizer isso do que
                  deixá-la procurar um botão que não existe.

                  A regra aqui é o espelho da que o SERVIDOR cobra em
                  `atualizarVisao` (403 para quem não é o autor nem
                  administrador) — as duas têm de andar juntas.
                */}
                {visaoAtual && visaoTravada && visaoAlterada && (
                  <div className="mx-1 mb-1 rounded-md border border-amber-300/60 bg-amber-50 px-2 py-1.5 text-[11px] leading-relaxed text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
                    {donoDaVisaoEmUso ? (
                      <>
                        Esta visão é de <span className="font-medium">{donoDaVisaoEmUso}</span>.
                        Você pode usá-la e ajustá-la na tela, mas não gravar por cima.
                      </>
                    ) : (
                      <>Esta visão não é sua, então não dá para gravar por cima.</>
                    )}{" "}
                    {podeCriarVisao
                      ? "Para guardar seus ajustes, salve como uma visão nova."
                      : "Seus ajustes valem só nesta tela e somem ao trocar de visão."}
                  </div>
                )}
                {visaoAtual && !visaoTravada && visaoAlterada && (
                  <button
                    type="button"
                    onClick={salvarAlteracoesDaVisao}
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-muted"
                  >
                    <Save className="h-3 w-3" />
                    <span className="truncate">Salvar alterações em “{visaoAtual.nome}”</span>
                  </button>
                )}
                {/* Descartar não depende de permissão NENHUMA: joga fora só o
                    rascunho de quem está na tela, e é justamente quem não pode
                    salvar que mais precisa dele. */}
                {visaoAtual && visaoAlterada && (
                  <button
                    type="button"
                    onClick={descartarAlteracoesDaVisao}
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-muted"
                  >
                    <Undo2 className="h-3 w-3" />
                    <span className="truncate">Descartar alterações</span>
                  </button>
                )}
                {/* Criar visão é para quem gerencia colunas: ela passa a valer
                    para todos. */}
                {podeCriarVisao && (
                  <button
                    type="button"
                    onClick={salvarVisao}
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-muted"
                  >
                    <Save className="h-3 w-3" /> Salvar como nova visão…
                  </button>
                )}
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
                onClick={() => {
                  // O mesmo caminho do Ctrl+Shift+V (1.1.11): cópia completa,
                  // logo abaixo da última copiada, e o Ctrl+Z desfaz.
                  setSelected(new Set());
                  void inserirCopias(
                    clipboard.map((copiado) => copiado.id),
                    clipboard[clipboard.length - 1].id,
                  );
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
              {canEditar && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={selected.size !== 1}
                  onClick={async () => {
                    // O diálogo mostra o participante e a situação do conexo.
                    const id = [...selected][0];
                    if (!id) return;
                    const conexo = await getConexoById({ data: { id } });
                    if (conexo) setRateioFor(conexo);
                    else toast.error(`O conexo ${id} não existe mais.`);
                  }}
                >
                  <Users className="mr-1 h-4 w-4" /> Rateio herdeiros
                </Button>
              )}
              {canEditar && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setPedidoTroca({ conexoIds: [...selected] })}
                  title="Troca o participante só destes conexos (cessão, herança, correção)"
                >
                  <ArrowLeftRight className="mr-1 h-4 w-4" /> Trocar participante…
                </Button>
              )}
              {canEditar && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setPedidoTroca({ conexoIds: [...selected], alvo: "CONTRATADO" })}
                  title="Cessão de direitos: troca o contratado e/ou favorecido só nos conexos selecionados"
                >
                  <ArrowLeftRight className="mr-1 h-4 w-4" /> Trocar contratado…
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                disabled={selected.size !== 1}
                onClick={() =>
                  setHistoricoTrocaDe({ conexoId: [...selected][0], alvo: "PARTICIPANTE" })
                }
                title="Trocas de participante deste conexo"
              >
                <History className="mr-1 h-4 w-4" /> Histórico do participante
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={selected.size !== 1}
                onClick={() =>
                  setHistoricoTrocaDe({ conexoId: [...selected][0], alvo: "CONTRATADO" })
                }
                title="Trocas de contratado deste conexo"
              >
                <History className="mr-1 h-4 w-4" /> Histórico do contratado
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="border-destructive/40 text-destructive hover:text-destructive"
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
          )}

          {/* Tabela principal */}
          <DataTable<ConexoRow>
            gridId="conexos"
            rows={rowsExibidas}
            columns={columns}
            search={busca}
            pageSize={pageSize}
            getRowId={(linha) => linha.id}
            filters={filters}
            onFiltersChange={setFilters}
            onTotalizadasChange={aoMudarTotalizadas}
            serverMode
            serverTotal={pageData.total}
            serverTotals={pageData.totals}
            serverLoading={loadingPage}
            loadProgress={progressoTodos}
            onVisibleRangeChange={carregarFaixa}
            onServerChange={fetchPage}
            selected={selected}
            onSelectedChange={setSelected}
            onCellEdit={canEditar ? onCellEdit : undefined}
            onCellsEdit={canEditar ? onCellsEdit : undefined}
            textoGravado={textoGravado}
            desfazer={
              canEditar
                ? {
                    controle: desfazerControle,
                    onPilhaChange: setPilha,
                    linhas: voltarLinhas,
                    aoDesfazer,
                  }
                : undefined
            }
            onColarComoNovas={canEditar ? inserirCopias : undefined}
            marcaDaLinha={marcas.size ? (id) => marcas.get(id) ?? null : undefined}
            carregarValores={carregarValores}
            ocultas={ocultasAtuais}
            onOcultasChange={definirOcultas}
            presenca={
              canEditar
                ? {
                    donoDaCelula: presenca.donoDaCelula,
                    entrar: presenca.entrar,
                    sair: presenca.sair,
                    corDe: presenca.corDe,
                  }
                : undefined
            }
            onExplicarCelula={abrirMemoriaCalculo}
            // Grade como planilha: clique seleciona, setas navegam, edição por
            // duplo clique, F2 ou pela barra de valor acima da grade.
            modoPlanilha={modoPlanilha}
            onColumnReorder={handleColumnReorder}
            // A largura também é da visão: mexer nela passa pela mesma porta
            // que visibilidade, ordem e fixação.
            larguras={layout.larguras}
            onLargurasChange={(larguras) => alterarLayout({ larguras: larguras })}
            totalizadas={layout.totalizadores}
            onTotalizadasSalvar={(totalizadores) => alterarLayout({ totalizadores: totalizadores })}
            fill
          />
        </TabsContent>

        {/* ── ABA AUDITORIA ────────────────────────────────────────────────── */}
        <TabsContent value="auditoria" className="mt-0 flex min-h-0 flex-1 flex-col gap-1.5">
          {/* Conteúdo num componente próprio: a auditoria só é carregada do
              banco quando esta aba é aberta (o Radix desmonta abas inativas). */}
          <AuditoriaTab />
        </TabsContent>

        {/* ── ABA CONFERÊNCIAS (1.1.15) ─────────────────────────────────────
            A conferência com o SharePoint. Só com a permissão própria, que nasce
            só no Administrador (migração 031). */}
        {canConferir && (
          <TabsContent value="conferencias" className="mt-0 flex min-h-0 flex-1 flex-col gap-1.5">
            <AbaConferencias layoutModelo={layoutModelo} />
          </TabsContent>
        )}
      </Tabs>

      {/* ── PAINÉIS E DIÁLOGOS ──────────────────────────────────────────────── */}

      <RateioHerdeirosDialog
        conexo={rateioFor}
        onClose={() => setRateioFor(null)}
        onConcluido={concluirRateio}
      />
      <AlertDialog
        open={!!origemDoRateio}
        onOpenChange={(aberto) => !aberto && setOrigemDoRateio(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Rateio gerado</AlertDialogTitle>
            <AlertDialogDescription>
              Não esqueça de excluir o conexo <strong>{origemDoRateio}</strong>, a linha que
              originou o rateio. Enquanto ele existir, o valor aparece em duplicidade: na linha
              original e nas linhas dos herdeiros.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogAction>Entendi</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <TrocarParticipanteDialog
        pedido={pedidoTroca}
        densidade={densidadeDaGrade}
        onClose={() => setPedidoTroca(null)}
        onTrocado={() => void scheduleRefetch()}
        onIncluirPessoa={
          podeIncluirPessoa
            ? (conexoIds, alvo) => {
                setPedidoTroca(null);
                setIncluirPessoa(
                  alvo === "PARTICIPANTE"
                    ? {
                        nome: "",
                        conexoIds,
                        alvo,
                        tipoInicial: "PF_BRASILEIRA",
                        tiposPermitidos: TIPOS_PESSOA_FISICA,
                        depois: "Ao salvar, a troca do participante volta já com ela.",
                      }
                    : {
                        nome: "",
                        conexoIds,
                        alvo,
                        sapEmailOpcionais: true,
                        depois: "Ao salvar, a troca do contratado volta já com ela.",
                      },
                );
              }
            : undefined
        }
      />
      <IncluirPessoaDialog
        pedido={incluirPessoa}
        onClose={() => setIncluirPessoa(null)}
        onIncluida={(pessoa) => {
          const conexoIds = incluirPessoa?.conexoIds ?? [];
          const alvo = incluirPessoa?.alvo;
          setIncluirPessoa(null);
          // A lista da célula ganha a pessoa nova, e a troca abre com ela.
          setPessoasEscolha((anteriores) => [
            ...anteriores,
            {
              id: pessoa.id,
              nome: pessoa.nome,
              documento: pessoa.cpf || pessoa.cnpj || pessoa.numeroIdentificacao || "",
              tipoCadastro: pessoa.tipoCadastro,
            },
          ]);
          if (conexoIds.length) {
            setPedidoTroca({ conexoIds, alvo, pessoaId: pessoa.id, pessoaNome: pessoa.nome });
          }
        }}
      />
      <CorrigirNomeParticipanteDialog
        pedido={correcaoNome}
        densidade={densidadeDaGrade}
        onClose={() => setCorrecaoNome(null)}
        onCorrigido={() => {
          // A lista da célula também mostra o nome: recarrega com o novo.
          void listarPessoasParaEscolha()
            .then(setPessoasEscolha)
            .catch(() => {});
          void scheduleRefetch();
        }}
        onTrocar={(conexoId, alvo) => {
          setCorrecaoNome(null);
          setPedidoTroca({
            conexoIds: [conexoId],
            alvo: alvo === "participante" ? "PARTICIPANTE" : "CONTRATADO",
          });
        }}
      />
      <HistoricoParticipanteDialog
        conexoId={historicoTrocaDe?.conexoId ?? null}
        alvo={historicoTrocaDe?.alvo}
        podeEditar={canEditar}
        onClose={() => setHistoricoTrocaDe(null)}
      />

      {/* Confirmar exclusão */}
      <AlertDialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir {selected.size} conexo(s)?</AlertDialogTitle>
            <AlertDialogDescription>
              Os conexos saem da grade e os IDs não serão usados por outros conexos. Se mudar de
              ideia, o Ctrl+Z (ou o botão Desfazer) traz os conexos de volta, com todos os campos.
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

      {/* Desfazer uma inclusão em que outra pessoa já mexeu (1.1.11) */}
      <AlertDialog
        open={!!perguntaInclusao}
        onOpenChange={(aberto) => {
          if (aberto || !perguntaInclusao) return;
          perguntaInclusao.responder("manter");
          setPerguntaInclusao(null);
        }}
      >
        <AlertDialogContent data-pergunta-inclusao>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Desfazer a inclusão de{" "}
              {perguntaInclusao?.total === 1
                ? "1 conexo"
                : `${perguntaInclusao?.total ?? 0} conexos`}
              ?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {perguntaInclusao?.alterados.length === 1
                ? `O conexo ${perguntaInclusao.alterados[0]} foi alterado depois que você o incluiu — por outra pessoa ou fora do Desfazer.`
                : `Os conexos ${perguntaInclusao?.alterados.join(", ")} foram alterados depois que você os incluiu — por outra pessoa ou fora do Desfazer.`}{" "}
              Desfazer todos apaga essas alterações junto.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Manter</AlertDialogCancel>
            {perguntaInclusao && perguntaInclusao.alterados.length < perguntaInclusao.total && (
              <Button
                variant="outline"
                onClick={() => {
                  perguntaInclusao.responder("naoAlterados");
                  setPerguntaInclusao(null);
                }}
              >
                Desfazer só os não alterados
              </Button>
            )}
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                perguntaInclusao?.responder("todos");
                setPerguntaInclusao(null);
              }}
            >
              Desfazer todos
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Salvar visão */}
      <Dialog
        open={saveViewOpen}
        onOpenChange={(aberto) => {
          setSaveViewOpen(aberto);
          // Fechar sem salvar DESCARTA a alteração pendente: a visão do sistema
          // segue como estava.
          if (!aberto) setPendente(null);
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{pendente ? "Salvar como nova visão" : "Salvar visão"}</DialogTitle>
            <DialogDescription>
              {pendente
                ? // Sem visão nenhuma não há nome a citar: a grade está no layout
                  // de definição das colunas.
                  `${
                    visaoAtual
                      ? `Só quem criou a visão “${visaoAtual.nome}” (ou um administrador) pode alterar as colunas dela.`
                      : "Sem uma visão aplicada, a grade mostra as colunas no layout do sistema, que não pode ser alterado aqui."
                  } Dê um nome para salvar a sua alteração como uma visão nova — ela fica disponível para todos os usuários —, ou cancele para manter como está.`
                : "A visão guarda os filtros e as colunas atuais (quais aparecem, a ordem, as fixadas e as larguras) e fica disponível para todos os usuários."}
            </DialogDescription>
          </DialogHeader>
          <Input
            placeholder="Nome da visão"
            value={saveViewName}
            onChange={(evento) => setSaveViewName(evento.target.value)}
            onKeyDown={(evento) => evento.key === "Enter" && handleSaveView()}
            autoFocus
          />
          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => {
                setSaveViewOpen(false);
                setPendente(null);
              }}
            >
              Cancelar
            </Button>
            <Button onClick={handleSaveView} disabled={!saveViewName.trim()}>
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Preview de importação */}
      <DialogoImportacao
        aberto={importDialogOpen}
        resumo={importResumo}
        etapa={etapaImport}
        onEtapa={setEtapaImport}
        aplicando={importApplying}
        onEncerrar={() => void encerrarConferencia()}
        onConfirmar={handleImportConfirm}
      />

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
              onChange={(evento) => setEstornoMotivo(evento.target.value)}
              onKeyDown={(evento) => evento.key === "Enter" && handleEstorno()}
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

      {/* Memória de cálculo: a conta da linha, com os números que entraram. */}
      <Dialog open={!!memoria} onOpenChange={(aberto) => !aberto && setMemoria(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Calculator className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              {memoria?.titulo}
            </DialogTitle>
            <DialogDescription>
              Como o sistema chegou a este valor nesta linha. Campo somente leitura.
            </DialogDescription>
          </DialogHeader>

          {memoria?.carregando && (
            <p className="text-sm text-muted-foreground">Carregando os insumos…</p>
          )}
          {memoria?.erro && <p className="text-sm text-destructive">{memoria.erro}</p>}

          {memoria?.dados && (
            <div className="space-y-3 text-sm">
              <div>
                <p className="mb-1 text-xs font-medium text-muted-foreground">Fórmula</p>
                <p className="rounded bg-muted px-2 py-1.5 font-mono text-xs leading-relaxed">
                  {formulaDe(memoria.colId)?.formula}
                </p>
              </div>

              {memoria.dados.passos.length > 0 && (
                <div>
                  <p className="mb-1 text-xs font-medium text-muted-foreground">
                    Com os valores desta linha
                  </p>
                  {memoria.dados.passos.map((passo) => (
                    <p
                      key={passo}
                      className="rounded bg-muted px-2 py-1.5 font-mono text-xs leading-relaxed"
                    >
                      {passo}
                    </p>
                  ))}
                </div>
              )}

              {memoria.dados.motivo && (
                <p className="rounded border-l-2 border-l-amber-500 bg-amber-500/5 px-2 py-1.5 text-xs">
                  {memoria.dados.motivo}
                </p>
              )}

              <div className="flex items-baseline justify-between border-t pt-3">
                <span className="text-xs font-medium text-muted-foreground">Resultado</span>
                <span className="font-mono text-base font-semibold tabular-nums">
                  {memoria.dados.resultado}
                </span>
              </div>

              <details className="text-xs text-muted-foreground">
                <summary className="cursor-pointer select-none">Convenções do cálculo</summary>
                <ul className="mt-1.5 list-disc space-y-1 pl-4">
                  {CONVENCOES.map((convencao) => (
                    <li key={convencao}>{convencao}</li>
                  ))}
                </ul>
              </details>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ─── ABRIR CADASTROS NUMA NOVA ABA (1.4.19) ──────────────────────────────────

/** Coluna de cadastro auxiliar → a tela dele. */
const TELA_DO_CADASTRO: Record<string, [url: string, titulo: string]> = {
  origemDespesa: ["/cadastros/origem-despesa", "Origem da despesa"],
  tipoObra: ["/cadastros/tipos-obra", "Tipos de obra"],
  moeda: ["/cadastros/moedas", "Moedas"],
  contratoSaIndice: ["/cadastros/indices", "Índices de reajuste"],
  contratoSaPais: ["/cadastros/paises", "Países"],
  contratoVendaPais: ["/cadastros/paises", "Países"],
  territorioExibicao: ["/cadastros/paises", "Países"],
  funcao: ["/cadastros/funcoes", "Funções"],
  considerarFuncao: ["/cadastros/funcoes", "Funções"],
  orcamento: ["/cadastros/orcamento", "Orçamento"],
  situacao: ["/cadastros/situacoes-pagamento", "Situações de pagamento"],
  tipoSolicitacao: ["/cadastros/tipos-solicitacao", "Tipos de solicitação"],
};

/**
 * Opções da lista de edição de uma coluna de cadastro (1.4.31): só os ATIVOS —
 * vínculo novo com inativo o servidor recusa —, mais os inativos que são o
 * valor atual de alguma linha da página (`emUso`, pelo nome que a célula
 * mostra; ver `chaveInativosEmUso`). Antes a lista oferecia todos.
 */
function opcoesDaEdicao(
  itens: readonly LookupItem[],
  emUso: readonly string[] | undefined,
  rotulo: (item: LookupItem) => string = (item) => item.nome,
): { value: string; label: string; texto: string }[] {
  const manter = new Set(emUso ?? []);
  return (
    itens
      .filter((item) => item.status === "ATIVO" || manter.has(item.nome))
      // `texto`: a célula mostra só o nome, mesmo quando a lista mostra mais.
      .map((item) => ({ value: item.id, label: rotulo(item), texto: item.nome }))
  );
}

/**
 * Botão direito numa célula de Conexos: abrir, numa aba nova, os cadastros da
 * linha — o da coluna clicada primeiro. A tela de Conexos fica como está.
 */
function acoesDeAbaDaCelula(linha: ConexoRow, colId: string): AcaoDaCelula[] {
  const raw = linha._raw;
  const icone = <SquarePlus className="h-3 w-3" />;
  const com = (rotulo: string, nome: string | undefined) =>
    nome ? `${rotulo} (${nome.length > 28 ? `${nome.slice(0, 27)}…` : nome})` : rotulo;
  const acao = (rotulo: string, url: string, titulo: string): AcaoDaCelula => ({
    rotulo,
    acao: () => abrirEmNovaAba(url, titulo),
    icone,
  });
  const comNome = (base: string, nome: string | undefined) => (nome ? `${base} · ${nome}` : base);

  const participante = raw.pessoaId
    ? acao(
        com("Abrir o participante numa nova aba", linha.participante),
        `/cadastros/pessoas/${encodeURIComponent(raw.pessoaId)}`,
        comNome("Pessoa", linha.participante),
      )
    : null;
  const favorecido = raw.favorecidoPessoaId
    ? acao(
        com("Abrir o favorecido numa nova aba", linha.contratada),
        `/cadastros/pessoas/${encodeURIComponent(raw.favorecidoPessoaId)}`,
        comNome("Pessoa", linha.contratada),
      )
    : null;
  const contrato = raw.contratoId
    ? acao(
        com("Abrir o contrato numa nova aba", linha.numeroContrato),
        `/contratos/${encodeURIComponent(raw.contratoId)}`,
        comNome("Contrato", linha.numeroContrato),
      )
    : null;
  const produto = raw.produtoId
    ? acao(
        com("Abrir o produto numa nova aba", linha.produto),
        `/produtos/${encodeURIComponent(raw.produtoId)}`,
        comNome("Produto", linha.produto),
      )
    : null;
  const tela = TELA_DO_CADASTRO[colId];
  const cadastro = tela ? acao(`Abrir ${tela[1]} numa nova aba`, tela[0], tela[1]) : null;

  // A da coluna clicada vem primeiro; as demais seguem a ordem da linha.
  const primeiro = colId.startsWith("participante")
    ? participante
    : colId.startsWith("contratada")
      ? (favorecido ?? contrato)
      : colId.startsWith("contrato") ||
          [
            "numeroContrato",
            "numeroContratoSUse",
            "contratante",
            "interveniente",
            "dataAssinatura",
          ].includes(colId)
        ? contrato
        : [
              "produto",
              "numeroCapitulos",
              "dataInicioGravacao",
              "dataFimGravacao",
              "dataInicioExibicao",
              "dataFimExibicao",
            ].includes(colId)
          ? produto
          : cadastro;
  const lista = [primeiro, participante, favorecido, contrato, produto, cadastro].filter(
    (item): item is AcaoDaCelula => !!item,
  );
  return [...new Set(lista)];
}
