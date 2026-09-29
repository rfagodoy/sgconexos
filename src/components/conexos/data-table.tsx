import { toast } from "@/lib/toast";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  Filter,
  ArrowUp,
  ArrowDown,
  X,
  Plus,
  Trash2,
  Calculator,
  Rows3,
  Info,
  Loader2,
} from "lucide-react";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { digitsToRaw, formatAmount } from "@/lib/money";
import { decimalDaPlanilha } from "@/lib/conexos/import";
import {
  CASAS_DECIMAIS_MAX,
  decimalDeNumero,
  decimalDoBanco,
  formatarDecimalBR,
} from "@/lib/decimal";
import { usePreferenciaPersistida } from "@/lib/preferences/persistido";

// ─── TIPOS EXPORTADOS ────────────────────────────────────────────────────────

export type ColumnType = "text" | "number" | "money" | "percent" | "date" | "enum";

/**
 * Altura das linhas. FIXA por modo, de propósito: o virtualizador estima o
 * tamanho de todas as linhas antes de medi-las, e altura variável por conteúdo
 * faria a barra de rolagem mudar de tamanho enquanto o usuário rola — com 125
 * mil linhas isso é um salto visível a cada quadro. Com três alturas fixas o
 * `estimateSize` acerta de primeira.
 */
export type Densidade = "compacta" | "media" | "alta";

export const DENSIDADES: Record<
  Densidade,
  { rotulo: string; celula: string; padding: string; linha: number }
> = {
  compacta: { rotulo: "Compacta", celula: "h-4", padding: "py-[1.5px]", linha: 20 },
  media: { rotulo: "Média", celula: "h-5", padding: "py-[1.5px]", linha: 24 },
  alta: { rotulo: "Alta", celula: "h-7", padding: "py-[3.5px]", linha: 36 },
};

/*
 * A escala inteira desceu um degrau (era 25 / 33 / 53).
 *
 * O alvo era a linha PADRÃO em 24px. Baixar só a "Média" a deixaria menor que a
 * "Compacta", e o seletor passaria a oferecer três opções onde a do meio é a
 * mais apertada — um defeito que ninguém reporta, só estranha.
 *
 * A "Alta" foi de 53 para 36 pelo mesmo motivo de escala: 53px ao lado de uma
 * média de 24 é um salto de mais do dobro, e quem precisa de linha folgada não
 * precisa de linha dupla. 36 continua confortável.
 *
 * ⚠️ `linha` é a estimativa que o virtualizador usa ANTES de medir, e ela tem de
 * bater com a altura REAL: se divergirem, a barra de rolagem "corrige" de
 * tamanho enquanto o usuário rola, e com 200 mil linhas o salto é visível.
 *
 * A conta que fecha é `celula + padding*2 + 1px de borda`, e foi ela que ditou
 * os paddings quebrados. Medido no navegador: com `py-0` a linha "Média" saía a
 * 20,8px — 3px abaixo dos 24 pretendidos, e a estimativa mentia na mesma
 * medida. Ao mexer numa altura de célula, meça a linha renderizada e ajuste a
 * estimativa junto; não confie na soma no papel.
 */

/**
 * Largura da coluna de seleção (a das caixas de marcar).
 *
 * Vive aqui porque aparece em QUATRO lugares — o `th`, o `td`, a barra de
 * totais e o cálculo do deslocamento das colunas fixas — e o último é um número
 * puro. Ao estreitá-la de 36px para 28px na passada de densidade, os três
 * primeiros mudaram e o quarto não: as colunas fixas passaram a ser desenhadas
 * 8px à direita do lugar, sobrepondo o rótulo da coluna vizinha no cabeçalho.
 */
const LARGURA_SELECAO = 28;

/** Limites do arraste de largura, em pixels. */
const LARGURA_MIN = 60;
const LARGURA_MAX = 900;

/** Como uma coluna é totalizada no rodapé. Uma coluna, um agregado. */
export type Agregado = "soma" | "media" | "min" | "max" | "preenchidos" | "vazios";

/**
 * Agregados disponíveis, na ordem em que aparecem no menu.
 *
 * `prefixo` é o que distingue os números no rodapé: sem ele, "125.008" numa
 * coluna de dinheiro se lê como soma quando é contagem.
 *
 * `tipos` é a regra de oferta. SOMA só existe para dinheiro e número puro —
 * somar "% sobre venda" de 125 mil linhas dá um número sem significado, e
 * exibi-lo ao lado de totais legítimos convida a lê-lo como se tivesse. As
 * demais contas valem para percentual normalmente. MÍN/MÁX incluem DATA, onde
 * revelam o período coberto pelo filtro.
 */
export const AGREGADOS: Record<
  Agregado,
  { rotulo: string; prefixo: string; tipos: readonly ColumnType[] }
> = {
  soma: { rotulo: "Soma dos valores", prefixo: "Σ", tipos: ["money", "number"] },
  media: { rotulo: "Média dos valores", prefixo: "x̄", tipos: ["money", "number", "percent"] },
  min: { rotulo: "Menor valor", prefixo: "mín", tipos: ["money", "number", "percent", "date"] },
  max: { rotulo: "Maior valor", prefixo: "máx", tipos: ["money", "number", "percent", "date"] },
  // Contagem vale para QUALQUER tipo: é o único totalizador possível em texto e
  // lista. "Preenchidos" conta as linhas em que a coluna tem valor — e não o
  // total de linhas, que o rodapé já exibe e seria o mesmo número em todas.
  preenchidos: {
    rotulo: "Registros preenchidos",
    prefixo: "n",
    tipos: ["money", "number", "percent", "date", "text", "enum"],
  },
  vazios: {
    rotulo: "Registros em branco",
    prefixo: "∅",
    tipos: ["money", "number", "percent", "date", "text", "enum"],
  },
};

const ORDEM_AGREGADOS = Object.keys(AGREGADOS) as Agregado[];

/** Agregados oferecidos para um tipo de coluna, na ordem do menu. */
export const agregadosDe = (t: ColumnType): Agregado[] =>
  ORDEM_AGREGADOS.filter((a) => AGREGADOS[a].tipos.includes(t));

/** Contagens são inteiros; o resto herda a formatação da coluna. */
export function formatarTotal(
  agregado: Agregado,
  tipo: ColumnType,
  valor: unknown,
  decimals?: number,
): string {
  if (agregado === "preenchidos" || agregado === "vazios") {
    return typeof valor === "number" && Number.isFinite(valor)
      ? valor.toLocaleString("pt-BR")
      : "—";
  }
  return defaultFormatter(tipo, valor, decimals);
}

/**
 * Preferências que a tabela guarda por conta própria, por usuário e por tabela
 * (ver `gridId`). Chave no banco: `grid:<gridId>:v1`.
 */
export interface GridPrefs {
  larguras?: Record<string, number>;
  /** colId → agregado. Aceita o formato antigo (lista de ids = soma). */
  totalizadas?: Record<string, Agregado> | string[];
  densidade?: Densidade;
}

/** Normaliza a preferência, promovendo o formato antigo (lista = soma). */
function lerTotalizadas(v: GridPrefs["totalizadas"]): Record<string, Agregado> | undefined {
  if (!v) return undefined;
  if (!Array.isArray(v)) return v;
  return Object.fromEntries(v.map((id) => [id, "soma" as Agregado]));
}

export interface ColumnDef<T> {
  id: string;
  header: string;
  /**
   * O nome ORIGINAL da coluna, quando `header` traz um rótulo renomeado no
   * gerenciador. É o "voltar ao nome original" — sem ele, o gerenciador
   * tomaria o nome renomeado pelo original.
   */
  headerPadrao?: string;
  type: ColumnType;
  accessor: (row: T) => unknown;
  width?: number;
  sticky?: boolean;
  /** Quando true, a coluna se expande para ocupar o espaço livre da tabela,
   *  enquanto as demais ficam no tamanho do conteúdo. Ideal para a coluna
   *  principal de texto (nome, descrição, título) em tabelas de poucas colunas. */
  grow?: boolean;
  totalizer?: boolean;
  enumOptions?: string[];
  render?: (row: T) => React.ReactNode;
  /** Número fixo de casas decimais na exibição (money/number/percent).
   *  Quando omitido: money/percent usam 2 casas e number usa o padrão do locale. */
  decimals?: number;
  tooltip?: string;
  editable?: boolean;
  editOptions?: { value: string; label: string }[];
  editOptionsRequired?: boolean;
  computed?: boolean;
  /**
   * Explicação didática da coluna calculada, exibida ao passar o mouse sobre o
   * ícone de calculadora. Dado puro de propósito: a tabela é genérica e só
   * renderiza — quem conhece as fórmulas é quem monta as colunas.
   */
  explicacao?: {
    titulo: string;
    formula: string;
    condicoes?: string[];
    nota?: string;
  };
  /**
   * De onde vem o dado, em linguagem de quem usa ("Cadastro do Contrato ›
   * Moeda"). Aparece num ícone de informação no cabeçalho, para as colunas NÃO
   * calculadas — as calculadas já explicam a fórmula no ícone de calculadora.
   */
  origem?: string;
}

export type SortDir = "asc" | "desc" | null;

export type TextOp =
  | "contains"
  | "notContains"
  | "equals"
  | "notEquals"
  | "starts"
  | "notStarts"
  | "ends"
  | "notEnds"
  | "empty";

export type NumberOp = "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "between" | "empty";

export type DateOp =
  | "eq"
  | "neq"
  | "before"
  | "beforeEq"
  | "after"
  | "afterEq"
  | "between"
  | "empty";

export type FilterExpression =
  | { kind: "text"; op: TextOp; value: string }
  | { kind: "number"; op: NumberOp; a: string; b: string }
  | { kind: "date"; op: DateOp; a: string; b: string }
  | { kind: "enum"; selected: string[] };

export type FilterValue =
  | FilterExpression
  | { kind: "compound"; logic: "AND" | "OR"; exprs: FilterExpression[] };

export interface DataTableProps<T> {
  rows: T[];
  columns: ColumnDef<T>[];
  search: string;
  pageSize: number;
  onRowClick?: (row: T) => void;
  getRowId: (row: T) => string;
  filters?: Record<string, FilterValue | undefined>;
  onFiltersChange?: (f: Record<string, FilterValue | undefined>) => void;
  onFilteredRowsChange?: (rows: T[]) => void;
  selected?: Set<string>;
  onSelectedChange?: (s: Set<string>) => void;
  /**
   * Grava a célula. Se devolver promessa, a tabela marca a célula como
   * "salvando" ENQUANTO ela não resolve — e quem grava deve só resolvê-la
   * quando o valor novo já estiver na tela, não quando o UPDATE voltar.
   */
  onCellEdit?: (rowId: string, colId: string, value: string) => void | Promise<void>;
  /**
   * Edição colaborativa: quem está em cada célula, e a reserva da minha.
   *
   * Opcional — sem ela a grade se comporta exatamente como antes. É o que
   * mantém a tabela utilizável fora da tela de Conexos (e nos testes) sem
   * arrastar canal de eventos junto.
   */
  presenca?: {
    /** Quem está nesta célula, quando for OUTRA pessoa. */
    donoDaCelula: (
      rowId: string,
      colId: string,
    ) => { nome: string; userId: string; desde?: number } | null;
    /** Reserva a célula para mim. `false` = alguém chegou antes; não abra o editor. */
    entrar: (rowId: string, colId: string) => Promise<boolean>;
    /** Larguei a célula. */
    sair: () => void;
    /** Cor estável de cada pessoa, para a borda e a etiqueta combinarem. */
    corDe: (userId: string) => string;
  };
  /**
   * Clique numa célula de coluna calculada. A tabela só avisa QUEM foi clicado;
   * buscar os insumos e montar a memória de cálculo é de quem a usa — é uma ida
   * ao servidor, e não cabe dentro de um componente de tabela.
   */
  onExplicarCelula?: (rowId: string, colId: string) => void;
  onColumnReorder?: (fromId: string, toId: string) => void;
  /** CSS height of the scroll container. Defaults to calc(100vh - 15rem). */
  containerHeight?: string;
  /** Quando true, a tabela preenche a altura do contêiner pai (flex), com
   *  rolagem apenas interna — ignora containerHeight. */
  fill?: boolean;
  /** Ordenação inicial da tabela (ex.: ordenar por uma coluna ao abrir). */
  defaultSort?: { id: string; dir: "asc" | "desc" };

  // ── Modo servidor (paginação/filtro/ordenação/totais no backend) ──────────
  /** Quando true, `rows` já é a página pronta; filtro/ordenação/paginação/totais
   *  são delegados ao servidor via `onServerChange`. */
  serverMode?: boolean;
  /** Total de linhas no conjunto filtrado (server-side). */
  serverTotal?: number;
  /** Totais agregados por coluna (server-side). Texto quando é mín/máx de data. */
  serverTotals?: Record<string, number | string>;
  /** Carregamento em andamento (indicador sutil). */
  serverLoading?: boolean;
  /**
   * Progresso do carregamento "Todos" (linhas já recebidas / total). Só vem
   * preenchido nesse modo: numa página comum não há progresso a mostrar.
   */
  loadProgress?: { recebidos: number; total: number } | null;
  /**
   * JANELA DESLIZANTE: avisa qual faixa de índices está visível para o pai
   * buscar só esses blocos. Quando ligada, `rows` pode ser um array ESPARSO do
   * tamanho total — os buracos viram linha-fantasma até o bloco chegar.
   * A identidade da função precisa ser estável (useCallback), senão o efeito
   * dispara a cada render.
   */
  onVisibleRangeChange?: (inicio: number, fim: number) => void;
  /** Emite a query atual (page/pageSize/search/sort/filters) no modo servidor. */
  onServerChange?: (q: {
    page: number;
    pageSize: number;
    search: string;
    sort: { id: string; dir: "asc" | "desc" } | null;
    filters: Record<string, FilterValue | undefined>;
  }) => void;

  // ── Preferências por tabela (largura, densidade, totalizadores) ───────────
  /**
   * Identidade desta tabela para gravar as preferências do usuário no banco.
   * Sem ela, largura/densidade/totalizadores funcionam mas não sobrevivem ao
   * recarregar — é o que separa "a tabela lembra" de "a tabela esquece".
   * Precisa ser ESTÁVEL entre versões: é a chave do registro.
   */
  gridId?: string;
  /**
   * Avisa quais colunas estão totalizadas e com qual agregado. Só interessa a
   * quem agrega no SERVIDOR (a grade de conexos): a tabela já sabe fazer a
   * conta sozinha sobre o que tem em mãos, mas o resultado sobre o conjunto
   * filtrado inteiro só o backend pode dar.
   */
  onTotalizadasChange?: (porColuna: Record<string, Agregado>) => void;
  /**
   * Larguras CONTROLADAS por quem usa a tabela (id → px). Com `onLargurasChange`
   * presente, a tabela deixa de guardar a largura na preferência dela e passa a
   * obedecer estas — é como a grade de Conexos faz a largura pertencer à VISÃO.
   * Sem ele, vale a preferência por `gridId`, como sempre.
   */
  larguras?: Record<string, number>;
  onLargurasChange?: (larguras: Record<string, number>) => void;
  /**
   * Totalizadores CONTROLADOS por quem usa a tabela (colId → agregado). Mesmo
   * molde das larguras: com `onTotalizadasSalvar`, quem manda é quem controla e
   * a preferência por usuário fica de fora. É o que põe os totalizadores dentro
   * da VISÃO, em vez de deixá-los pessoais — quem monta "Conferência do mês"
   * escolhe somar o valor porque essa é a conferência, e quem aplica a visão
   * deve ver o mesmo rodapé.
   *
   * ⚠️ A densidade NÃO seguiu por aqui, de propósito: linha compacta ou folgada
   * é conforto de quem olha, como tamanho de fonte. Na visão, a escolha de um
   * apertaria a tela dos outros.
   */
  totalizadas?: Record<string, Agregado>;
  /**
   * Avisa que o usuário MUDOU um totalizador — só na ação dele, nunca por
   * efeito. É diferente de `onTotalizadasChange`, que dispara também na
   * montagem: gravar por lá faria abrir a tela numa visão travada disparar
   * sozinho o diálogo de "salvar visão nova".
   */
  onTotalizadasSalvar?: (porColuna: Record<string, Agregado>) => void;
  /**
   * MODO PLANILHA (tela de Conexos): a grade passa a se comportar como o Excel.
   *
   *   - o clique SELECIONA a célula; as setas, Tab, Enter, Home/End e
   *     PageUp/PageDown andam pela grade;
   *   - a edição abre por duplo clique, F2 ou pela BARRA DE VALOR, que fica
   *     acima da grade e mostra a célula selecionada com todas as casas;
   *   - numa coluna calculada, o duplo clique abre a memória de cálculo.
   *
   * Sem ele, a grade continua como sempre: o clique abre o editor. É opcional
   * porque o mesmo componente serve a nove telas, e só a de Conexos pediu isto.
   *
   * `descreverLinha` dá o "endereço" da barra — no Excel é "B7"; aqui é o que
   * identifica a linha para quem lê ("Conexo 104.233", "Novela · Pessoa").
   */
  modoPlanilha?: { descreverLinha: (row: T) => { titulo: string; detalhe?: string } };
}

// ─── FORMATADORES ────────────────────────────────────────────────────────────

/**
 * Número da célula como decimal canônico, venha ele como `number` (as demais
 * grades) ou como TEXTO exato (a de Conexos, desde a migração 019 — ver
 * `selectListFor`). `null` para vazio ou lixo, que a célula mostra como "—".
 *
 * A formatação é feita sobre o TEXTO (`formatarDecimalBR`), não com
 * `toLocaleString`: com 10 casas o `number` já não representa um
 * 1.234.567,1234567891, e a barra de valor mostraria outro número.
 */
const comoDecimal = (n: unknown) =>
  typeof n === "number" ? (Number.isFinite(n) ? decimalDeNumero(n) : null) : decimalDoBanco(n);

const fmtMoney = (n: unknown, decimals = 2) => {
  const d = comoDecimal(n);
  return d === null ? "—" : formatarDecimalBR(d, decimals, decimals);
};

/** Sem `decimals`, até 3 casas — o mesmo padrão do `toLocaleString` de antes. */
const fmtNumber = (n: unknown, decimals?: number) => {
  const d = comoDecimal(n);
  if (d === null) return "—";
  return decimals != null ? formatarDecimalBR(d, decimals, decimals) : formatarDecimalBR(d, 0, 3);
};

const fmtPercent = (n: unknown, decimals = 2) => {
  const d = comoDecimal(n);
  return d === null ? "—" : `${formatarDecimalBR(d, decimals, decimals)}%`;
};

const fmtDate = (s: unknown) => {
  if (typeof s !== "string" || !s) return "—";
  // Datas são date-only ("YYYY-MM-DD"). Formata direto para DD/MM/AAAA SEM
  // new Date()/toLocaleDateString — que interpretam a string como UTC meia-noite
  // e, ao converter para o fuso local, deslocam o dia (ex.: 16/11 → 15/11).
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toLocaleDateString("pt-BR");
};

const fmtText = (s: unknown) => (s == null || s === "" ? "—" : String(s));

/** "Rafael Godoy está editando desde 14:32" — o tooltip da célula ocupada. */
function textoOcupante(o: { nome: string; desde?: number }): string {
  if (!o.desde) return `${o.nome} está editando esta célula`;
  const hora = new Date(o.desde).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${o.nome} está editando desde ${hora}`;
}

export function defaultFormatter(type: ColumnType, v: unknown, decimals?: number): string {
  switch (type) {
    case "money":
      return fmtMoney(v, decimals ?? 2);
    case "number":
      return fmtNumber(v, decimals);
    case "percent":
      return fmtPercent(v, decimals ?? 2);
    case "date":
      return fmtDate(v);
    default:
      return fmtText(v);
  }
}

const ehNumerica = (t: ColumnType) => t === "money" || t === "number" || t === "percent";

/**
 * O valor com TODAS as casas guardadas (até `CASAS_DECIMAIS_MAX`), sem zeros
 * sobrando no fim. É o que a barra de valor e a dica do mouse mostram; a
 * célula continua arredondada pela `decimals` da coluna.
 */
function valorCompleto(type: ColumnType, v: unknown): string {
  const d = ehNumerica(type) ? comoDecimal(v) : null;
  if (d !== null) {
    const s = formatarDecimalBR(d, type === "number" ? 0 : 2, CASAS_DECIMAIS_MAX);
    return type === "percent" ? `${s}%` : s;
  }
  const f = defaultFormatter(type, v);
  return f === "—" ? "" : f;
}

/** Número como o editor o abre: vírgula decimal, sem separador de milhar. */
function numeroParaEdicao(v: unknown): string {
  const d = comoDecimal(v);
  return d === null ? "" : formatarDecimalBR(d, 0, CASAS_DECIMAIS_MAX, false);
}

// ─── LÓGICA DE FILTRO ────────────────────────────────────────────────────────

function evalExpression(type: ColumnType, value: unknown, f: FilterExpression): boolean {
  if (f.kind === "text") {
    const s = (value == null ? "" : String(value)).toLowerCase();
    const q = f.value.toLowerCase();
    switch (f.op) {
      case "contains":
        return !q || s.includes(q);
      case "notContains":
        return !q || !s.includes(q);
      case "equals":
        return s === q;
      case "notEquals":
        return s !== q;
      case "starts":
        return s.startsWith(q);
      case "notStarts":
        return !s.startsWith(q);
      case "ends":
        return s.endsWith(q);
      case "notEnds":
        return !s.endsWith(q);
      case "empty":
        return !s;
    }
  }
  if (f.kind === "number") {
    if (f.op === "empty") return value == null || value === "";
    const n =
      typeof value === "number"
        ? value
        : Number(String(value).replace(/\./g, "").replace(",", "."));
    const a = Number(f.a);
    const b = Number(f.b);
    if (!Number.isFinite(n)) return false;
    switch (f.op) {
      case "eq":
        return n === a;
      case "neq":
        return n !== a;
      case "gt":
        return n > a;
      case "gte":
        return n >= a;
      case "lt":
        return n < a;
      case "lte":
        return n <= a;
      case "between":
        return n >= a && n <= b;
    }
  }
  if (f.kind === "date") {
    const s = value == null ? "" : String(value);
    if (f.op === "empty") return !s;
    if (!s) return false;
    const t = new Date(s).getTime();
    const a = f.a ? new Date(f.a).getTime() : NaN;
    const b = f.b ? new Date(f.b).getTime() : NaN;
    const day = s.slice(0, 10);
    switch (f.op) {
      case "eq":
        return day === f.a;
      case "neq":
        return day !== f.a;
      case "before":
        return t < a;
      case "beforeEq":
        return t <= a;
      case "after":
        return t > a;
      case "afterEq":
        return t >= a;
      case "between":
        return t >= a && t <= b;
    }
  }
  if (f.kind === "enum") {
    if (!f.selected.length) return true;
    return f.selected.includes(String(value ?? ""));
  }
  return true;
}

function matchFilter(type: ColumnType, value: unknown, f: FilterValue | undefined): boolean {
  if (!f) return true;
  if (f.kind === "compound") {
    if (!f.exprs.length) return true;
    return f.logic === "OR"
      ? f.exprs.some((e) => evalExpression(type, value, e))
      : f.exprs.every((e) => evalExpression(type, value, e));
  }
  return evalExpression(type, value, f);
}

function defaultExpression(type: ColumnType): FilterExpression {
  if (type === "number" || type === "money" || type === "percent")
    return { kind: "number", op: "eq", a: "", b: "" };
  if (type === "date") return { kind: "date", op: "eq", a: "", b: "" };
  if (type === "enum") return { kind: "enum", selected: [] };
  return { kind: "text", op: "contains", value: "" };
}

function toCompound(f: FilterValue | undefined, type: ColumnType) {
  if (!f) return { logic: "AND" as const, exprs: [defaultExpression(type)] };
  if (f.kind === "compound")
    return { logic: f.logic, exprs: f.exprs.length ? f.exprs : [defaultExpression(type)] };
  return { logic: "AND" as const, exprs: [f] };
}

// ─── COMPONENTES DE FILTRO ───────────────────────────────────────────────────

function ExpressionEditor({
  type,
  expr,
  onChange,
  enumOptions,
}: {
  type: ColumnType;
  expr: FilterExpression;
  onChange: (e: FilterExpression) => void;
  enumOptions?: string[];
}) {
  if (expr.kind === "enum") {
    return (
      <div className="max-h-40 space-y-1 overflow-auto rounded border p-1.5">
        {(enumOptions ?? []).map((opt) => (
          <label key={opt} className="flex items-center gap-2 text-xs">
            <Checkbox
              checked={expr.selected.includes(opt)}
              onCheckedChange={(c) => {
                const next = c ? [...expr.selected, opt] : expr.selected.filter((x) => x !== opt);
                onChange({ kind: "enum", selected: next });
              }}
            />
            <span className="truncate">{opt || "(vazio)"}</span>
          </label>
        ))}
        {(enumOptions ?? []).length === 0 && (
          <span className="text-xs text-muted-foreground">Sem opções</span>
        )}
      </div>
    );
  }

  if (expr.kind === "text") {
    return (
      <div className="space-y-2">
        <select
          className="h-8 w-full rounded border bg-background px-2 text-xs"
          value={expr.op}
          onChange={(e) => onChange({ ...expr, op: e.target.value as TextOp })}
        >
          <option value="contains">Contém</option>
          <option value="notContains">Não contém</option>
          <option value="equals">Igual a</option>
          <option value="notEquals">Diferente de</option>
          <option value="starts">Começa com</option>
          <option value="notStarts">Não começa com</option>
          <option value="ends">Termina com</option>
          <option value="notEnds">Não termina com</option>
          <option value="empty">Vazio</option>
        </select>
        {expr.op !== "empty" && (
          <Input
            value={expr.value}
            onChange={(e) => onChange({ ...expr, value: e.target.value })}
            className="h-8 text-xs"
          />
        )}
      </div>
    );
  }

  if (expr.kind === "number") {
    return (
      <div className="space-y-2">
        <select
          className="h-8 w-full rounded border bg-background px-2 text-xs"
          value={expr.op}
          onChange={(e) => onChange({ ...expr, op: e.target.value as NumberOp })}
        >
          <option value="eq">Igual a (=)</option>
          <option value="neq">Diferente de (≠)</option>
          <option value="gt">Maior que (&gt;)</option>
          <option value="gte">Maior ou igual (≥)</option>
          <option value="lt">Menor que (&lt;)</option>
          <option value="lte">Menor ou igual (≤)</option>
          <option value="between">Entre</option>
          <option value="empty">Vazio</option>
        </select>
        {expr.op !== "empty" && (
          <Input
            type="number"
            value={expr.a}
            onChange={(e) => onChange({ ...expr, a: e.target.value })}
            className="h-8 text-xs"
          />
        )}
        {expr.op === "between" && (
          <Input
            type="number"
            value={expr.b}
            onChange={(e) => onChange({ ...expr, b: e.target.value })}
            className="h-8 text-xs"
          />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <select
        className="h-8 w-full rounded border bg-background px-2 text-xs"
        value={expr.op}
        onChange={(e) => onChange({ ...expr, op: e.target.value as DateOp })}
      >
        <option value="eq">Igual</option>
        <option value="neq">Diferente</option>
        <option value="before">Antes de (&lt;)</option>
        <option value="beforeEq">Antes ou igual (≤)</option>
        <option value="after">Depois de (&gt;)</option>
        <option value="afterEq">Depois ou igual (≥)</option>
        <option value="between">Entre</option>
        <option value="empty">Vazio</option>
      </select>
      {expr.op !== "empty" && (
        <Input
          type="date"
          value={expr.a}
          onChange={(e) => onChange({ ...expr, a: e.target.value })}
          className="h-8 text-xs"
        />
      )}
      {expr.op === "between" && (
        <Input
          type="date"
          value={expr.b}
          onChange={(e) => onChange({ ...expr, b: e.target.value })}
          className="h-8 text-xs"
        />
      )}
    </div>
  );
}

function ColumnFilter<T>({
  column,
  value,
  onChange,
  onSort,
  currentSort,
  agregado,
  onAgregadoChange,
}: {
  column: ColumnDef<T>;
  value?: FilterValue;
  onChange: (v: FilterValue | undefined) => void;
  onSort: (dir: SortDir) => void;
  currentSort: SortDir;
  agregado?: Agregado;
  onAgregadoChange?: (a: Agregado | null) => void;
}) {
  const active = !!value;
  const isEnum = column.type === "enum";
  const [draft, setDraft] = useState(() => toCompound(value, column.type));
  const opcoes = onAgregadoChange ? agregadosDe(column.type) : [];
  // Controlado para poder FECHAR ao escolher o totalizador — ver o onClick das
  // opções abaixo.
  const [aberto, setAberto] = useState(false);

  return (
    <Popover
      open={aberto}
      onOpenChange={(o) => {
        setAberto(o);
        if (o) setDraft(toCompound(value, column.type));
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex h-5 w-5 items-center justify-center rounded hover:bg-muted",
            active && "text-primary",
          )}
          aria-label="Filtrar"
        >
          <Filter className="h-3 w-3" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-3" align="start">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs font-medium">{column.header}</span>
          <div className="flex items-center gap-1">
            <Button
              variant={currentSort === "asc" ? "secondary" : "ghost"}
              size="sm"
              className="h-6 px-2"
              onClick={() => onSort("asc")}
              title="Ordenar ascendente"
            >
              <ArrowUp className="h-3 w-3" />
            </Button>
            <Button
              variant={currentSort === "desc" ? "secondary" : "ghost"}
              size="sm"
              className="h-6 px-2"
              onClick={() => onSort("desc")}
              title="Ordenar descendente"
            >
              <ArrowDown className="h-3 w-3" />
            </Button>
          </div>
        </div>

        {/* TOTALIZAR — some no rodapé o que esta coluna soma. Fica acima do
            filtro porque é decisão de LEITURA da coluna, não um critério de
            recorte, e é aplicada na hora (sem passar pelo "Aplicar"). */}
        {/* TOTALIZAR — qual conta esta coluna mostra no rodapé. As opções
            dependem do TIPO: texto e lista só contam registros; número, valor,
            percentual e data ganham as contas cabíveis (ver AGREGADOS). Fica
            acima do filtro porque é decisão de LEITURA da coluna, não um
            critério de recorte, e vale na hora (sem passar pelo "Aplicar").

            Cada opção é um <button> de linha inteira, e NÃO um <label> em volta
            do Checkbox: o Checkbox do Radix é um <button>, que não é elemento
            "rotulável" — o <label> não repassa o clique e o texto ficava
            morto. */}
        {opcoes.length > 0 && (
          <div className="mb-2 rounded border">
            <p className="border-b px-2 py-1 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
              Totalizar no rodapé
            </p>
            {opcoes.map((a) => (
              <button
                key={a}
                type="button"
                className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-xs hover:bg-muted/60"
                onClick={() => {
                  // Vale na hora E fecha. O totalizador não passa pelo
                  // "Aplicar" — deixar o painel aberto com esse botão à vista
                  // convida a clicar nele, e um clique em "Aplicar" com a
                  // expressão em branco cria um FILTRO ativo (acende o funil,
                  // liga o "Limpar filtros" e força uma recarga) sem o usuário
                  // ter pedido filtro nenhum.
                  onAgregadoChange?.(agregado === a ? null : a);
                  setAberto(false);
                }}
              >
                <Checkbox checked={agregado === a} tabIndex={-1} className="pointer-events-none" />
                <span className="flex-1">{AGREGADOS[a].rotulo}</span>
                <span className="text-muted-foreground/70">{AGREGADOS[a].prefixo}</span>
              </button>
            ))}
          </div>
        )}

        {!isEnum && draft.exprs.length > 1 && (
          <div className="mb-2 flex items-center gap-2 text-xs">
            <span className="text-muted-foreground">Combinar com:</span>
            <select
              className="h-7 rounded border bg-background px-2 text-xs"
              value={draft.logic}
              onChange={(e) => setDraft({ ...draft, logic: e.target.value as "AND" | "OR" })}
            >
              <option value="AND">E (todos)</option>
              <option value="OR">OU (qualquer)</option>
            </select>
          </div>
        )}

        <div className="space-y-2">
          {draft.exprs.map((expr, idx) => (
            <div key={idx} className="rounded border p-2">
              <div className="mb-1 flex items-center justify-between">
                <span className="text-[10px] uppercase text-muted-foreground">
                  Expressão {idx + 1}
                </span>
                {!isEnum && draft.exprs.length > 1 && (
                  <button
                    type="button"
                    className="text-muted-foreground hover:text-destructive"
                    onClick={() =>
                      setDraft({ ...draft, exprs: draft.exprs.filter((_, i) => i !== idx) })
                    }
                    aria-label="Remover expressão"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
              <ExpressionEditor
                type={column.type}
                expr={expr}
                enumOptions={column.enumOptions}
                onChange={(e) =>
                  setDraft({ ...draft, exprs: draft.exprs.map((x, i) => (i === idx ? e : x)) })
                }
              />
            </div>
          ))}
        </div>

        {!isEnum && (
          <Button
            variant="ghost"
            size="sm"
            className="mt-2 h-7 w-full text-xs"
            onClick={() =>
              setDraft({ ...draft, exprs: [...draft.exprs, defaultExpression(column.type)] })
            }
          >
            <Plus className="mr-1 h-3 w-3" /> Adicionar expressão
          </Button>
        )}

        <div className="mt-3 flex justify-between gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setDraft({ logic: "AND", exprs: [defaultExpression(column.type)] });
              onChange(undefined);
              setAberto(false);
            }}
          >
            Limpar
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setAberto(false);
              if (!draft.exprs.length) {
                onChange(undefined);
                return;
              }
              onChange(
                draft.exprs.length === 1
                  ? draft.exprs[0]
                  : { kind: "compound", logic: draft.logic, exprs: draft.exprs },
              );
            }}
          >
            Aplicar
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

// ─── EDITOR INLINE ───────────────────────────────────────────────────────────

function InlineCellEditor({
  col,
  value,
  densidade,
  onChange,
  onSave,
  onCancel,
  onSalvarEMover,
  numeroLivre,
}: {
  col: ColumnDef<unknown>;
  value: string;
  /**
   * ⚠️ O editor PRECISA ter a altura da CÉLULA, não da linha.
   *
   * Ele era `h-7` (28px) fixo, acima da linha inteira na densidade média — a
   * linha crescia ao entrar em edição, e numa grade virtualizada isso
   * reposiciona tudo abaixo dela: o conteúdo salta sob o cursor no instante em
   * que a pessoa clica para editar.
   *
   * Medir contra a LINHA também não resolve: o editor substitui só o conteúdo
   * interno da `td`, e o `padding` da densidade continua somando por fora.
   * Igualar `celula` é o que faz a linha ficar parada — por isso a altura sai
   * de `DENSIDADES`, e não de uma segunda tabela que precisaria ser mantida em
   * dia junto com ela.
   */
  densidade: Densidade;
  onChange: (v: string) => void;
  onSave: () => void;
  onCancel: () => void;
  /**
   * Modo planilha: Enter/Tab gravam E andam, como no Excel (Shift inverte o
   * sentido). Sem ele, Enter só grava — o comportamento das demais telas.
   */
  onSalvarEMover?: (dLinha: number, dColuna: number) => void;
  /**
   * Número como TEXTO livre no formato brasileiro ("1234,12345678"), sem a
   * máscara de centavos. A máscara só deixa digitar 2 casas, e o modo planilha
   * aceita até `CASAS_DECIMAIS_MAX`.
   */
  numeroLivre?: boolean;
}) {
  const alturaEditor = DENSIDADES[densidade].celula;
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (onSalvarEMover) onSalvarEMover(e.shiftKey ? -1 : 1, 0);
      else onSave();
    }
    if (e.key === "Tab" && onSalvarEMover) {
      e.preventDefault();
      onSalvarEMover(0, e.shiftKey ? -1 : 1);
    }
    if (e.key === "Escape") {
      e.preventDefault();
      onCancel();
    }
    e.stopPropagation();
  };

  if (col.editOptions) {
    return (
      <select
        autoFocus
        className={cn(
          alturaEditor,
          "w-full rounded border border-primary/60 bg-background px-1 text-[11px] leading-none outline-none focus:ring-1 focus:ring-primary",
        )}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onSave}
        onKeyDown={handleKeyDown}
        onClick={(e) => e.stopPropagation()}
      >
        {!col.editOptionsRequired && <option value="">—</option>}
        {col.editOptions.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    );
  }

  if (numeroLivre && ehNumerica(col.type)) {
    return (
      <Input
        autoFocus
        inputMode="decimal"
        className={cn(alturaEditor, "min-w-0 py-0 text-right text-[11px] leading-none")}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onSave}
        onKeyDown={handleKeyDown}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
      />
    );
  }

  // Dinheiro: máscara automática — o usuário digita só números e a pontuação
  // (milhar/decimal) é preenchida em tempo real. `value` permanece o valor cru.
  if (col.type === "money") {
    return (
      <Input
        autoFocus
        inputMode="numeric"
        className={cn(alturaEditor, "min-w-0 py-0 text-right text-[11px] leading-none")}
        value={formatAmount(value)}
        onChange={(e) => onChange(digitsToRaw(e.target.value))}
        onBlur={onSave}
        onKeyDown={handleKeyDown}
        onClick={(e) => e.stopPropagation()}
      />
    );
  }

  const inputType =
    col.type === "date"
      ? "date"
      : col.type === "number" || col.type === "percent"
        ? "number"
        : "text";

  return (
    <Input
      autoFocus
      type={inputType}
      step={inputType === "number" ? "0.01" : undefined}
      className={cn(alturaEditor, "min-w-0 py-0 text-[11px] leading-none")}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onSave}
      onKeyDown={handleKeyDown}
      onClick={(e) => e.stopPropagation()}
    />
  );
}

// ─── BARRA DE VALOR (modo planilha) ─────────────────────────────────────────

/**
 * A "barra de fórmulas" da grade de Conexos — sem fórmulas: mostra a célula
 * selecionada com TODAS as casas guardadas e é um dos caminhos para editá-la.
 *
 * Três partes, como no Excel: o endereço (qual conexo, qual coluna), o valor, e
 * uma etiqueta que diz quando a célula não aceita edição e por quê.
 *
 * O rascunho é o MESMO da edição na célula (`editValue` da tabela): digitar
 * aqui aparece lá e vice-versa, e fechar por qualquer um dos dois lados grava
 * uma vez só (ver `fecharEdicao`).
 */
function BarraDeValor<T>({
  celula,
  descreverLinha,
  podeEditar,
  ocupante,
  editando,
  editandoNaBarra,
  rascunho,
  onRascunho,
  onAbrir,
  onFechar,
  onExplicar,
}: {
  celula: { col: ColumnDef<T>; row: T; rid: string } | null;
  descreverLinha: (row: T) => { titulo: string; detalhe?: string };
  podeEditar: boolean;
  ocupante: { nome: string } | null;
  editando: boolean;
  editandoNaBarra: boolean;
  rascunho: string;
  onRascunho: (v: string) => void;
  onAbrir: () => void;
  onFechar: (gravar: boolean, mover?: [number, number], devolverFoco?: boolean) => void;
  onExplicar?: () => void;
}) {
  const col = celula?.col;
  const endereco = celula ? descreverLinha(celula.row) : null;

  let valor = "";
  if (celula && col) {
    if (editando) {
      // Rascunho da edição aberta. Data e lista editam na célula (seletor de
      // data, lista de opções); aqui o rascunho aparece como se lê.
      valor = col.editOptions
        ? (col.editOptions.find((o) => o.value === rascunho)?.label ?? "")
        : col.type === "date"
          ? valorCompleto("date", rascunho)
          : rascunho;
    } else {
      valor = valorCompleto(col.type, col.accessor(celula.row));
    }
  }

  const estado: "vazia" | "calculada" | "ocupada" | "leitura" | "editavel" = !col
    ? "vazia"
    : col.computed
      ? "calculada"
      : ocupante
        ? "ocupada"
        : !col.editable || !podeEditar
          ? "leitura"
          : "editavel";

  return (
    <div
      data-barra-valor
      className="flex min-h-9 shrink-0 items-stretch overflow-hidden rounded-xl border border-[var(--vidro-borda)] bg-[var(--vidro-cartao)] text-xs"
    >
      <div className="flex w-56 min-w-0 shrink-0 flex-col justify-center border-r border-[var(--vidro-borda)] px-3 py-1 leading-tight max-sm:w-36">
        {col && endereco ? (
          <>
            <span className="truncate font-medium" data-barra-endereco>
              {endereco.titulo} · {col.header}
            </span>
            {endereco.detalhe && (
              <span className="truncate text-[10.5px] text-muted-foreground">
                {endereco.detalhe}
              </span>
            )}
          </>
        ) : (
          <span className="text-muted-foreground">Selecione uma célula</span>
        )}
      </div>
      <div
        aria-hidden="true"
        className="flex w-8 shrink-0 items-center justify-center border-r border-[var(--vidro-borda)] font-mono text-[11px] text-muted-foreground"
      >
        =
      </div>
      <div
        className={cn(
          "flex min-w-0 flex-1 items-center gap-2 px-2",
          editando && editandoNaBarra && "bg-background ring-2 ring-inset ring-primary",
        )}
      >
        <input
          data-barra-campo
          aria-label={col ? `Valor de ${col.header}` : "Valor da célula selecionada"}
          className="h-full min-w-0 flex-1 bg-transparent py-1.5 font-mono text-xs tabular-nums outline-none read-only:text-foreground"
          value={valor}
          readOnly={!(editando && editandoNaBarra)}
          onFocus={() => {
            // Entrar no campo É começar a editar — como clicar na barra do
            // Excel. Data e lista abrem o editor da própria célula.
            if (estado === "editavel" && !editando) onAbrir();
          }}
          onChange={(e) => onRascunho(e.target.value)}
          onKeyDown={(e) => {
            if (!editando || !editandoNaBarra) return;
            if (e.key === "Enter") {
              e.preventDefault();
              onFechar(true, [e.shiftKey ? -1 : 1, 0]);
            } else if (e.key === "Tab") {
              e.preventDefault();
              onFechar(true, [0, e.shiftKey ? -1 : 1]);
            } else if (e.key === "Escape") {
              e.preventDefault();
              onFechar(false, undefined, true);
            }
          }}
          onBlur={() => {
            if (editando && editandoNaBarra) onFechar(true);
          }}
        />
        {estado === "calculada" && (
          <>
            <span className="shrink-0 rounded-full bg-blue-500/10 px-2 py-0.5 text-[10.5px] text-blue-700 dark:text-blue-300">
              calculada
            </span>
            {onExplicar && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-6 shrink-0 gap-1 px-2 text-[11px]"
                onClick={onExplicar}
              >
                <Calculator className="h-3 w-3" />
                Memória de cálculo
              </Button>
            )}
          </>
        )}
        {estado === "ocupada" && ocupante && (
          <span className="shrink-0 rounded-full bg-destructive/10 px-2 py-0.5 text-[10.5px] text-destructive">
            {ocupante.nome} está editando
          </span>
        )}
        {estado === "leitura" && (
          <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10.5px] text-muted-foreground">
            somente leitura
          </span>
        )}
        {editando && (
          <span className="shrink-0 text-[10.5px] text-muted-foreground max-sm:hidden">
            Enter grava · Esc desiste
          </span>
        )}
      </div>
    </div>
  );
}

// ─── COMPONENTE PRINCIPAL ────────────────────────────────────────────────────

export function DataTable<T>({
  rows,
  columns,
  search,
  pageSize,
  onRowClick,
  getRowId,
  filters: filtersProp,
  onFiltersChange,
  onFilteredRowsChange,
  selected,
  onSelectedChange,
  onCellEdit,
  presenca,
  onExplicarCelula,
  onColumnReorder,
  containerHeight = "calc(100vh - 15rem)",
  fill = false,
  defaultSort,
  serverMode = false,
  serverTotal,
  serverTotals,
  serverLoading = false,
  loadProgress = null,
  onVisibleRangeChange,
  onServerChange,
  gridId,
  larguras: largurasControladas,
  onLargurasChange,
  totalizadas: totalizadasControladas,
  onTotalizadasSalvar,
  onTotalizadasChange,
  modoPlanilha,
}: DataTableProps<T>) {
  const selectionEnabled = !!onSelectedChange;

  // ── PREFERÊNCIAS DA TABELA (largura / densidade / totalizadores) ───────────
  //
  // Os dois hooks são chamados SEMPRE, mesmo sem `gridId`: a ordem dos hooks
  // não pode depender de prop. Sem `gridId` a chave é inerte (ninguém escreve
  // nela) e vale o estado local, que morre com a página.
  const [prefsDoBanco, gravarPrefs] = usePreferenciaPersistida<GridPrefs>(
    `grid:${gridId ?? "__sem-id__"}:v1`,
    {},
  );
  const [prefsLocais, setPrefsLocais] = useState<GridPrefs>({});
  const prefs = gridId ? prefsDoBanco : prefsLocais;
  const setPrefs = useCallback(
    (patch: Partial<GridPrefs>) => {
      if (gridId) gravarPrefs((p) => ({ ...p, ...patch }));
      else setPrefsLocais((p) => ({ ...p, ...patch }));
    },
    [gridId, gravarPrefs],
  );

  const densidade = prefs.densidade ?? "media";

  const larguras = onLargurasChange ? (largurasControladas ?? {}) : prefs.larguras;
  const gravarLarguras = (l: Record<string, number>) =>
    onLargurasChange ? onLargurasChange(l) : setPrefs({ larguras: l });
  const alturaLinha = DENSIDADES[densidade].linha;

  // Largura: a preferência do usuário vence a da definição da coluna. Durante o
  // arraste vale a largura provisória, para o usuário ver o resultado enquanto
  // arrasta em vez de só ao soltar.
  const [arrastando, setArrastando] = useState<{ colId: string; largura: number } | null>(null);
  const larguraDe = useCallback(
    // `padrao` existe porque o offset das colunas fixas sempre usou 160 como
    // fallback e as células, 140. Mantido como estava para não deslocar as
    // colunas fixas de quem nunca arrastou nada.
    (col: ColumnDef<T>, padrao = 140) =>
      (arrastando?.colId === col.id ? arrastando.largura : undefined) ??
      larguras?.[col.id] ??
      col.width ??
      padrao,
    [arrastando, larguras],
  );
  /** Largura definida pelo usuário: a coluna passa a ser EXATAMENTE isto. */
  const temLarguraManual = (col: ColumnDef<T>) =>
    arrastando?.colId === col.id || larguras?.[col.id] != null;

  // Totalizadores escolhidos pelo usuário: colId → agregado. Sem escolha
  // gravada valem os padrões da definição das colunas (`col.totalizer`, soma).
  const totalizadas = useMemo<Record<string, Agregado>>(() => {
    // Controlado (a visão) vence a preferência do usuário — mesma precedência
    // das larguras, logo acima.
    if (onTotalizadasSalvar) return totalizadasControladas ?? {};
    const gravado = lerTotalizadas(prefs.totalizadas);
    if (gravado) return gravado;
    return Object.fromEntries(
      columns.filter((c) => c.totalizer).map((c) => [c.id, "soma" as Agregado]),
    );
  }, [prefs.totalizadas, columns, totalizadasControladas, onTotalizadasSalvar]);

  /** `null` desliga a totalização da coluna. */
  const definirAgregado = useCallback(
    (colId: string, agregado: Agregado | null) => {
      const { [colId]: _fora, ...resto } = totalizadas;
      void _fora;
      const proximo = agregado ? { ...resto, [colId]: agregado } : resto;
      if (onTotalizadasSalvar) onTotalizadasSalvar(proximo);
      else setPrefs({ totalizadas: proximo });
    },
    [totalizadas, setPrefs, onTotalizadasSalvar],
  );

  // O pai só é avisado quando o CONTEÚDO muda — `totalizadas` ganha identidade
  // nova a cada render de `columns`, e avisar por identidade poria a grade de
  // conexos num laço de refetch.
  const assinaturaTotais = JSON.stringify(
    Object.keys(totalizadas)
      .sort()
      .map((k) => [k, totalizadas[k]]),
  );
  useEffect(() => {
    onTotalizadasChange?.(Object.fromEntries(JSON.parse(assinaturaTotais) as [string, Agregado][]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assinaturaTotais]);

  const [editingCell, setEditingCell] = useState<{ rowId: string; colId: string } | null>(null);
  const [editValue, setEditValue] = useState("");

  /**
   * Células com gravação em andamento.
   *
   * Editar uma célula levava ~3,5s até a grade assentar (gravação + recarga da
   * página, sobre centenas de milhares de registros) e NADA na tela dizia isso:
   * do lado de quem usa, era indistinguível de travamento — ou pior, de edição
   * perdida, já que a célula seguia mostrando o valor antigo. Ver F7.2 da
   * auditoria.
   */
  const [salvando, setSalvando] = useState<ReadonlySet<string>>(() => new Set());
  const chaveCelula = (rowId: string, colId: string) => `${rowId}\u0000${colId}`;

  /** Grava e mantém a marca até a promessa de quem grava resolver. */
  const gravarCelula = useCallback(
    async (rowId: string, colId: string, valor: string) => {
      if (!onCellEdit) return;
      const chave = chaveCelula(rowId, colId);
      setSalvando((s) => new Set(s).add(chave));
      try {
        await onCellEdit(rowId, colId, valor);
      } finally {
        setSalvando((s) => {
          const proximo = new Set(s);
          proximo.delete(chave);
          return proximo;
        });
      }
    },
    [onCellEdit],
  );
  const [sort, setSort] = useState<{ id: string; dir: SortDir }>(
    defaultSort ?? { id: "", dir: null },
  );
  const [filtersState, setFiltersState] = useState<Record<string, FilterValue | undefined>>({});
  const [page, setPage] = useState(0);

  // Copy-paste like Excel
  const [focusedCell, setFocusedCell] = useState<{ rowId: string; colId: string } | null>(null);
  const clipRef = useRef<{ rawValue: unknown; colType: ColumnType } | null>(null);

  // Container rolável (usado pela virtualização das linhas)
  const scrollRef = useRef<HTMLDivElement>(null);
  // Barra de totais fixa abaixo da tabela (rolagem horizontal sincronizada) e
  // larguras das colunas medidas do cabeçalho para alinhar a barra à grade.
  const totalsRef = useRef<HTMLDivElement>(null);
  const headRowRef = useRef<HTMLTableRowElement>(null);
  const [colWidths, setColWidths] = useState<number[]>([]);

  // Debounce da busca: a digitação fica instantânea, mas a filtragem (que
  // percorre todo o conjunto) só roda ~250ms após o usuário parar — evita
  // recalcular sobre dezenas de milhares de linhas a cada tecla.
  const [debouncedSearch, setDebouncedSearch] = useState(search);
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 250);
    return () => clearTimeout(t);
  }, [search]);

  // Reordenar colunas por arrastar o cabeçalho. Usamos Pointer Events (não a
  // API nativa draggable/HTML5 DnD): a nativa não inicia o arrasto quando o
  // gesto começa sobre um controle de formulário e é instável a mudanças de
  // layout — o que fazia o recurso "parar de funcionar". Pointer Events nos dão
  // controle total e comportamento consistente.
  const dragColRef = useRef<string | null>(null); // coluna sendo arrastada
  const dragStartXRef = useRef(0); // x inicial (limiar para diferenciar clique)
  const draggingRef = useRef(false); // limiar ultrapassado → é arrasto, não clique
  const didDragRef = useRef(false); // houve reorder → suprime o clique-ordenar seguinte
  const [dragOverCol, setDragOverCol] = useState<string | null>(null);

  const filters = filtersProp ?? filtersState;
  const setFilters = (
    updater:
      | Record<string, FilterValue | undefined>
      | ((p: Record<string, FilterValue | undefined>) => Record<string, FilterValue | undefined>),
  ) => {
    const next = typeof updater === "function" ? updater(filters) : updater;
    if (onFiltersChange) onFiltersChange(next);
    else setFiltersState(next);
  };

  // Filtragem (busca global + filtros por coluna). No modo servidor `rows` já é
  // a página pronta — não há filtragem no cliente.
  const filtered = useMemo(() => {
    if (serverMode) return rows;
    const q = debouncedSearch.trim().toLowerCase();
    return rows.filter((row) => {
      if (q) {
        const hit = columns.some((c) => {
          const v = c.accessor(row);
          if (v == null) return false;
          if (String(v).toLowerCase().includes(q)) return true;
          return String(defaultFormatter(c.type, v, c.decimals))
            .toLowerCase()
            .includes(q);
        });
        if (!hit) return false;
      }
      for (const c of columns) {
        const f = filters[c.id];
        if (f && !matchFilter(c.type, c.accessor(row), f)) return false;
      }
      return true;
    });
  }, [rows, columns, debouncedSearch, filters, serverMode]);

  // Ordenação (no modo servidor já vem ordenado do backend)
  const sorted = useMemo(() => {
    if (serverMode) return filtered;
    if (!sort.dir || !sort.id) return filtered;
    const col = columns.find((c) => c.id === sort.id);
    if (!col) return filtered;
    const factor = sort.dir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const va = col.accessor(a);
      const vb = col.accessor(b);
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      if (typeof va === "number" && typeof vb === "number") return (va - vb) * factor;
      if (col.type === "date") {
        const ta = new Date(String(va)).getTime();
        const tb = new Date(String(vb)).getTime();
        if (!Number.isNaN(ta) && !Number.isNaN(tb)) return (ta - tb) * factor;
      }
      return String(va).localeCompare(String(vb), "pt-BR", { numeric: true }) * factor;
    });
  }, [filtered, sort, columns, serverMode]);

  // Emite linhas filtradas+ordenadas para exportação (apenas no modo cliente).
  const lastEmittedRef = useRef<T[] | null>(null);
  useEffect(() => {
    if (serverMode || !onFilteredRowsChange) return;
    const prev = lastEmittedRef.current;
    if (prev && prev.length === sorted.length && prev.every((r, i) => r === sorted[i])) return;
    lastEmittedRef.current = sorted;
    onFilteredRowsChange(sorted);
  }, [sorted, onFilteredRowsChange, serverMode]);

  // ── Modo servidor: resetar página quando a query (exceto página) muda, e
  // emitir a query para o backend buscar. ──────────────────────────────────
  useEffect(() => {
    if (serverMode) setPage(0);
  }, [serverMode, debouncedSearch, pageSize, sort.id, sort.dir, filters]);

  useEffect(() => {
    if (!serverMode || !onServerChange) return;
    onServerChange({
      page,
      pageSize,
      search: debouncedSearch,
      sort: sort.id && sort.dir ? { id: sort.id, dir: sort.dir } : null,
      filters,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverMode, page, pageSize, debouncedSearch, sort.id, sort.dir, filters]);

  // Paginação (no modo servidor o total vem do backend)
  const effectiveTotal = serverMode ? (serverTotal ?? rows.length) : sorted.length;
  const totalPages = Math.max(1, Math.ceil(effectiveTotal / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const paged = serverMode
    ? rows
    : sorted.slice(safePage * pageSize, safePage * pageSize + pageSize);

  // ── Virtualização das linhas ──────────────────────────────────────────────
  // Renderiza apenas as linhas visíveis (mais ~overscan), independentemente de
  // a página ter 50 ou 150.000 linhas. É o que torna "Exibir todos" viável.
  // `estimateSize` acompanha a densidade: é a altura que o virtualizador usa
  // para dimensionar a barra de rolagem ANTES de medir as linhas. Deixá-la fixa
  // em 33 com a densidade alta faria a barra encolher enquanto o usuário rola.
  const rowVirtualizer = useVirtualizer({
    count: paged.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => alturaLinha,
    overscan: 20,
  });
  // Trocar a densidade invalida TODA medição já feita: sem isto o virtualizador
  // continuaria usando as alturas medidas no modo anterior e as linhas se
  // sobreporiam ao espaçador de topo.
  useEffect(() => {
    rowVirtualizer.measure();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [densidade]);

  const virtualRows = rowVirtualizer.getVirtualItems();
  const totalSize = rowVirtualizer.getTotalSize();
  const padTop = virtualRows.length > 0 ? virtualRows[0].start : 0;
  const padBottom =
    virtualRows.length > 0 ? totalSize - virtualRows[virtualRows.length - 1].end : 0;
  const totalCols = columns.length + (selectionEnabled ? 1 : 0);

  // Faixa visível → o pai carrega os blocos que faltam. Só os índices das
  // pontas entram nas dependências: o array de itens virtuais muda de
  // identidade a cada rolagem, e usá-lo dispararia o efeito sem parar.
  const primeiroVisivel = virtualRows.length ? virtualRows[0].index : 0;
  const ultimoVisivel = virtualRows.length ? virtualRows[virtualRows.length - 1].index : 0;
  useEffect(() => {
    if (!onVisibleRangeChange) return;
    onVisibleRangeChange(primeiroVisivel, ultimoVisivel);
  }, [primeiroVisivel, ultimoVisivel, onVisibleRangeChange]);

  // Totalizadores (sobre a visão filtrada inteira, não só a página).
  //
  // No modo servidor quem soma é o backend — é o único que enxerga o conjunto
  // filtrado inteiro; aqui a tabela tem, no máximo, a página. Nas demais
  // tabelas a conta é local, sobre as linhas em mãos.
  const totals = useMemo(() => {
    if (serverMode) return serverTotals ?? {};
    const out: Record<string, number | string> = {};
    for (const c of columns) {
      const agregado = totalizadas[c.id];
      if (!agregado) continue;
      const brutos = sorted.map((r) => c.accessor(r));
      // "Vazio" cobre nulo, indefinido e texto em branco: é o que a própria
      // grade desenha como "—". Contar só o nulo diria que uma coluna de texto
      // está 100% preenchida quando está cheia de célula vazia.
      const vazio = (v: unknown) =>
        v == null || (typeof v === "string" && v.trim() === "") || v === "—";
      if (agregado === "preenchidos") out[c.id] = brutos.filter((v) => !vazio(v)).length;
      else if (agregado === "vazios") out[c.id] = brutos.filter(vazio).length;
      else if (c.type === "date") {
        const datas = brutos.filter((v): v is string => typeof v === "string" && v !== "").sort();
        if (datas.length) out[c.id] = agregado === "min" ? datas[0] : datas[datas.length - 1];
      } else {
        const nums = brutos.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
        if (agregado === "soma") out[c.id] = nums.reduce((a, b) => a + b, 0);
        else if (nums.length) {
          if (agregado === "media") out[c.id] = nums.reduce((a, b) => a + b, 0) / nums.length;
          // `reduce`, não `Math.min(...nums)`: o spread passa um argumento por
          // linha e estoura a pilha do V8 em tabela grande.
          else if (agregado === "min") out[c.id] = nums.reduce((a, b) => (b < a ? b : a));
          else out[c.id] = nums.reduce((a, b) => (b > a ? b : a));
        }
      }
    }
    return out;
  }, [sorted, columns, serverMode, serverTotals, totalizadas]);

  const hasTotals = Object.keys(totals).length > 0;

  // Mede as larguras reais das colunas (a partir do cabeçalho) para alinhar a
  // barra de totais fixa. Um ResizeObserver reage a mudanças de conteúdo/tamanho.
  useEffect(() => {
    if (!hasTotals) return;
    const measure = () => {
      const head = headRowRef.current;
      if (head) setColWidths(Array.from(head.children).map((c) => (c as HTMLElement).offsetWidth));
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (headRowRef.current) ro.observe(headRowRef.current);
    if (scrollRef.current) ro.observe(scrollRef.current);
    return () => ro.disconnect();
  }, [hasTotals, columns, selectionEnabled]);

  // Offset de colunas sticky. Usa a largura EFETIVA (a do usuário, quando
  // existe): redimensionar uma coluna fixa e continuar somando a largura antiga
  // deixaria as fixas seguintes desalinhadas do conteúdo.
  const colsWithSticky = useMemo(() => {
    let offset = 0;
    return columns.map((col) => {
      const left = col.sticky ? offset : undefined;
      if (col.sticky) offset += larguraDe(col, 160);
      return { col, left };
    });
  }, [columns, larguraDe]);

  const stickyLeft = (left: number | undefined) =>
    left !== undefined ? left + (selectionEnabled ? LARGURA_SELECAO : 0) : undefined;

  // Fundo das células FIXAS (e do cabeçalho), sempre OPACO e sempre por
  // `style`. Por `style` porque classe perde a disputa: um `bg-primary/5` de
  // "linha selecionada" ou "gravando", somado depois pelo `cn`, trocava o fundo
  // opaco por um de 5% e o texto que rola por baixo aparecia através da célula
  // (1.1.2: rótulos e totais embaralhados). O tom de estado entra misturado ao
  // fundo, nunca por cima dele. `npm run check:sobreposicao` vigia a regra.
  const fundoFixo = (base: string, tom?: string | false) =>
    tom ? `color-mix(in oklch, ${tom}, ${base})` : base;

  // Qual coluna está sob a coordenada X da tela (usado durante o arrasto para
  // saber o alvo do reorder). Percorre os <th> do cabeçalho pelos seus rects.
  const colIdAtX = (x: number): string | null => {
    const head = headRowRef.current;
    if (!head) return null;
    for (const child of Array.from(head.children) as HTMLElement[]) {
      const id = child.dataset.colId;
      if (!id) continue;
      const r = child.getBoundingClientRect();
      if (x >= r.left && x <= r.right) return id;
    }
    return null;
  };

  // ── EDIÇÃO: abrir e fechar ─────────────────────────────────────────────────
  //
  // Uma sessão de edição por vez, e ela pode fechar por QUATRO caminhos que
  // correm juntos: Enter/Tab, Esc, perder o foco e — no modo planilha — a
  // devolução do foco à grade, que por sua vez faz o editor perder o foco. Sem
  // a guarda do `edicaoRef` o mesmo valor seria gravado duas vezes. O ref é
  // síncrono; o estado `editingCell` só muda no próximo render.
  const edicaoRef = useRef<{
    rowId: string;
    colId: string;
    inicial: string;
    numero: boolean;
  } | null>(null);
  const editValueRef = useRef(editValue);
  editValueRef.current = editValue;
  /** De onde a edição foi aberta: na própria célula ou pela barra de valor. */
  const [editOnde, setEditOnde] = useState<"celula" | "barra">("celula");

  /** A barra edita texto e número; data e lista abrem o editor da célula. */
  const editaNaBarra = (col: ColumnDef<T>) => !col.editOptions && col.type !== "date";

  const avisarOcupada = (rowId: string, colId: string) => {
    const quem = presenca?.donoDaCelula(rowId, colId);
    toast.info(
      quem
        ? `${quem.nome} está editando esta célula. Você poderá editá-la assim que ela sair.`
        : "Esta célula está sendo editada por outra pessoa.",
    );
  };

  const abrirEdicao = (rid: string, col: ColumnDef<T>, v: unknown, onde: "celula" | "barra") => {
    if (!col.editable || !onCellEdit) return;
    const numero = !!modoPlanilha && ehNumerica(col.type) && !col.editOptions;
    let init = "";
    if (col.editOptions) {
      init = col.editOptions.find((o) => o.label === String(v ?? ""))?.value ?? "";
    } else if (col.type === "date") {
      init = typeof v === "string" ? v.slice(0, 10) : "";
    } else if (numero) {
      init = numeroParaEdicao(v);
    } else {
      init = v == null ? "" : String(v === "—" ? "" : v);
    }
    const abrir = () => {
      edicaoRef.current = { rowId: rid, colId: col.id, inicial: init, numero };
      setEditValue(init);
      setEditOnde(onde === "barra" && editaNaBarra(col) ? "barra" : "celula");
      setEditingCell({ rowId: rid, colId: col.id });
    };
    // Sem presença ligada, abre na hora — é o comportamento de sempre.
    if (!presenca) {
      abrir();
      return;
    }
    // Com presença, RESERVA antes de abrir.
    //
    // Custa uma ida ao servidor (~ms na rede interna) antes do editor aparecer.
    // Abrir otimista e fechar depois seria mais rápido, e foi descartado:
    // durante essa janela duas pessoas teriam o editor aberto na mesma célula,
    // que é exatamente o que este recurso existe para impedir. Prometer
    // exclusividade e entregá-la com atraso é pior do que esperar.
    void presenca.entrar(rid, col.id).then((livre) => {
      if (!livre) {
        avisarOcupada(rid, col.id);
        return;
      }
      abrir();
    });
  };

  /**
   * Fecha a edição, gravando ou não, e — no modo planilha — anda `mover` células
   * e devolve o foco à grade, para as setas continuarem valendo.
   *
   * O foco só volta à grade quando o fechamento veio do TECLADO (Enter, Tab,
   * Esc). Quando veio de perder o foco, ele já está indo para outro lugar — a
   * barra de valor, um filtro — e puxá-lo de volta roubaria o clique.
   */
  const fecharEdicao = (gravar: boolean, mover?: [number, number], devolverFoco = !!mover) => {
    const sessao = edicaoRef.current;
    if (!sessao) return;
    edicaoRef.current = null;
    const texto = editValueRef.current;
    // Nada mudou: não grava. Sair de uma célula sem mexer nela custaria uma
    // gravação e a recarga da página (segundos de célula marcada) por nada.
    if (gravar && texto !== sessao.inicial) {
      let valor = texto;
      let valido = true;
      if (sessao.numero) {
        // O editor fala brasileiro ("1234,5"); quem grava recebe o decimal
        // com ponto ("1234.5") — em TEXTO, exato, já arredondado às 10 casas
        // do banco. `String(Number(…))` perderia a partir do 16º dígito.
        const limpo = texto.trim();
        const d = decimalDaPlanilha(limpo);
        if (limpo === "") valor = "";
        else if (d !== null) valor = d;
        else {
          valido = false;
          toast.error(`"${texto}" não é um número. O valor da célula não foi alterado.`);
        }
      }
      if (valido) void gravarCelula(sessao.rowId, sessao.colId, valor);
    }
    setEditingCell(null);
    // Larga a célula logo, sem esperar a gravação: o que protege o valor
    // durante o UPDATE é a versão da linha, não a trava. Segurá-la até o fim
    // deixaria a célula presa por segundos depois de a pessoa já ter saído dela.
    presenca?.sair();
    if (modoPlanilha) {
      if (mover) moverDe(sessao.rowId, sessao.colId, mover[0], mover[1]);
      if (devolverFoco) scrollRef.current?.focus({ preventScroll: true });
    }
  };

  // ── MODO PLANILHA: seleção, navegação e rolagem ───────────────────────────

  /** Índice da linha na página. `paged` pode ser ESPARSO no modo "Todos". */
  const indiceDaLinha = (rowId: string) => paged.findIndex((r) => r && getRowId(r) === rowId);

  /**
   * Rola o mínimo para a célula aparecer INTEIRA — nem por baixo do cabeçalho
   * fixo nem por baixo das colunas fixas da esquerda. `scrollIntoView` não
   * serve: ele não sabe que há superfícies fixas cobrindo a área rolável.
   */
  const garantirVisivel = (ri: number, colId: string) => {
    const el = scrollRef.current;
    if (!el) return;
    const ajustar = () => {
      const td = el.querySelector<HTMLElement>(
        `td[data-cel-linha="${ri}"][data-cel-col="${CSS.escape(colId)}"]`,
      );
      if (!td) return false;
      const caixa = el.getBoundingClientRect();
      const r = td.getBoundingClientRect();
      const topo = caixa.top + el.clientTop + (headRowRef.current?.offsetHeight ?? 0);
      const base = caixa.top + el.clientTop + el.clientHeight;
      if (r.top < topo) el.scrollTop -= topo - r.top;
      else if (r.bottom > base) el.scrollTop += r.bottom - base;
      if (!td.dataset.fixa) {
        let esquerda = caixa.left + el.clientLeft;
        td.parentElement?.querySelectorAll<HTMLElement>("[data-fixa]").forEach((f) => {
          esquerda = Math.max(esquerda, f.getBoundingClientRect().right);
        });
        const direita = caixa.left + el.clientLeft + el.clientWidth;
        if (r.left < esquerda) el.scrollLeft -= esquerda - r.left;
        else if (r.right > direita) el.scrollLeft += r.right - direita;
      }
      return true;
    };
    // Fora da janela virtualizada a linha nem existe no DOM: o virtualizador
    // a traz primeiro, e o ajuste fino roda depois que ela for desenhada.
    if (!ajustar()) {
      rowVirtualizer.scrollToIndex(ri, { align: "auto" });
      requestAnimationFrame(() => requestAnimationFrame(() => ajustar()));
    }
  };

  /**
   * Seleciona a célula (linha `ri`, coluna `ci`), limitada às bordas da
   * página: a seta não passa para a página seguinte, como o fim de uma
   * planilha. Carregar a próxima página no meio da navegação recarregaria a
   * grade embaixo do cursor.
   */
  const selecionar = (ri: number, ci: number) => {
    if (!paged.length || !columns.length) return;
    const r = Math.max(0, Math.min(paged.length - 1, ri));
    const c = Math.max(0, Math.min(columns.length - 1, ci));
    const row = paged[r];
    // Linha do modo "Todos" cujo bloco ainda não chegou: rola até ela, e o
    // bloco chega pela janela deslizante. Selecionar exige o id da linha.
    if (!row) {
      rowVirtualizer.scrollToIndex(r, { align: "auto" });
      return;
    }
    setFocusedCell({ rowId: getRowId(row), colId: columns[c].id });
    garantirVisivel(r, columns[c].id);
  };

  function moverDe(rowId: string, colId: string, dLinha: number, dColuna: number) {
    const ri = indiceDaLinha(rowId);
    const ci = columns.findIndex((c) => c.id === colId);
    if (ri < 0 || ci < 0) return;
    selecionar(ri + dLinha, ci + dColuna);
  }

  /** Quantas linhas cabem numa tela — o passo do PageUp/PageDown. */
  const linhasPorTela = () => {
    const el = scrollRef.current;
    const util = (el?.clientHeight ?? 0) - (headRowRef.current?.offsetHeight ?? 0);
    return Math.max(1, Math.floor(util / alturaLinha) - 1);
  };

  /** A célula selecionada, resolvida — `null` quando saiu da página. */
  const celulaSelecionada = useMemo(() => {
    if (!modoPlanilha || !focusedCell) return null;
    const col = columns.find((c) => c.id === focusedCell.colId);
    const row = paged.find((r) => r && getRowId(r) === focusedCell.rowId);
    if (!col || !row) return null;
    return { col, row, rid: focusedCell.rowId };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modoPlanilha, focusedCell, columns, paged]);

  /** Duplo clique ou F2 numa célula, no modo planilha. */
  const acionarCelula = (rid: string, col: ColumnDef<T>, v: unknown) => {
    if (col.computed && onExplicarCelula) onExplicarCelula(rid, col.id);
    else if (col.editable && onCellEdit && presenca?.donoDaCelula(rid, col.id))
      avisarOcupada(rid, col.id);
    else abrirEdicao(rid, col, v, "celula");
  };

  /** Teclas do modo planilha. Devolve `true` quando tratou a tecla. */
  function teclaDePlanilha(e: React.KeyboardEvent): boolean {
    if (!modoPlanilha || !focusedCell || edicaoRef.current) return false;
    // Tecla vinda de um campo dentro da área rolável (o filtro do cabeçalho,
    // por exemplo) é daquele campo, não da grade.
    const alvo = e.target as HTMLElement;
    if (alvo !== e.currentTarget && alvo.closest("input, textarea, select, [contenteditable]"))
      return false;
    const ri = indiceDaLinha(focusedCell.rowId);
    const ci = columns.findIndex((c) => c.id === focusedCell.colId);
    if (ri < 0 || ci < 0) return false;
    const ultimaLinha = paged.length - 1;
    const ultimaCol = columns.length - 1;
    const ctrl = e.ctrlKey || e.metaKey;
    let destino: [number, number];
    switch (e.key) {
      case "ArrowUp":
        destino = [ctrl ? 0 : ri - 1, ci];
        break;
      case "ArrowDown":
        destino = [ctrl ? ultimaLinha : ri + 1, ci];
        break;
      case "ArrowLeft":
        destino = [ri, ctrl ? 0 : ci - 1];
        break;
      case "ArrowRight":
        destino = [ri, ctrl ? ultimaCol : ci + 1];
        break;
      case "Tab":
        destino = [ri, ci + (e.shiftKey ? -1 : 1)];
        break;
      case "Enter":
        destino = [ri + (e.shiftKey ? -1 : 1), ci];
        break;
      case "Home":
        destino = ctrl ? [0, 0] : [ri, 0];
        break;
      case "End":
        destino = ctrl ? [ultimaLinha, ultimaCol] : [ri, ultimaCol];
        break;
      case "PageUp":
        destino = [ri - linhasPorTela(), ci];
        break;
      case "PageDown":
        destino = [ri + linhasPorTela(), ci];
        break;
      case "F2": {
        e.preventDefault();
        const row = paged[ri];
        if (row) acionarCelula(focusedCell.rowId, columns[ci], columns[ci].accessor(row));
        return true;
      }
      default:
        return false;
    }
    e.preventDefault();
    selecionar(destino[0], destino[1]);
    return true;
  }

  function handleTableKeyDown(e: React.KeyboardEvent) {
    if (teclaDePlanilha(e)) return;
    if (!focusedCell) return;
    const col = columns.find((c) => c.id === focusedCell.colId);
    if (!col) return;

    if ((e.ctrlKey || e.metaKey) && e.key === "c") {
      // Find the row
      const row = paged.find((r) => getRowId(r) === focusedCell.rowId);
      if (!row) return;
      const raw = col.accessor(row);
      clipRef.current = { rawValue: raw, colType: col.type };
      // No modo planilha copia o valor INTEIRO, o mesmo da barra: colar no
      // Excel um 12.345,68 que no sistema é 12.345,67891234 perderia as casas.
      const formatted = modoPlanilha
        ? valorCompleto(col.type, raw)
        : defaultFormatter(col.type, raw, col.decimals);
      navigator.clipboard.writeText(formatted === "—" ? "" : formatted).catch(() => {});
      e.preventDefault();
    }

    if ((e.ctrlKey || e.metaKey) && e.key === "v") {
      if (!col.editable || !onCellEdit || !clipRef.current) return;
      const { rawValue, colType } = clipRef.current;
      let pasteVal = rawValue == null ? "" : String(rawValue === "—" ? "" : rawValue);
      // For date columns, ensure ISO format slice
      if (colType === "date" && typeof rawValue === "string") pasteVal = rawValue.slice(0, 10);
      void gravarCelula(focusedCell.rowId, focusedCell.colId, pasteVal);
      e.preventDefault();
    }
  }

  return (
    <div className={fill ? "flex min-h-0 flex-1 flex-col gap-2" : "space-y-2"}>
      {modoPlanilha && (
        <BarraDeValor
          celula={celulaSelecionada}
          descreverLinha={modoPlanilha.descreverLinha}
          podeEditar={!!onCellEdit}
          ocupante={
            celulaSelecionada && presenca && celulaSelecionada.col.editable
              ? presenca.donoDaCelula(celulaSelecionada.rid, celulaSelecionada.col.id)
              : null
          }
          editando={
            !!celulaSelecionada &&
            editingCell?.rowId === celulaSelecionada.rid &&
            editingCell?.colId === celulaSelecionada.col.id
          }
          editandoNaBarra={editOnde === "barra"}
          rascunho={editValue}
          onRascunho={setEditValue}
          onAbrir={() => {
            if (!celulaSelecionada) return;
            const { rid, col, row } = celulaSelecionada;
            abrirEdicao(rid, col, col.accessor(row), "barra");
          }}
          onFechar={fecharEdicao}
          onExplicar={
            celulaSelecionada?.col.computed && onExplicarCelula
              ? () => onExplicarCelula(celulaSelecionada.rid, celulaSelecionada.col.id)
              : undefined
          }
        />
      )}
      <div
        ref={scrollRef}
        className={cn(
          "relative overflow-auto rounded-2xl border border-[var(--vidro-borda)] bg-[var(--vidro-cartao)] outline-none",
          fill && "min-h-0 flex-1",
        )}
        style={!fill && containerHeight ? { height: containerHeight } : undefined}
        tabIndex={-1}
        onKeyDown={handleTableKeyDown}
        onScroll={(e) => {
          // Mantém a barra de totais alinhada na rolagem horizontal.
          if (totalsRef.current) totalsRef.current.scrollLeft = e.currentTarget.scrollLeft;
        }}
      >
        <table
          className={cn(
            // Caixa sempre cheia: com coluna "grow", ela ocupa o espaço livre;
            // sem grow, a tabela fica no tamanho do conteúdo (rola na horizontal
            // quando ultrapassa a largura).
            columns.some((c) => c.grow) ? "w-full" : "w-max",
            // 11px com entrelinha de 16px: a entrelinha herdada do corpo
            // (1,55) somaria 17px e a célula de 20px da densidade "Compacta"
            // passaria a cortar o texto.
            "caption-bottom text-[11px] leading-4",
          )}
        >
          {/* CABEÇALHO */}
          {/* CABEÇALHO — OPACO, de propósito. Já foi vidro (branco a 42% +
              desfoque), mas as linhas rolam por baixo dele: onde o desfoque
              não é aplicado (visto no Edge do cliente, 1.1.2), o valor da
              linha aparecia nítido através do título e os dois textos se
              embaralhavam. Mesmo motivo das colunas fixas. */}
          <thead
            className="sticky top-0 z-20"
            style={{ background: fundoFixo("var(--vidro-cabecalho-fixo)") }}
          >
            <tr ref={headRowRef}>
              {selectionEnabled && (
                <th
                  className="sticky left-0 z-10 border-b px-[5px] py-1"
                  style={{
                    width: LARGURA_SELECAO,
                    minWidth: LARGURA_SELECAO,
                    background: fundoFixo("var(--vidro-cabecalho-fixo)"),
                  }}
                >
                  <Checkbox
                    checked={paged.length > 0 && paged.every((r) => selected?.has(getRowId(r)))}
                    onCheckedChange={(v) => {
                      const next = new Set(selected ?? []);
                      if (v) paged.forEach((r) => next.add(getRowId(r)));
                      else paged.forEach((r) => next.delete(getRowId(r)));
                      onSelectedChange?.(next);
                    }}
                    aria-label="Selecionar página"
                  />
                </th>
              )}
              {colsWithSticky.map(({ col, left }) => (
                <th
                  key={col.id}
                  className={cn(
                    "relative border-b px-[5px] py-1 text-left font-medium text-muted-foreground select-none transition-colors",
                    col.sticky && "sticky z-10",
                    onColumnReorder && !col.sticky && "cursor-grab active:cursor-grabbing",
                    dragOverCol === col.id && dragColRef.current !== col.id && "bg-primary/10",
                  )}
                  data-col-id={col.id}
                  style={{
                    // Largura arrastada pelo usuário vira medida EXATA (min =
                    // width = max): só assim a coluna para de crescer com o
                    // conteúdo e obedece ao que foi arrastado.
                    minWidth: larguraDe(col),
                    width: temLarguraManual(col) ? larguraDe(col) : col.grow ? "100%" : undefined,
                    maxWidth: temLarguraManual(col) ? larguraDe(col) : undefined,
                    left: stickyLeft(left),
                    background: col.sticky
                      ? fundoFixo(
                          "var(--vidro-cabecalho-fixo)",
                          dragOverCol === col.id &&
                            dragColRef.current !== col.id &&
                            "var(--primary) 10%",
                        )
                      : undefined,
                  }}
                  onPointerDown={(e) => {
                    // Só arrasta colunas não-fixas, com botão esquerdo e quando o
                    // gesto NÃO começa sobre um botão (ex.: filtro/ordenar fica em
                    // <span>, não em <button>). Captura o ponteiro p/ continuar
                    // recebendo move/up mesmo fora da célula.
                    if (!onColumnReorder || col.sticky || e.button !== 0) return;
                    if ((e.target as HTMLElement).closest("button")) return;
                    dragColRef.current = col.id;
                    dragStartXRef.current = e.clientX;
                    draggingRef.current = false;
                    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                  }}
                  onPointerMove={(e) => {
                    if (!onColumnReorder || dragColRef.current == null) return;
                    if (!draggingRef.current) {
                      if (Math.abs(e.clientX - dragStartXRef.current) < 5) return;
                      draggingRef.current = true; // virou arrasto
                    }
                    const target = colIdAtX(e.clientX);
                    setDragOverCol(target && target !== dragColRef.current ? target : null);
                  }}
                  onPointerUp={(e) => {
                    const from = dragColRef.current;
                    (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
                    if (onColumnReorder && draggingRef.current && from) {
                      const target = colIdAtX(e.clientX);
                      if (target && target !== from) {
                        onColumnReorder(from, target);
                        didDragRef.current = true; // não deixa o clique ordenar
                      }
                    }
                    dragColRef.current = null;
                    draggingRef.current = false;
                    setDragOverCol(null);
                  }}
                  onPointerCancel={() => {
                    dragColRef.current = null;
                    draggingRef.current = false;
                    setDragOverCol(null);
                  }}
                >
                  <div className="flex items-center gap-1">
                    {/* Disparo da ordenação é um <span role="button"> em vez de
                        <button>: o Chrome NÃO inicia o drag nativo do <th> quando
                        o gesto começa sobre um controle de formulário (button/
                        input). Como este elemento ocupa a célula inteira (flex-1),
                        usar <button> matava o arrastar-para-reordenar colunas. O
                        span preserva clicar-para-ordenar e acessibilidade por
                        teclado sem engolir o drag. */}
                    <span
                      role="button"
                      tabIndex={0}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-1 truncate text-left hover:text-foreground"
                      onClick={() => {
                        // Suprime o clique-ordenar que o navegador dispara logo
                        // após concluir um arrasto de reordenação.
                        if (didDragRef.current) {
                          didDragRef.current = false;
                          return;
                        }
                        setSort((prev) => {
                          if (prev.id !== col.id) return { id: col.id, dir: "asc" };
                          if (prev.dir === "asc") return { id: col.id, dir: "desc" };
                          return { id: "", dir: null };
                        });
                      }}
                      onKeyDown={(e) => {
                        if (e.key !== "Enter" && e.key !== " ") return;
                        e.preventDefault();
                        setSort((prev) => {
                          if (prev.id !== col.id) return { id: col.id, dir: "asc" };
                          if (prev.dir === "asc") return { id: col.id, dir: "desc" };
                          return { id: "", dir: null };
                        });
                      }}
                      title={col.tooltip ?? col.header}
                    >
                      <span className="truncate">{col.header}</span>
                      {col.computed &&
                        (col.explicacao ? (
                          <HoverCard openDelay={150} closeDelay={80}>
                            <HoverCardTrigger asChild>
                              {/* O clique no ícone NÃO propaga: o <span> que o
                                  envolve ordena a coluna, e quem só quer ler a
                                  fórmula não espera reordenar a grade. */}
                              <span
                                className="inline-flex shrink-0 cursor-help"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <Calculator
                                  className="h-3 w-3 text-blue-600 dark:text-blue-400"
                                  aria-label={`Como se calcula: ${col.explicacao.titulo}`}
                                />
                              </span>
                            </HoverCardTrigger>
                            <HoverCardContent
                              align="start"
                              sideOffset={8}
                              collisionPadding={16}
                              // Largura fluida com teto: nunca ultrapassa a
                              // janela, então o cartão não é cortado pela borda
                              // da tela nas colunas mais à direita da grade.
                              className="w-[min(30rem,calc(100vw-2rem))] p-0 text-xs font-normal"
                            >
                              <div className="flex items-start gap-2 border-b bg-muted/40 px-3.5 py-2.5">
                                <Calculator className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
                                <div className="min-w-0">
                                  <p className="text-sm leading-tight font-semibold">
                                    {col.explicacao.titulo}
                                  </p>
                                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                                    Calculado pelo sistema · somente leitura
                                  </p>
                                </div>
                              </div>

                              <div className="space-y-3 px-3.5 py-3">
                                <div>
                                  <p className="mb-1 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                                    Cálculo
                                  </p>
                                  <div className="rounded-md border-l-2 border-l-blue-500/60 bg-muted/60 px-2.5 py-2 font-mono text-[11px] leading-[1.6]">
                                    {col.explicacao.formula}
                                  </div>
                                </div>

                                {!!col.explicacao.condicoes?.length && (
                                  <div>
                                    <p className="mb-1 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                                      Condições
                                    </p>
                                    <ul className="space-y-1">
                                      {col.explicacao.condicoes.map((c) => (
                                        <li key={c} className="flex gap-2 leading-snug">
                                          <span
                                            aria-hidden
                                            className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-muted-foreground/60"
                                          />
                                          <span className="min-w-0">{c}</span>
                                        </li>
                                      ))}
                                    </ul>
                                  </div>
                                )}

                                {col.explicacao.nota && (
                                  <p className="leading-snug text-muted-foreground italic">
                                    {col.explicacao.nota}
                                  </p>
                                )}
                              </div>

                              {onExplicarCelula && (
                                <p className="border-t bg-muted/30 px-3.5 py-2 text-[11px] leading-snug text-muted-foreground">
                                  Clique numa célula desta coluna para ver o cálculo com os números
                                  da linha.
                                </p>
                              )}
                            </HoverCardContent>
                          </HoverCard>
                        ) : (
                          <Calculator
                            className="shrink-0 h-3 w-3 text-blue-600 dark:text-blue-400"
                            aria-label="Campo calculado pelo sistema"
                          />
                        ))}
                      {/* De ONDE vem o dado. A coluna calculada já explica a
                          fórmula no ícone azul; esta é a procedência das demais
                          — que é o que o usuário pergunta diante de uma grade
                          com quase cem colunas. */}
                      {!col.computed && col.origem && (
                        <HoverCard openDelay={150} closeDelay={80}>
                          <HoverCardTrigger asChild>
                            <span
                              className="inline-flex shrink-0 cursor-help"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <Info
                                className="h-3 w-3 text-muted-foreground/70"
                                aria-label={`De onde vem: ${col.header}`}
                              />
                            </span>
                          </HoverCardTrigger>
                          <HoverCardContent
                            align="start"
                            sideOffset={8}
                            className="w-[min(24rem,calc(100vw-2rem))] p-0 text-xs font-normal"
                          >
                            <div className="flex items-start gap-2 border-b bg-muted/40 px-3.5 py-2.5">
                              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                              <div className="min-w-0">
                                <p className="text-sm leading-tight font-semibold">{col.header}</p>
                                <p className="mt-0.5 text-[11px] text-muted-foreground">
                                  Origem do dado
                                </p>
                              </div>
                            </div>
                            <p className="px-3.5 py-2.5 leading-snug">{col.origem}</p>
                          </HoverCardContent>
                        </HoverCard>
                      )}
                      {sort.id === col.id && sort.dir === "asc" && (
                        <ArrowUp className="shrink-0 h-3 w-3" />
                      )}
                      {sort.id === col.id && sort.dir === "desc" && (
                        <ArrowDown className="shrink-0 h-3 w-3" />
                      )}
                    </span>
                    <ColumnFilter
                      column={col}
                      value={filters[col.id]}
                      currentSort={sort.id === col.id ? sort.dir : null}
                      onSort={(dir) => setSort({ id: col.id, dir })}
                      onChange={(v) => {
                        setFilters((p) => ({ ...p, [col.id]: v }));
                        setPage(0);
                      }}
                      agregado={totalizadas[col.id]}
                      onAgregadoChange={(a) => definirAgregado(col.id, a)}
                    />
                  </div>

                  {/* ALÇA DE REDIMENSIONAMENTO — borda direita do cabeçalho.
                      `stopPropagation` no pointerdown é o que impede o gesto de
                      virar um arrasto de REORDENAÇÃO de coluna, que escuta no
                      mesmo <th>. */}
                  <span
                    role="separator"
                    aria-orientation="vertical"
                    aria-label={`Ajustar largura da coluna ${col.header}`}
                    className={cn(
                      "absolute top-0 right-0 z-20 h-full w-1.5 cursor-col-resize touch-none",
                      "hover:bg-primary/40 active:bg-primary/60",
                      arrastando?.colId === col.id && "bg-primary/60",
                    )}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      e.preventDefault();
                      const inicioX = e.clientX;
                      const alvo = e.currentTarget;
                      // Parte da largura RENDERIZADA, não da declarada: sem
                      // largura manual a coluna costuma estar mais larga que o
                      // `col.width` (o `minWidth` é um piso, e a tabela estica
                      // com o conteúdo). Partir da declarada faria a coluna
                      // saltar para trás no primeiro pixel de arraste.
                      const th = alvo.closest("th");
                      const inicioW = th
                        ? Math.round(th.getBoundingClientRect().width)
                        : larguraDe(col);
                      alvo.setPointerCapture(e.pointerId);
                      const mover = (ev: PointerEvent) => {
                        const w = Math.min(
                          LARGURA_MAX,
                          Math.max(LARGURA_MIN, inicioW + (ev.clientX - inicioX)),
                        );
                        setArrastando({ colId: col.id, largura: w });
                      };
                      const soltar = (ev: PointerEvent) => {
                        alvo.releasePointerCapture?.(ev.pointerId);
                        alvo.removeEventListener("pointermove", mover);
                        alvo.removeEventListener("pointerup", soltar);
                        alvo.removeEventListener("pointercancel", soltar);
                        const w = Math.min(
                          LARGURA_MAX,
                          Math.max(LARGURA_MIN, inicioW + (ev.clientX - inicioX)),
                        );
                        setArrastando(null);
                        // Só grava se de fato mudou: um clique seco na alça não
                        // deve criar preferência para a coluna.
                        if (w !== inicioW) {
                          gravarLarguras({ ...(larguras ?? {}), [col.id]: w });
                        }
                      };
                      alvo.addEventListener("pointermove", mover);
                      alvo.addEventListener("pointerup", soltar);
                      alvo.addEventListener("pointercancel", soltar);
                    }}
                    onDoubleClick={(e) => {
                      // Duplo clique devolve a largura original da coluna.
                      e.stopPropagation();
                      // Sem largura ajustada não há o que devolver — e gravar
                      // "nada mudou" pediria visão nova numa visão do sistema.
                      if (larguras?.[col.id] == null) return;
                      const { [col.id]: _removida, ...resto } = larguras ?? {};
                      void _removida;
                      gravarLarguras(resto);
                    }}
                  />
                </th>
              ))}
            </tr>
          </thead>

          {/* CORPO */}
          <tbody>
            {paged.length === 0 && (
              <tr>
                <td colSpan={totalCols} className="h-24 text-center text-muted-foreground">
                  Nenhum registro encontrado.
                </td>
              </tr>
            )}
            {padTop > 0 && (
              <tr aria-hidden="true">
                <td colSpan={totalCols} style={{ height: padTop, padding: 0, border: 0 }} />
              </tr>
            )}
            {virtualRows.map((vi) => {
              const row = paged[vi.index];
              // JANELA DESLIZANTE: o bloco desta linha ainda não chegou. Ocupa
              // a mesma altura, para a rolagem não pular quando ele chegar.
              if (!row) {
                return (
                  <tr
                    key={`aguardando-${vi.index}`}
                    data-index={vi.index}
                    ref={rowVirtualizer.measureElement}
                    className="border-b"
                  >
                    <td colSpan={totalCols} className="px-3 py-2">
                      <span className="block h-3 w-48 animate-pulse rounded bg-muted" />
                    </td>
                  </tr>
                );
              }
              const idx = vi.index;
              const rid = getRowId(row);
              const isSelected = selected?.has(rid);
              return (
                <tr
                  key={rid}
                  data-index={vi.index}
                  ref={rowVirtualizer.measureElement}
                  className={cn(
                    "border-b border-[color-mix(in_oklch,var(--border)_45%,transparent)] hover:bg-muted/40",
                    idx % 2 === 1 && "bg-[var(--vidro-zebra)]",
                    onRowClick && "cursor-pointer",
                    isSelected && "bg-primary/5",
                  )}
                  onClick={() => onRowClick?.(row)}
                >
                  {selectionEnabled && (
                    <td
                      className={cn("sticky left-0 z-[1] px-[5px] py-0 align-middle")}
                      data-fixa="1"
                      style={{
                        width: LARGURA_SELECAO,
                        minWidth: LARGURA_SELECAO,
                        background: fundoFixo("var(--card)", isSelected && "var(--primary) 5%"),
                      }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Checkbox
                        checked={!!isSelected}
                        onCheckedChange={(v) => {
                          const next = new Set(selected ?? []);
                          if (v) next.add(rid);
                          else next.delete(rid);
                          onSelectedChange?.(next);
                        }}
                        aria-label="Selecionar linha"
                      />
                    </td>
                  )}
                  {colsWithSticky.map(({ col, left }) => {
                    const v = col.accessor(row);
                    const isEditing = editingCell?.rowId === rid && editingCell?.colId === col.id;
                    const isFocused = focusedCell?.rowId === rid && focusedCell?.colId === col.id;
                    const isSalvando = salvando.has(chaveCelula(rid, col.id));
                    // Quem está nesta célula, quando é outra pessoa.
                    const ocupante =
                      col.editable && presenca ? presenca.donoDaCelula(rid, col.id) : null;
                    const content = col.render
                      ? col.render(row)
                      : defaultFormatter(col.type, v, col.decimals);
                    const isNumeric =
                      col.type === "money" || col.type === "number" || col.type === "percent";
                    return (
                      <td
                        key={col.id}
                        className={cn(
                          "px-[5px] align-middle",
                          DENSIDADES[densidade].padding,
                          !isEditing && isNumeric && "text-right tabular-nums",
                          col.sticky && "sticky z-[1]",
                          col.editable &&
                            !isEditing &&
                            !ocupante &&
                            (modoPlanilha
                              ? "cursor-cell hover:ring-1 hover:ring-inset hover:ring-primary/40"
                              : "cursor-text hover:ring-1 hover:ring-inset hover:ring-primary/40"),
                          // Ocupada por outra pessoa: o cursor já diz que não
                          // vai abrir, antes do clique. A cor vem do `style`
                          // abaixo, porque é a cor DELA, não uma do tema.
                          ocupante && "cursor-not-allowed",
                          col.computed &&
                            onExplicarCelula &&
                            (modoPlanilha
                              ? "cursor-cell hover:ring-1 hover:ring-inset hover:ring-blue-500/50"
                              : "cursor-help hover:ring-1 hover:ring-inset hover:ring-blue-500/50"),
                          modoPlanilha && !col.editable && !col.computed && "cursor-cell",
                          isFocused && !isEditing && "ring-2 ring-inset ring-primary/60",
                          // Editando pela barra: a célula mostra o rascunho e
                          // fica marcada como a que está sendo editada.
                          isEditing && editOnde === "barra" && "ring-2 ring-inset ring-primary",
                          // Gravando: a célula fica marcada até o valor NOVO
                          // aparecer. Sem cor de erro nem de sucesso — é estado
                          // em andamento, e prometer "salvo" antes da hora seria
                          // pior que não dizer nada.
                          isSalvando && "bg-primary/5 ring-1 ring-inset ring-primary/30",
                        )}
                        // O nome só aparece quando se PERGUNTA (passar o
                        // mouse): na célula fica apenas a borda fina. No modo
                        // planilha a dica traz também o valor com todas as
                        // casas — a célula mostra o arredondado.
                        title={
                          [
                            modoPlanilha && isNumeric ? valorCompleto(col.type, v) : "",
                            ocupante ? textoOcupante(ocupante) : "",
                          ]
                            .filter(Boolean)
                            .join("\n") || undefined
                        }
                        data-cel-linha={idx}
                        data-cel-col={col.id}
                        data-fixa={col.sticky ? "1" : undefined}
                        style={{
                          minWidth: larguraDe(col),
                          width: temLarguraManual(col)
                            ? larguraDe(col)
                            : col.grow
                              ? "100%"
                              : undefined,
                          maxWidth: temLarguraManual(col) ? larguraDe(col) : undefined,
                          left: stickyLeft(left),
                          background: col.sticky
                            ? fundoFixo(
                                "var(--card)",
                                (isSalvando || isSelected) && "var(--primary) 5%",
                              )
                            : undefined,
                          // A cor de quem ocupa entra por `style`, e não por
                          // classe: são cores de PESSOA (um índice estável por
                          // userId), não tokens do tema — não há classe do
                          // Tailwind que as cubra sem uma lista fixa que sairia
                          // de sincronia com a paleta.
                          // Só a borda de 1 px, sem fundo nem etiqueta: a
                          // presença marca o lugar sem disputar atenção com o
                          // valor da célula.
                          ...(ocupante
                            ? { boxShadow: `inset 0 0 0 1px ${presenca!.corDe(ocupante.userId)}` }
                            : null),
                        }}
                        onClick={(e) => {
                          // Always set focused cell on click
                          setFocusedCell({ rowId: rid, colId: col.id });
                          // Modo planilha: o clique só SELECIONA. Editar é
                          // duplo clique, F2 ou a barra de valor.
                          if (modoPlanilha) {
                            e.stopPropagation();
                            return;
                          }
                          // Ocupada por outra pessoa: o editor não abre. O
                          // clique ainda FOCA a célula, para copiar o valor e
                          // navegar com o teclado continuarem funcionando —
                          // travar a edição não é travar a leitura.
                          if (ocupante) {
                            e.stopPropagation();
                            avisarOcupada(rid, col.id);
                            return;
                          }
                          // Coluna calculada não é editável: o clique fica livre
                          // para abrir a memória de cálculo daquela linha.
                          if (col.computed && onExplicarCelula) {
                            e.stopPropagation();
                            onExplicarCelula(rid, col.id);
                            return;
                          }
                          if (!col.editable || !onCellEdit || isEditing) return;
                          e.stopPropagation();
                          abrirEdicao(rid, col, v, "celula");
                        }}
                        onDoubleClick={
                          modoPlanilha
                            ? (e) => {
                                e.stopPropagation();
                                if (isEditing) return;
                                acionarCelula(rid, col, v);
                              }
                            : undefined
                        }
                      >
                        {isEditing && editOnde === "barra" ? (
                          <div
                            className={cn(
                              "flex items-center overflow-hidden",
                              DENSIDADES[densidade].celula,
                              isNumeric && "justify-end",
                            )}
                          >
                            <div className="truncate min-w-0">{editValue}</div>
                          </div>
                        ) : isEditing ? (
                          <InlineCellEditor
                            col={col as ColumnDef<unknown>}
                            value={editValue}
                            densidade={densidade}
                            onChange={setEditValue}
                            onSave={() => fecharEdicao(true)}
                            onCancel={() => fecharEdicao(false, undefined, true)}
                            onSalvarEMover={
                              modoPlanilha ? (dl, dc) => fecharEdicao(true, [dl, dc]) : undefined
                            }
                            numeroLivre={!!modoPlanilha}
                          />
                        ) : (
                          <div
                            className={cn(
                              "flex items-center overflow-hidden",
                              DENSIDADES[densidade].celula,
                              isNumeric && "justify-end",
                            )}
                          >
                            {isSalvando && (
                              <Loader2
                                className="mr-1.5 h-3 w-3 shrink-0 animate-spin text-primary"
                                aria-label="Salvando"
                              />
                            )}
                            <div
                              className={cn("truncate min-w-0", isSalvando && "opacity-50")}
                              style={{
                                // Coluna com largura definida pelo usuário trunca
                                // NA largura pedida; sem definição vale a folga
                                // histórica de 80px sobre a largura sugerida.
                                maxWidth: temLarguraManual(col)
                                  ? larguraDe(col)
                                  : col.grow
                                    ? undefined
                                    : larguraDe(col) + 80,
                              }}
                            >
                              {content}
                            </div>
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            {padBottom > 0 && (
              <tr aria-hidden="true">
                <td colSpan={totalCols} style={{ height: padBottom, padding: 0, border: 0 }} />
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* BARRA DE TOTAIS — fixa ABAIXO da grade (fora da área de rolagem
          vertical, então nunca cobre o conteúdo). A rolagem horizontal é
          sincronizada com a tabela e as larguras vêm do cabeçalho medido. */}
      {hasTotals && (
        <div
          ref={totalsRef}
          aria-hidden="true"
          className="shrink-0 overflow-x-hidden rounded-md border bg-muted font-medium"
        >
          <table
            className="caption-bottom text-xs"
            style={{ tableLayout: "fixed", width: colWidths.reduce((a, b) => a + b, 0) || "100%" }}
          >
            <colgroup>
              {colWidths.map((w, i) => (
                <col key={i} style={{ width: w }} />
              ))}
            </colgroup>
            <tbody>
              <tr>
                {selectionEnabled && (
                  <td
                    className="sticky left-0 z-[1] px-[5px] py-1"
                    style={{
                      width: LARGURA_SELECAO,
                      minWidth: LARGURA_SELECAO,
                      background: fundoFixo("var(--muted)"),
                    }}
                  />
                )}
                {colsWithSticky.map(({ col, left }, i) => (
                  <td
                    key={col.id}
                    className={cn(
                      "overflow-hidden px-2 py-1.5",
                      (col.type === "money" || col.type === "number" || col.type === "percent") &&
                        "text-right tabular-nums",
                      col.sticky && "sticky z-[1]",
                    )}
                    style={{
                      left: stickyLeft(left),
                      background: col.sticky ? fundoFixo("var(--muted)") : undefined,
                    }}
                  >
                    {i === 0 ? (
                      <span className="text-xs text-muted-foreground">Totais</span>
                    ) : totalizadas[col.id] ? (
                      // O prefixo é o que impede ler contagem como soma: numa
                      // coluna de dinheiro, "125.008" sozinho parece total.
                      <span className="inline-flex items-baseline gap-1">
                        <span className="text-[10px] font-normal text-muted-foreground">
                          {AGREGADOS[totalizadas[col.id]].prefixo}
                        </span>
                        {formatarTotal(totalizadas[col.id], col.type, totals[col.id], col.decimals)}
                      </span>
                    ) : null}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {/* PAGINAÇÃO — camada de vidro própria. Sem ela a paginação ficava
          "solta" sobre o degradê, sem superfície embaixo: parecia texto
          esquecido no fundo da tela, não o rodapé da grade. */}
      <div className="vidro flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-full bg-[var(--vidro-controle)] px-3 py-1.5 text-xs">
        <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
          {/* Total de registros — sempre reflete o filtro aplicado */}
          <span className="rounded-full bg-[oklch(0.55_0.05_258_/_0.12)] px-2.5 py-0.5 font-medium text-foreground">
            {effectiveTotal.toLocaleString("pt-BR")}{" "}
            {effectiveTotal === 1 ? "registro" : "registros"}
            {!serverMode && sorted.length !== rows.length && (
              <span className="font-normal text-muted-foreground">
                {" "}
                de {rows.length.toLocaleString("pt-BR")}
              </span>
            )}
          </span>
          {!serverMode && sorted.length !== rows.length && (
            <span className="text-muted-foreground/70">(filtrado)</span>
          )}
          {serverLoading && (
            <span className="text-muted-foreground/70">
              {loadProgress
                ? `carregando… ${loadProgress.recebidos.toLocaleString("pt-BR")} de ${loadProgress.total.toLocaleString("pt-BR")}`
                : "carregando…"}
            </span>
          )}
          {effectiveTotal > 0 && (
            <span className="text-muted-foreground/80">
              exibindo {(safePage * pageSize + 1).toLocaleString("pt-BR")}–
              {Math.min((safePage + 1) * pageSize, effectiveTotal).toLocaleString("pt-BR")}
            </span>
          )}

          {/* DENSIDADE — altura das linhas desta tabela. */}
          <Popover>
            <PopoverTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs"
                title="Altura das linhas"
              >
                <Rows3 className="mr-1 h-3 w-3" />
                {DENSIDADES[densidade].rotulo}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-44 p-1">
              {(Object.keys(DENSIDADES) as Densidade[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  className={cn(
                    "flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs hover:bg-muted",
                    d === densidade && "bg-muted font-medium",
                  )}
                  onClick={() => setPrefs({ densidade: d })}
                >
                  {DENSIDADES[d].rotulo}
                  <span className="text-muted-foreground/70">{DENSIDADES[d].linha}px</span>
                </button>
              ))}
            </PopoverContent>
          </Popover>
        </div>
        <div className="flex items-center gap-2">
          {Object.values(filters).some(Boolean) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setFilters({})}
              className="h-7 px-2 text-xs"
            >
              <X className="mr-1 h-3 w-3" /> Limpar filtros
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            className="h-7"
            disabled={safePage === 0}
            onClick={() => setPage(safePage - 1)}
          >
            Anterior
          </Button>
          <span className="tabular-nums">
            {safePage + 1} / {totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            className="h-7"
            disabled={safePage >= totalPages - 1}
            onClick={() => setPage(safePage + 1)}
          >
            Próxima
          </Button>
        </div>
      </div>
    </div>
  );
}
