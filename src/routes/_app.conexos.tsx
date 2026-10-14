import { decimalDoBanco, dividirPor100 } from "@/lib/decimal";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  ScrollText,
  Download,
  Upload,
  Table as TableIcon,
  Bookmark,
  Check,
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
  Calculator,
} from "lucide-react";
import { toast } from "@/lib/toast";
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
  auditarLinhas,
} from "@/lib/conexos/store";
import { textoGravadoDoCampoPessoa } from "@/lib/conexos/campo-pessoa-valor";
import { BotaoDesfazer } from "@/components/conexos/botao-desfazer";
import type {
  AcaoDeLinhas,
  AcaoDesfazivel,
  ControleDesfazer,
  EstadoDaPilha,
} from "@/components/conexos/grade-planilha";
import { ORIGEM_CONEXO_LABEL } from "@/lib/conexos/types";
import type { Conexo, ConexoAudit } from "@/lib/conexos/types";
import {
  bulkInsertConexos,
  bulkInsertAudit,
  saveConexoAuditArquivo,
  getConexoAuditArquivo,
  listConexosPage,
  reserveConexoIds,
  getConexoById,
  updateConexoFields,
  updateConexoFieldsLote,
  listarValoresColuna,
  getInsumosCalculo,
  assinaturaConexos,
  deleteConexosByIds,
  desfazerInclusaoConexos,
  restaurarConexosExcluidos,
} from "@/lib/conexos/actions";
import {
  alterarTipoContratoDoConexo,
  editarCampoPessoaDoConexo,
  listarPessoasParaEscolha,
  trocarParteDoConexo,
} from "@/lib/conexos/edicao-cadastros-actions";
import { lerConflito } from "@/lib/conexos/conflito";
import { usePresenca } from "@/lib/conexos/use-presenca";
import { PresencaCabecalho } from "@/components/conexos/presenca-cabecalho";
import { ConferenciaInconsistencias } from "@/components/conexos/conferencia-inconsistencias";
import {
  patchProdutoFields,
  patchLicenciamentoFields,
  patchReexibicaoFields,
  invalidarProdutos,
} from "@/lib/produtos/store";
import {
  bulkInsertProdutos,
  criarLicenciamentoParaConexo,
  getProdutoById,
} from "@/lib/produtos/actions";
import type { ElencoItem, LicenciamentoItem, ReexibicaoItem, Produto } from "@/lib/produtos/types";
import { invalidarPessoas } from "@/lib/pessoas/store";
import { bulkInsertPessoas, updatePessoaFields } from "@/lib/pessoas/actions";
import type { Pessoa } from "@/lib/pessoas/types";
import { invalidarContratos } from "@/lib/contratos/store";
import type { Contrato, ParteContrato } from "@/lib/contratos/types";
import { calcValorBruto, calcValorLiquido } from "@/lib/contratos/types";
import {
  bulkInsertContratos,
  getContratoById,
  updateContratoFields,
} from "@/lib/contratos/actions";

/**
 * Grava campos de um contrato direto no servidor.
 *
 * Substitui `updateContrato` do store, que fazia merge sobre o cache em memória
 * e SÓ persistia se o contrato estivesse lá — sem o cache carregado, a gravação
 * sumia em silêncio. Ver `updateContratoFields` e F7.1 da auditoria.
 */
async function patchContrato(id: string, patch: Record<string, unknown>): Promise<void> {
  await updateContratoFields({ data: { id, patch } });
}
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
import { decodificarLinha, type PaginaConexos } from "@/lib/conexos/pagina";
import { usePreferenciaPersistida } from "@/lib/preferences/persistido";
import { usePreferencesReady } from "@/lib/preferences/store";
import { GRID_CONEXOS, type VisaoSistema } from "@/lib/admin/visoes-actions";
import { EVENTO_JANELA_COLUNAS, EVENTO_JANELA_IMPORTACAO } from "@/lib/eventos/protocolo";
import type { JsonValue } from "@/db/schema";

// ─── COMPONENTES ─────────────────────────────────────────────────────────────
import {
  DataTable,
  defaultFormatter,
  type Agregado,
  type ColumnDef,
  type FilterValue,
} from "@/components/conexos/data-table";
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
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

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
  enviarPlanilhaImportacao,
  aplicarImportacao,
  andamentoImportacao,
  cancelarImportacao,
  retomarImportacao,
  desfazerImportacao,
  type ResumoImportacao,
} from "@/lib/conexos/import-actions";

/** Acima disto a planilha não é anexada ao log de auditoria (só os metadados). */
const LIMITE_ARQUIVO_AUDITORIA = 25 * 1024 * 1024;
import { parseNumberBR, parseDateISO } from "@/lib/conexos/import";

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

// ─── CONSTANTES ──────────────────────────────────────────────────────────────

const PAGE_SIZES = [50, 100, 250, 500];
// "Todos": limite alto e concreto (validável no servidor; cabe 200k+ com folga).
const PAGE_SIZE_ALL = 1_000_000;
// ── Layout das colunas: é da VISÃO ──────────────────────────────────────────
// Visibilidade, ordem, fixação e largura eram preferências de CADA usuário nas
// chaves abaixo. Passaram a pertencer à visão (`VisaoSistema`).
// As chaves antigas só são LIDAS uma vez, para virar a "Minha visão" de quem
// já tinha configurado algo (ver `LAYOUT_MIGRADO`); depois ficam inertes.
// `conexos:cols:order:v1` (a ordem antiga) foi descartada por decisão — não
// entra na migração.
const STORAGE_COLS = "conexos:cols:v1";
const STORAGE_PINNED = "conexos:cols:pinned:v1";
/** As preferências da DataTable; só `larguras` interessa à migração. */
const STORAGE_GRID = "grid:conexos:v1";
/** Marca que a configuração antiga deste usuário já virou visão. */
const LAYOUT_MIGRADO = "conexos:layout-na-visao:v1";
/** Marca que as visões pessoais deste usuário já viraram compartilhadas. */
const VISOES_COMPARTILHADAS = "conexos:visoes-compartilhadas:v1";
/** A última visão aplicada — é onde a grade reabre depois de recarregar. */
const STORAGE_VISAO_ATUAL = "conexos:visao-atual:v1";
/** Lista vazia ESTÁVEL: uma `[]` nova a cada render refaria as colunas da grade. */
const SEM_OCULTAS: string[] = [];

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

/**
 * Célula de percentual com EXCEÇÃO do conexo: o valor efetivo com a mesma
 * marca âmbar do "Total pago ao elenco", e a dica dizendo o que o contrato tem
 * e como voltar a seguir o contrato. Sem exceção, só o valor.
 */
function marcaExcecaoPct(
  efetivo: unknown,
  excecao: unknown,
  doContrato: string | null | undefined,
) {
  const texto = defaultFormatter("percent", efetivo);
  if (excecao == null) return texto;
  const contrato = doContrato == null ? "nenhum %" : defaultFormatter("percent", doContrato);
  return (
    <span
      className="inline-flex items-center gap-1.5"
      title={`Exceção deste conexo. O contrato tem ${contrato}. Apague a célula para voltar a seguir o contrato.`}
    >
      <span
        aria-hidden
        className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500 dark:bg-amber-400"
      />
      {texto}
    </span>
  );
}

export const Route = createFileRoute("/_app/conexos")({
  head: () => ({ meta: [{ title: "Conexos — Gestão de Conexos" }] }),
  component: ConexosPage,
});

// ─── TIPOS LOCAIS ────────────────────────────────────────────────────────────

/**
 * Tudo o que a visão decide sobre as COLUNAS. O nome (rótulo) fica de fora de
 * propósito: é da coluna e vale para todos (`conexos_colunas_rotulo`), não do
 * layout de uma visão.
 */
interface LayoutColunas {
  visibleCols: Record<string, boolean>;
  colOrder: Record<string, number>;
  colPinned: Record<string, boolean>;
  larguras: Record<string, number>;
  /**
   * Totalizadores do rodapé (coluna → agregado). Entrou na visão porque é
   * escolha DA CONFERÊNCIA, não de quem olha: quem monta "Conferência do mês"
   * soma o valor porque é disso que a conferência trata, e quem aplica a visão
   * precisa do mesmo rodapé. Antes ficava na preferência de grade de cada um,
   * e por isso "Descartar alterações" não o devolvia.
   *
   * A densidade ficou de fora, de propósito: essa sim é conforto de quem olha.
   */
  totalizadores: Record<string, Agregado>;
}

const LAYOUT_VAZIO: LayoutColunas = {
  visibleCols: {},
  colOrder: {},
  colPinned: {},
  larguras: {},
  totalizadores: {},
};

/**
 * O layout que uma visão define, com as chaves das colunas unificadas já
 * migradas — a MESMA leitura em todo lugar, senão o retrato de uma visão recém
 * aplicada nasceria diferente da tela e ela abriria "(alterada)".
 */
function layoutDaVisao(v: {
  visibleCols?: Record<string, boolean>;
  colOrder?: Record<string, number>;
  colPinned?: Record<string, boolean>;
  larguras?: Record<string, number>;
  totalizadores?: Record<string, string>;
}): LayoutColunas {
  return {
    visibleCols: migrarChavesUnificadas(v.visibleCols ?? {}),
    colOrder: migrarChavesUnificadas(v.colOrder ?? {}),
    colPinned: migrarChavesUnificadas(v.colPinned ?? {}),
    larguras: migrarChavesUnificadas(v.larguras ?? {}),
    totalizadores: migrarChavesUnificadas((v.totalizadores ?? {}) as Record<string, Agregado>),
  };
}

/**
 * Uma linha do menu "Visões". Toda visão é de todos (ver
 * `admin/visoes-actions.ts`); `podeAlterar` diz se ESTA pessoa pode salvar
 * alterações nela ou apagá-la — quem criou, ou um administrador. É o que decide
 * se a linha ganha lixeira.
 */
type VisaoNoMenu = VisaoSistema & { podeAlterar: boolean };

// ─── UTILITÁRIOS ─────────────────────────────────────────────────────────────

/**
 * Retrato do que uma visão define: filtros + colunas visíveis + ordem, em texto.
 *
 * Serve só para comparar — "a tela ainda é a visão que foi aplicada?". Por isso
 * um `JSON.stringify` basta: as duas pontas montam o objeto na mesma ordem de
 * chaves (a mesma visão, o mesmo caminho), e o que importa é detectar MUDANÇA,
 * não provar igualdade estrutural.
 *
 * Fora do componente porque é pura, e porque quem a usa primeiro é o efeito da
 * visão inicial — uns novecentos linhas antes de onde as visões do usuário são
 * tratadas.
 */
function retrato(f: Record<string, FilterValue | undefined>, l: LayoutColunas): string {
  // Campos em ordem FIXA: o layout pode ter sido montado por caminhos
  // diferentes (visão aplicada x edição na tela) e a ordem das chaves do objeto
  // de fora não pode decidir se "mudou".
  return JSON.stringify({
    f,
    c: l.visibleCols,
    o: l.colOrder,
    p: l.colPinned,
    w: l.larguras,
    t: l.totalizadores,
  });
}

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

/** Tipos de cadastro de pessoa: o código gravado e o rótulo que a grade mostra. */
const TIPOS_CADASTRO = [
  { value: "PF_BRASILEIRA", label: "PF Brasileira" },
  { value: "PJ_BRASILEIRA", label: "PJ Brasileira" },
  { value: "PF_ESTRANGEIRA", label: "PF Estrangeira" },
  { value: "PJ_ESTRANGEIRA", label: "PJ Estrangeira" },
];

/**
 * Sufixo da coluna de pessoa → campo do cadastro, para a gravação
 * (`editarCampoPessoaDoConexo`). As colunas são `<prefixo><Sufixo>`.
 */
const CAMPO_PESSOA_DO_SUFIXO = {
  TipoCadastro: "tipoCadastro",
  Cnpj: "cnpj",
  Cpf: "cpf",
  NumeroIdentificacao: "numeroIdentificacao",
  CodigoSap: "codigoSap",
  Email: "email",
  DataNascimento: "dataNascimento",
  Falecido: "participanteFalecido",
  TelefoneCelular: "telefonesCelular",
  TelefoneFixo: "telefonesFixo",
} as const;

/**
 * O que a célula de um campo do cadastro da pessoa mostra depois de gravar
 * (1.1.11) — o servidor formata CPF, CNPJ e telefones. É contra isso que o
 * Ctrl+Z confere; as demais colunas gravam como foram digitadas.
 */
function textoGravado(colId: string, valor: string): string | null {
  const m = /^(participante|contratada)(.+)$/.exec(colId);
  if (!m || !(m[2] in CAMPO_PESSOA_DO_SUFIXO)) return null;
  return textoGravadoDoCampoPessoa(
    CAMPO_PESSOA_DO_SUFIXO[m[2] as keyof typeof CAMPO_PESSOA_DO_SUFIXO],
    valor,
  );
}

/**
 * Colunas dos campos do cadastro de uma pessoa (participante ou empresa
 * contratada). Os valores vêm do JOIN com `pessoas` na grade.
 *
 * Eram só de leitura; desde a 1.1.7 são editáveis para quem pode alterar o
 * cadastro de pessoas — a mesma permissão que o servidor cobra. A edição grava
 * no CADASTRO, e por isso vale para todos os conexos da pessoa; a barra de
 * valor diz isso antes de a pessoa editar (`avisoEdicao`).
 */
function pessoaColumnDefs(
  prefix: string,
  label: string,
  editavel: boolean,
): ColumnDef<ConexoRow>[] {
  const get = (suffix: string) => (r: ConexoRow) =>
    (r as unknown as Record<string, string>)[`${prefix}${suffix}`] ?? "";
  const aviso = `Altera o cadastro da pessoa (${label.toLowerCase()}) — vale para todos os conexos dela.`;
  const cols: ColumnDef<ConexoRow>[] = [
    {
      id: `${prefix}TipoCadastro`,
      header: `Tipo de cadastro (${label})`,
      type: "enum",
      accessor: get("TipoCadastro"),
      width: 160,
      editOptions: TIPOS_CADASTRO,
      editOptionsRequired: true,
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
  return editavel ? cols.map((c) => ({ ...c, editable: true, avisoEdicao: aviso })) : cols;
}

// ─── COMPONENTE PRINCIPAL ────────────────────────────────────────────────────

function ConexosPage() {
  const { has } = usePermissions();
  const { user } = useAuth();
  const canEditar = has("conexos.editar");
  // Editar o cadastro da pessoa e as partes/tipo do contrato pela grade (1.1.7)
  // exige, além de editar conexos, a permissão que o SERVIDOR cobra em cada um.
  const podeEditarPessoa = canEditar && has("cadastros.pessoas.alterar");
  const podeEditarContrato = canEditar && has("contratos.alterar");
  // Pessoas para escolher Cliente / Contratada / Interveniente na célula.
  // Carregada só para quem pode trocar a parte — são ~2 mil nomes.
  const [pessoasEscolha, setPessoasEscolha] = useState<
    { id: string; nome: string; documento: string }[]
  >([]);
  useEffect(() => {
    if (!podeEditarContrato) return;
    let vivo = true;
    listarPessoasParaEscolha()
      .then((l) => {
        if (vivo) setPessoasEscolha(l);
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, [podeEditarContrato]);
  /**
   * Opções de pessoa para a lista da célula. O rótulo é o NOME, que é o que a
   * célula mostra; só quando dois cadastros têm o mesmo nome o documento entra
   * no rótulo, para a escolha não ser às cegas.
   */
  const opcoesPessoa = useMemo(() => {
    const vezes = new Map<string, number>();
    for (const p of pessoasEscolha) vezes.set(p.nome, (vezes.get(p.nome) ?? 0) + 1);
    return pessoasEscolha.map((p) => ({
      value: p.id,
      label: (vezes.get(p.nome) ?? 0) > 1 ? `${p.nome} · ${p.documento || p.id}` : p.nome,
    }));
  }, [pessoasEscolha]);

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
  const canGerenciarColunas = has("conexos.gerenciar_colunas");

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

  // ── TRAVA DE IMPORTAÇÃO: uma de cada vez, no sistema inteiro ──────────────
  //
  // Só o SERVIDOR impede de fato (o INSERT condicional em
  // `enviarPlanilhaImportacao`); isto aqui é conforto, e existe para a pessoa
  // não escolher um arquivo, esperar o envio e só então descobrir que não podia.
  // A recusa do servidor continua tratada no `catch`, para a corrida de
  // milissegundos que nenhum botão desabilitado cobre.
  const [travaImport, setTravaImport] = useState<{
    travada: boolean;
    texto: string;
    porQuem?: string;
    importId?: string;
    status?: string;
    /** A trava é minha — então dá para retomar ou descartar. */
    minha?: boolean;
  } | null>(null);
  const recarregarTrava = useCallback(async () => {
    try {
      const { estadoImportacao } = await import("@/lib/conexos/import-actions");
      const e = await estadoImportacao();
      setTravaImport({
        travada: e.travada,
        texto: e.texto,
        porQuem: e.porQuem,
        importId: e.importId,
        status: e.status,
        minha: e.minha,
      });
    } catch {
      // Sem resposta, não atrapalha: o botão fica habilitado e quem recusa é o
      // servidor. Travar a tela por causa de uma consulta que falhou seria
      // transformar um problema de rede em impedimento de trabalho.
      setTravaImport(null);
    }
  }, []);
  useEffect(() => {
    if (!canImportar) return;
    void recarregarTrava();
  }, [canImportar, recarregarTrava]);
  // Ao vivo: o servidor avisa quando a trava muda de mão, e o botão dos outros
  // reabilita sozinho assim que a carga termina.
  useEffect(() => {
    if (typeof window === "undefined" || !canImportar) return;
    const reler = () => void recarregarTrava();
    window.addEventListener(EVENTO_JANELA_IMPORTACAO, reler);
    return () => window.removeEventListener(EVENTO_JANELA_IMPORTACAO, reler);
  }, [canImportar, recarregarTrava]);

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
   * Andamento da aplicação, que roda em segundo plano no servidor (1.1.13):
   * a fase e, quando ela conta linhas, quantas já foram.
   */
  const [importProgress, setImportProgress] = useState<{
    fase: string;
    done: number;
    total: number;
  } | null>(null);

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
    const t = setInterval(() => void renovar(), 3 * 60 * 1000);
    return () => clearInterval(t);
  }, [importDialogOpen, importResumo?.importId, importApplying]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Página atual de linhas (vinda do servidor).
  const rows = pageData.rows;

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
  // Blocos do "Todos" buscados em paralelo. O gargalo é o servidor calculando as
  // colunas; enquanto um bloco é montado no SQL Server, os outros já estão a
  // caminho. Acima de ~4 a fila do pool de conexões passa a ser o limite e o
  // pico de memória do navegador cresce sem ganho de tempo.
  const LOAD_ALL_PARALELO = 4;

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
    uso: Map<number, number>; // bloco → último acesso (para descartar o antigo)
    buscando: Set<number>;
  };
  const janelaRef = useRef<Janela | null>(null);
  // O servidor manda linha como ARRAY (ver pagina.ts); `decodificar` remonta a
  // linha da grade. Fazer isso aqui evita alocar 200 mil objetos de ~120
  // propriedades no JSON.parse, que é onde a aba engasgava.
  type PageRes = PaginaConexos;
  const decodificar = (res: PaginaConexos): ConexoRow[] =>
    res.rows.map((v) => decodificarLinha(v, res.cols));
  const fetchPage = async (q: Query) => {
    lastQueryRef.current = q;
    // Consulta nova (página, filtro, ordem): as linhas recém-incluídas voltam
    // ao lugar natural, e as marcas saem.
    if (recemChaveRef.current !== null && recemChaveRef.current !== JSON.stringify(q)) {
      recemChaveRef.current = null;
      setRecemCriadas([]);
      setMarcas(new Map());
    }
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
      totalizadores: totalizadoresRef.current,
      // Só as colunas visíveis: o servidor não calcula nem serializa o resto.
      cols: visibleColsRef.current,
    };
    try {
      if (q.pageSize > LOAD_ALL_CHUNK) {
        // ── "Todos": JANELA DESLIZANTE ──────────────────────────────────────
        // Antes esta ramificação baixava as 200 mil linhas em blocos de 20 mil
        // e as guardava todas em memória: 3min36 e 1,2 GB de heap, medido. Agora
        // carrega só o total (contagem barata) e o primeiro bloco; o resto vem
        // conforme a rolagem, por `carregarFaixa`. A grade continua mostrando
        // 200.008 registros e a barra de rolagem continua do tamanho certo —
        // `rows` é um array ESPARSO do tamanho total.
        const primeiro = (await listConexosPage({
          data: { ...base, page: 0, pageSize: JANELA_BLOCO, withMeta: true },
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
          uso: new Map([[0, Date.now()]]),
          buscando: new Set(),
        };
        setPageData({ rows: linhas, total, totals });
      } else {
        janelaRef.current = null;
        const res = (await listConexosPage({
          data: { ...base, page: q.page, pageSize: q.pageSize },
        })) as PageRes;
        if (myReq === reqIdRef.current)
          setPageData({ rows: decodificar(res), total: res.total, totals: res.totals });
      }
    } catch (err) {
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
   * mais antigos acima do teto. Chamada pela grade a cada mudança de rolagem.
   *
   * Idempotente e tolerante a corrida: blocos já em voo ficam em `buscando`, e
   * resposta de uma consulta antiga (`req` diferente) é ignorada.
   */
  const carregarFaixa = useCallback(async (inicio: number, fim: number) => {
    const j = janelaRef.current;
    if (!j) return; // só existe no modo "Todos"

    const de = Math.max(0, Math.floor(inicio / JANELA_BLOCO) - JANELA_PREFETCH);
    const ate = Math.min(
      Math.ceil(j.total / JANELA_BLOCO) - 1,
      Math.floor(fim / JANELA_BLOCO) + JANELA_PREFETCH,
    );

    const faltando: number[] = [];
    for (let b = de; b <= ate; b++) {
      j.uso.set(b, Date.now()); // visível agora → não é candidato a descarte
      if (j.buscando.has(b)) continue;
      if (j.linhas[b * JANELA_BLOCO] !== undefined) continue; // já carregado
      faltando.push(b);
    }
    if (!faltando.length) return;

    for (const b of faltando) j.buscando.add(b);
    await Promise.all(
      faltando.map(async (b) => {
        try {
          const res = (await listConexosPage({
            data: { ...j.base, page: b, pageSize: JANELA_BLOCO, withMeta: false },
          })) as PageRes;
          if (janelaRef.current !== j || j.req !== reqIdRef.current) return; // obsoleto
          const linhas = decodificar(res);
          const off = b * JANELA_BLOCO;
          for (let i = 0; i < linhas.length; i++) j.linhas[off + i] = linhas[i];
        } catch (err) {
          console.error("[conexos] falha ao carregar bloco", b, err);
        } finally {
          j.buscando.delete(b);
        }
      }),
    );
    if (janelaRef.current !== j || j.req !== reqIdRef.current) return;

    // Descarta os blocos menos usados — é o que mantém a memória constante.
    if (j.uso.size > JANELA_MAX_BLOCOS) {
      const porIdade = [...j.uso.entries()].sort((a, b) => a[1] - b[1]);
      for (const [b] of porIdade.slice(0, j.uso.size - JANELA_MAX_BLOCOS)) {
        const off = b * JANELA_BLOCO;
        const ate2 = Math.min(off + JANELA_BLOCO, j.total);
        for (let i = off; i < ate2; i++) delete j.linhas[i];
        j.uso.delete(b);
      }
    }
    // Referência nova para o React perceber; o array esparso não é copiado
    // valor a valor — `slice` preserva os buracos.
    setPageData({ rows: j.linhas.slice(), total: j.total, totals: j.totals });
  }, []);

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
      const promessa = new Promise<void>((r) => (resolver = r));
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
        // O atributo é do PRODUTO, mas o negócio precisa excepcionar um
        // participante sem mexer nos demais. A célula mostra o valor efetivo e
        // marca quando ele é próprio da linha, com a dica dizendo o que o
        // produto tem e como voltar a herdar — sem a marca, duas linhas do
        // mesmo produto com valores diferentes pareceriam erro do sistema.
        render: (r) => {
          const efetivo = defaultFormatter("money", r.totalPagoElenco);
          if (r._raw.totalPagoAplicacaoElenco == null) return efetivo;
          const doProduto = defaultFormatter("money", r.totalPagoElencoProduto);
          return (
            <span
              className="inline-flex items-center gap-1.5"
              title={`Exceção deste conexo. O produto tem ${doProduto}. Apague a célula para voltar a herdar.`}
            >
              <span
                aria-hidden
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500 dark:bg-amber-400"
              />
              {efetivo}
            </span>
          );
        },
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
        ...edicaoTipoContrato,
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
        ...edicaoParte,
      },
      {
        id: "contratada",
        header: "Contratada",
        type: "text",
        accessor: (r) => r.contratada,
        width: 200,
        ...edicaoParte,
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
        accessor: (r) => r.interveniente,
        width: 200,
        ...edicaoParte,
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
        // Data de assinatura é atributo do CONTRATO, não do tipo: o cadastro
        // tem um campo só. Venda tem precedência; sem contrato de venda,
        // mostra a do SA. Mesma regra da Moeda, logo abaixo.
        id: "dataAssinatura",
        header: "Data de assinatura",
        type: "date",
        accessor: (r) => r.dataAssinatura,
        width: 180,
        editable: true,
      },
      {
        // Moeda é atributo do CONTRATO, não do tipo: o cadastro tem uma só.
        // Venda tem precedência; sem contrato de venda, mostra a do SA.
        id: "moeda",
        header: "Moeda",
        type: "enum",
        accessor: (r) => r.moeda,
        width: 140,
        editable: true,
        editOptions: moedas.map((m) => ({ value: m.id, label: m.nome })),
      },
      {
        // Índice de reajuste existe SÓ em contrato de Serviços Artísticos — não
        // há coluna equivalente para o contrato de Venda, de propósito.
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
        // Efetivo: exceção do conexo, senão o do contrato. A marca e a dica
        // seguem o "Total pago ao elenco".
        render: (r) =>
          marcaExcecaoPct(
            r.contratoSaPercReexibicao,
            r._raw.percSobreReexibicao,
            r.percDoContrato?.reexibicao,
          ),
      },
      {
        id: "contratoSaPercReexibicaoParcial",
        header: "% sobre reexibição parcial (SA)",
        type: "percent",
        accessor: (r) => r.contratoSaPercReexibicaoParcial,
        width: 210,
        editable: true,
        // Efetivo: exceção do conexo, senão o do contrato. A marca e a dica
        // seguem o "Total pago ao elenco".
        render: (r) =>
          marcaExcecaoPct(
            r.contratoSaPercReexibicaoParcial,
            r._raw.percSobreReexibicaoParcial,
            r.percDoContrato?.reexibicaoParcial,
          ),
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
      ...pessoaColumnDefs("participante", "Participante", podeEditarPessoa),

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
        ...edicaoTipoContrato,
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
        // Efetivo: exceção do conexo, senão o do contrato. A marca e a dica
        // seguem o "Total pago ao elenco".
        render: (r) =>
          marcaExcecaoPct(r.contratoVendaPercVenda, r._raw.percSobreVenda, r.percDoContrato?.venda),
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

      // ── LICENCIAMENTO / REEXIBIÇÃO (unificados pela origem) ───────────────
      // Uma coluna por conceito: conexo de venda lê do licenciamento, conexo de
      // reexibição lê da reexibição. A edição segue o mesmo caminho.
      {
        id: "orcamento",
        header: "Orçamento",
        type: "enum",
        accessor: (r) => r.orcamento,
        width: 200,
        editable: true,
        editOptions: orcamentos.map((o) => ({ value: o.id, label: `${o.codigo} — ${o.nome}` })),
      },
      {
        id: "ordem",
        header: "Ordem",
        type: "text",
        accessor: (r) => r.ordem,
        width: 130,
        editable: true,
      },
      {
        id: "dataBase",
        header: "Data base",
        type: "date",
        accessor: (r) => r.dataBase,
        width: 160,
        editable: true,
      },
      {
        id: "observacoes",
        header: "Observações",
        type: "text",
        accessor: (r) => r.observacoes,
        width: 220,
        editable: true,
      },

      // ── REEXIBIÇÃO (sem par do lado da venda) ─────────────────────────────
      {
        id: "dataReexibicao",
        header: "Data da reexibição",
        type: "date",
        accessor: (r) => r.dataReexibicao,
        width: 160,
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

    // Aplica overrides de rótulo. A explicação didática vem de
    // `formulas-didaticas.ts`, a mesma fonte que alimenta o comentário do
    // cabeçalho e a aba "Dicionário" da planilha exportada; a ORIGEM vem de
    // `field-sources.ts`, mantida em dia por `verificar-origens-colunas.ts`.
    const withOverrides = cols.map((c) => ({
      ...c,
      header: effectiveLabel(c.id, c.header, columnsCfg.rotulos),
      headerPadrao: c.header,
      computed: c.computed || RF007_CALC_IDS.has(c.id),
      explicacao: formulaDe(c.id),
      origem: sourceOf(c.id) || undefined,
    }));

    // Colunas customizadas criadas pelo usuário. TODAS entram aqui — mostrar ou
    // esconder é decisão da visão (`isVisible`), como nas nativas.
    const customCols: ColumnDef<ConexoRow>[] = columnsCfg.custom.map((cc) => ({
      id: `cf:${cc.technicalName}`,
      header: cc.label,
      type: tipoToColumnType(cc.type),
      accessor: (r: ConexoRow) => r._raw.customFields?.[cc.technicalName],
      width: 160,
      enumOptions:
        cc.type === "lista" ? cc.opcoes : cc.type === "checkbox" ? ["Sim", "Não"] : undefined,
      // Editáveis na grade desde a 1.1.7 — antes não eram, sem motivo: o valor
      // é do próprio conexo (`custom_fields`), como os demais campos dele.
      editable: true,
      editOptions:
        cc.type === "lista"
          ? (cc.opcoes ?? []).map((o) => ({ value: o, label: o }))
          : cc.type === "checkbox"
            ? [
                { value: "Sim", label: "Sim" },
                { value: "Não", label: "Não" },
              ]
            : undefined,
      tooltip: `Campo customizado (${cc.entidade}) — ${cc.technicalName}`,
      origem: `Coluna criada no gerenciador de colunas (${ENTIDADE_LABEL[cc.entidade] ?? cc.entidade}). Nome técnico: ${cc.technicalName}.`,
    }));

    return [...withOverrides, ...customCols];
  }, [
    columnsCfg,
    tiposObra,
    funcoes,
    orcamentos,
    moedas,
    paises,
    indices,
    situacoes,
    tiposSol,
    podeEditarPessoa,
    podeEditarContrato,
    opcoesPessoa,
  ]);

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
        /^(numeroContrato|numeroContratoSUse|contratante|contratada|interveniente|contratoSaTipo|contratoSaInicioVigencia|contratoSaTerminoVigencia|dataAssinatura|contratoSaIndice|contratoSaPais|contratoSaPercReexibicao|contratoSaPercReexibicaoParcial|contratoSaObservacoes)$/,
        "CONTRATO",
      ],
      [/^(participante)$/, "PESSOA"],
      [/^(funcao|considerarFuncao|papel)$/, "ELENCO"],
      [
        /^(contratoVendaInstrumento|contratoVendaNumeroSUse|contratoVendaTipo|contratoVendaInicioVigencia|contratoVendaTerminoVigencia|contratoVendaPais|moeda|contratoVendaVendaBruta|contratoVendaTaxaConversao|contratoVendaDeducoes|contratoVendaValorBruto|contratoVendaValorLiquido|contratoVendaPercVenda|contratoVendaPercVendaParcial|contratoVendaObservacoes|orcamento|ordem|dataBase|observacoes)$/,
        "LICENCIAMENTO",
      ],
      [/^(dataReexibicao|capitulosReexibidos)$/, "REEXIBICAO"],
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
          // O nome ORIGINAL, e não o renomeado: é o que o gerenciador mostra
          // como "voltar ao nome original" e o que decide se o rótulo mudou.
          defaultLabel: c.headerPadrao ?? c.header,
          type,
          entidade,
          defaultMaxLength:
            type === "texto" ? 255 : type === "numero" || type === "valor" ? 18 : undefined,
          defaultSticky: c.sticky ?? false,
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
    () => visoesSistema.find((v) => v.padrao) ?? null,
    [visoesSistema],
  );

  // ── Quem pode o quê (espelho da regra do servidor, `visoes-actions.ts`) ────
  // Criar: quem gerencia colunas. Alterar/apagar: quem criou, ou administrador.
  // O servidor confere de novo; aqui é só para a tela não oferecer o que ele
  // vai recusar.
  const podeCriarVisao = has("conexos.salvar_visao");
  const ehAdministrador = has("administracao.acessar");
  const podeAlterarVisao = useCallback(
    (v: { criadoPor: string | null }) =>
      ehAdministrador || (!!user?.username && v.criadoPor === user.username),
    [ehAdministrador, user?.username],
  );

  /** A visão em uso, se ela ainda existir. Sem nenhuma, vale a inicial. */
  const visaoEmUso = useMemo(() => {
    if (!visaoAtualId) return null;
    const v = visoesSistema.find((x) => x.id === visaoAtualId);
    return v ? { ...v, layout: layoutDaVisao(v) } : null;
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
   * O layout de quem não tem visão NENHUMA: só a coluna ID. É o ponto de
   * partida do sistema — cada um monta a sua visão a partir dele.
   *
   * ⚠️ O mapa marca TODAS as colunas, explicitamente. Numa visão, coluna sem
   * registro no mapa conta como VISÍVEL (é o que faz coluna nova aparecer nas
   * visões que já existem); se este padrão fosse só `{ id: true }`, a primeira
   * visão criada a partir dele nasceria com todas as colunas à mostra.
   */
  const layoutSemVisao = useMemo<LayoutColunas>(
    () => ({
      ...LAYOUT_VAZIO,
      visibleCols: Object.fromEntries(allColumns.map((c) => [c.id, c.id === "id"])),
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
              .filter(([, o]) => o.visible === false)
              .map(([k]) => [k, false]),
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
          const r = await migrarVisoesDoUsuario({ data: { gridId: GRID_CONEXOS, minhaVisao } });
          // O servidor já gravou as marcas e a visão em uso; o espelho local
          // acompanha para esta aba não repetir a migração.
          setVisoesMigradas(true);
          idInicial = r.visaoAtual;
          setVisaoAtualId(r.visaoAtual);
          lista = await recarregarVisoes();
        } catch {
          // Falhou? Tenta de novo na próxima abertura; a grade segue no layout
          // do sistema enquanto isso.
        }
      }

      // Reabre na última visão aplicada (ou na inicial), com os filtros dela.
      const inicial = (idInicial && lista.find((v) => v.id === idInicial)) || visaoPadraoSistema;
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

  const toggleCol = (id: string, v: boolean) =>
    alterarLayout({ visibleCols: { ...layout.visibleCols, [id]: v } });

  // Várias de uma vez ("Todas"/"Nenhuma" do gerenciador): uma alteração só —
  // senão a Padrão pediria uma visão nova por coluna.
  const toggleCols = (ids: string[], v: boolean) => {
    const next = { ...layout.visibleCols };
    for (const id of ids) next[id] = v;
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
  const rotuloDaColuna = (colId: string) => allColumns.find((c) => c.id === colId)?.header ?? colId;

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
    setOcultasPorVisao((p) => ({ ...p, [chaveOcultas]: ids }));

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
    [allColumns, visibleColsBase, colOrder, colPinned],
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
  // `async` por causa da coluna unificada: quando o conexo de venda ainda não
  // tem licenciamento, a edição precisa criá-lo no servidor antes de seguir.
  const applyEdit = async (
    rowId: string,
    colId: string,
    value: string,
    rowsSource: ConexoRow[] = rows,
    /**
     * Gravação em LOTE (colar, desfazer — 1.1.7): os campos do próprio conexo
     * não vão um a um; entram no `coletor`, por linha, e saem numa chamada só
     * (`updateConexoFieldsLote`). Os demais (obra, contrato, pessoa) continuam
     * indo um a um — cada um é um cadastro diferente.
     */
    lote?: {
      coletor: Map<string, { patch: Record<string, unknown>; versao?: string; celulas: string[] }>;
    },
  ) => {
    const row = rowsSource.find((r) => r?.id === rowId);
    if (!row) return;
    const raw = row._raw;
    const num = (v: string) => (v === "" ? undefined : Number(v));
    /**
     * Número EXATO, em texto ("1234.1234567891"). As colunas são DECIMAL(28,10)
     * (migração 019) e o servidor grava texto sem perda; `Number(v)` perderia
     * a partir do 16º dígito. `num`, acima, fica para o que é inteiro ou conta.
     */
    const dec = (v: string): string | undefined =>
      v === "" ? undefined : (decimalDoBanco(v) ?? undefined);
    const str = (v: string) => v || undefined;

    // Resolve o id do contrato de VENDA do conexo (via licenciamento), no mesmo
    // caminho usado pelas colunas de instrumento/sUse de venda.
    //
    // Busca UM produto no servidor em vez de procurar no cache do store. O cache
    // custava `listProdutos()` — 4 consultas sem WHERE, 11,35s e 46,4 MB — na
    // abertura da tela, para atender a estas duas buscas por id.
    const vendaContratoId = async (): Promise<string | undefined> => {
      const produto = await getProdutoById({ data: { id: raw.produtoId } });
      return produto?.licenciamentos.find((l) => l.id === raw.licenciamentoId)?.contratoId;
    };
    // Financeiro de Venda. Aqui o contrato ATUAL é necessário: valor bruto e
    // valor líquido são derivados dos três outros campos e da moeda, então não
    // dá para gravar um sem reler os demais.
    const patchFinVenda = async (
      cid: string,
      key:
        | "vendaBruta"
        | "taxaConversao"
        | "deducoes"
        | "percentualSobreVenda"
        | "percentualSobreVendaParcial",
      exato: string | undefined,
    ) => {
      const n = exato === undefined ? undefined : Number(exato);
      const c = await getContratoById({ data: { id: cid } });
      const fv = {
        vendaBruta: 0,
        taxaConversao: 0,
        deducoes: 0,
        percentualSobreVenda: 0,
        ...(c?.financeiroVenda ?? {}),
      };
      if (key === "percentualSobreVendaParcial") fv.percentualSobreVendaParcial = n;
      else fv[key] = n ?? 0;
      const moeda = c ? moedas.find((m) => m.id === c.moedaId) : undefined;
      const isBRL = (moeda?.codigo ?? "").toUpperCase() === "BRL";
      const valorBrutoContrato = calcValorBruto(fv.vendaBruta, fv.taxaConversao, isBRL);
      // Os sete valores voltam juntos, como sempre. Os que a pessoa NÃO
      // editou vão como número (lido do banco) e a guarda do servidor mantém
      // o valor exato gravado; o editado vai em TEXTO exato. Bruto e líquido
      // são conta, arredondada ao centavo.
      const exatoOuZero = key === "percentualSobreVendaParcial" ? exato : (exato ?? "0");
      await patchContrato(cid, {
        vendaBruta: fv.vendaBruta,
        taxaConversao: fv.taxaConversao,
        deducoes: fv.deducoes,
        percentualSobreVenda: fv.percentualSobreVenda,
        percentualSobreVendaParcial: fv.percentualSobreVendaParcial,
        [key]: exatoOuZero,
        valorBrutoContrato,
        valorLiquidoRepasse: calcValorLiquido(valorBrutoContrato, fv.deducoes),
      });
    };

    // ── PRODUTO ───────────────────────────────────────────────────────────────
    if (colId === "produto") {
      return patchProdutoFields(raw.produtoId, { titulo: value });
    }
    if (colId === "numeroCapitulos") {
      return patchProdutoFields(raw.produtoId, { numeroCapitulos: num(value) ?? 0 });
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
      await patchContrato(raw.contratoId, { numeroContrato: value });
      return;
    }
    if (colId === "numeroContratoSUse") {
      await patchContrato(raw.contratoId, { numeroContratoSUse: str(value) });
      return;
    }
    if (colId === "contratoSaInicioVigencia") {
      await patchContrato(raw.contratoId, { inicioVigencia: value });
      return;
    }
    if (colId === "contratoSaTerminoVigencia") {
      await patchContrato(raw.contratoId, { terminoVigencia: value });
      return;
    }
    // Data de assinatura e Moeda são do CONTRATO. Gravam no MESMO contrato de
    // onde a coluna lê — a data, no de serviços artísticos quando existe (1.1.6);
    // a moeda, no de venda quando existe. Ler de um e gravar no outro faria a
    // célula "não obedecer" à própria edição.
    if (colId === "dataAssinatura") {
      const alvo = raw.contratoId || (await vendaContratoId());
      if (alvo) await patchContrato(alvo, { dataAssinatura: value });
      return;
    }
    if (colId === "moeda") {
      if (!value) return;
      const cidVenda = await vendaContratoId();
      const alvo = cidVenda ?? raw.contratoId;
      if (alvo) await patchContrato(alvo, { moedaId: value });
      return;
    }
    if (colId === "contratoSaIndice") {
      await patchContrato(raw.contratoId, { indiceReajusteId: (value as string) || undefined });
      return;
    }
    if (colId === "contratoSaPais") {
      await patchContrato(raw.contratoId, { paisOrigemId: (value as string) || undefined });
      return;
    }
    if (colId === "contratoSaObservacoes") {
      await patchContrato(raw.contratoId, { observacoes: str(value) });
      return;
    }

    // ── CADASTRO DA PESSOA (1.1.7) ──────────────────────────────────────────
    // Participante e contratada. O servidor descobre QUAL pessoa (a contratada
    // segue a mesma regra da coluna: a do contrato de venda, senão a do SA),
    // confere CPF/CNPJ e recusa documento que já é de outro cadastro.
    const campoPessoa = /^(participante|contratada)(.+)$/.exec(colId);
    if (campoPessoa && campoPessoa[2] in CAMPO_PESSOA_DO_SUFIXO) {
      const r = await editarCampoPessoaDoConexo({
        data: {
          conexoId: raw.id,
          alvo: campoPessoa[1] as "participante" | "contratada",
          campo: CAMPO_PESSOA_DO_SUFIXO[campoPessoa[2] as keyof typeof CAMPO_PESSOA_DO_SUFIXO],
          valor: value,
        },
      });
      if (!lote && r.conexosAfetados > 1) {
        toast.success(
          `Cadastro de ${r.pessoaNome} atualizado — vale para ${r.conexosAfetados.toLocaleString("pt-BR")} conexos.`,
        );
      }
      return;
    }

    // ── PARTES E TIPO DO CONTRATO (1.1.7) ────────────────────────────────────
    if (colId === "contratante" || colId === "contratada" || colId === "interveniente") {
      const papel =
        colId === "contratante"
          ? "CONTRATANTE"
          : colId === "contratada"
            ? "CONTRATADA"
            : "INTERVENIENTE";
      const r = await trocarParteDoConexo({
        data: { conexoId: raw.id, papel, pessoaId: value || null },
      });
      if (!lote && r.conexosAfetados > 1) {
        toast.success(
          `Contrato atualizado — vale para ${r.conexosAfetados.toLocaleString("pt-BR")} conexos.`,
        );
      }
      return;
    }
    if (colId === "contratoSaTipo" || colId === "contratoVendaTipo") {
      if (value !== "VENDA" && value !== "SERVICOS_ARTISTICOS") return;
      await alterarTipoContratoDoConexo({
        data: { conexoId: raw.id, lado: colId === "contratoSaTipo" ? "sa" : "venda", tipo: value },
      });
      return;
    }

    // ── PESSOA ────────────────────────────────────────────────────────────────
    if (colId === "participante") {
      // Grava direto por campos: `updatePessoa` do store dependia do cache em
      // memória e não persistiria nada sem ele.
      await updatePessoaFields({ data: { id: raw.pessoaId, patch: { nome: value } } });
      return;
    }

    // ── ELENCO / CONEXO (campos do próprio conexo) ────────────────────────────
    // Update parcial por id — não exige o conexo completo (linhas enxutas).
    //
    // ⚠️ Todo `saveConexo` é RETORNADO, nunca disparado e esquecido: quem chama
    // `applyEdit` é o `onCellEdit`, que aguarda a gravação antes de recarregar a
    // página. Sem o `return`, a promessa não era aguardada e o refetch corria
    // contra o UPDATE — o `updateConexoFields` ainda recalcula as `calc_*` da
    // linha, então a consulta chegava primeiro e a grade repintava com o valor
    // ANTERIOR. O sintoma é editar, ver a célula voltar ao que era, e o valor
    // novo só aparecer na recarga seguinte.
    //
    // `versao` é a marca de `atualizado_em` que ESTA linha trouxe quando a
    // página foi carregada (ver `pagina.ts`). O servidor só grava se a linha
    // ainda estiver nela; se outra pessoa gravou nesse meio-tempo, a resposta é
    // 409 e nada é escrito — em vez de a segunda gravação apagar a primeira sem
    // ninguém notar, que era o comportamento até a migração 014.
    const saveConexo = (patch: Record<string, unknown>): Promise<unknown> => {
      if (lote) {
        const atual = lote.coletor.get(raw.id);
        if (!atual) {
          lote.coletor.set(raw.id, {
            patch: { ...patch },
            versao: row.versao ?? undefined,
            celulas: [colId],
          });
        } else {
          // Duas colunas de usuário na mesma linha: o JSON é um só, e o
          // segundo patch não pode apagar o primeiro.
          const cf =
            atual.patch.customFields && patch.customFields
              ? {
                  ...(atual.patch.customFields as Record<string, unknown>),
                  ...(patch.customFields as Record<string, unknown>),
                }
              : undefined;
          Object.assign(atual.patch, patch);
          if (cf) atual.patch.customFields = cf;
          atual.celulas.push(colId);
        }
        return Promise.resolve();
      }
      return updateConexoFields({
        data: { id: raw.id, patch, versao: row.versao ?? undefined, celula: colId },
      }).catch((e: unknown) => {
        // `lerConflito`, e não o status do erro: o `statusCode` do
        // `ErroHttp` NÃO sobrevive à volta do server function — aqui chega um
        // `Error` cru, com a `message` e mais nada. Ver `conflito.ts`.
        const conflito = lerConflito(e);
        if (conflito) {
          // Mensagem do servidor, não uma genérica: ela diz se o conexo mudou
          // ou se sumiu, e o refetch logo a seguir traz o valor de quem
          // chegou primeiro. Como todo erro, fica até ser fechada: o usuário
          // precisa reagir — conferir o valor novo e decidir se reaplica o dele.
          toast.error(conflito);
          return;
        }
        console.error("[conexos] falha ao salvar conexo", raw.id, e);
        toast.error("Não foi possível salvar a alteração. O valor anterior foi mantido.");
      });
    };

    // ── COLUNAS DE USUÁRIO (1.1.7) ───────────────────────────────────────────
    // Gravam no `custom_fields` do conexo, no mesmo formato da importação:
    // número como número, data ISO, o resto como texto. Vazio tira a chave.
    if (colId.startsWith("cf:")) {
      const nome = colId.slice(3);
      const tipo = columnsCfg.custom.find((c) => c.technicalName === nome)?.type;
      const atuais = { ...(raw.customFields ?? {}) } as Record<string, unknown>;
      if (value === "") delete atuais[nome];
      else atuais[nome] = tipo === "numero" || tipo === "valor" ? Number(value) : value;
      return saveConexo({ customFields: lote ? { [nome]: atuais[nome] } : atuais });
    }

    // ── PERCENTUAIS: exceção do CONEXO sobre o do contrato (1.1.5) ─────────
    // Editar a célula muda só esta linha, como o "Total pago ao elenco";
    // apagar volta a valer o do contrato. Antes a edição ia para o CONTRATO e
    // mudava o % de todos os conexos dele. O % do contrato continua editável
    // no cadastro do contrato.
    if (colId === "contratoVendaPercVenda") {
      return saveConexo({ percSobreVenda: dec(value) ?? null });
    }
    if (colId === "contratoSaPercReexibicao") {
      return saveConexo({ percSobreReexibicao: dec(value) ?? null });
    }
    if (colId === "contratoSaPercReexibicaoParcial") {
      return saveConexo({ percSobreReexibicaoParcial: dec(value) ?? null });
    }
    if (colId === "papel") {
      return saveConexo({ papel: str(value) ?? "" });
    }
    if (colId === "funcao") {
      return saveConexo({ funcaoId: (value as string) || null });
    }
    // "Considerar função" é atributo da própria função (lookup); a edição
    // atualiza o cadastro de Funções, refletindo em todos os conexos da função.
    if (colId === "considerarFuncao") {
      if (raw.funcaoId && value)
        funcoesStore.update(raw.funcaoId, { extra: { considerar: value } });
      return;
    }
    if (colId === "origemDespesa") {
      return saveConexo({ origemDespesaId: (value as string) || null });
    }
    if (colId === "situacao") {
      return saveConexo({ situacaoPagamentoId: (value as string) || null });
    }
    if (colId === "tipoSolicitacao") {
      return saveConexo({ tipoSolicitacaoId: (value as string) || null });
    }
    if (colId === "totalMediaAplicacaoPeriodo") {
      return saveConexo({ totalMediaAplicacaoPeriodo: dec(value) ?? null });
    }
    // "Total pago ao elenco" é atributo do PRODUTO, mas editá-lo aqui grava uma
    // EXCEÇÃO deste conexo — antes ia para `patchProdutoFields` e alterava, de
    // uma vez, todos os conexos do mesmo produto. O cadastro do produto e a
    // importação continuam sendo o caminho do valor oficial.
    //
    // Célula vazia grava NULL e a linha volta a herdar do produto: é o único
    // jeito de desfazer a exceção sem um comando à parte.
    //
    // `updateConexoFields` recalcula as colunas `calc_*` desta linha — o valor
    // participa do RF007 (percCalculado = total/média ÷ total pago ao elenco),
    // e sem o recálculo a grade mostraria o percentual de antes.
    if (colId === "totalPagoElenco") {
      return saveConexo({ totalPagoAplicacaoElenco: dec(value) ?? null });
    }
    if (colId === "territorioExibicao") {
      return saveConexo({ territorioExibicaoId: (value as string) || null });
    }
    if (colId === "dataBaseAtualizacao") {
      return saveConexo({ dataBaseAtualizacao: str(value) ?? null });
    }
    if (colId === "aplicacaoInicio") {
      return saveConexo({ aplicacaoInicio: str(value) ?? null });
    }
    if (colId === "aplicacaoTermino") {
      return saveConexo({ aplicacaoTermino: str(value) ?? null });
    }
    if (colId === "variacao") {
      // Exibida como % (× 100); grava como fração (÷ 100). Ex.: 20,71 → 0,2071.
      return saveConexo({ variacao: value === "" ? null : dividirPor100(dec(value) ?? "0") });
    }
    if (colId === "mediaUltimas12") {
      return saveConexo({ mediaUltimas12: dec(value) ?? null });
    }
    if (colId === "valorRetribuicaoMensal") {
      return saveConexo({ valorRetribuicaoMensal: dec(value) ?? null });
    }

    // ── CONTRATO VENDA ────────────────────────────────────────────────────────
    if (colId === "contratoVendaInstrumento" || colId === "contratoVendaNumeroSUse") {
      const produto = await getProdutoById({ data: { id: raw.produtoId } });
      const lic = produto?.licenciamentos.find((l) => l.id === raw.licenciamentoId);
      if (lic?.contratoId) {
        const patch =
          colId === "contratoVendaInstrumento"
            ? { instrumentoLicenciamento: str(value) }
            : { numeroContratoSUseLicenciamento: str(value) };
        await patchContrato(lic.contratoId, patch);
      }
      return;
    }
    if (
      [
        "contratoVendaInicioVigencia",
        "contratoVendaTerminoVigencia",
        "contratoVendaPais",
        "contratoVendaObservacoes",
        "contratoVendaVendaBruta",
        "contratoVendaTaxaConversao",
        "contratoVendaDeducoes",
        "contratoVendaPercVendaParcial",
      ].includes(colId)
    ) {
      const cid = await vendaContratoId();
      if (!cid) return;
      switch (colId) {
        case "contratoVendaInicioVigencia":
          await patchContrato(cid, { inicioVigencia: value });
          return;
        case "contratoVendaTerminoVigencia":
          await patchContrato(cid, { terminoVigencia: value });
          return;
        case "contratoVendaPais":
          await patchContrato(cid, { paisOrigemId: (value as string) || undefined });
          return;
        case "contratoVendaObservacoes":
          await patchContrato(cid, { observacoes: str(value) });
          return;
        case "contratoVendaVendaBruta":
          await patchFinVenda(cid, "vendaBruta", dec(value));
          return;
        case "contratoVendaTaxaConversao":
          await patchFinVenda(cid, "taxaConversao", dec(value));
          return;
        case "contratoVendaDeducoes":
          await patchFinVenda(cid, "deducoes", dec(value));
          return;
        case "contratoVendaPercVendaParcial":
          await patchFinVenda(cid, "percentualSobreVendaParcial", dec(value));
          return;
      }
      return;
    }

    // ── COLUNAS UNIFICADAS (licenciamento / reexibição) ──────────────────────
    // A origem do conexo escolhe o destino: venda grava no licenciamento,
    // reexibição grava na reexibição. É a mesma escolha que a leitura faz em
    // `LADO` (columns-sql.ts) e em buildRow (derive.ts).
    if (["orcamento", "ordem", "dataBase", "observacoes"].includes(colId)) {
      const patch =
        colId === "ordem"
          ? { ordem: str(value) }
          : colId === "dataBase"
            ? { dataBase: str(value) }
            : colId === "observacoes"
              ? { observacoes: str(value) }
              : { orcamentoId: (value as string) || undefined };

      if (raw.origem === "VENDA") {
        if (raw.licenciamentoId) {
          return patchLicenciamentoFields(raw.produtoId, raw.licenciamentoId, patch);
        }
        // Sem licenciamento ainda: cria um já com o campo editado e vincula o
        // conexo, em vez de descartar a digitação em silêncio.
        await criarLicenciamentoParaConexo({
          data: { conexoId: raw.id, produtoId: raw.produtoId, patch },
        });
        toast.success("Licenciamento criado no produto e vinculado a este conexo.");
        return;
      }

      if (!raw.reexibicaoId) {
        // Reexibição exige Data da reexibição (coluna NOT NULL), que a edição de
        // célula não tem como informar — daí a assimetria com o lado da venda.
        toast.error(
          "Este conexo de reexibição ainda não tem reexibição vinculada. " +
            "Cadastre-a no produto (a Data da reexibição é obrigatória) e edite depois.",
        );
        return;
      }
      return patchReexibicaoFields(raw.produtoId, raw.reexibicaoId, patch);
    }

    // ── REEXIBIÇÃO (campos sem par do lado da venda) ─────────────────────────
    if (["dataReexibicao", "capitulosReexibidos"].includes(colId)) {
      if (!raw.reexibicaoId) return;
      const patch =
        colId === "dataReexibicao"
          ? { data: value }
          : { capitulosReexibidos: num(value) ?? undefined };
      return patchReexibicaoFields(raw.produtoId, raw.reexibicaoId, patch);
    }
  };

  // Edição interativa na grade: persiste no cadastro correspondente e recarrega
  // a página (campos derivados/relacionados podem mudar em várias linhas).
  // Aguarda a gravação antes do refetch (debounced) para a alteração refletir.
  // Aguarda a gravação E o recarregamento. A DataTable usa esta promessa para
  // manter a célula marcada como "salvando" até o valor novo aparecer de fato —
  // antes, a marca sumiria no fim do UPDATE e a grade seguiria mostrando o valor
  // antigo por segundos.
  /**
   * As linhas da página MAIS as que a edição precisa e já não estão nela (1.1.8).
   *
   * Uma linha some da página quando a edição a tira do filtro. O Ctrl+Z dessa
   * edição precisa dela (é dela que `applyEdit` tira o cadastro de origem e a
   * versão), e sem ela a gravação era descartada em silêncio — o desfazer não
   * desfazia nada. As que faltam vêm do servidor pelo ID, ignorando o filtro.
   */
  const linhasParaGravar = async (ids: string[]): Promise<ConexoRow[]> => {
    const naPagina = new Set(rows.filter(Boolean).map((r) => r.id));
    const faltam = [...new Set(ids)].filter((id) => !naPagina.has(id));
    if (!faltam.length) return rows;
    return [...rows, ...(await buscarLinhasPorId(faltam))];
  };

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

  const onCellEdit = async (rowId: string, colId: string, value: string) => {
    try {
      await applyEdit(rowId, colId, value, await linhasParaGravar([rowId]));
    } catch (e) {
      // Recusa do servidor (CPF inválido, documento de outra pessoa…): a
      // frase dele vai para a tela; a recarga logo abaixo devolve o valor.
      toast.error(lerConflito(e) ?? "Não foi possível salvar a alteração.");
    }
    await scheduleRefetch();
  };

  /**
   * Várias células de uma vez — colar, desfazer (1.1.7). Os campos do próprio
   * conexo saem numa chamada só; os de cadastro, um a um. Uma recarga só no fim.
   * Devolve quantas ficaram de fora por conflito de versão.
   */
  const onCellsEdit = async (edits: { rowId: string; colId: string; value: string }[]) => {
    const coletor = new Map<
      string,
      { patch: Record<string, unknown>; versao?: string; celulas: string[] }
    >();
    const erros: string[] = [];
    const fonte = await linhasParaGravar(edits.map((e) => e.rowId));
    for (const e of edits) {
      try {
        await applyEdit(e.rowId, e.colId, e.value, fonte, { coletor });
      } catch (err) {
        erros.push(lerConflito(err) ?? (err instanceof Error ? err.message : String(err)));
      }
    }
    let conflitos = 0;
    const itens = [...coletor.entries()].map(([id, c]) => {
      // Colunas de usuário: o lote juntou só as chaves mexidas; aqui elas
      // voltam para o JSON inteiro da linha, senão as outras seriam apagadas.
      const raw = fonte.find((r) => r && r.id === id)?._raw;
      const patch = c.patch.customFields
        ? {
            ...c.patch,
            customFields: Object.fromEntries(
              Object.entries({
                ...(raw?.customFields ?? {}),
                ...(c.patch.customFields as Record<string, unknown>),
              }).filter(([, v]) => v !== undefined),
            ),
          }
        : c.patch;
      // A trava de presença é por célula; com várias células numa linha não há
      // uma só para mandar — as ocupadas já foram puladas na tela.
      return {
        id,
        patch,
        versao: c.versao,
        celula: c.celulas.length === 1 ? c.celulas[0] : undefined,
      };
    });
    for (let i = 0; i < itens.length; i += 2000) {
      try {
        const r = await updateConexoFieldsLote({ data: { itens: itens.slice(i, i + 2000) } });
        conflitos += r.conflitos.length;
      } catch (err) {
        erros.push(lerConflito(err) ?? "Falha ao gravar parte das células.");
      }
    }
    if (erros.length) {
      toast.error(
        `${erros.length.toLocaleString("pt-BR")} célula(s) não foram gravadas. Primeira: ${erros[0]}`,
      );
    }
    await scheduleRefetch();
    return { conflitos };
  };

  /**
   * Valores da coluna para a lista do filtro (1.1.7), com a busca e os filtros
   * das OUTRAS colunas que estão valendo na grade.
   */
  const carregarValores = useCallback(
    (colId: string, busca: string, previa?: FilterValue) => {
      const q = lastQueryRef.current;
      const filtros = Object.fromEntries(
        Object.entries(q?.filters ?? {}).filter(([, v]) => !!v),
      ) as Record<string, FilterValue>;
      return listarValoresColuna({
        data: {
          colId,
          busca,
          previa,
          search: q?.search ?? "",
          sort: null,
          filters: filtros,
          customColTypes,
        },
      });
    },
    [customColTypes],
  );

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
    "dataBase",
    "dataReexibicao",
    "contratoSaInicioVigencia",
    "contratoSaTerminoVigencia",
    "contratoVendaInicioVigencia",
    "contratoVendaTerminoVigencia",
    "dataAssinatura",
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
    if (colId === "orcamento") {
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
    if (colId === "moeda") {
      applyEdit(rowId, colId, resolveOrCreate(moedasStore), rowsSource);
      return;
    }
    if (colId === "contratoSaIndice") {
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

  // Endereço da célula na barra de valor — o "B7" do Excel. `produto` e
  // `participante` podem faltar quando a coluna está oculta (a página só traz
  // as colunas visíveis), e aí o detalhe mostra o que houver.
  const modoPlanilha = useMemo(
    () => ({
      descreverLinha: (r: ConexoRow) => ({
        titulo: /^\d+$/.test(r.id) ? `Conexo ${Number(r.id).toLocaleString("pt-BR")}` : "Conexo",
        detalhe: [r.produto, r.participante].filter(Boolean).join(" · ") || undefined,
      }),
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
    const f = formulaDe(colId);
    if (!f) return;
    setMemoria({ colId, titulo: f.titulo, carregando: true, dados: null });
    try {
      const insumos = await getInsumosCalculo({ data: { id: rowId } });
      if (!insumos) {
        setMemoria({
          colId,
          titulo: f.titulo,
          carregando: false,
          dados: null,
          erro: "Conexo não encontrado.",
        });
        return;
      }
      setMemoria({
        colId,
        titulo: f.titulo,
        carregando: false,
        dados: memoriaDe(colId, insumos),
      });
    } catch {
      setMemoria({
        colId,
        titulo: f.titulo,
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
  const paraExportCol = (c: ColumnDef<ConexoRow>): ExportCol => ({
    id: c.id,
    header: c.header,
    // Variação vai para a planilha como PERCENTUAL (2,32 = 2,32%) desde a
    // 1.1.12 — o mesmo número que a grade mostra e que as duas importações
    // leem (e dividem por 100 para gravar a fração). Da 1.1.5 à 1.1.11 ia a
    // fração. O valor da grade já é o percentual exato (`c.variacao * 100` em
    // DECIMAL, no servidor).
    getValue: c.accessor,
    editable: c.editable === true,
    computed: c.computed === true,
    type: c.type,
  });

  const exportar = async (modo: ModoExport = "dados") => {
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
      // A exportação não usa a barra de totais: agregar aqui seria uma conta
      // por bloco baixado, sem ninguém para ler o resultado.
      totalizadores: {} as Record<string, Agregado>,
      // A planilha leva exatamente as colunas visíveis — não adianta o servidor
      // calcular as demais.
      cols: visibleColsRef.current,
    };
    const data: ConexoRow[] = [];
    for (let chunk = 0; ; chunk++) {
      const res = (await listConexosPage({
        data: { ...base, page: chunk, pageSize: LOAD_ALL_CHUNK, withMeta: false },
      })) as PageRes;
      // Laço, não spread: `push(...20k)` passa 20 mil ARGUMENTOS e raspa o
      // limite de pilha do V8.
      for (const linha of decodificar(res)) data.push(linha);
      if (res.rows.length < LOAD_ALL_CHUNK) break;
    }
    await downloadConexosXLSX(
      `conexos-${hoje}.xlsx`,
      data,
      comNomeDePessoa(visiveis, universo),
      "dados",
    );
  };

  // ── IMPORTAÇÃO XLS ────────────────────────────────────────────────────────
  // Cronômetro (diagnóstico): tempo de leitura da planilha e de listConexos,
  // exibidos junto do tempo de aplicar no toast final.
  const importTimingRef = useRef({ readMs: 0, listMs: 0 });
  // Arquivo da carga capturado na leitura (nome, tamanho e bytes) — usado ao
  // gravar o log de auditoria e guardar a planilha para download posterior.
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
    buffer: ArrayBuffer;
    /** De qual carga é este arquivo — preenchido quando o resumo chega. */
    importId?: string;
  } | null>(null);
  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";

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

    const mb = (file.size / 1024 / 1024).toFixed(1);
    const tid = toast.loading(`Enviando planilha "${file.name}" (${mb} MB) para o servidor…`);
    try {
      // A planilha vai INTEIRA para o servidor, que a lê em streaming direto
      // para uma área de staging no banco. Antes ela era aberta aqui no
      // navegador com o modelo de objetos do ExcelJS, que custa 25–29 KB por
      // linha: 200 mil linhas pediam ~5,9 GB e derrubavam a aba (teto ~4 GB).
      // Agora o pico do servidor fica em ~460 MB, independentemente do volume,
      // e o que volta é só um resumo de alguns kilobytes.
      const buffer = await file.arrayBuffer();
      importFileRef.current = {
        name: file.name,
        size: file.size,
        buffer,
      };

      const form = new FormData();
      form.append("arquivo", file);
      const t0 = performance.now();
      const resumo = await enviarPlanilhaImportacao({ data: form });
      const readMs = performance.now() - t0;
      importTimingRef.current = { readMs, listMs: 0 };
      console.log(`[import] leitura no servidor: ${(readMs / 1000).toFixed(1)}s`);

      toast.dismiss(tid);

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
      setImportDialogOpen(true);
    } catch (err) {
      toast.dismiss(tid);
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
      const r = await cancelarImportacao({ data: { importId } });
      if (r.ok) toast.info("Importação cancelada. Nenhum dado foi alterado.");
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
      setImportProgress({ fase: "Iniciando", done: 0, total: 0 });
      let r: typeof disparo = disparo;
      for (;;) {
        if (!disparo.emAndamento) break;
        await new Promise((ok) => setTimeout(ok, 2000));
        let a: Awaited<ReturnType<typeof andamentoImportacao>>;
        try {
          a = await andamentoImportacao({ data: { importId } });
        } catch {
          continue;
        }
        if (a.status === "APLICANDO") {
          if (a.andamento)
            setImportProgress({
              fase: a.andamento.fase,
              done: a.andamento.feitas ?? 0,
              total: a.andamento.total ?? 0,
            });
          continue;
        }
        if (a.status === "APLICADA" && a.resultado) {
          r = a.resultado;
          break;
        }
        setImportApplying(false);
        setImportProgress(null);
        setImportDialogOpen(false);
        setImportResumo(null);
        importFileRef.current = null;
        void reloadAudit();
        refetchPage();
        toast.error(
          `A importação foi interrompida${a.mensagem ? `: ${a.mensagem}` : "."} ` +
            "A carga pode ter sido aplicada PARCIALMENTE — não repita a importação: use o " +
            "Desfazer dela na Auditoria antes de tentar de novo.",
          { duration: Infinity },
        );
        return;
      }
      setImportProgress(null);

      // Planilha anexada ao log de auditoria (o servidor já gravou nome,
      // tamanho e hash; o conteúdo sobe daqui, como antes).
      const arq = importFileRef.current;
      if (r.auditId && arq && arq.size <= LIMITE_ARQUIVO_AUDITORIA) {
        try {
          await saveConexoAuditArquivo({
            data: { auditId: r.auditId, conteudoBase64: arrayBufferToBase64(arq.buffer) },
          });
        } catch (err) {
          console.error("[import] falha ao guardar a planilha na auditoria:", err);
          toast.warning("Conexos importados, mas não foi possível anexar a planilha à auditoria.");
        }
      }
      importFileRef.current = null;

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

      setImportApplying(false);
      setImportDialogOpen(false);
      setImportResumo(null);

      const seg = ((performance.now() - t0) / 1000).toFixed(0);
      let msg = `Importação concluída: ${r.conexos.toLocaleString("pt-BR")} conexo(s) criado(s)`;
      if (r.atualizados > 0)
        msg +=
          `, ${r.atualizados.toLocaleString("pt-BR")} atualizado(s) ` +
          `(${r.camposAtualizados.toLocaleString("pt-BR")} campo(s))`;
      if (r.produtos > 0) msg += `, ${r.produtos.toLocaleString("pt-BR")} produto(s) novo(s)`;
      if (r.pessoas > 0) msg += `, ${r.pessoas.toLocaleString("pt-BR")} pessoa(s) nova(s)`;
      if (r.ignorados > 0) msg += ` — ${r.ignorados} linha(s) ignorada(s)`;
      // Resíduo: ID inexistente que também não pôde virar inclusão (linha sem
      // produto resolvido, sem origem decidível ou com ID recusado).
      if (r.idsDesconhecidos > 0)
        msg += ` — ${r.idsDesconhecidos.toLocaleString("pt-BR")} linha(s) com ID novo ficaram de fora (o motivo está nas pendências da carga)`;
      toast.success(`${msg}. Aplicar levou ${seg}s.`, { duration: 15000 });

      // Alterar cadastro compartilhado reflete em conexos que não estavam na
      // planilha — merece aviso separado, não uma linha no meio do sucesso.
      const compart = r.produtosAlterados + r.pessoasAlteradas + r.funcoesAlteradas;
      if (compart > 0)
        toast.warning(
          `A carga alterou cadastro compartilhado: ${r.produtosAlterados} obra(s), ` +
            `${r.pessoasAlteradas} pessoa(s), ${r.funcoesAlteradas} função(ões). ` +
            `Isso vale para todos os conexos que os utilizam.`,
          { duration: 20000 },
        );
    } catch (err) {
      console.error("[import] falha ao aplicar:", err);
      setImportApplying(false);
      setImportProgress(null);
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
    const l = pendente ?? layout;
    const veioDoPendente = pendente !== null;
    void (async () => {
      try {
        const { criarVisao } = await import("@/lib/admin/visoes-actions");
        const nova = await criarVisao({
          data: {
            gridId: GRID_CONEXOS,
            nome,
            filters: filters as Record<string, JsonValue>,
            ...l,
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
        setAplicadaComo(retrato(filters, l));
        setSaveViewOpen(false);
        setSaveViewName("");
        toast.success(`Visão "${nova.nome}" salva — disponível para todos os usuários.`);
      } catch (e) {
        // Nome repetido, sem permissão, servidor fora: o diálogo fica aberto
        // com o nome digitado, para a pessoa corrigir e tentar de novo.
        toast.error(e instanceof Error ? e.message : "Não foi possível salvar a visão.");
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
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Não foi possível salvar a visão.");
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
    const l = base ? layoutDaVisao(base) : layoutSemVisao;
    const f = (base?.filters ?? {}) as Record<string, FilterValue | undefined>;
    setEdicao(null);
    setPendente(null);
    setFilters(f);
    setAplicadaComo(base ? retrato(f, l) : null);
    setMenuVisoesAberto(false);
  };

  const carregarVisao = (v: VisaoSistema) => {
    const filtros = v.filters as Record<string, FilterValue | undefined>;
    setFilters(filtros);
    setVisaoAtualId(v.id);
    // O layout passa a ser o da visão aplicada; o que estava mexido e não salvo
    // na visão anterior fica para trás, como os filtros.
    setEdicao(null);
    setAplicadaComo(retrato(filtros, layoutDaVisao(v)));
    // Fecha o menu. Os itens são `<button>` cru e não `DropdownMenuItem` (cada
    // linha tem DOIS alvos: o nome e a lixeira), e o Radix só fecha sozinho no
    // segundo caso. Sem isto a lista ficava aberta por cima da grade recém
    // filtrada — a tela mudava atrás do menu e parecia que nada acontecera.
    setMenuVisoesAberto(false);
  };

  const removerVisao = (v: VisaoSistema) => {
    if (!window.confirm(`Apagar a visão "${v.nome}"? Ela some para TODOS os usuários.`)) return;
    void (async () => {
      try {
        const { removerVisao: remover } = await import("@/lib/admin/visoes-actions");
        await remover({ data: { id: v.id } });
        await recarregarVisoes();
        // Apagar a visão que está valendo volta a grade para a inicial (ou o
        // layout do sistema). Os filtros continuam na tela; o retrato é refeito
        // com eles para não abrir "(alterada)" só porque a outra foi apagada.
        if (visaoAtualId === v.id) {
          setVisaoAtualId(null);
          setEdicao(null);
          setAplicadaComo(
            visaoPadraoSistema && visaoPadraoSistema.id !== v.id
              ? retrato(filters, layoutDaVisao(visaoPadraoSistema))
              : null,
          );
        }
        toast.success(`Visão "${v.nome}" apagada.`);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Não foi possível apagar a visão.");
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
        .sort((a, b) => Number(b.padrao) - Number(a.padrao))
        .map((v) => ({ ...v, podeAlterar: podeAlterarVisao(v) })),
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
    setMarcas((m) => {
      const n = new Map(m);
      for (const id of ids) {
        if (marca) n.set(id, marca);
        else n.delete(id);
      }
      return n;
    });
  /** O âmbar das restauradas dura o bastante para achar onde voltaram, e sai. */
  const marcarRestauradas = (ids: string[]) => {
    marcar(ids, "restaurado");
    setTimeout(
      () =>
        setMarcas((m) => {
          const n = new Map(m);
          for (const id of ids) if (n.get(id) === "restaurado") n.delete(id);
          return n;
        }),
      6000,
    );
  };

  /** Põe as linhas novas logo abaixo de `aposId` (ver `recemCriadas`). */
  const mostrarNovas = async (aposId: string, ids: string[]) => {
    if (!ids.length) return;
    const linhas = await buscarLinhasPorId(ids);
    const ordem = new Map(ids.map((id, i) => [id, i]));
    linhas.sort((a, b) => (ordem.get(a.id) ?? 0) - (ordem.get(b.id) ?? 0));
    recemChaveRef.current = lastQueryRef.current ? JSON.stringify(lastQueryRef.current) : null;
    setRecemCriadas((gs) => [
      ...gs.filter((g) => !g.ids.some((id) => ordem.has(id))),
      { aposId, ids, linhas },
    ]);
    marcar(ids, "novo");
  };
  const esconderNovas = (ids: string[]) => {
    const fora = new Set(ids);
    setRecemCriadas((gs) =>
      gs
        .map((g) => ({
          ...g,
          ids: g.ids.filter((id) => !fora.has(id)),
          linhas: g.linhas.filter((l) => !fora.has(l.id)),
        }))
        .filter((g) => g.ids.length),
    );
    marcar(ids, null);
  };

  // As linhas novas não vêm na página (estão no fim da lista): a cada recarga —
  // depois de uma edição nelas, por exemplo — são buscadas de novo pelo ID.
  const recemCriadasRef = useRef(recemCriadas);
  recemCriadasRef.current = recemCriadas;
  useEffect(() => {
    const ids = recemCriadasRef.current.flatMap((g) => g.ids);
    if (!ids.length) return;
    let vivo = true;
    void buscarLinhasPorId(ids)
      .then((linhas) => {
        if (!vivo) return;
        const por = new Map(linhas.map((l) => [l.id, l]));
        setRecemCriadas((gs) =>
          gs
            .map((g) => ({
              ...g,
              ids: g.ids.filter((id) => por.has(id)),
              linhas: g.ids.flatMap((id) => {
                const l = por.get(id);
                return l ? [l] : [];
              }),
            }))
            .filter((g) => g.ids.length),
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
    const naPagina = new Set(rows.map((r) => r.id));
    const grupos = recemCriadas.filter((g) => naPagina.has(g.aposId));
    if (!grupos.length) return rows;
    const fora = new Set(grupos.flatMap((g) => g.ids));
    let out = rows.filter((r) => !fora.has(r.id));
    for (const g of grupos) {
      const i = out.findIndex((r) => r.id === g.aposId);
      if (i >= 0) out = [...out.slice(0, i + 1), ...g.linhas, ...out.slice(i + 1)];
    }
    return out;
  }, [rows, recemCriadas, pageSize]);

  /** "41238, 41239 e 41240" — e "e mais N" acima de 3. */
  const listaIds = (ids: string[]) =>
    ids.length <= 3
      ? ids.join(", ").replace(/, ([^,]*)$/, " e $1")
      : `${ids.slice(0, 3).join(", ")} e mais ${(ids.length - 3).toLocaleString("pt-BR")}`;
  const nConexos = (n: number) => (n === 1 ? "1 conexo" : `${n.toLocaleString("pt-BR")} conexos`);

  /** O "Desfazer" de um aviso: só vale enquanto a ação é a próxima do Ctrl+Z. */
  const desfazerSeUltima = (acao: AcaoDesfazivel) => {
    const c = desfazerControle.current;
    if (!c) return;
    if (!c.eUltima(acao)) {
      toast.info("Houve outra alteração depois desta. Use Ctrl+Z para desfazer na ordem.");
      return;
    }
    void c.voltar("desfazer");
  };

  /** Teto do colar como novas: cada linha copiada é uma leitura do conexo inteiro. */
  const MAX_COLAR_NOVAS = 500;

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
      const fulls = (await Promise.all(ids.map((id) => getConexoById({ data: { id } })))).filter(
        (c): c is Conexo => c !== null,
      );
      if (!fulls.length) {
        toast.dismiss(carregando);
        toast.error("As linhas copiadas não existem mais — foram excluídas depois da cópia.");
        return;
      }
      const novos = await duplicarConexos(fulls);
      const novosIds = novos.map((n) => n.id);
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
            produtoId: fulls[0].produtoId,
            origem: fulls[0].origem,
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
            fulls.length === 1 ? "cópia" : "cópias"
          } de ${listaIds(fulls.map((f) => f.id))}.`,
          duration: 8000,
          action: { label: "Desfazer", onClick: () => desfazerSeUltima(acao) },
        },
      );
      desfazerControle.current?.focar();
    } catch (e) {
      console.error("[conexos] falha ao colar como novas", e);
      toast.dismiss(carregando);
      toast.error(lerConflito(e) ?? "Não foi possível incluir as linhas copiadas.");
    }
  };

  /** Desfaz/refaz uma ação de linhas — o `desfazer.linhas` da DataTable. */
  const voltarLinhas = async (
    a: AcaoDeLinhas,
    sentido: "desfazer" | "refazer",
  ): Promise<{ feito: boolean; aviso?: string }> => {
    if (a.tipo === "exclusao") {
      const d = a.dados as DadosExclusao;
      if (sentido === "desfazer") {
        const r = await restaurarConexosExcluidos({ data: { lote: d.lote } });
        auditarLinhas(d.produtoId, d.origem, r.restaurados, "Exclusão desfeita (Ctrl+Z)");
        const voltaram = new Set(r.restaurados);
        for (const [aposId, ids] of Object.entries(d.voltarApos)) {
          await mostrarNovas(
            aposId,
            ids.filter((id) => voltaram.has(id)),
          );
        }
        marcarRestauradas(r.restaurados);
        await refetchPage();
        return {
          feito: true,
          aviso: r.jaExistiam.length
            ? `${nConexos(r.jaExistiam.length)} não voltaram: o número já é de outro conexo (${listaIds(r.jaExistiam)}).`
            : undefined,
        };
      }
      const r = await deleteConexosByIds({ data: { ids: a.ids } });
      d.lote = r.lote;
      auditarLinhas(d.produtoId, d.origem, r.excluidos, "Exclusão refeita (Ctrl+Y)");
      esconderNovas(r.excluidos);
      await refetchPage();
      return { feito: true };
    }

    const d = a.dados as DadosInclusao;
    if (sentido === "desfazer") {
      const itens = a.ids.map((id) => ({ id, assinatura: d.assinaturas[id] ?? "" }));
      let r = await desfazerInclusaoConexos({ data: { itens, modo: "conferir" } });
      if (r.alterados.length && !r.lote) {
        const alterados = r.alterados;
        const escolha = await new Promise<"manter" | "todos" | "naoAlterados">((responder) =>
          setPerguntaInclusao({ alterados, total: a.ids.length, responder }),
        );
        if (escolha === "manter") return { feito: false };
        r = await desfazerInclusaoConexos({ data: { itens, modo: escolha } });
      }
      d.lote = r.lote;
      esconderNovas(a.ids);
      auditarLinhas(d.produtoId, d.origem, r.desfeitos, "Inclusão desfeita (Ctrl+Z)");
      await refetchPage();
      const mantidos = a.ids.length - r.desfeitos.length;
      return {
        feito: true,
        aviso: mantidos
          ? `${nConexos(mantidos)} ${mantidos === 1 ? "ficou" : "ficaram"}: alterado${
              mantidos === 1 ? "" : "s"
            } depois da inclusão, ou já excluído${mantidos === 1 ? "" : "s"}.`
          : undefined,
      };
    }
    if (!d.lote) return { feito: true };
    const r = await restaurarConexosExcluidos({ data: { lote: d.lote } });
    d.assinaturas = {
      ...d.assinaturas,
      ...(await assinaturaConexos({ data: { ids: r.restaurados } })),
    };
    auditarLinhas(d.produtoId, d.origem, r.restaurados, "Inclusão refeita (Ctrl+Y)");
    await mostrarNovas(d.aposId, r.restaurados);
    await refetchPage();
    return {
      feito: true,
      aviso: r.jaExistiam.length
        ? `${nConexos(r.jaExistiam.length)} não voltaram: o número já foi usado por outro conexo (${listaIds(r.jaExistiam)}).`
        : undefined,
    };
  };

  // ── AÇÕES EM LOTE ─────────────────────────────────────────────────────────
  // A seleção é sempre da página atual → o _raw das linhas está em pageData.
  const selectedRaws = () => rowsExibidas.filter((r) => selected.has(r.id)).map((r) => r._raw);

  const handleDelete = async () => {
    const targets = selectedRaws();
    if (!targets.length) return;
    const r = await deleteConexos(targets);
    setSelected(new Set());
    setConfirmDeleteOpen(false);
    const excluidos = new Set(r.excluidos);
    const voltarApos: Record<string, string[]> = {};
    for (const g of recemCriadas) {
      const ids = g.ids.filter((id) => excluidos.has(id));
      if (ids.length) voltarApos[g.aposId] = ids;
    }
    esconderNovas(r.excluidos);
    // Excluir entra na pilha do Ctrl+Z (1.1.11): o servidor guardou as linhas.
    const acao: AcaoDesfazivel = {
      tipo: "exclusao",
      rotulo: `exclusão de ${nConexos(r.excluidos.length)} (${listaIds(r.excluidos)})`,
      celulas: [],
      linhas: {
        tipo: "exclusao",
        ids: r.excluidos,
        dados: {
          lote: r.lote,
          produtoId: targets[0].produtoId,
          origem: targets[0].origem,
          voltarApos,
        } satisfies DadosExclusao,
      },
    };
    desfazerControle.current?.registrar(acao);
    toast.success(
      r.excluidos.length === 1 ? "1 conexo excluído" : `${nConexos(r.excluidos.length)} excluídos`,
      {
        description: `${listaIds(r.excluidos)}. Ctrl+Z traz de volta.`,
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
        {/*
          O título e a descrição da tela saíram: com o cabeçalho flutuante logo
          acima já dizendo "Início › Conexos", eles repetiam a mesma informação
          duas vezes e custavam ~46px de altura da grade.

          ⚠️ A trilha do topo passa a ser a ÚNICA indicação de onde a pessoa
          está nesta tela. Se a trilha sumir do cabeçalho, isto aqui volta.
        */}
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-3">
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
          {/*
            Barra de ferramentas como PÍLULA flutuante: ela deixa de dividir a
            tela e passa a pousar sobre o degradê, ao lado das abas.

            `self-start` mantém a pílula do tamanho do conteúdo — esticada de
            ponta a ponta ela voltaria a ser uma faixa, que é justamente o que
            saiu daqui.
          */}
          <div className="vidro flex shrink-0 flex-wrap items-center gap-2 self-start rounded-full bg-[var(--vidro-controle)] p-1.5">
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

            {/*
              Quem mais está com esta grade aberta.
              Só aparece quando HÁ outra pessoa: sozinho, um avatar solitário
              não informa nada e ainda sugere que há companhia.
            */}
            {canEditar && presenca.pessoas.length > 1 && (
              <PresencaCabecalho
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

            {(canExportar || canImportar) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm">
                    <Download className="mr-1 h-4 w-4" /> Exportar XLS
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-80">
                  <DropdownMenuLabel>O que você vai fazer com a planilha?</DropdownMenuLabel>
                  <DropdownMenuSeparator />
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
                </DropdownMenuContent>
              </DropdownMenu>
            )}

            {canImportar && (
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    {/*
                      O `span` existe para o Tooltip continuar funcionando com o
                      botão DESABILITADO: um `<button disabled>` não dispara
                      eventos de mouse, então o motivo — que é o que interessa
                      quando o botão está apagado — nunca apareceria.
                    */}
                    <span className="inline-flex">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={travaImport?.travada === true}
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <Upload className="mr-1 h-4 w-4" /> Importar XLS
                      </Button>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>
                    {travaImport?.travada ? (
                      <p className="max-w-xs">{travaImport.texto}</p>
                    ) : (
                      <p>
                        Reimporta planilha exportada. ID vazio cria novo registro; ID existente
                        atualiza. Apenas células brancas são aplicadas.
                      </p>
                    )}
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )}

            {/*
              O motivo, VISÍVEL. Um botão apagado com a explicação só no hover
              continua sendo um botão que sumiu sem dizer por quê — foi
              exatamente a queixa do menu de Visões. O texto completo (quem,
              desde quando, o que fazer) fica na dica; aqui vai a versão curta,
              que é o que cabe na barra.
            */}
            {/*
              A trava é MINHA e a carga está pronta, mas a conferência não está
              aberta: fechei a aba, dei F5 ou a conexão caiu. Sem isto a carga
              ficava presa, sem caminho de volta, até o prazo vencer.
            */}
            {canImportar &&
              travaImport?.travada &&
              travaImport.minha &&
              travaImport.status === "PRONTA" &&
              !importDialogOpen && (
                <span className="flex shrink-0 items-center gap-1 rounded-md border border-amber-300/60 bg-amber-50 py-0.5 pr-0.5 pl-2 text-[11px] text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
                  <Upload className="h-3 w-3 shrink-0" aria-hidden="true" />
                  Sua importação aguarda conferência
                  <Button
                    size="sm"
                    className="ml-1 h-6 px-2 text-[11px]"
                    onClick={() => void retomarConferencia()}
                  >
                    Retomar
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-6 px-2 text-[11px]"
                    onClick={() => {
                      if (travaImport.importId) void descartarCarga(travaImport.importId);
                    }}
                  >
                    Descartar
                  </Button>
                </span>
              )}
            {canImportar &&
              travaImport?.travada &&
              !(travaImport.minha && travaImport.status === "PRONTA") && (
                <span
                  className="flex shrink-0 items-center gap-1.5 rounded-md border border-amber-300/60 bg-amber-50 px-2 py-1 text-[11px] text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200"
                  title={travaImport.texto}
                >
                  <Upload className="h-3 w-3 shrink-0" aria-hidden="true" />
                  {travaImport.porQuem
                    ? `Importação em andamento — ${travaImport.porQuem}`
                    : "Importação em andamento"}
                </span>
              )}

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
                {visoesDoMenu.map((v) => (
                  <div key={v.id} className="flex items-center gap-1 px-1">
                    <button
                      type="button"
                      onClick={() => carregarVisao(v)}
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
                          visaoAtual?.id === v.id ? "opacity-100" : "opacity-0",
                        )}
                        aria-hidden={visaoAtual?.id !== v.id}
                      />
                      <span className="truncate">{v.nome}</span>
                      {/* De quem é a visão: todas valem para todos, e o autor é
                          quem pode alterá-la — dizer isso evita a surpresa do
                          "salve como visão nova" ao mexer na de outra pessoa. */}
                      <span
                        className="ml-1.5 shrink-0 text-[10px] text-muted-foreground"
                        title={
                          v.padrao
                            ? "Visão inicial — abre para quem ainda não escolheu uma visão"
                            : `Criada por ${v.criadoPorNome ?? v.criadoPor ?? "—"}`
                        }
                      >
                        {v.padrao
                          ? "· inicial"
                          : v.criadoPor === user?.username
                            ? "· sua"
                            : `· ${(v.criadoPorNome ?? v.criadoPor ?? "").split(/\s+/)[0]}`}
                      </span>
                    </button>
                    {/* Lixeira só para quem pode apagar: quem criou, ou um
                        administrador. Apagar tira a visão de TODOS. */}
                    {v.podeAlterar && (
                      <button
                        type="button"
                        onClick={() => removerVisao(v)}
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
                    clipboard.map((c) => c.id),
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
            gridId="conexos"
            rows={rowsExibidas}
            columns={columns}
            search={busca}
            pageSize={pageSize}
            getRowId={(r) => r.id}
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
                ? { controle: desfazerControle, onPilhaChange: setPilha, linhas: voltarLinhas }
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
            onLargurasChange={(l) => alterarLayout({ larguras: l })}
            totalizadas={layout.totalizadores}
            onTotalizadasSalvar={(t) => alterarLayout({ totalizadores: t })}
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
        onOpenChange={(o) => {
          if (o || !perguntaInclusao) return;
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
        onOpenChange={(o) => {
          setSaveViewOpen(o);
          // Fechar sem salvar DESCARTA a alteração pendente: a visão do sistema
          // segue como estava.
          if (!o) setPendente(null);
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
            onChange={(e) => setSaveViewName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleSaveView()}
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
      <Dialog
        open={importDialogOpen}
        onOpenChange={(o) => {
          if (!o) void encerrarConferencia();
        }}
      >
        <DialogContent
          className="flex h-[90vh] max-h-[920px] w-[96vw] max-w-5xl flex-col gap-0 overflow-hidden p-0"
          // Clique fora e Esc NÃO fecham: esta tela segura a trava de
          // importação do sistema inteiro, e fechar agora cancela a carga.
          // Um clique sem querer custaria o reenvio da planilha. Sair é pelo
          // X ou pelo "Cancelar", que são explícitos.
          onInteractOutside={(e) => e.preventDefault()}
          onEscapeKeyDown={(e) => e.preventDefault()}
        >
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

          {importResumo && (
            <div className="flex-1 overflow-auto px-6 py-4">
              {/* O resumo vem PRONTO do servidor: contagens por agregação em SQL,
                  não listas. Antes esta tela recebia todas as linhas da planilha
                  — 0,44 GB de JSON para uma carga de 200 mil.

                  Painel com filtros (1.1.12): o resumo fica fixo à esquerda e os
                  pontos de atenção, filtráveis por tipo, à direita. Os textos
                  técnicos (etapas, numeração) foram para "Como a importação
                  funciona", fechado. */}
              {(importResumo.bloqueios.length > 0 || importResumo.atualizacoes > 0) && (
                <div className="mb-4 space-y-3">
                  {/* Conferência prévia (F6.2). Bloqueio para antes de gravar
                      qualquer cadastro. */}
                  {importResumo.bloqueios.length > 0 && (
                    <div className="rounded-lg border border-destructive/60 bg-destructive/5 p-3">
                      <div className="mb-1 text-sm font-semibold text-destructive">
                        Esta importação não pode ser feita
                      </div>
                      {importResumo.bloqueios.map((b) => (
                        <p key={b} className="text-xs text-muted-foreground">
                          {b}
                        </p>
                      ))}
                      {importResumo.inconsistencias.length > 0 && (
                        <p className="mt-1.5 text-xs text-muted-foreground">
                          Corrija na planilha tudo o que aparece abaixo, de uma vez, e importe de
                          novo.
                        </p>
                      )}
                    </div>
                  )}
                  {/* Único ponto da importação que SOBRESCREVE cadastro existente:
                      o aviso precisa estar na frente de quem confirma. */}
                  {importResumo.atualizacoes > 0 && (
                    <div className="rounded-lg border border-amber-300/60 bg-amber-50/50 p-3 dark:bg-amber-950/20">
                      <div className="text-sm font-semibold text-amber-700 dark:text-amber-400">
                        {importResumo.atualizacoes.toLocaleString("pt-BR")}{" "}
                        {importResumo.atualizacoes === 1
                          ? "conexo que já existe será alterado"
                          : "conexos que já existem serão alterados"}
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        São as linhas com o ID de um conexo do sistema. Célula preenchida troca o
                        valor atual; célula vazia não mexe em nada. Colunas de obra, contrato,
                        pessoa e função valem para <strong>todos os conexos</strong> que usam esse
                        cadastro, não só para as linhas da planilha. Dá para desfazer depois, na aba
                        Auditoria.
                      </p>
                    </div>
                  )}
                </div>
              )}

              <div className="grid gap-4 md:grid-cols-[210px_minmax(0,1fr)]">
                <div className="space-y-1.5" data-resumo-importacao>
                  <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    O que vai acontecer
                  </div>
                  {(
                    [
                      // Criar é criar, com id da sequence ou com o id que a planilha
                      // trouxe. Somar os dois aqui evita o "0 a criar" que travava o
                      // botão numa carga histórica, em que TODA linha traz id. As
                      // linhas que ficam de fora já vêm descontadas (1.1.12).
                      [
                        "Incluir",
                        importResumo.inclusoes + importResumo.inclusoesComId,
                        "",
                        importResumo.inclusoesComId > 0
                          ? `${importResumo.inclusoesComId.toLocaleString("pt-BR")} com o ID da planilha`
                          : "",
                      ],
                      [
                        "Alterar",
                        importResumo.atualizacoes,
                        importResumo.atualizacoes > 0 ? "text-amber-600" : "",
                        "",
                      ],
                      [
                        "Fica de fora",
                        importResumo.ficaDeFora,
                        importResumo.ficaDeFora > 0 ? "text-destructive" : "",
                        "",
                      ],
                      ["Obras novas", importResumo.produtosNovos, "", ""],
                      ["Pessoas novas", importResumo.pessoasNovas, "", ""],
                    ] as Array<[string, number, string, string]>
                  ).map(([rotulo, valor, cor, nota]) => (
                    <div key={rotulo} className="rounded-lg border bg-muted/20 px-3 py-2">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs text-muted-foreground">{rotulo}</span>
                        <span className={cn("text-base font-bold tabular-nums", cor)}>
                          {valor.toLocaleString("pt-BR")}
                        </span>
                      </div>
                      {nota && <div className="text-[11px] text-muted-foreground">{nota}</div>}
                    </div>
                  ))}
                  <p className="pt-1 text-[11px] text-muted-foreground">
                    {importResumo.totalLinhas.toLocaleString("pt-BR")} linha(s) lida(s) da planilha.
                    Nada é gravado até você clicar em Importar.
                  </p>
                </div>

                {/* Inconsistências (1.1.6): cada uma diz o que difere, o que
                    acontece ao confirmar, o que fazer e em quais linhas — e a
                    planilha com as linhas marcadas sai pelo botão. Aparecem
                    MESMO com bloqueio (1.1.7): escondê-las fazia o usuário
                    corrigir um problema por importação. */}
                <ConferenciaInconsistencias
                  key={importResumo.importId}
                  importId={importResumo.importId}
                  itens={importResumo.inconsistencias}
                />
              </div>

              {importResumo.totalPendencias > 0 && (
                <div className="mt-4 rounded-lg border border-amber-300/60 bg-amber-50/50 p-3 dark:bg-amber-950/20">
                  <div className="mb-2 text-xs font-semibold text-amber-700 dark:text-amber-400">
                    Pendências ({importResumo.totalPendencias.toLocaleString("pt-BR")}) — as linhas
                    afetadas entram sem esses campos
                  </div>
                  <div className="max-h-40 space-y-1 overflow-auto">
                    {importResumo.pendencias.map((p, i) => (
                      <div key={i} className="text-xs text-muted-foreground">
                        Linha {p.linha}
                        {p.campo ? ` · ${p.campo}` : ""}: {p.mensagem}
                      </div>
                    ))}
                    {importResumo.totalPendencias > importResumo.pendencias.length && (
                      <div className="text-xs italic text-muted-foreground">
                        +{" "}
                        {(
                          importResumo.totalPendencias - importResumo.pendencias.length
                        ).toLocaleString("pt-BR")}{" "}
                        outra(s)…
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* F7.5 — a importação NÃO é atômica, e quem confirma precisa
                  poder saber. As fases commitam uma a uma de propósito
                  (transação única seguraria lock por dezenas de minutos), então
                  um erro no meio deixa gravado o que já entrou. */}
              <details className="group mt-4 rounded-lg border bg-muted/20 px-3 py-2">
                <summary className="cursor-pointer select-none text-xs font-semibold">
                  Como a importação funciona
                </summary>
                <div className="mt-2 space-y-2 text-xs leading-snug text-muted-foreground">
                  <p>
                    Pessoas, contratos, obras e conexos entram em etapas separadas, e cada uma é
                    gravada assim que termina. É o que permite carregar centenas de milhares de
                    linhas sem travar o banco. Se algo falhar no meio,{" "}
                    <strong>o que já entrou permanece</strong>: use o botão Desfazer na aba
                    Auditoria para reverter a carga inteira.
                  </p>
                  {importResumo.inclusoesComId > 0 && (
                    <p>
                      Linhas com um ID que ainda não existe no sistema são incluídas com esse mesmo
                      ID, o que preserva a numeração de origem numa carga histórica. A numeração
                      automática continua depois do maior ID informado, para as próximas inclusões
                      não caírem sobre esses números.
                    </p>
                  )}
                  <p>
                    Linhas sem ID viram conexos novos, com a numeração do sistema. Linhas com o ID
                    de um conexo que existe alteram esse conexo.
                  </p>
                </div>
              </details>

              {importResumo.previa.length > 0 && (
                <details className="mt-2 rounded-lg border bg-muted/20 px-3 py-2">
                  <summary className="cursor-pointer select-none text-xs font-semibold">
                    Prévia das primeiras linhas
                  </summary>
                  <div className="mt-2 max-h-48 overflow-auto rounded-lg border bg-background">
                    {importResumo.previa.map((l) => (
                      <div
                        key={l.linha}
                        className="flex gap-3 border-b px-3 py-1.5 text-xs last:border-0"
                      >
                        <span className="w-12 shrink-0 tabular-nums text-muted-foreground">
                          L{l.linha}
                        </span>
                        <span className="w-20 shrink-0 text-muted-foreground">{l.origem}</span>
                        <span className="flex-1 truncate font-medium">{l.produto}</span>
                        <span className="flex-1 truncate text-muted-foreground">
                          {l.participante}
                        </span>
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </div>
          )}

          <div>
            {/* Barra de progresso (durante a gravação em massa) */}
            {importApplying && importProgress && (
              <div className="shrink-0 border-t px-6 py-3">
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 font-medium text-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />{" "}
                    {importProgress.fase}…
                  </span>
                  <span className="tabular-nums text-muted-foreground">
                    {importProgress.total > 0
                      ? `${importProgress.done.toLocaleString("pt-BR")} / ` +
                        `${importProgress.total.toLocaleString("pt-BR")} ` +
                        `(${Math.round((importProgress.done / importProgress.total) * 100)}%)`
                      : importProgress.done > 0
                        ? `${importProgress.done.toLocaleString("pt-BR")} linha(s)`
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
                {(() => {
                  const criar =
                    (importResumo?.inclusoes ?? 0) + (importResumo?.inclusoesComId ?? 0);
                  const atualizar = importResumo?.atualizacoes ?? 0;
                  const fora = importResumo?.ficaDeFora ?? 0;
                  return (
                    [
                      criar
                        ? `${criar.toLocaleString("pt-BR")} ${criar === 1 ? "inclusão" : "inclusões"}`
                        : null,
                      atualizar
                        ? `${atualizar.toLocaleString("pt-BR")} ${atualizar === 1 ? "alteração" : "alterações"}`
                        : null,
                      fora
                        ? `${fora.toLocaleString("pt-BR")} ${fora === 1 ? "linha fica" : "linhas ficam"} de fora`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ") || "nada a aplicar"
                  );
                })()}
              </p>
              <div className="flex gap-2">
                <Button
                  variant="ghost"
                  onClick={() => void encerrarConferencia()}
                  disabled={importApplying}
                >
                  Cancelar
                </Button>
                {/* O botão libera com QUALQUER linha aplicável. São três formas,
                    e esquecer uma delas trava a importação inteira: planilha só
                    de atualizações tem `inclusoes === 0`, e carga histórica tem
                    `inclusoes === 0` E `atualizacoes === 0`, porque toda linha
                    traz um id que ainda não existe. */}
                <Button
                  onClick={handleImportConfirm}
                  disabled={
                    importApplying ||
                    !importResumo ||
                    // Conferência prévia reprovou: nem oferece o botão.
                    importResumo.bloqueios.length > 0 ||
                    importResumo.inclusoes +
                      importResumo.inclusoesComId +
                      importResumo.atualizacoes ===
                      0
                  }
                  className="min-w-[170px]"
                >
                  {importApplying ? (
                    <>
                      <Loader2 className="mr-1 h-4 w-4 animate-spin" /> Aplicando…
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="mr-1 h-4 w-4" />
                      {(() => {
                        // O botão diz o que faz (1.1.12): quantos conexos entram
                        // ou mudam. Antes era "Confirmar (n)", e o n não contava
                        // as inclusões com ID da planilha.
                        const n = importResumo
                          ? importResumo.inclusoes +
                            importResumo.inclusoesComId +
                            importResumo.atualizacoes
                          : 0;
                        return n > 0
                          ? `Importar ${n.toLocaleString("pt-BR")} ${n === 1 ? "conexo" : "conexos"}`
                          : "Importar";
                      })()}
                    </>
                  )}
                </Button>
              </div>
            </div>
          </div>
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

      {/* Memória de cálculo: a conta da linha, com os números que entraram. */}
      <Dialog open={!!memoria} onOpenChange={(o) => !o && setMemoria(null)}>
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
                  {memoria.dados.passos.map((p) => (
                    <p
                      key={p}
                      className="rounded bg-muted px-2 py-1.5 font-mono text-xs leading-relaxed"
                    >
                      {p}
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
                  {CONVENCOES.map((c) => (
                    <li key={c}>{c}</li>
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

function AuditoriaTab() {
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
