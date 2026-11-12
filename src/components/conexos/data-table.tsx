import { toast } from "@/lib/toast";
import { selecaoComValoresNaoVistos, type SelecaoDeValores } from "./selecao-valores";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  ArrowUpDown,
  EyeOff,
  Eye,
  Copy,
  Search,
  ChevronRight,
  ChevronDown,
  ClipboardPaste,
  Check,
  Pencil,
} from "lucide-react";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { digitsToRaw, formatAmount } from "@/lib/money";
import { decimalDaPlanilha } from "@/lib/conexos/import";
import {
  CASAS_DECIMAIS_MAX,
  casasDoCampo,
  decimalDeNumero,
  decimalDeTextoBR,
  decimalDoBanco,
  formatarDecimalBR,
} from "@/lib/decimal";
import { casasDigitadas, cortarDecimal, operandoDecimal } from "@/lib/filtro-casas";
import { usePreferenciaPersistida } from "@/lib/preferences/persistido";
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
  converterColado,
  escreverTsv,
  LIMITE_DESFAZER,
  lerTsv,
  mesmoValor,
  textoParaCopiar,
  valorDeGravacao,
  type AcaoDeLinhas,
  type AcaoDesfazivel,
  type CelulaAlterada,
  type ControleDesfazer,
  type EstadoDaPilha,
} from "./grade-planilha";

// ─── TIPOS EXPORTADOS ────────────────────────────────────────────────────────

export type ColumnType = "text" | "number" | "money" | "percent" | "date" | "enum";

/**
 * Altura das linhas. FIXA por modo, de propósito: o virtualizador estima o
 * tamanho de todas as linhas antes de medi-las, e altura variável por conteúdo
 * faria a barra de rolagem mudar de tamanho enquanto o usuário rola — com 125
 * mil linhas isso é um salto visível a cada quadro. Com três alturas fixas o
 * `estimateSize` acerta de primeira.
 */
import type { Densidade } from "@/lib/densidade";
export type { Densidade };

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
/**
 * Faixa de números das linhas (1.1.8), no modo planilha: clicar no número
 * seleciona a linha inteira, como no Excel.
 */
const LARGURA_NUMERO = 40;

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
  /**
   * Restringe os totalizadores oferecidos no menu, quando os do TIPO não fazem
   * sentido para esta coluna (1.1.15). O ID é o caso: número em texto, em que
   * soma e média não significam nada e "em branco" daria sempre zero — dele só
   * interessa contar os registros. `rotuloAgregado` troca o nome no menu.
   */
  agregados?: Agregado[];
  rotuloAgregado?: Partial<Record<Agregado, string>>;
  enumOptions?: string[];
  render?: (row: T) => React.ReactNode;
  /** Número fixo de casas decimais na exibição (money/number/percent).
   *  Quando omitido: money/percent usam 2 casas e number usa o padrão do locale. */
  decimals?: number;
  tooltip?: string;
  editable?: boolean;
  /**
   * Aviso mostrado na barra de valor ANTES de editar, para coluna cuja edição
   * vai além da linha ("Altera o cadastro da pessoa — vale para todos os
   * conexos dela"). Quem edita precisa saber o alcance antes, não depois.
   */
  avisoEdicao?: string;
  /**
   * A edição não entra na pilha do Ctrl+Z (1.3.0): quem grava abre um fluxo
   * próprio (a troca de participante pede o motivo num diálogo e tem
   * histórico) e a célula pode nem mudar — desfazer "pela célula" desfaria
   * algo que não aconteceu.
   */
  foraDoDesfazer?: boolean;
  editOptions?: { value: string; label: string }[];
  editOptionsRequired?: boolean;
  /**
   * Rodapé da lista longa (1.4.0): incluir um cadastro que não está nela. A
   * edição da célula fecha sem gravar e quem monta a coluna abre o cadastro
   * (o texto digitado vem para preencher o nome).
   */
  incluirOpcao?: { rotulo: string; aoIncluir: (texto: string, rowId: string) => void };
  /**
   * Rodapé da lista longa (1.4.1): corrigir o NOME do cadastro da linha, em vez
   * de escolher outro. A edição fecha sem gravar e quem monta a coluna abre a
   * confirmação; `texto` é o que foi digitado (vazio = ainda o nome atual).
   */
  corrigirOpcao?: { rotulo: string; aoCorrigir: (texto: string, rowId: string) => void };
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
  | { kind: "enum"; selected: string[] }
  /**
   * Lista de valores marcados, como o filtro do Excel (1.1.7). `valores` são as
   * CHAVES (texto como está, número como decimal com ponto, data AAAA-MM-DD);
   * `vazias` é a linha "(Vazias)". Com `exceto` (1.4.7) os dois dizem o que
   * foi DESMARCADO: é o filtro de quando a lista não trouxe todos os valores.
   */
  | { kind: "valores"; valores: string[]; vazias: boolean; exceto?: boolean };

export type FilterValue =
  | FilterExpression
  | { kind: "compound"; logic: "AND" | "OR"; exprs: FilterExpression[] };

/** Item extra do menu do botão direito de uma célula (ver `acoesDaCelula`). */
export interface AcaoDaCelula {
  rotulo: string;
  acao: () => void;
  icone?: React.ReactNode;
}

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
  modoPlanilha?: {
    descreverLinha: (row: T) => { titulo: string; detalhe?: string };
    /**
     * Itens a mais no menu do botão direito de uma CÉLULA (1.4.19): "Abrir o
     * cadastro numa nova aba", por exemplo. Vazio, o menu fica como era.
     */
    acoesDaCelula?: (row: T, colId: string) => AcaoDaCelula[];
  };
  /**
   * Lista de valores do filtro, como a do Excel (1.1.7). Sem ela, o filtro
   * da coluna só tem as expressões (Contém, Entre…).
   */
  carregarValores?: CarregarValores;
  /**
   * Grava VÁRIAS células de uma vez — colar um bloco, colar uma coluna,
   * desfazer uma colagem (1.1.7). Sem ela, a tabela grava uma a uma por
   * `onCellEdit`. Devolve quantas ficaram de fora por conflito, para o aviso.
   */
  onCellsEdit?: (
    edits: { rowId: string; colId: string; value: string }[],
  ) => Promise<{ conflitos: number } | void>;
  /**
   * Colunas que o USUÁRIO escondeu por cima da visão (1.1.7). Não são as
   * ocultas da visão — essas nem chegam em `columns`. Estas chegam e a tabela
   * as tira, deixando a marca de "há colunas aqui" e o Reexibir.
   */
  ocultas?: string[];
  onOcultasChange?: (ids: string[]) => void;
  /**
   * O que a célula vai MOSTRAR depois de gravar `valor`, quando quem grava o
   * transforma (1.1.11): o CPF ganha máscara, "s" vira "Sim". O Ctrl+Z confere
   * se a célula ainda tem o valor que a edição deixou — comparando com o
   * DIGITADO, achava que outra pessoa tinha mexido e pulava a célula. `null`
   * (ou sem a função) = grava como veio.
   */
  textoGravado?: (colId: string, valor: string) => string | null;
  /**
   * A pilha do Ctrl+Z vista de FORA (1.1.11). A tela registra nela o que ela
   * mesma faz com linhas inteiras (excluir, colar como novas), mostra o
   * histórico na barra e desfaz pelo botão. `linhas` desfaz/refaz uma ação de
   * linhas — só a tela sabe gravar linhas; `feito: false` = não aconteceu (a
   * pessoa cancelou a pergunta), e a ação fica onde estava na pilha.
   */
  desfazer?: {
    controle: React.MutableRefObject<ControleDesfazer | null>;
    onPilhaChange?: (p: EstadoDaPilha) => void;
    linhas: (
      acao: AcaoDeLinhas,
      sentido: "desfazer" | "refazer",
    ) => Promise<{ feito: boolean; aviso?: string }>;
    /** Algo foi desfeito de verdade (1.4.13): a tela limpa o que tinha copiado. */
    aoDesfazer?: () => void;
  };
  /**
   * Colar como NOVAS linhas (1.1.11): Ctrl+Shift+V, o menu do botão direito e a
   * barra que aparece depois de copiar linhas inteiras. Recebe as linhas
   * copiadas e a ÚLTIMA delas, abaixo da qual as novas aparecem.
   */
  onColarComoNovas?: (rowIds: string[], aposRowId: string) => void | Promise<void>;
  /** Linha recém-criada ou recém-restaurada, para a cor e o selo (1.1.11). */
  marcaDaLinha?: (rowId: string) => "novo" | "restaurado" | null;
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
 * O valor com TODAS as casas guardadas (até `casas` — 16 na Taxa de Conversão,
 * 10 nas demais, ver `casasDoCampo`), sem zeros sobrando no fim. É o que a
 * barra de valor e a dica do mouse mostram; a célula continua arredondada pela
 * `decimals` da coluna.
 */
function valorCompleto(type: ColumnType, v: unknown, casas = CASAS_DECIMAIS_MAX): string {
  const d = ehNumerica(type) ? comoDecimal(v) : null;
  if (d !== null) {
    const s = formatarDecimalBR(d, type === "number" ? 0 : 2, casas);
    return type === "percent" ? `${s}%` : s;
  }
  const f = defaultFormatter(type, v);
  return f === "—" ? "" : f;
}

/** Número como o editor o abre: vírgula decimal, sem separador de milhar. */
function numeroParaEdicao(v: unknown, casas = CASAS_DECIMAIS_MAX): string {
  const d = comoDecimal(v);
  return d === null ? "" : formatarDecimalBR(d, 0, casas, false);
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
    // Corta o valor nas casas DIGITADAS de cada operando antes de comparar — a
    // mesma regra de `numberCondition` no servidor (ver `@/lib/filtro-casas`).
    const d =
      typeof value === "number"
        ? decimalDeNumero(value)
        : String(value ?? "").includes(",")
          ? decimalDeTextoBR(String(value))
          : decimalDoBanco(value);
    const da = operandoDecimal(f.a);
    if (d === null || da === null) return false;
    const n = Number(cortarDecimal(d, casasDigitadas(f.a)));
    const a = Number(da);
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
      case "between": {
        const db = operandoDecimal(f.b);
        if (db === null) return false;
        return n >= a && Number(cortarDecimal(d, casasDigitadas(f.b))) <= Number(db);
      }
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
  if (f.kind === "valores") {
    const k = chaveDoValor(type, value);
    const naLista = k === null ? f.vazias : f.valores.includes(k);
    return f.exceto ? !naLista : naLista;
  }
  return true;
}

/**
 * Chave de um valor para a lista do filtro — a mesma de `chaveDeValor` no
 * servidor (filter-sql.ts): texto como está, número como decimal canônico,
 * data AAAA-MM-DD; vazio é `null`.
 */
function chaveDoValor(type: ColumnType, value: unknown): string | null {
  if (value == null || value === "" || value === "—") return null;
  if (ehNumerica(type)) return comoDecimal(value);
  if (type === "date") return String(value).slice(0, 10) || null;
  return String(value);
}

/** Como a lista do filtro escreve uma chave. */
function rotuloDaChave(type: ColumnType, k: string | null): string {
  if (k === null) return "(Vazias)";
  if (ehNumerica(type)) return valorCompleto(type, k) || k;
  if (type === "date") return fmtDate(k);
  return k;
}

/**
 * Resumo legível de um filtro, para a etiqueta acima da grade (1.1.7):
 * "Tipo de obra: Novela, Série", "Venda bruta > 1.000".
 */
function resumoDoFiltro(
  col: { id?: string; type: ColumnType; header: string },
  f: FilterValue,
): string {
  const um = (e: FilterExpression): string => {
    switch (e.kind) {
      case "valores": {
        const nomes = [
          ...(e.vazias ? ["(Vazias)"] : []),
          ...e.valores.map((v) => rotuloDaChave(col.type, v)),
        ];
        const lista =
          nomes.length > 3
            ? `${nomes.slice(0, 3).join(", ")} +${nomes.length - 3}`
            : nomes.join(", ");
        if (e.exceto) return nomes.length ? `todos, exceto ${lista}` : "todos";
        if (!nomes.length) return "nenhum valor";
        return lista;
      }
      case "enum":
        return e.selected.length > 3
          ? `${e.selected.slice(0, 3).join(", ")} +${e.selected.length - 3}`
          : e.selected.join(", ") || "todos";
      case "text": {
        const ops: Record<TextOp, string> = {
          contains: "contém",
          notContains: "não contém",
          equals: "=",
          notEquals: "≠",
          starts: "começa com",
          notStarts: "não começa com",
          ends: "termina com",
          notEnds: "não termina com",
          empty: "vazio",
        };
        return e.op === "empty" ? "vazio" : `${ops[e.op]} "${e.value}"`;
      }
      case "number":
      case "date": {
        const fmt = (x: string) =>
          e.kind === "date" ? fmtDate(x) : valorCompleto(col.type, x, casasDoCampo(col.id)) || x;
        const ops: Record<string, string> = {
          eq: "=",
          neq: "≠",
          gt: ">",
          gte: "≥",
          lt: "<",
          lte: "≤",
          before: "<",
          beforeEq: "≤",
          after: ">",
          afterEq: "≥",
        };
        if (e.op === "empty") return "vazio";
        if (e.op === "between") return `entre ${fmt(e.a)} e ${fmt(e.b)}`;
        return `${ops[e.op]} ${fmt(e.a)}`;
      }
    }
  };
  const texto =
    f.kind === "compound" ? f.exprs.map(um).join(f.logic === "OR" ? " ou " : " e ") : um(f);
  return `${col.header}: ${texto}`;
}

/** Quantas condições/valores o filtro tem — o número na marca do cabeçalho. */
function tamanhoDoFiltro(f: FilterValue): number {
  if (f.kind === "compound") return f.exprs.length;
  if (f.kind === "valores") return f.valores.length + (f.vazias ? 1 : 0);
  if (f.kind === "enum") return f.selected.length;
  return 1;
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

  // A lista de valores tem editor próprio (`ListaDeValores`), fora daqui.
  if (expr.kind === "valores") return null;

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

/** Um valor da lista do filtro, com quantas linhas o têm. `v: null` = vazias. */
export interface ValorDeColuna {
  v: string | null;
  n: number;
}

/**
 * Busca os valores distintos de uma coluna (para a lista do filtro). No modo
 * servidor quem responde é o backend; nas demais grades a tabela conta sobre o
 * que tem em mãos.
 */
export type CarregarValores = (
  colId: string,
  busca: string,
  /** Expressões ainda não aplicadas, para a prévia de "Filtros de texto" (1.1.8). */
  previa?: FilterValue,
  /** Quantos valores a lista já tem — a resposta é a página seguinte (1.4.7). */
  offset?: number,
) => Promise<{ itens: ValorDeColuna[]; truncado: boolean; linhas?: number }>;

/**
 * Prévia de "Filtros de texto" (1.1.8): enquanto se digita, os valores da
 * coluna que atendem às expressões, com quantas linhas cada um tem. A grade só
 * muda no Aplicar — a mesma regra da pesquisa da lista de valores (1.1.7), e o
 * que evita refazer a grade inteira a cada tecla.
 *
 * A consulta sai 0,3 s depois da última mudança e usa a MESMA tradução de
 * filtro que o Aplicar (`buildWhere` no servidor).
 */
function PreviaDoFiltro({
  draft,
  carregar,
}: {
  draft: { logic: "AND" | "OR"; exprs: FilterExpression[] };
  carregar: (
    busca: string,
    previa?: FilterValue,
  ) => Promise<{ itens: ValorDeColuna[]; truncado: boolean; linhas?: number }>;
}) {
  // Só as expressões que já dizem algo: "Vazio" vale sozinho; as outras
  // precisam de texto.
  const validas = draft.exprs.filter(
    (e) => e.kind === "text" && (e.op === "empty" || e.value.trim() !== ""),
  );
  const previa: FilterValue | undefined = !validas.length
    ? undefined
    : validas.length === 1
      ? validas[0]
      : { kind: "compound", logic: draft.logic, exprs: validas };
  const chave = previa ? JSON.stringify(previa) : "";
  const [estado, setEstado] = useState<
    | { tipo: "carregando" }
    | { tipo: "erro" }
    | {
        tipo: "ok";
        itens: ValorDeColuna[];
        truncado: boolean;
        linhas: number;
        /** Sem expressão: é a lista COMPLETA da coluna (1.1.11). */
        completa: boolean;
      }
  >({ tipo: "carregando" });

  useEffect(() => {
    let vivo = true;
    setEstado({ tipo: "carregando" });
    // Sem nada digitado, a prévia mostra a coluna inteira na hora (1.1.11) —
    // antes mostrava "Digite para ver…" e a pessoa não sabia o que havia ali.
    // Com expressão, espera a digitação assentar.
    const t = setTimeout(
      () => {
        carregar("", previa)
          .then((r) => {
            if (!vivo) return;
            setEstado({
              tipo: "ok",
              itens: r.itens,
              truncado: r.truncado,
              linhas: r.linhas ?? r.itens.reduce((s, i) => s + i.n, 0),
              completa: !previa,
            });
          })
          .catch(() => {
            if (vivo) setEstado({ tipo: "erro" });
          });
      },
      previa ? 300 : 0,
    );
    return () => {
      vivo = false;
      clearTimeout(t);
    };
    // `chave` resume `previa`; o objeto muda a cada render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave]);

  // O trecho digitado em "Contém", para destacar na lista.
  const destaque = validas.find((e) => e.kind === "text" && e.op === "contains");
  const termo = destaque && destaque.kind === "text" ? destaque.value.trim() : "";
  const marcar = (texto: string) => {
    if (!termo) return texto;
    const i = texto.toLowerCase().indexOf(termo.toLowerCase());
    if (i < 0) return texto;
    return (
      <>
        {texto.slice(0, i)}
        <mark className="rounded-sm bg-yellow-200 px-px text-foreground dark:bg-yellow-500/40">
          {texto.slice(i, i + termo.length)}
        </mark>
        {texto.slice(i + termo.length)}
      </>
    );
  };

  return (
    <div
      className="rounded border border-dashed border-primary/50 bg-primary/5 px-2 py-1.5 text-xs"
      data-previa-filtro
      aria-live="polite"
    >
      {estado.tipo === "carregando" && (
        <span className="inline-flex items-center gap-1 text-muted-foreground">
          <Loader2 className="h-3 w-3 animate-spin" /> Procurando…
        </span>
      )}
      {estado.tipo === "erro" && (
        <span className="text-destructive">Não foi possível montar a prévia.</span>
      )}
      {estado.tipo === "ok" && (
        <>
          <div className="mb-1 font-semibold text-primary" data-previa-resumo>
            {estado.itens.length === 0
              ? estado.completa
                ? "A coluna não tem valores"
                : "Nenhuma linha atende"
              : estado.completa
                ? `${estado.truncado ? "Os primeiros" : "Todos os"} ${estado.itens.length.toLocaleString("pt-BR")} ${
                    estado.itens.length === 1 ? "valor" : "valores"
                  } · digite para estreitar`
                : `${estado.truncado ? "Mais de " : ""}${estado.itens.length.toLocaleString("pt-BR")} ${
                    estado.itens.length === 1 ? "valor" : "valores"
                  } · ${estado.linhas.toLocaleString("pt-BR")} ${
                    estado.linhas === 1 ? "linha atende" : "linhas atendem"
                  }`}
          </div>
          {estado.itens.length > 0 && (
            <ul className="max-h-36 space-y-0.5 overflow-y-auto">
              {estado.itens.map((i) => (
                <li key={i.v ?? "(vazias)"} className="flex justify-between gap-2">
                  <span className="truncate">{i.v === null ? "(Vazias)" : marcar(i.v)}</span>
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    {i.n.toLocaleString("pt-BR")}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Lista de valores para marcar — o filtro do Excel (1.1.7).
 *
 * A pesquisa filtra a LISTA, não a grade: a grade só muda no "Aplicar". Foi a
 * escolha do cliente, e é também o que evita uma consulta sobre 200 mil linhas
 * a cada tecla.
 *
 * Marcar é sobre o que está NA LISTA: com pesquisa, "Selecionar tudo" marca os
 * resultados dela, e aplicar filtra por eles — de novo como o Excel.
 */
function ListaDeValores({
  type,
  carregar,
  inicial,
  onMudou,
}: {
  type: ColumnType;
  carregar: (
    busca: string,
    previa?: undefined,
    offset?: number,
  ) => Promise<{ itens: ValorDeColuna[]; truncado: boolean }>;
  /** O filtro de valores já aplicado, ou `null` (= tudo marcado). */
  inicial: SelecaoDeValores | null;
  /**
   * Avisa o que o "Aplicar" deve gravar: `undefined` = sem filtro (tudo
   * marcado, sem pesquisa); `"nada"` = nada marcado; senão a seleção.
   */
  onMudou: (f: SelecaoDeValores | undefined | "nada") => void;
}) {
  const [busca, setBusca] = useState("");
  // `truncado` = o servidor tem mais valores do que a lista já trouxe.
  const [lista, setLista] = useState<{ itens: ValorDeColuna[]; truncado: boolean } | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [carregandoMais, setCarregandoMais] = useState(false);
  const [erro, setErro] = useState(false);
  // A pesquisa da resposta que está na lista: uma página que chega depois de
  // a pesquisa mudar é de outra lista e é jogada fora.
  const buscaDaLista = useRef("");
  // Marcação por chave. O que nunca foi tocado segue o padrão: tudo marcado
  // sem filtro aplicado; só o que estava no filtro, quando havia um.
  const [marcas, setMarcas] = useState<Map<string, boolean>>(() => new Map());
  // "(Selecionar tudo)" sem pesquisa vale também para os valores que a lista
  // ainda não trouxe (1.4.7): vira o padrão de todos, e as marcas recomeçam.
  const [padraoGeral, setPadraoGeral] = useState<boolean | null>(null);
  const [anosAbertos, setAnosAbertos] = useState<Set<string>>(() => new Set());
  const chave = (k: string | null) => (k === null ? "\u0000vazias" : k);
  const padrao = (k: string | null) => {
    if (padraoGeral !== null) return padraoGeral;
    if (!inicial) return true;
    const naLista = k === null ? inicial.vazias : inicial.valores.includes(k);
    return inicial.exceto ? !naLista : naLista;
  };
  const marcado = (k: string | null) => marcas.get(chave(k)) ?? padrao(k);

  useEffect(() => {
    let vivo = true;
    setCarregando(true);
    const t = setTimeout(
      () => {
        carregar(busca)
          .then((r) => {
            if (!vivo) return;
            buscaDaLista.current = busca;
            setLista(r);
            setErro(false);
          })
          .catch(() => {
            if (vivo) setErro(true);
          })
          .finally(() => {
            if (vivo) setCarregando(false);
          });
      },
      busca ? 250 : 0,
    );
    return () => {
      vivo = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busca]);

  const itens = lista?.itens ?? [];

  /**
   * Próxima página, quando a rolagem chega perto do fim (1.4.7). Até a 1.4.6
   * a lista parava nos primeiros 1.000 valores.
   */
  const carregarMais = () => {
    if (!lista?.truncado || carregandoMais || carregando) return;
    const deBusca = buscaDaLista.current;
    setCarregandoMais(true);
    carregar(deBusca, undefined, lista.itens.length)
      .then((r) => {
        if (buscaDaLista.current !== deBusca) return;
        setLista((l) => (l ? { itens: [...l.itens, ...r.itens], truncado: r.truncado } : l));
      })
      .catch(() => toast.error("Não foi possível carregar mais valores."))
      .finally(() => setCarregandoMais(false));
  };

  // Avisa o painel do que o "Aplicar" deve gravar, a cada mudança.
  useEffect(() => {
    if (!lista) return;
    if (!busca && lista.truncado) {
      // Os valores que a lista ainda não trouxe seguem o padrão (1.4.7).
      const marcasPorValor = new Map<string | null, boolean>();
      for (const [c, v] of marcas) marcasPorValor.set(c === chave(null) ? null : c, v);
      onMudou(
        selecaoComValoresNaoVistos({
          carregadas: itens.map((i) => i.v),
          marcas: marcasPorValor,
          inicial,
          padraoGeral,
        }),
      );
      return;
    }
    const todos = itens.every((i) => marcado(i.v));
    if (!busca && todos) {
      onMudou(undefined);
      return;
    }
    const sel = itens.filter((i) => marcado(i.v));
    if (!sel.length) {
      onMudou("nada");
      return;
    }
    onMudou({
      valores: sel.filter((i) => i.v !== null).map((i) => i.v as string),
      vazias: sel.some((i) => i.v === null),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lista, marcas, busca, padraoGeral]);

  const alternar = (ks: (string | null)[], valor: boolean) =>
    setMarcas((m) => {
      const prox = new Map(m);
      for (const k of ks) prox.set(chave(k), valor);
      return prox;
    });

  const selecionarTudo = (valor: boolean) => {
    if (busca) {
      alternar(
        itens.map((i) => i.v),
        valor,
      );
      return;
    }
    setPadraoGeral(valor);
    setMarcas(new Map());
  };

  const todosMarcados = itens.length > 0 && itens.every((i) => marcado(i.v));
  const algumMarcado = itens.some((i) => marcado(i.v));

  // Datas agrupadas por ano, como o Excel: o ano marca/desmarca as datas dele.
  const grupos =
    type === "date"
      ? itens.reduce<Map<string, ValorDeColuna[]>>((g, i) => {
          const ano = i.v === null ? "" : i.v.slice(0, 4);
          g.set(ano, [...(g.get(ano) ?? []), i]);
          return g;
        }, new Map())
      : null;

  const linha = (i: ValorDeColuna, recuo = false) => (
    <label
      key={chave(i.v)}
      className={cn(
        "flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs hover:bg-muted/60",
        recuo && "pl-6",
      )}
    >
      <Checkbox checked={marcado(i.v)} onCheckedChange={(c) => alternar([i.v], !!c)} />
      <span className={cn("min-w-0 flex-1 truncate", i.v === null && "italic")}>
        {rotuloDaChave(type, i.v)}
      </span>
      <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
        {i.n.toLocaleString("pt-BR")}
      </span>
    </label>
  );

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2 h-3 w-3 -translate-y-1/2 text-muted-foreground" />
        <Input
          autoFocus
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Pesquisar valores…"
          aria-label="Pesquisar valores"
          className="h-8 pl-7 text-xs"
        />
      </div>
      <div
        className="max-h-56 min-h-16 overflow-y-auto rounded border p-1"
        aria-busy={carregando || carregandoMais}
        data-lista-valores
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.scrollTop + el.clientHeight >= el.scrollHeight - 120) carregarMais();
        }}
      >
        {erro ? (
          <p className="p-2 text-xs text-destructive">Não foi possível carregar os valores.</p>
        ) : !lista ? (
          <p className="flex items-center gap-2 p-2 text-xs text-muted-foreground">
            <Loader2 className="h-3 w-3 animate-spin" /> Carregando valores…
          </p>
        ) : itens.length === 0 ? (
          <p className="p-2 text-xs text-muted-foreground">
            {busca ? `Nenhum valor contém “${busca}”.` : "A coluna não tem valores."}
          </p>
        ) : (
          <>
            {/* Um <div>, e não um <label>: o Checkbox do Radix é um <button>,
                e o <label> não repassa o clique para ele. */}
            <div
              role="presentation"
              className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs font-medium hover:bg-muted/60"
              onClick={() => selecionarTudo(!todosMarcados)}
            >
              <Checkbox
                checked={todosMarcados ? true : algumMarcado ? "indeterminate" : false}
                aria-label="Selecionar tudo"
                className="pointer-events-none"
                tabIndex={-1}
              />
              {busca ? "(Selecionar todos os resultados)" : "(Selecionar tudo)"}
            </div>
            {grupos
              ? [...grupos.entries()].map(([ano, doAno]) => {
                  if (!ano) return doAno.map((i) => linha(i));
                  const aberto = anosAbertos.has(ano) || !!busca;
                  const todos = doAno.every((i) => marcado(i.v));
                  const algum = doAno.some((i) => marcado(i.v));
                  return (
                    <div key={ano}>
                      <div className="flex items-center gap-1 rounded px-1.5 py-1 text-xs hover:bg-muted/60">
                        <button
                          type="button"
                          className="text-muted-foreground"
                          aria-label={aberto ? `Recolher ${ano}` : `Expandir ${ano}`}
                          onClick={() =>
                            setAnosAbertos((s) => {
                              const p = new Set(s);
                              if (p.has(ano)) p.delete(ano);
                              else p.add(ano);
                              return p;
                            })
                          }
                        >
                          {aberto ? (
                            <ChevronDown className="h-3 w-3" />
                          ) : (
                            <ChevronRight className="h-3 w-3" />
                          )}
                        </button>
                        <Checkbox
                          checked={todos ? true : algum ? "indeterminate" : false}
                          aria-label={`Marcar ${ano}`}
                          onCheckedChange={() =>
                            alternar(
                              doAno.map((i) => i.v),
                              !todos,
                            )
                          }
                        />
                        <span className="flex-1 font-medium">{ano}</span>
                        <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                          {doAno.reduce((a, i) => a + i.n, 0).toLocaleString("pt-BR")}
                        </span>
                      </div>
                      {aberto && doAno.map((i) => linha(i, true))}
                    </div>
                  );
                })
              : itens.map((i) => linha(i))}
            {lista.truncado && (
              <button
                type="button"
                className="flex w-full items-center justify-center gap-1.5 rounded px-1.5 py-1 text-[11px] text-muted-foreground hover:bg-muted/60"
                onClick={carregarMais}
                disabled={carregandoMais}
              >
                {carregandoMais ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin" /> Carregando mais valores…
                  </>
                ) : (
                  "Carregar mais valores"
                )}
              </button>
            )}
          </>
        )}
      </div>
      {lista?.truncado && (
        <p className="text-[10.5px] leading-snug text-muted-foreground">
          {itens.length.toLocaleString("pt-BR")} valores carregados; role a lista para ver os
          demais.{busca && " Só os valores carregados entram no filtro."}
        </p>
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
  carregarValores,
  aberto,
  onAbertoChange,
}: {
  column: ColumnDef<T>;
  value?: FilterValue;
  onChange: (v: FilterValue | undefined) => void;
  onSort: (dir: SortDir) => void;
  currentSort: SortDir;
  agregado?: Agregado;
  onAgregadoChange?: (a: Agregado | null) => void;
  carregarValores?: (
    busca: string,
    previa?: FilterValue,
    offset?: number,
  ) => Promise<{ itens: ValorDeColuna[]; truncado: boolean; linhas?: number }>;
  /** Aberto é CONTROLADO pela tabela: a etiqueta do filtro, acima da grade, o abre. */
  aberto: boolean;
  onAbertoChange: (o: boolean) => void;
}) {
  const active = !!value;
  const isEnum = column.type === "enum";
  // A lista de valores é o modo padrão sempre que há de onde tirá-la; as
  // expressões (Contém, Entre…) ficam em "Filtros de texto/número/data".
  const temLista = !!carregarValores;
  const modoInicial = (): "lista" | "expressoes" =>
    !temLista
      ? "expressoes"
      : !value || value.kind === "valores" || value.kind === "enum"
        ? "lista"
        : "expressoes";
  const [modo, setModo] = useState<"lista" | "expressoes">(modoInicial);
  const [draft, setDraft] = useState(() => toCompound(value, column.type));
  const [selecao, setSelecao] = useState<SelecaoDeValores | undefined | "nada">(undefined);
  const opcoes = onAgregadoChange
    ? agregadosDe(column.type).filter((a) => !column.agregados || column.agregados.includes(a))
    : [];
  const rotuloDe = (a: Agregado) => column.rotuloAgregado?.[a] ?? AGREGADOS[a].rotulo;
  // O totalizador começa recolhido: é decisão de leitura, não de recorte, e
  // aberto ele empurrava as condições para fora da tela (1.1.7).
  const [totalAberto, setTotalAberto] = useState(false);

  const nomeExpressoes =
    column.type === "date"
      ? "Filtros de data"
      : ehNumerica(column.type)
        ? "Filtros de número"
        : "Filtros de texto";

  const aplicar = () => {
    if (modo === "lista" && temLista) {
      if (selecao === "nada") return;
      onAbertoChange(false);
      onChange(selecao ? { kind: "valores", ...selecao } : undefined);
      return;
    }
    onAbertoChange(false);
    if (!draft.exprs.length) {
      onChange(undefined);
      return;
    }
    onChange(
      draft.exprs.length === 1
        ? draft.exprs[0]
        : { kind: "compound", logic: draft.logic, exprs: draft.exprs },
    );
  };

  const valoresIniciais: SelecaoDeValores | null =
    value?.kind === "valores"
      ? { valores: value.valores, vazias: value.vazias, exceto: value.exceto }
      : null;

  return (
    <Popover
      open={aberto}
      onOpenChange={(o) => {
        onAbertoChange(o);
        if (o) {
          setDraft(toCompound(value, column.type));
          setModo(modoInicial());
          setSelecao(undefined);
          setTotalAberto(false);
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex h-5 shrink-0 items-center justify-center gap-0.5 rounded px-0.5",
            active
              ? "bg-primary text-primary-foreground hover:bg-primary/90"
              : "w-5 hover:bg-muted",
          )}
          aria-label={active ? `Filtro ativo em ${column.header}` : `Filtrar ${column.header}`}
          data-filtro-coluna={column.id}
        >
          <Filter className={cn("h-3 w-3", active && "fill-current")} />
          {active && value && (
            <span className="text-[9.5px] leading-none font-bold tabular-nums">
              {tamanhoDoFiltro(value)}
            </span>
          )}
        </button>
      </PopoverTrigger>
      {/* O painel cabe SEMPRE na tela (1.1.7): altura limitada ao espaço que o
          Radix calcula entre o gatilho e a borda, só o miolo rola, e Limpar /
          Aplicar ficam fixos embaixo. Antes ele crescia com as condições e a
          segunda saía da tela sem rolagem — não havia como preenchê-la. */}
      <PopoverContent
        className="flex w-80 flex-col overflow-hidden p-0"
        align="start"
        collisionPadding={8}
        style={{ maxHeight: "min(36rem, var(--radix-popover-content-available-height))" }}
        data-painel-filtro
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2">
          <span className="truncate text-xs font-medium">{column.header}</span>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              variant={currentSort === "asc" ? "secondary" : "ghost"}
              size="sm"
              className="h-6 gap-1 px-2 text-[11px]"
              onClick={() => onSort("asc")}
              title="Ordenar ascendente"
            >
              <ArrowUp className="h-3 w-3" /> A→Z
            </Button>
            <Button
              variant={currentSort === "desc" ? "secondary" : "ghost"}
              size="sm"
              className="h-6 gap-1 px-2 text-[11px]"
              onClick={() => onSort("desc")}
              title="Ordenar descendente"
            >
              <ArrowDown className="h-3 w-3" /> Z→A
            </Button>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-2" data-miolo-filtro>
          {/* TOTALIZAR — qual conta esta coluna mostra no rodapé. As opções
              dependem do TIPO (ver AGREGADOS) e valem na hora, sem passar pelo
              "Aplicar". Recolhido: aberto, empurrava as condições para baixo.

              Cada opção é um <button> de linha inteira, e NÃO um <label> em
              volta do Checkbox: o Checkbox do Radix é um <button>, que não é
              elemento "rotulável" — o <label> não repassa o clique. */}
          {opcoes.length > 0 && (
            <div className="rounded border">
              <button
                type="button"
                className="flex w-full items-center gap-1 px-2 py-1 text-left text-[10px] font-medium tracking-wide text-muted-foreground uppercase hover:bg-muted/60"
                onClick={() => setTotalAberto((v) => !v)}
                aria-expanded={totalAberto}
              >
                {totalAberto ? (
                  <ChevronDown className="h-3 w-3" />
                ) : (
                  <ChevronRight className="h-3 w-3" />
                )}
                <span className="flex-1">Totalizar no rodapé</span>
                {agregado && (
                  <span className="normal-case">{rotuloDe(agregado).toLowerCase()}</span>
                )}
              </button>
              {totalAberto &&
                opcoes.map((a) => (
                  <button
                    key={a}
                    type="button"
                    className="flex w-full items-center gap-2 border-t px-2 py-1.5 text-left text-xs hover:bg-muted/60"
                    onClick={() => {
                      // Vale na hora E fecha: um "Aplicar" com a expressão em
                      // branco criaria um FILTRO ativo sem o usuário ter pedido.
                      onAgregadoChange?.(agregado === a ? null : a);
                      onAbertoChange(false);
                    }}
                  >
                    <Checkbox
                      checked={agregado === a}
                      tabIndex={-1}
                      className="pointer-events-none"
                    />
                    <span className="flex-1">{rotuloDe(a)}</span>
                    <span className="text-muted-foreground/70">{AGREGADOS[a].prefixo}</span>
                  </button>
                ))}
            </div>
          )}

          {temLista && (
            <button
              type="button"
              className="flex w-full items-center gap-1 text-left text-xs font-medium text-primary hover:underline"
              onClick={() => setModo((m) => (m === "lista" ? "expressoes" : "lista"))}
            >
              {modo === "lista" ? (
                <>
                  <ChevronRight className="h-3 w-3" /> {nomeExpressoes}
                </>
              ) : (
                <>
                  <ChevronDown className="h-3 w-3" /> Voltar para a lista de valores
                </>
              )}
            </button>
          )}

          {modo === "lista" && carregarValores ? (
            <ListaDeValores
              type={column.type}
              carregar={carregarValores}
              inicial={valoresIniciais}
              onMudou={setSelecao}
            />
          ) : (
            <>
              {!isEnum && draft.exprs.length > 1 && (
                <div className="flex items-center gap-2 text-xs">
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
                  <div key={idx} className="rounded border p-2" data-expressao={idx + 1}>
                    <div className="mb-1 flex items-center justify-between">
                      <span className="text-[10px] text-muted-foreground uppercase">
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
                        setDraft({
                          ...draft,
                          exprs: draft.exprs.map((x, i) => (i === idx ? e : x)),
                        })
                      }
                    />
                  </div>
                ))}
              </div>

              {column.type === "text" && carregarValores && (
                <PreviaDoFiltro draft={draft} carregar={carregarValores} />
              )}

              {!isEnum && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 w-full text-xs"
                  onClick={() =>
                    setDraft({ ...draft, exprs: [...draft.exprs, defaultExpression(column.type)] })
                  }
                >
                  <Plus className="mr-1 h-3 w-3" /> Adicionar expressão
                </Button>
              )}
            </>
          )}
        </div>

        <div className="flex shrink-0 justify-between gap-2 border-t bg-popover px-3 py-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setDraft({ logic: "AND", exprs: [defaultExpression(column.type)] });
              onChange(undefined);
              onAbertoChange(false);
            }}
          >
            Limpar
          </Button>
          <Button
            size="sm"
            onClick={aplicar}
            disabled={modo === "lista" && temLista && selecao === "nada"}
            title={modo === "lista" && selecao === "nada" ? "Marque ao menos um valor" : undefined}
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
  onIncluir,
  onCorrigir,
}: {
  col: ColumnDef<unknown>;
  value: string;
  /** "Incluir" da lista longa (ver `ColumnDef.incluirOpcao`). */
  onIncluir?: (texto: string) => void;
  /** "Corrigir o nome" da lista longa (ver `ColumnDef.corrigirOpcao`). */
  onCorrigir?: (texto: string) => void;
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

  // Lista LONGA (as ~2 mil pessoas de Cliente/Contratada): um <select> com
  // milhares de opções não deixa procurar. Vira campo com sugestões
  // (`datalist`), que filtra enquanto se digita. Texto que não casa com nenhuma
  // opção não é gravado — ver `TEXTO_FORA_DA_LISTA`.
  if (col.editOptions && col.editOptions.length > LIMITE_SELECT) {
    return (
      <EditorComBusca
        opcoes={col.editOptions}
        value={value}
        obrigatorio={!!col.editOptionsRequired}
        alturaEditor={alturaEditor}
        onChange={onChange}
        onSave={onSave}
        onKeyDown={handleKeyDown}
        incluir={
          col.incluirOpcao && onIncluir
            ? { rotulo: col.incluirOpcao.rotulo, aoIncluir: onIncluir }
            : undefined
        }
        corrigir={
          col.corrigirOpcao && onCorrigir
            ? { rotulo: col.corrigirOpcao.rotulo, aoCorrigir: onCorrigir }
            : undefined
        }
      />
    );
  }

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

/** Acima disto, a lista da célula vira campo com sugestões. */
const LIMITE_SELECT = 60;

/**
 * Prefixo do rascunho quando o texto digitado não é nenhuma opção da lista.
 * `fecharEdicao` reconhece e recusa, em vez de gravar vazio — gravar vazio
 * tiraria a parte do contrato por causa de um nome digitado pela metade.
 */
const TEXTO_FORA_DA_LISTA = "\u0000";

/** Quantas sugestões a lista mostra de uma vez. */
const SUGESTOES_MAX = 50;

/** Texto para comparar: sem acento, minúsculo, espaços simples. */
const paraBusca = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Campo com sugestões para a lista LONGA (as ~2 mil pessoas de Participante,
 * Cliente, Contratada, Interveniente). Até a 1.3.2 era o `datalist` do
 * navegador, que desenha a lista do jeito dele — fora do padrão das telas e
 * diferente em cada navegador (1.4.0). Agora é a lista do sistema: filtra
 * enquanto se digita (sem diferenciar acentos), setas e Enter escolhem, e,
 * quando a coluna permite, o rodapé oferece incluir um cadastro novo.
 *
 * Só grava uma opção DA LISTA: texto que não é nenhuma vira
 * `TEXTO_FORA_DA_LISTA` e é recusado ao fechar — gravar vazio tiraria a parte
 * do contrato por causa de um nome digitado pela metade.
 */
function EditorComBusca({
  opcoes,
  value,
  obrigatorio,
  alturaEditor,
  onChange,
  onSave,
  onKeyDown,
  incluir,
  corrigir,
}: {
  opcoes: { value: string; label: string }[];
  value: string;
  obrigatorio: boolean;
  alturaEditor: string;
  onChange: (v: string) => void;
  onSave: () => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
  /** "Incluir nova pessoa": fecha a edição e abre o cadastro com o texto digitado. */
  incluir?: { rotulo: string; aoIncluir: (texto: string) => void };
  /** "Corrigir o nome": fecha a edição e abre a correção do cadastro da linha. */
  corrigir?: { rotulo: string; aoCorrigir: (texto: string) => void };
}) {
  const [texto, setTexto] = useState(() => opcoes.find((o) => o.value === value)?.label ?? "");
  const [destaque, setDestaque] = useState(-1);
  const listaRef = useRef<HTMLDivElement>(null);
  const busca = paraBusca(texto);
  const atual = opcoes.find((o) => o.value === value);
  // Mostra tudo enquanto o texto é o da opção atual; ao digitar, filtra. Os que
  // começam com o texto vêm antes dos que só o contêm.
  const filtradas = useMemo(() => {
    if (!busca || (atual && paraBusca(atual.label) === busca))
      return opcoes.slice(0, SUGESTOES_MAX);
    const comeca: typeof opcoes = [];
    const contem: typeof opcoes = [];
    for (const o of opcoes) {
      const l = paraBusca(o.label);
      if (l.startsWith(busca)) comeca.push(o);
      else if (l.includes(busca)) contem.push(o);
      if (comeca.length >= SUGESTOES_MAX) break;
    }
    return [...comeca, ...contem].slice(0, SUGESTOES_MAX);
  }, [opcoes, busca, atual]);
  const exata = opcoes.some((o) => paraBusca(o.label) === busca);

  useEffect(() => {
    listaRef.current
      ?.querySelector<HTMLElement>(`[data-indice="${destaque}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [destaque]);

  const escolher = (o: { value: string; label: string }, depois: () => void) => {
    setTexto(o.label);
    onChange(o.value);
    // Grava no quadro seguinte: o rascunho da tabela precisa já ter o valor.
    requestAnimationFrame(depois);
  };

  const teclas = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      e.stopPropagation();
      if (!filtradas.length) return;
      const n =
        e.key === "ArrowDown"
          ? Math.min(filtradas.length - 1, destaque + 1)
          : Math.max(0, destaque - 1);
      setDestaque(n);
      return;
    }
    // Enter/Tab com uma sugestão destacada (ou a única que sobrou) escolhem
    // ela e seguem o caminho de sempre (gravar, e no modo planilha andar).
    const alvo =
      destaque >= 0 ? filtradas[destaque] : !exata && filtradas.length === 1 ? filtradas[0] : null;
    if ((e.key === "Enter" || e.key === "Tab") && alvo && alvo.value !== value) {
      e.preventDefault();
      e.stopPropagation();
      const { key, shiftKey } = e;
      escolher(alvo, () =>
        onKeyDown({
          key,
          shiftKey,
          preventDefault() {},
          stopPropagation() {},
        } as unknown as React.KeyboardEvent),
      );
      return;
    }
    onKeyDown(e);
  };

  return (
    <Popover open>
      <PopoverAnchor asChild>
        <Input
          autoFocus
          role="combobox"
          aria-expanded
          aria-autocomplete="list"
          className={cn(alturaEditor, "min-w-0 py-0 text-[11px] leading-none")}
          value={texto}
          placeholder={obrigatorio ? "Digite para procurar" : "Digite para procurar (vazio tira)"}
          onChange={(e) => {
            const t = e.target.value;
            setTexto(t);
            setDestaque(-1);
            const op = opcoes.find((o) => paraBusca(o.label) === paraBusca(t));
            onChange(op ? op.value : t.trim() === "" ? "" : `${TEXTO_FORA_DA_LISTA}${t}`);
          }}
          onBlur={onSave}
          onKeyDown={teclas}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        />
      </PopoverAnchor>
      <PopoverContent
        align="start"
        sideOffset={2}
        className="w-96 p-0"
        onOpenAutoFocus={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => e.preventDefault()}
        // A lista não fecha sozinha: quem fecha é a edição (Enter, Esc, sair).
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
        // Clicar na lista não pode tirar o foco do campo (o blur gravaria).
        onMouseDown={(e) => e.preventDefault()}
      >
        <div ref={listaRef} role="listbox" className="max-h-64 overflow-y-auto p-1">
          {filtradas.length === 0 ? (
            <p className="px-2 py-1.5 text-[12px] text-muted-foreground">
              Nenhum cadastro com esse nome.
            </p>
          ) : (
            filtradas.map((o, i) => (
              <div
                key={o.value}
                role="option"
                data-indice={i}
                aria-selected={o.value === value}
                onMouseEnter={() => setDestaque(i)}
                onClick={() => escolher(o, onSave)}
                className={cn(
                  "relative flex w-full cursor-pointer select-none items-center rounded-sm py-1 pl-2 pr-7 text-[12.5px]",
                  i === destaque && "bg-accent text-accent-foreground",
                )}
              >
                <span className="truncate">{o.label}</span>
                {o.value === value && <Check className="absolute right-2 h-3.5 w-3.5" />}
              </div>
            ))
          )}
        </div>
        {(filtradas.length === SUGESTOES_MAX || incluir || corrigir) && (
          <div className="flex items-center justify-between gap-2 border-t px-2 py-1 text-[11px] text-muted-foreground">
            <span>
              {filtradas.length === SUGESTOES_MAX
                ? `Mostrando ${SUGESTOES_MAX}: digite mais para filtrar`
                : "↑ ↓ escolhem · Enter grava"}
            </span>
            <span className="flex shrink-0 items-center gap-1">
              {corrigir && (
                <button
                  type="button"
                  className="flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 font-medium text-primary hover:bg-accent"
                  // Texto de OUTRO cadastro não é correção de nome: vai vazio
                  // e a confirmação começa com o nome atual.
                  onClick={() => corrigir.aoCorrigir(exata ? "" : texto.trim())}
                >
                  <Pencil className="h-3 w-3" /> {corrigir.rotulo}
                </button>
              )}
              {incluir && (
                <button
                  type="button"
                  className="flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 font-medium text-primary hover:bg-accent"
                  onClick={() => incluir.aoIncluir(exata ? "" : texto.trim())}
                >
                  <Plus className="h-3.5 w-3.5" /> {incluir.rotulo}
                </button>
              )}
            </span>
          </div>
        )}
      </PopoverContent>
    </Popover>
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
      valor = valorCompleto(col.type, col.accessor(celula.row), casasDoCampo(col.id));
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
      className="flex min-h-7 shrink-0 items-stretch overflow-hidden rounded-[10px] border border-[var(--vidro-borda)] bg-[var(--vidro-cartao)] text-xs"
    >
      <div className="flex w-56 min-w-0 shrink-0 flex-col justify-center border-r border-[var(--vidro-borda)] px-2.5 py-0.5 leading-tight max-sm:w-36">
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
        {estado === "editavel" && col?.avisoEdicao && (
          <span
            className="max-w-[45%] shrink truncate rounded-full bg-amber-500/15 px-2 py-0.5 text-[10.5px] text-amber-800 dark:text-amber-300"
            title={col.avisoEdicao}
            data-aviso-edicao
          >
            {col.avisoEdicao}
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
  columns: todasColunas,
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
  carregarValores,
  onCellsEdit,
  ocultas,
  onOcultasChange,
  textoGravado,
  desfazer,
  onColarComoNovas,
  marcaDaLinha,
}: DataTableProps<T>) {
  const selectionEnabled = !!onSelectedChange;
  const comNumeracao = !!modoPlanilha;
  /** Quanto as colunas fixas andam para a direita por causa das faixas da esquerda. */
  const larguraFaixas =
    (comNumeracao ? LARGURA_NUMERO : 0) + (selectionEnabled ? LARGURA_SELECAO : 0);

  // ── COLUNAS OCULTAS PELO USUÁRIO (1.1.7) ───────────────────────────────────
  // Saem da grade, mas deixam a marca de onde estavam — é ela que diz "há
  // colunas aqui" e que as traz de volta, como a linha dupla do Excel.
  const ocultasSet = useMemo(() => new Set(ocultas ?? []), [ocultas]);
  const columns = useMemo(
    () => (ocultasSet.size ? todasColunas.filter((c) => !ocultasSet.has(c.id)) : todasColunas),
    [todasColunas, ocultasSet],
  );
  /** Para cada coluna visível, as ocultas logo antes dela; e as do fim. */
  const marcasOcultas = useMemo(() => {
    const antes = new Map<string, string[]>();
    let pendentes: string[] = [];
    for (const c of todasColunas) {
      if (ocultasSet.has(c.id)) pendentes.push(c.id);
      else {
        if (pendentes.length) antes.set(c.id, pendentes);
        pendentes = [];
      }
    }
    return { antes, fim: pendentes };
  }, [todasColunas, ocultasSet]);
  const nomeDaColuna = (id: string) => todasColunas.find((c) => c.id === id)?.header ?? id;
  const reexibir = (ids: string[]) => {
    if (!onOcultasChange || !ids.length) return;
    const fora = new Set(ids);
    onOcultasChange((ocultas ?? []).filter((id) => !fora.has(id)));
  };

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

  // "Compacta" (20 px) é o padrão desde a 1.2.1 (escala aprovada em 16/10).
  // Quem escolheu outra no seletor continua com a sua.
  const densidade = prefs.densidade ?? "compacta";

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
  /**
   * Gravações em andamento — a de uma célula (`gravarCelula`) e a de várias
   * (`gravarLote`). O Ctrl+Z espera por elas antes de conferir a célula.
   *
   * Até a 1.1.11 só o lote entrava aqui. Um Ctrl+Z logo depois de editar UMA
   * célula conferia contra a linha de antes da gravação (a recarga ainda não
   * tinha chegado), achava que "outra pessoa alterou" e não desfazia — com o
   * servidor lento, sempre. Foi o que o teste do CPF pegou.
   */
  const pendentesRef = useRef(new Set<Promise<unknown>>());
  const gravarCelula = useCallback(
    async (rowId: string, colId: string, valor: string) => {
      if (!onCellEdit) return;
      const chave = chaveCelula(rowId, colId);
      setSalvando((s) => new Set(s).add(chave));
      // `onCellEdit` só termina depois da recarga da linha: esperar por ele é
      // esperar a tela mostrar o valor gravado.
      const tarefa = Promise.resolve(onCellEdit(rowId, colId, valor));
      pendentesRef.current.add(tarefa);
      try {
        await tarefa;
      } finally {
        pendentesRef.current.delete(tarefa);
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

  /** Filtros aplicados, na ordem das colunas — as etiquetas acima da grade. */
  const filtrosAtivos = todasColunas
    .filter((c) => !!filters[c.id])
    .map((c) => ({ col: c, f: filters[c.id]!, visivel: !ocultasSet.has(c.id) }));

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
  const chavesDaJanela = new Set<string>();
  const totalSize = rowVirtualizer.getTotalSize();
  const padTop = virtualRows.length > 0 ? virtualRows[0].start : 0;
  const padBottom =
    virtualRows.length > 0 ? totalSize - virtualRows[virtualRows.length - 1].end : 0;
  const totalCols = columns.length + (selectionEnabled ? 1 : 0) + (comNumeracao ? 1 : 0);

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
  /** As faixas da esquerda comportam a palavra "Totais"? Só a seleção (28 px), não. */
  const rotuloNasFaixas = larguraFaixas >= 56;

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
  }, [hasTotals, columns, selectionEnabled, comNumeracao]);

  // A barra só copia a rolagem horizontal da grade no `onScroll` da grade. Se
  // o totalizador é ligado com a grade JÁ rolada para a direita (o caso das
  // colunas D.C., lá no fim), a barra nascia em 0 e o total ficava fora da
  // tela até a próxima rolagem — o rodapé mostrava "Totais" vazio. Alinha ao
  // aparecer e a cada nova medição (antes das larguras a barra não tem o que
  // rolar e o navegador limitaria o `scrollLeft` a 0).
  useEffect(() => {
    if (!hasTotals) return;
    if (totalsRef.current && scrollRef.current)
      totalsRef.current.scrollLeft = scrollRef.current.scrollLeft;
  }, [hasTotals, colWidths]);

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
    left !== undefined ? left + larguraFaixas : undefined;

  // Fundo das células FIXAS (e do cabeçalho), sempre OPACO e sempre por
  // `style`. Por `style` porque classe perde a disputa: um `bg-primary/5` de
  // "linha selecionada" ou "gravando", somado depois pelo `cn`, trocava o fundo
  // opaco por um de 5% e o texto que rola por baixo aparecia através da célula
  // (1.1.2: rótulos e totais embaralhados). O tom de estado entra misturado ao
  // fundo, nunca por cima dele. `npm run check:sobreposicao` vigia a regra.
  const fundoFixo = (base: string, tom?: string | false) =>
    tom ? `color-mix(in oklch, ${tom}, ${base})` : base;

  /**
   * Tom da linha recém-incluída (verde) ou recém-restaurada (âmbar) — 1.1.11.
   * Entra no fundo das células FIXAS também, pelo `fundoFixo`, senão a faixa
   * colorida pararia na primeira coluna rolável.
   */
  const TOM_DA_MARCA = {
    novo: "oklch(0.70 0.17 155)",
    restaurado: "oklch(0.83 0.17 80)",
  } as const;
  /**
   * A marca sobre o fundo de uma célula fixa. Em sRGB, e não em oklch como o
   * `fundoFixo`: em oklch a mistura INTERPOLA O MATIZ com o do fundo, e o verde
   * sobre o cartão (tom quente) saía pêssego; o âmbar sobre o cinza-azulado,
   * verde-água.
   */
  const fundoMarcado = (base: string, tom: string, pct: number) =>
    `color-mix(in srgb, ${tom} ${pct}%, ${base})`;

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
    /** O valor ANTES da edição, no formato de gravação — é o que o Ctrl+Z regrava. */
    antes: string;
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
      init = numeroParaEdicao(v, casasDoCampo(col.id));
    } else {
      init = v == null ? "" : String(v === "—" ? "" : v);
    }
    const abrir = () => {
      edicaoRef.current = {
        rowId: rid,
        colId: col.id,
        inicial: init,
        numero,
        antes: valorDeGravacao(col, v),
      };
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
      if (texto.startsWith(TEXTO_FORA_DA_LISTA)) {
        valido = false;
        toast.error(
          `"${texto.slice(TEXTO_FORA_DA_LISTA.length)}" não está na lista. O valor da célula não foi alterado.`,
        );
      } else if (sessao.numero) {
        // O editor fala brasileiro ("1234,5"); quem grava recebe o decimal
        // com ponto ("1234.5") — em TEXTO, exato, já arredondado às casas
        // do banco (10; 16 na Taxa de Conversão). `String(Number(…))`
        // perderia a partir do 16º dígito.
        const limpo = texto.trim();
        const d = decimalDaPlanilha(limpo, casasDoCampo(sessao.colId));
        if (limpo === "") valor = "";
        else if (d !== null) valor = d;
        else {
          valido = false;
          toast.error(`"${texto}" não é um número. O valor da célula não foi alterado.`);
        }
      }
      if (valido) {
        const gravacao = gravarCelula(sessao.rowId, sessao.colId, valor);
        const col = todasColunas.find((c) => c.id === sessao.colId);
        if (modoPlanilha && !col?.foraDoDesfazer) {
          const row = paged.find((r) => r && getRowId(r) === sessao.rowId);
          const acao: AcaoDesfazivel = {
            tipo: "edicao",
            rotulo: `${col?.header ?? sessao.colId}${row ? ` em ${modoPlanilha.descreverLinha(row).titulo}` : ""}`,
            celulas: [
              {
                rowId: sessao.rowId,
                colId: sessao.colId,
                antes: sessao.antes,
                depois: textoGravado?.(sessao.colId, valor) ?? valor,
              },
            ],
          };
          registrarAcao(acao);
          if (filtrosAtivos.length) void avisarSeSaiuDoFiltro(gravacao, sessao.rowId, acao);
        }
      }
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
      const direita = caixa.left + el.clientLeft + el.clientWidth;
      if (td.dataset.fixa) {
        // Fixa que ainda não grudou (o Participante, antes de a grade rolar até
        // ele) está na posição natural e pode estar além da borda direita.
        // Grudada, ela nunca sai pela esquerda: só a direita precisa de ajuste.
        if (r.right > direita) el.scrollLeft += r.right - direita;
      } else {
        let esquerda = caixa.left + el.clientLeft;
        // Só as fixas que vêm ANTES da célula podem cobri-la. Uma fixa que vem
        // depois (o Participante, para as colunas entre Obra e Participante)
        // ainda está na posição natural, mais à direita, e não cobre nada. Até
        // a 1.4.17 ela também contava: a borda esquerda ia para depois dela, e
        // a seta rolava a grade de volta a cada passo até o cursor passar dela.
        td.parentElement?.querySelectorAll<HTMLElement>("[data-fixa]").forEach((f) => {
          if (f.compareDocumentPosition(td) & Node.DOCUMENT_POSITION_FOLLOWING)
            esquerda = Math.max(esquerda, f.getBoundingClientRect().right);
        });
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
    setExtremo(null);
    setColsSel(null);
    setLinhasSel(null);
    garantirVisivel(r, columns[c].id);
  };

  /** Shift+seta: o canto ATIVO fica, e o outro canto da seleção anda. */
  const estender = (ri: number, ci: number) => {
    const r = Math.max(0, Math.min(paged.length - 1, ri));
    const c = Math.max(0, Math.min(columns.length - 1, ci));
    const row = paged[r];
    if (!row) {
      rowVirtualizer.scrollToIndex(r, { align: "auto" });
      return;
    }
    setColsSel(null);
    setLinhasSel(null);
    setExtremo({ rowId: getRowId(row), colId: columns[c].id });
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

  // ── MODO PLANILHA: seleção de intervalo, copiar/colar e desfazer (1.1.7) ───
  //
  // A célula ativa continua sendo `focusedCell` — é o canto onde a seleção
  // começou, como no Excel. O outro canto é `extremo`; sem ele, a seleção é a
  // própria célula ativa. `colsSel` é a seleção de COLUNAS INTEIRAS (clique no
  // cabeçalho), que vale para todas as linhas carregadas na tela — decisão do
  // cliente: não alcança linhas de outras páginas.
  //
  // Os cantos são guardados por ID, não por índice: a página é recarregada a
  // cada gravação, e um índice guardado apontaria para outra linha se a ordem
  // mudasse.
  const [extremo, setExtremo] = useState<{ rowId: string; colId: string } | null>(null);
  const [colsSel, setColsSel] = useState<string[] | null>(null);
  /**
   * Seleção de LINHAS INTEIRAS (1.1.8), pela faixa de números: todas as colunas
   * visíveis das linhas marcadas. Por id, como os cantos, e na ordem da tela.
   * Vale só para as linhas carregadas — como a seleção de colunas.
   */
  const [linhasSel, setLinhasSel] = useState<string[] | null>(null);
  const arrastandoLinhasRef = useRef(false);
  /** Onde o último clique na faixa de números caiu: a âncora do Shift+clique. */
  const ancoraLinhaRef = useRef<string | null>(null);
  /** O bloco copiado, para a moldura — índices das pontas e colunas. */
  const [copiado, setCopiado] = useState<{
    rowIds: [string, string];
    colIds: string[];
    /** Linhas INTEIRAS copiadas, em ordem — o que o "colar como novas" duplica (1.1.11). */
    linhas?: string[];
  } | null>(null);
  const arrastandoSelRef = useRef(false);

  useEffect(() => {
    const soltar = () => {
      arrastandoSelRef.current = false;
    };
    const soltarLinhas = () => {
      arrastandoLinhasRef.current = false;
    };
    window.addEventListener("pointerup", soltarLinhas);
    window.addEventListener("pointerup", soltar);
    return () => {
      window.removeEventListener("pointerup", soltar);
      window.removeEventListener("pointerup", soltarLinhas);
    };
  }, []);

  /** A seleção resolvida em índices: linhas r0..r1 e as colunas `cols`. */
  const faixa = useMemo(() => {
    if (!modoPlanilha || !focusedCell) return null;
    const ci0 = columns.findIndex((c) => c.id === focusedCell.colId);
    if (colsSel?.length) {
      const cols = colsSel
        .map((id) => columns.findIndex((c) => c.id === id))
        .filter((i) => i >= 0)
        .sort((a, b) => a - b);
      if (!cols.length || !paged.length) return null;
      return { r0: 0, r1: paged.length - 1, cols, colunaInteira: true };
    }
    if (linhasSel?.length) {
      const linhas = linhasSel
        .map((id) => indiceDaLinha(id))
        .filter((i) => i >= 0)
        .sort((a, b) => a - b);
      if (!linhas.length || !columns.length) return null;
      return {
        r0: linhas[0],
        r1: linhas[linhas.length - 1],
        cols: columns.map((_, i) => i),
        colunaInteira: false,
        linhaInteira: true,
        linhas,
      };
    }
    const ri0 = indiceDaLinha(focusedCell.rowId);
    if (ri0 < 0 || ci0 < 0) return null;
    let ri1 = ri0;
    let ci1 = ci0;
    if (extremo) {
      const r = indiceDaLinha(extremo.rowId);
      const c = columns.findIndex((x) => x.id === extremo.colId);
      if (r >= 0 && c >= 0) {
        ri1 = r;
        ci1 = c;
      }
    }
    const cols: number[] = [];
    for (let c = Math.min(ci0, ci1); c <= Math.max(ci0, ci1); c++) cols.push(c);
    return { r0: Math.min(ri0, ri1), r1: Math.max(ri0, ri1), cols, colunaInteira: false };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modoPlanilha, focusedCell, extremo, colsSel, linhasSel, columns, paged]);

  const colsDaFaixa = useMemo(() => new Set(faixa?.cols ?? []), [faixa]);
  /**
   * As linhas da seleção, em ordem. Com linhas inteiras pode haver buracos
   * (Ctrl+clique); nos outros casos é o intervalo r0..r1.
   */
  const linhasDaLista = useMemo(() => {
    if (!faixa) return [] as number[];
    if (faixa.linhas) return faixa.linhas;
    const out: number[] = [];
    for (let r = faixa.r0; r <= faixa.r1; r++) out.push(r);
    return out;
  }, [faixa]);
  const linhasDaFaixa = useMemo(() => new Set(linhasDaLista), [linhasDaLista]);
  const totalNaFaixa = faixa ? linhasDaLista.length * faixa.cols.length : 0;
  const naFaixa = (ri: number, ci: number) =>
    !!faixa && totalNaFaixa > 1 && linhasDaFaixa.has(ri) && colsDaFaixa.has(ci);

  /** Moldura do bloco copiado: só as bordas de fora, como no Excel. */
  const molduraCopiada = useMemo(() => {
    if (!copiado) return null;
    const a = indiceDaLinha(copiado.rowIds[0]);
    const b = indiceDaLinha(copiado.rowIds[1]);
    const cols = copiado.colIds
      .map((id) => columns.findIndex((c) => c.id === id))
      .filter((i) => i >= 0);
    if (a < 0 || b < 0 || !cols.length) return null;
    return { r0: Math.min(a, b), r1: Math.max(a, b), c0: Math.min(...cols), c1: Math.max(...cols) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [copiado, columns, paged]);

  const sombraDaMoldura = (ri: number, ci: number): string | null => {
    const m = molduraCopiada;
    if (!m || ri < m.r0 || ri > m.r1 || ci < m.c0 || ci > m.c1) return null;
    const cor = "color-mix(in oklch, var(--primary) 75%, transparent)";
    const partes: string[] = [];
    if (ri === m.r0) partes.push(`inset 0 2px 0 0 ${cor}`);
    if (ri === m.r1) partes.push(`inset 0 -2px 0 0 ${cor}`);
    if (ci === m.c0) partes.push(`inset 2px 0 0 0 ${cor}`);
    if (ci === m.c1) partes.push(`inset -2px 0 0 0 ${cor}`);
    return partes.join(", ");
  };

  /** Contagem, soma e média da seleção — a barra de status do Excel. */
  const estatisticas = useMemo(() => {
    if (!faixa || totalNaFaixa < 2) return null;
    let contagem = 0;
    let numeros = 0;
    let soma = 0;
    for (const r of linhasDaLista) {
      const row = paged[r];
      if (!row) continue;
      for (const ci of faixa.cols) {
        const col = columns[ci];
        const v = col.accessor(row);
        if (v == null || v === "" || v === "—") continue;
        contagem++;
        if (ehNumerica(col.type)) {
          const d = comoDecimal(v);
          if (d !== null) {
            numeros++;
            soma += Number(d);
          }
        }
      }
    }
    return { contagem, numeros, soma, media: numeros ? soma / numeros : 0 };
  }, [faixa, linhasDaLista, totalNaFaixa, paged, columns]);

  /** Seleciona colunas inteiras pelo cabeçalho: clique, Ctrl+clique, Shift+clique. */
  const selecionarColuna = (
    colId: string,
    e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean },
  ) => {
    const atual = colsSel ?? (focusedCell ? [focusedCell.colId] : []);
    let proxima: string[];
    if (e.ctrlKey || e.metaKey) {
      proxima = atual.includes(colId) ? atual.filter((x) => x !== colId) : [...atual, colId];
      if (!proxima.length) proxima = [colId];
    } else if (e.shiftKey && atual.length) {
      const a = columns.findIndex((c) => c.id === atual[atual.length - 1]);
      const b = columns.findIndex((c) => c.id === colId);
      proxima = columns.slice(Math.min(a, b), Math.max(a, b) + 1).map((c) => c.id);
    } else {
      proxima = [colId];
    }
    setColsSel(proxima);
    setLinhasSel(null);
    setExtremo(null);
    const primeira = paged.find(Boolean);
    if (primeira) setFocusedCell({ rowId: getRowId(primeira), colId });
    scrollRef.current?.focus({ preventScroll: true });
  };

  /**
   * Clique na faixa de números (1.1.8): seleciona a linha inteira. Shift+clique
   * vai da âncora até ela; Ctrl+clique soma ou tira a linha da seleção. A
   * célula ativa vai para a primeira coluna da linha — é dela que o Ctrl+V cola.
   */
  const selecionarLinha = (
    rowId: string,
    e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean },
  ) => {
    const atual = linhasSel ?? [];
    let proxima: string[];
    if ((e.ctrlKey || e.metaKey) && atual.length) {
      proxima = atual.includes(rowId) ? atual.filter((x) => x !== rowId) : [...atual, rowId];
      if (!proxima.length) proxima = [rowId];
    } else if (e.shiftKey && ancoraLinhaRef.current) {
      proxima = idsEntre(ancoraLinhaRef.current, rowId);
    } else {
      proxima = [rowId];
      arrastandoLinhasRef.current = true;
    }
    if (!e.shiftKey) ancoraLinhaRef.current = rowId;
    setLinhasSel(proxima);
    setColsSel(null);
    setExtremo(null);
    const primeiraCol = columns[0];
    if (primeiraCol) setFocusedCell({ rowId, colId: focusedCell?.colId ?? primeiraCol.id });
    scrollRef.current?.focus({ preventScroll: true });
  };

  /** Arrastar na faixa de números: da âncora até a linha sob o mouse. */
  const estenderLinhasAte = (rowId: string) => {
    if (!ancoraLinhaRef.current) return;
    setLinhasSel(idsEntre(ancoraLinhaRef.current, rowId));
  };

  /** Ids das linhas da tela entre duas (inclusive), na ordem da tela. */
  const idsEntre = (a: string, b: string): string[] => {
    const ia = indiceDaLinha(a);
    const ib = indiceDaLinha(b);
    if (ia < 0 || ib < 0) return [b];
    const out: string[] = [];
    for (let i = Math.min(ia, ib); i <= Math.max(ia, ib); i++) {
      const r = paged[i];
      if (r) out.push(getRowId(r));
    }
    return out;
  };

  /** O "#" do canto: todas as linhas carregadas, todas as colunas. */
  const selecionarTodasAsLinhas = () => {
    const ids = paged.filter(Boolean).map((r) => getRowId(r));
    if (!ids.length) return;
    setLinhasSel(ids);
    setColsSel(null);
    setExtremo(null);
    ancoraLinhaRef.current = ids[0];
    if (!focusedCell && columns[0]) setFocusedCell({ rowId: ids[0], colId: columns[0].id });
    scrollRef.current?.focus({ preventScroll: true });
  };

  // ── Gravação em lote e desfazer ──

  const pagedRef = useRef(paged);
  pagedRef.current = paged;

  /**
   * Grava várias células. Marca todas como "salvando" até a grade recarregar
   * e devolve quantas ficaram de fora por conflito (outra pessoa gravou antes).
   */
  const gravarLote = async (cels: { rowId: string; colId: string; valor: string }[]) => {
    if (!cels.length) return 0;
    const chaves = cels.map((c) => chaveCelula(c.rowId, c.colId));
    setSalvando((s) => {
      const p = new Set(s);
      for (const k of chaves) p.add(k);
      return p;
    });
    const tarefa = (async () => {
      if (onCellsEdit) {
        const r = await onCellsEdit(
          cels.map((c) => ({ rowId: c.rowId, colId: c.colId, value: c.valor })),
        );
        return r?.conflitos ?? 0;
      }
      for (const c of cels) await onCellEdit?.(c.rowId, c.colId, c.valor);
      return 0;
    })();
    pendentesRef.current.add(tarefa);
    try {
      return await tarefa;
    } finally {
      pendentesRef.current.delete(tarefa);
      setSalvando((s) => {
        const p = new Set(s);
        for (const k of chaves) p.delete(k);
        return p;
      });
    }
  };

  const desfazerRef = useRef<AcaoDesfazivel[]>([]);
  const refazerRef = useRef<AcaoDesfazivel[]>([]);
  /** Avisa a tela que a pilha mudou — é o que o histórico da barra mostra. */
  const avisarPilha = () => {
    const resumo = (a: AcaoDesfazivel) => ({
      rotulo: a.rotulo,
      tipo: a.tipo ?? (a.celulas.length > 1 ? "colagem" : "edicao"),
      quando: a.quando ?? 0,
    });
    desfazer?.onPilhaChange?.({
      desfazer: [...desfazerRef.current].reverse().map(resumo),
      refazer: [...refazerRef.current].reverse().map(resumo),
    });
  };
  function registrarAcao(acao: AcaoDesfazivel) {
    if (!acao.celulas.length && !acao.linhas) return;
    acao.quando ??= Date.now();
    // O MESMO objeto, não uma cópia: é por ele que `eUltima` reconhece a ação.
    desfazerRef.current.push(acao);
    if (desfazerRef.current.length > LIMITE_DESFAZER) desfazerRef.current.shift();
    // Ação nova apaga o que havia para refazer — como no Excel.
    refazerRef.current = [];
    avisarPilha();
  }

  /**
   * Ctrl+Z / Ctrl+Y. Antes de regravar, confere célula a célula se ela ainda
   * tem o valor que a ação deixou: se outra pessoa (ou outra ação) mudou depois,
   * aquela célula é PULADA e o aviso diz quantas. Desfazer por cima do trabalho
   * de outra pessoa seria perder o trabalho dela em silêncio.
   */
  /** Um Ctrl+Z por vez: o segundo, apertado durante o primeiro, espera a vez. */
  const filaVoltarRef = useRef<Promise<unknown>>(Promise.resolve());
  const voltarAcao = (sentido: "desfazer" | "refazer"): Promise<boolean> => {
    const vez = filaVoltarRef.current.then(() => voltarAcaoAgora(sentido));
    filaVoltarRef.current = vez.catch(() => {});
    return vez;
  };
  /**
   * Desfazer limpa o que estava copiado (1.4.13, decisão do cliente): a moldura,
   * a barra de inserir e, pela tela, o botão Colar.
   */
  const limparCopia = () => {
    setCopiado(null);
    desfazer?.aoDesfazer?.();
  };
  const voltarAcaoAgora = async (sentido: "desfazer" | "refazer"): Promise<boolean> => {
    const de = sentido === "desfazer" ? desfazerRef : refazerRef;
    const para = sentido === "desfazer" ? refazerRef : desfazerRef;
    const acao = de.current.pop();
    if (!acao) {
      toast.info(sentido === "desfazer" ? "Não há o que desfazer." : "Não há o que refazer.");
      return false;
    }
    // A gravação que o Ctrl+Z quer desfazer pode ainda estar a caminho.
    if (pendentesRef.current.size) {
      await Promise.allSettled([...pendentesRef.current]);
      // A gravação termina com a recarga da linha, mas o React ainda precisa
      // REDESENHAR para `pagedRef` ter o valor novo — sem isto, a conferência
      // abaixo via a linha de antes e dizia "alterada por outra pessoa".
      // Dois quadros garantem o desenho; o limite cobre a aba em segundo
      // plano, onde o navegador não desenha.
      await Promise.race([
        new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
        new Promise<void>((r) => setTimeout(r, 500)),
      ]);
    }
    const verbo = sentido === "desfazer" ? "Desfeito" : "Refeito";
    const desfazerDeNovo = {
      label: sentido === "desfazer" ? "Refazer" : "Desfazer",
      onClick: () => void voltarAcao(sentido === "desfazer" ? "refazer" : "desfazer"),
    };

    // Linhas inteiras (1.1.11): quem grava é a tela.
    if (acao.linhas) {
      let r: { feito: boolean; aviso?: string };
      try {
        r = desfazer ? await desfazer.linhas(acao.linhas, sentido) : { feito: false };
      } catch (e) {
        console.error("[grade] falha ao voltar ação de linhas", e);
        toast.error(
          `Não foi possível ${sentido === "desfazer" ? "desfazer" : "refazer"}: ${acao.rotulo}.`,
        );
        r = { feito: false };
      }
      (r.feito ? para : de).current.push(acao);
      avisarPilha();
      if (r.feito && sentido === "desfazer") limparCopia();
      if (r.feito) {
        toast(`${verbo}: ${acao.rotulo}`, {
          description: r.aviso,
          duration: r.aviso ? 8000 : undefined,
          action: desfazerDeNovo,
        });
      }
      return r.feito;
    }

    const linhas = pagedRef.current;
    const gravar: { rowId: string; colId: string; valor: string }[] = [];
    let mudaram = 0;
    for (const c of acao.celulas) {
      const col = todasColunas.find((x) => x.id === c.colId);
      const row = linhas.find((r) => r && getRowId(r) === c.rowId);
      const esperado = sentido === "desfazer" ? c.depois : c.antes;
      const alvo = sentido === "desfazer" ? c.antes : c.depois;
      // Linha fora da tela (outra página): não há como conferir; a versão da
      // linha, no servidor, ainda recusa se alguém tiver gravado nela.
      if (col && row && !mesmoValor(col, valorDeGravacao(col, col.accessor(row)), esperado)) {
        mudaram++;
        continue;
      }
      gravar.push({ rowId: c.rowId, colId: c.colId, valor: alvo });
    }
    para.current.push(acao);
    avisarPilha();
    if (sentido === "desfazer") limparCopia();
    const primeira = acao.celulas[0];
    if (primeira) {
      setFocusedCell({ rowId: primeira.rowId, colId: primeira.colId });
      setExtremo(null);
      setColsSel(null);
      setLinhasSel(null);
    }
    toast(`${verbo}: ${acao.rotulo}`, { action: desfazerDeNovo });
    const conflitos = gravar.length ? await gravarLote(gravar) : 0;
    const fora = mudaram + conflitos;
    if (fora) {
      toast.warning(
        `${fora.toLocaleString("pt-BR")} de ${acao.celulas.length.toLocaleString("pt-BR")} ` +
          `célula(s) não foram ${sentido === "desfazer" ? "desfeitas" : "refeitas"}: ` +
          `foram alteradas depois por outra pessoa ou por outra ação.`,
      );
    }
    return true;
  };

  // A pilha vista de fora (1.1.11) — ver `desfazer` nas props. Atribuída a cada
  // render, como os outros refs de função daqui: as funções leem o estado atual.
  if (desfazer) {
    desfazer.controle.current = {
      registrar: registrarAcao,
      voltar: voltarAcao,
      desfazerAte: async (i: number) => {
        for (let k = 0; k <= i; k++) if (!(await voltarAcao("desfazer"))) break;
      },
      focar: () => scrollRef.current?.focus({ preventScroll: true }),
      eUltima: (acao) => desfazerRef.current[desfazerRef.current.length - 1] === acao,
    };
  }

  /**
   * Avisa quando a edição tirou a linha do filtro (1.1.8): ela some da grade, e
   * sem o aviso parece que a alteração "apagou" o conexo. O botão desfaz ESTA
   * edição — só se ela ainda for a última da pilha; se outra veio depois, o
   * Ctrl+Z normal é que decide a ordem.
   */
  const avisarSeSaiuDoFiltro = async (
    gravacao: Promise<unknown>,
    rowId: string,
    acao: AcaoDesfazivel,
  ) => {
    const antes = pagedRef.current;
    await gravacao.catch(() => {});
    // A gravação termina com a recarga, mas a página nova só chega à tela num
    // render seguinte — e é nela que se vê se a linha continua. Espera a página
    // TROCAR (até 5 s); uma espera fixa perdia a corrida às vezes.
    for (let i = 0; i < 50 && pagedRef.current === antes; i++) {
      await new Promise((r) => setTimeout(r, 100));
    }
    if (pagedRef.current === antes) return;
    if (pagedRef.current.some((r) => r && getRowId(r) === rowId)) return;
    toast.info(`O conexo ${rowId} não atende mais ao filtro e saiu da lista.`, {
      // Mais tempo que o padrão: é o tempo de a pessoa ler e decidir desfazer.
      duration: 10_000,
      action: {
        label: "Desfazer",
        onClick: () => {
          const pilha = desfazerRef.current;
          if (pilha[pilha.length - 1] !== acao) {
            toast.info("Houve outra alteração depois desta. Use Ctrl+Z para desfazer na ordem.");
            return;
          }
          void voltarAcao("desfazer");
        },
      },
    });
  };

  // ── Copiar e colar ──

  /** Matriz da seleção, para a área de transferência. */
  const copiarSelecao = (): string | null => {
    if (!faixa) return null;
    const matriz: string[][] = [];
    let semDados = 0;
    for (const r of linhasDaLista) {
      const row = paged[r];
      if (!row) {
        semDados++;
        matriz.push(faixa.cols.map(() => ""));
        continue;
      }
      matriz.push(
        faixa.cols.map((ci) =>
          textoParaCopiar(
            columns[ci].type,
            columns[ci].accessor(row),
            casasDoCampo(columns[ci].id),
          ),
        ),
      );
    }
    const primeira = paged[faixa.r0];
    const ultima = paged[faixa.r1];
    if (primeira && ultima) {
      setCopiado({
        rowIds: [getRowId(primeira), getRowId(ultima)],
        colIds: faixa.cols.map((ci) => columns[ci].id),
        linhas: faixa.linhaInteira
          ? linhasDaLista.flatMap((r) => (paged[r] ? [getRowId(paged[r] as T)] : []))
          : undefined,
      });
    }
    const n = matriz.length * faixa.cols.length;
    if (n > 1) toast.success(`${n.toLocaleString("pt-BR")} células copiadas.`);
    if (semDados) {
      toast.warning(
        `${semDados.toLocaleString("pt-BR")} linha(s) ainda não tinham carregado e foram copiadas em branco.`,
      );
    }
    return escreverTsv(matriz);
  };

  /** Pede confirmação dentro da página (o `confirm` do navegador trava a grade). */
  const [confirmacao, setConfirmacao] = useState<{
    titulo: string;
    texto: string;
    acao: string;
    onOk: () => void;
  } | null>(null);

  /**
   * Cola o texto da área de transferência a partir da seleção.
   *
   *  - um valor só, com várias células selecionadas: preenche a seleção toda;
   *  - colunas inteiras selecionadas: cola de cima para baixo, a partir da
   *    primeira linha da tela;
   *  - um bloco: a partir do canto de cima à esquerda da seleção.
   *
   * Célula calculada, só de leitura ou ocupada por outra pessoa é PULADA, e o
   * resumo diz quantas. Valor que não serve à coluna ("abc" num número) também.
   */
  const colarTexto = (texto: string) => {
    if (!faixa || !onCellEdit) return;
    const matriz = lerTsv(texto);
    if (!matriz.length) return;
    const alvos: { ri: number; ci: number; texto: string }[] = [];
    const umValor = matriz.length === 1 && matriz[0].length === 1;
    if (umValor) {
      for (const r of linhasDaLista)
        for (const ci of faixa.cols) alvos.push({ ri: r, ci, texto: matriz[0][0] });
    } else {
      // Linhas inteiras (1.1.8): cola a partir da PRIMEIRA linha selecionada,
      // uma linha copiada por linha da grade, coluna a coluna da esquerda.
      const r0 = faixa.colunaInteira ? 0 : faixa.r0;
      matriz.forEach((linha, i) =>
        linha.forEach((t, j) => {
          const ci =
            (faixa.colunaInteira || faixa.linhaInteira) && j < faixa.cols.length
              ? faixa.cols[j]
              : faixa.cols[0] + j;
          alvos.push({ ri: r0 + i, ci, texto: t });
        }),
      );
    }

    const celulas: CelulaAlterada[] = [];
    let leitura = 0;
    let ocupadas = 0;
    let foraDaTela = 0;
    const invalidas: string[] = [];
    for (const a of alvos) {
      const row = paged[a.ri];
      const col = columns[a.ci];
      if (!row || !col) {
        foraDaTela++;
        continue;
      }
      if (!col.editable || col.computed) {
        leitura++;
        continue;
      }
      const rid = getRowId(row);
      if (presenca?.donoDaCelula(rid, col.id)) {
        ocupadas++;
        continue;
      }
      const conv = converterColado(col, a.texto);
      if (!conv.ok) {
        invalidas.push(`${col.header}: ${conv.motivo}`);
        continue;
      }
      const antes = valorDeGravacao(col, col.accessor(row));
      // O que a célula vai mostrar (a máscara do CPF…): colar o mesmo CPF sem
      // pontos não é mudança, e é contra isto que o Ctrl+Z confere.
      const depois = textoGravado?.(col.id, conv.valor) ?? conv.valor;
      if (mesmoValor(col, antes, depois)) continue;
      celulas.push({ rowId: rid, colId: col.id, antes, depois });
    }

    const avisos = [
      leitura && `${leitura.toLocaleString("pt-BR")} em coluna calculada ou só de leitura`,
      ocupadas && `${ocupadas.toLocaleString("pt-BR")} sendo editada(s) por outra pessoa`,
      foraDaTela && `${foraDaTela.toLocaleString("pt-BR")} fora da grade`,
      invalidas.length &&
        `${invalidas.length.toLocaleString("pt-BR")} com valor que não serve à coluna (${invalidas[0]})`,
    ].filter(Boolean) as string[];

    if (!celulas.length) {
      toast.info(
        avisos.length
          ? `Nada foi colado: ${avisos.join("; ")}.`
          : "Nada foi colado: as células já tinham esses valores.",
      );
      return;
    }

    const colunas = new Set(celulas.map((c) => c.colId));
    const rotulo =
      celulas.length === 1
        ? `colagem em ${nomeDaColuna(celulas[0].colId)}`
        : `colagem de ${celulas.length.toLocaleString("pt-BR")} células em ${
            colunas.size === 1 ? nomeDaColuna([...colunas][0]) : `${colunas.size} colunas`
          }`;

    const executar = () => {
      registrarAcao({ tipo: "colagem", rotulo, celulas });
      void gravarLote(
        celulas.map((c) => ({ rowId: c.rowId, colId: c.colId, valor: c.depois })),
      ).then((conflitos) => {
        if (conflitos) {
          toast.warning(
            `${conflitos.toLocaleString("pt-BR")} célula(s) não foram gravadas: outra pessoa alterou a linha antes.`,
          );
        }
      });
      if (avisos.length) toast.info(`Ficaram de fora: ${avisos.join("; ")}.`);
    };

    // Acima de 100 células, confirma: um Ctrl+V na coluna errada não pode
    // reescrever mil linhas sem a pessoa ver o tamanho do que vai acontecer.
    if (celulas.length > 100) {
      setConfirmacao({
        titulo: `Colar em ${celulas.length.toLocaleString("pt-BR")} células?`,
        texto:
          `Vai gravar ${celulas.length.toLocaleString("pt-BR")} célula(s) em ` +
          `${[...colunas].map(nomeDaColuna).join(", ")}.` +
          (avisos.length ? ` Ficam de fora: ${avisos.join("; ")}.` : "") +
          " Colunas que pertencem a um cadastro (obra, contrato, pessoa) alteram o cadastro, e com ele todos os conexos que o usam. O Ctrl+Z desfaz a colagem inteira.",
        acao: "Colar",
        onOk: executar,
      });
      return;
    }
    executar();
  };

  // A área de transferência pelos EVENTOS do navegador, não pela API
  // `navigator.clipboard`: no cliente o sistema roda em http://servidor:3000,
  // fora de contexto seguro, onde a API não existe (a mesma armadilha do
  // `crypto.subtle`). Os eventos `copy` e `paste` funcionam em qualquer
  // endereço — e o `paste` é o único jeito de LER o que veio do Excel.
  const copiaForcadaRef = useRef(false);
  const copiarRef = useRef(copiarSelecao);
  copiarRef.current = copiarSelecao;
  const colarRef = useRef(colarTexto);
  colarRef.current = colarTexto;
  useEffect(() => {
    if (!modoPlanilha) return;
    const naGrade = () => {
      const a = document.activeElement as HTMLElement | null;
      if (!a || !scrollRef.current?.contains(a)) return false;
      return !a.closest("input, textarea, select, [contenteditable]");
    };
    const aoCopiar = (e: ClipboardEvent) => {
      const forcada = copiaForcadaRef.current;
      copiaForcadaRef.current = false;
      if (!forcada && (!naGrade() || edicaoRef.current)) return;
      const tsv = copiarRef.current();
      if (tsv == null || !e.clipboardData) return;
      e.clipboardData.setData("text/plain", tsv);
      e.preventDefault();
    };
    const aoColar = (e: ClipboardEvent) => {
      if (!naGrade() || edicaoRef.current) return;
      const t = e.clipboardData?.getData("text/plain");
      if (t == null) return;
      e.preventDefault();
      colarRef.current(t);
    };
    document.addEventListener("copy", aoCopiar);
    document.addEventListener("paste", aoColar);
    return () => {
      document.removeEventListener("copy", aoCopiar);
      document.removeEventListener("paste", aoColar);
    };
  }, [modoPlanilha]);

  /**
   * Colar as linhas copiadas como conexos NOVOS (1.1.11). Só linhas INTEIRAS
   * copiadas da própria grade: a cópia leva todos os campos do conexo, até os
   * das colunas ocultas, e um pedaço de linha não diria qual conexo duplicar.
   */
  const colarComoNovas = () => {
    if (!onColarComoNovas) return;
    const ids = copiado?.linhas;
    if (!ids?.length) {
      toast.info(
        "Para colar como novas linhas, copie linhas inteiras: clique no número da linha (Shift+clique para várias) e use Ctrl+C.",
      );
      return;
    }
    void onColarComoNovas(ids, ids[ids.length - 1]);
  };

  /** Copiar pelo menu do botão direito: dispara o mesmo evento `copy`. */
  const copiarPeloMenu = () => {
    copiaForcadaRef.current = true;
    try {
      if (!document.execCommand("copy")) copiaForcadaRef.current = false;
    } catch {
      copiaForcadaRef.current = false;
    }
  };

  // ── Menu do botão direito ──
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    tipo: "coluna" | "celula";
    /** Célula do clique (só no tipo "celula"), para `acoesDaCelula`. */
    rowId?: string;
    colId?: string;
  } | null>(null);
  useEffect(() => {
    if (!menu) return;
    const fechar = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return;
      if (e.type === "pointerdown" && (e.target as HTMLElement).closest("[data-menu-grade]"))
        return;
      setMenu(null);
    };
    window.addEventListener("pointerdown", fechar, true);
    window.addEventListener("keydown", fechar, true);
    window.addEventListener("resize", fechar);
    // A RODA do mouse, e não o evento `scroll`: a grade rola sozinha logo
    // depois do botão direito (o cartão de origem da coluna, o ajuste da
    // célula selecionada), e o `scroll` fechava o menu no mesmo instante.
    scrollRef.current?.addEventListener("wheel", fechar, { passive: true });
    const el = scrollRef.current;
    return () => {
      window.removeEventListener("pointerdown", fechar, true);
      window.removeEventListener("keydown", fechar, true);
      window.removeEventListener("resize", fechar);
      el?.removeEventListener("wheel", fechar);
    };
  }, [menu]);

  /** Colunas selecionadas no cabeçalho (ou a da célula ativa). */
  const colunasDoMenu = (): string[] =>
    colsSel?.length ? colsSel : focusedCell ? [focusedCell.colId] : [];

  /**
   * Ocultas que o "Reexibir" do menu traz de volta: as que estão ENTRE as
   * colunas selecionadas, ou logo ao lado delas — o gesto do Excel de
   * selecionar as vizinhas e reexibir.
   */
  const ocultasDoMenu = (): string[] => {
    const sel = colunasDoMenu();
    if (!sel.length || !ocultasSet.size) return [];
    const idx = sel.map((id) => todasColunas.findIndex((c) => c.id === id)).filter((i) => i >= 0);
    if (!idx.length) return [];
    const min = Math.min(...idx);
    const max = Math.max(...idx);
    const entre = todasColunas.slice(min, max + 1).filter((c) => ocultasSet.has(c.id));
    if (entre.length) return entre.map((c) => c.id);
    const vizinhas: string[] = [];
    for (let i = min - 1; i >= 0 && ocultasSet.has(todasColunas[i].id); i--)
      vizinhas.push(todasColunas[i].id);
    for (let i = max + 1; i < todasColunas.length && ocultasSet.has(todasColunas[i].id); i++)
      vizinhas.push(todasColunas[i].id);
    return vizinhas;
  };

  const ocultarSelecionadas = () => {
    if (!onOcultasChange) return;
    const sel = colunasDoMenu();
    // Esconder TODAS deixaria a grade sem coluna para clicar e reexibir.
    if (sel.length >= columns.length) {
      toast.info("Deixe ao menos uma coluna visível.");
      return;
    }
    onOcultasChange([...new Set([...(ocultas ?? []), ...sel])]);
    setColsSel(null);
    setLinhasSel(null);
    setExtremo(null);
  };

  /** Abre o filtro de uma coluna (pela etiqueta acima da grade ou pelo menu). */
  const [filtroAberto, setFiltroAberto] = useState<string | null>(null);
  const abrirFiltro = (colId: string) => {
    const th = headRowRef.current?.querySelector<HTMLElement>(
      `th[data-col-id="${CSS.escape(colId)}"]`,
    );
    if (!th) return;
    th.scrollIntoView({ block: "nearest", inline: "nearest" });
    // Um quadro para a rolagem assentar antes de o painel se ancorar no funil.
    requestAnimationFrame(() => setFiltroAberto(colId));
  };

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
    const ctrl = e.ctrlKey || e.metaKey;
    const tecla = e.key.toLowerCase();
    // Desfazer / refazer (1.1.7). Ctrl+Y e Ctrl+Shift+Z, como no Excel.
    if (ctrl && tecla === "z") {
      e.preventDefault();
      void voltarAcao(e.shiftKey ? "refazer" : "desfazer");
      return true;
    }
    if (ctrl && tecla === "y") {
      e.preventDefault();
      void voltarAcao("refazer");
      return true;
    }
    // Ctrl+Shift+V: as linhas copiadas viram conexos NOVOS (1.1.11). Cancelar
    // a tecla impede o `paste` do navegador — que colaria por cima.
    if (ctrl && e.shiftKey && tecla === "v" && onColarComoNovas) {
      e.preventDefault();
      colarComoNovas();
      return true;
    }
    // Ctrl+A: a grade inteira carregada.
    if (ctrl && tecla === "a") {
      e.preventDefault();
      setColsSel(columns.map((c) => c.id));
      setLinhasSel(null);
      setExtremo(null);
      return true;
    }
    if (e.key === "Escape") {
      setCopiado(null);
      setExtremo(null);
      setColsSel(null);
      setLinhasSel(null);
      return true;
    }
    // Shift+Espaço: a linha inteira da célula ativa, como no Excel (1.1.8).
    if (e.shiftKey && !ctrl && e.key === " ") {
      e.preventDefault();
      selecionarLinha(focusedCell.rowId, { ctrlKey: false, metaKey: false, shiftKey: false });
      arrastandoLinhasRef.current = false;
      return true;
    }
    const ri = indiceDaLinha(focusedCell.rowId);
    const ci = columns.findIndex((c) => c.id === focusedCell.colId);
    if (ri < 0 || ci < 0) return false;
    const ultimaLinha = paged.length - 1;
    const ultimaCol = columns.length - 1;
    // Shift + seta/Home/End/PageUp/PageDown estende a seleção a partir do
    // canto que já andou (o `extremo`), não da célula ativa.
    const estende =
      e.shiftKey &&
      [
        "ArrowUp",
        "ArrowDown",
        "ArrowLeft",
        "ArrowRight",
        "Home",
        "End",
        "PageUp",
        "PageDown",
      ].includes(e.key);
    const base: [number, number] = (() => {
      if (!estende || !extremo) return [ri, ci];
      const r = indiceDaLinha(extremo.rowId);
      const c = columns.findIndex((x) => x.id === extremo.colId);
      return r >= 0 && c >= 0 ? [r, c] : [ri, ci];
    })();
    let destino: [number, number];
    const [br, bc] = base;
    switch (e.key) {
      case "ArrowUp":
        destino = [ctrl ? 0 : br - 1, bc];
        break;
      case "ArrowDown":
        destino = [ctrl ? ultimaLinha : br + 1, bc];
        break;
      case "ArrowLeft":
        destino = [br, ctrl ? 0 : bc - 1];
        break;
      case "ArrowRight":
        destino = [br, ctrl ? ultimaCol : bc + 1];
        break;
      case "Tab":
        destino = [ri, ci + (e.shiftKey ? -1 : 1)];
        break;
      case "Enter":
        destino = [ri + (e.shiftKey ? -1 : 1), ci];
        break;
      case "Home":
        destino = ctrl ? [0, 0] : [br, 0];
        break;
      case "End":
        destino = ctrl ? [ultimaLinha, ultimaCol] : [br, ultimaCol];
        break;
      case "PageUp":
        destino = [br - linhasPorTela(), bc];
        break;
      case "PageDown":
        destino = [br + linhasPorTela(), bc];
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
    if (estende) estender(destino[0], destino[1]);
    else selecionar(destino[0], destino[1]);
    return true;
  }

  function handleTableKeyDown(e: React.KeyboardEvent) {
    if (teclaDePlanilha(e)) return;
    // No modo planilha, Ctrl+C / Ctrl+V seguem para os eventos `copy` e
    // `paste` do navegador (ver acima). Um `preventDefault` aqui os cancelaria.
    if (modoPlanilha) return;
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
        ? valorCompleto(col.type, raw, casasDoCampo(col.id))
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
      {/* FILTROS E OCULTAS (1.1.7): cada filtro vira uma etiqueta que diz O
          QUE está filtrado — o funil no cabeçalho diz ONDE. Clicar na etiqueta
          abre o filtro da coluna; o ✕ tira só aquele filtro. */}
      {(filtrosAtivos.length > 0 || (ocultas?.length ?? 0) > 0) && (
        <div
          className="flex shrink-0 flex-wrap items-center gap-1.5 rounded-[10px] border border-[var(--vidro-borda)] bg-[var(--vidro-cartao)] px-2 py-1 text-[11px]"
          data-barra-filtros
        >
          {filtrosAtivos.map(({ col, f, visivel }) => (
            <span
              key={col.id}
              className="inline-flex max-w-[28rem] items-center gap-1 rounded-full bg-primary/10 py-0.5 pr-0.5 pl-2 font-medium text-primary"
              data-etiqueta-filtro={col.id}
            >
              <Filter className="h-3 w-3 shrink-0 fill-current" />
              <button
                type="button"
                className="min-w-0 truncate hover:underline disabled:no-underline"
                title={
                  visivel
                    ? `${resumoDoFiltro(col, f)} — clique para alterar`
                    : `${resumoDoFiltro(col, f)} — a coluna está oculta`
                }
                disabled={!visivel}
                onClick={() => abrirFiltro(col.id)}
              >
                {resumoDoFiltro(col, f)}
              </button>
              <button
                type="button"
                className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-background/80 text-muted-foreground hover:text-foreground"
                aria-label={`Tirar o filtro de ${col.header}`}
                onClick={() => {
                  setFilters((p) => ({ ...p, [col.id]: undefined }));
                  setPage(0);
                }}
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </span>
          ))}
          {(ocultas?.length ?? 0) > 0 && (
            <span
              className="inline-flex items-center gap-1 rounded-full bg-muted py-0.5 pr-1 pl-2 text-muted-foreground"
              title={(ocultas ?? []).map(nomeDaColuna).join(", ")}
              data-etiqueta-ocultas
            >
              <EyeOff className="h-3 w-3" />
              {ocultas!.length === 1
                ? "1 coluna oculta por você"
                : `${ocultas!.length} colunas ocultas por você`}
              <button
                type="button"
                className="ml-1 rounded-full px-1.5 font-medium text-primary hover:underline"
                onClick={() => onOcultasChange?.([])}
              >
                Reexibir todas
              </button>
            </span>
          )}
          {filtrosAtivos.length > 1 && (
            <button
              type="button"
              className="ml-auto rounded-full px-2 py-0.5 font-medium text-muted-foreground hover:text-foreground"
              onClick={() => {
                setFilters({});
                setPage(0);
              }}
            >
              Limpar todos os filtros
            </button>
          )}
        </div>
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
            // Arrastar para selecionar não pode virar seleção de TEXTO.
            modoPlanilha && "select-none",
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
              {comNumeracao && (
                <th
                  className="sticky left-0 z-10 cursor-pointer border-b px-1 py-1 text-center text-[10px] font-normal text-muted-foreground select-none"
                  style={{
                    width: LARGURA_NUMERO,
                    minWidth: LARGURA_NUMERO,
                    background: fundoFixo("var(--vidro-cabecalho-fixo)"),
                  }}
                  title="Selecionar todas as linhas da tela (Ctrl+A)"
                  data-canto-numeracao
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    selecionarTodasAsLinhas();
                  }}
                >
                  #
                </th>
              )}
              {selectionEnabled && (
                <th
                  className="sticky z-10 border-b px-[5px] py-1"
                  style={{
                    left: comNumeracao ? LARGURA_NUMERO : 0,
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
              {colsWithSticky.map(({ col, left }, ci) => {
                // Coluna com filtro (1.1.7): fundo, sublinhado e funil cheio
                // com o número de condições — antes só o funil de 12px mudava
                // de cor, e passava despercebido.
                const filtrada = !!filters[col.id];
                // Coluna inteira selecionada (clique no cabeçalho), ou coluna
                // que a seleção de células atravessa — o Excel acende as duas.
                const inteira = !!colsSel?.includes(col.id);
                const cruzada = !inteira && totalNaFaixa > 1 && colsDaFaixa.has(ci);
                const tom = inteira
                  ? "var(--primary) 22%"
                  : filtrada
                    ? "var(--primary) 12%"
                    : cruzada
                      ? "var(--primary) 7%"
                      : dragOverCol === col.id && dragColRef.current !== col.id
                        ? "var(--primary) 10%"
                        : false;
                const ocultasAqui = marcasOcultas.antes.get(col.id);
                const ocultasNoFim =
                  ci === columns.length - 1 && marcasOcultas.fim.length ? marcasOcultas.fim : null;
                return (
                  <th
                    key={col.id}
                    className={cn(
                      "group/cab relative border-b px-[5px] py-1 text-left font-medium text-muted-foreground select-none transition-colors",
                      col.sticky && "sticky z-10",
                      onColumnReorder && !col.sticky && "cursor-grab active:cursor-grabbing",
                      filtrada && "text-primary shadow-[inset_0_-2px_0_var(--primary)]",
                      inteira && "text-foreground",
                    )}
                    data-col-id={col.id}
                    data-coluna-filtrada={filtrada ? "1" : undefined}
                    data-coluna-selecionada={inteira ? "1" : undefined}
                    onContextMenu={
                      modoPlanilha
                        ? (e) => {
                            e.preventDefault();
                            if (!colsSel?.includes(col.id))
                              selecionarColuna(col.id, {
                                ctrlKey: false,
                                metaKey: false,
                                shiftKey: false,
                              });
                            setMenu({ x: e.clientX, y: e.clientY, tipo: "coluna" });
                          }
                        : undefined
                    }
                    style={{
                      // Largura arrastada pelo usuário vira medida EXATA (min =
                      // width = max): só assim a coluna para de crescer com o
                      // conteúdo e obedece ao que foi arrastado.
                      minWidth: larguraDe(col),
                      width: temLarguraManual(col) ? larguraDe(col) : col.grow ? "100%" : undefined,
                      maxWidth: temLarguraManual(col) ? larguraDe(col) : undefined,
                      left: stickyLeft(left),
                      // Sempre OPACO e por `style` (ver `fundoFixo`): o cabeçalho é
                      // fixo e as linhas rolam por baixo dele.
                      background:
                        col.sticky || tom
                          ? fundoFixo("var(--vidro-cabecalho-fixo)", tom)
                          : undefined,
                    }}
                    onPointerDown={(e) => {
                      // Só arrasta colunas não-fixas, com botão esquerdo e quando o
                      // gesto NÃO começa sobre um botão (ex.: filtro/ordenar fica em
                      // <span>, não em <button>).
                      if (!onColumnReorder || col.sticky || e.button !== 0) return;
                      if ((e.target as HTMLElement).closest("button")) return;
                      dragColRef.current = col.id;
                      dragStartXRef.current = e.clientX;
                      draggingRef.current = false;
                      // A captura do ponteiro só começa quando o gesto VIRA
                      // arrasto (ver `onPointerMove`). Capturar já aqui fazia o
                      // clique cair no <th>, e não no rótulo — e o clique que
                      // seleciona a coluna (1.1.7) nunca chegava a ele.
                    }}
                    onPointerMove={(e) => {
                      if (!onColumnReorder || dragColRef.current == null) return;
                      if (!draggingRef.current) {
                        if (Math.abs(e.clientX - dragStartXRef.current) < 5) return;
                        draggingRef.current = true; // virou arrasto
                        // Daqui em diante, move/up chegam mesmo fora da célula.
                        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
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
                        onClick={(e) => {
                          // Suprime o clique que o navegador dispara logo após
                          // concluir um arrasto de reordenação.
                          if (didDragRef.current) {
                            didDragRef.current = false;
                            return;
                          }
                          // Modo planilha (1.1.7): o clique SELECIONA a coluna,
                          // como no Excel. Ordenar foi para a setinha ao lado.
                          if (modoPlanilha) {
                            selecionarColuna(col.id, e);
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
                          if (modoPlanilha) {
                            selecionarColuna(col.id, e);
                            return;
                          }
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
                                    Clique numa célula desta coluna para ver o cálculo com os
                                    números da linha.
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
                                  <p className="text-sm leading-tight font-semibold">
                                    {col.header}
                                  </p>
                                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                                    Origem do dado
                                  </p>
                                </div>
                              </div>
                              <p className="px-3.5 py-2.5 leading-snug">{col.origem}</p>
                            </HoverCardContent>
                          </HoverCard>
                        )}
                        {!modoPlanilha && sort.id === col.id && sort.dir === "asc" && (
                          <ArrowUp className="shrink-0 h-3 w-3" />
                        )}
                        {!modoPlanilha && sort.id === col.id && sort.dir === "desc" && (
                          <ArrowDown className="shrink-0 h-3 w-3" />
                        )}
                      </span>
                      {modoPlanilha && (
                        // ORDENAR no modo planilha: setinha que aparece ao
                        // passar o mouse e fica fixa com a coluna ordenada.
                        // Mesmo ciclo do clique de antes: crescente → decrescente
                        // → sem ordem.
                        <button
                          type="button"
                          className={cn(
                            "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded hover:bg-muted",
                            sort.id === col.id && sort.dir
                              ? "text-primary"
                              : "opacity-0 group-hover/cab:opacity-100 focus-visible:opacity-100",
                          )}
                          aria-label={
                            sort.id === col.id && sort.dir === "asc"
                              ? `${col.header}: ordenado crescente. Clique para decrescente`
                              : sort.id === col.id && sort.dir === "desc"
                                ? `${col.header}: ordenado decrescente. Clique para tirar a ordem`
                                : `Ordenar por ${col.header}`
                          }
                          title="Ordenar"
                          data-ordenar-coluna={col.id}
                          onClick={() =>
                            setSort((prev) => {
                              if (prev.id !== col.id) return { id: col.id, dir: "asc" };
                              if (prev.dir === "asc") return { id: col.id, dir: "desc" };
                              return { id: "", dir: null };
                            })
                          }
                        >
                          {sort.id === col.id && sort.dir === "asc" ? (
                            <ArrowUp className="h-3 w-3" />
                          ) : sort.id === col.id && sort.dir === "desc" ? (
                            <ArrowDown className="h-3 w-3" />
                          ) : (
                            <ArrowUpDown className="h-3 w-3" />
                          )}
                        </button>
                      )}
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
                        carregarValores={
                          carregarValores
                            ? (busca, previa, offset) =>
                                carregarValores(col.id, busca, previa, offset)
                            : undefined
                        }
                        aberto={filtroAberto === col.id}
                        onAbertoChange={(o) => setFiltroAberto(o ? col.id : null)}
                      />
                    </div>

                    {/* COLUNAS OCULTAS POR VOCÊ (1.1.7): a faixa dupla na borda
                      esquerda diz que há colunas escondidas ali, e o clique as
                      traz de volta — como a linha dupla do Excel. */}
                    {ocultasAqui && (
                      <button
                        type="button"
                        className="absolute top-0 -left-[3px] z-30 h-full w-[6px] cursor-pointer bg-[repeating-linear-gradient(90deg,var(--primary)_0_1.5px,transparent_1.5px_3.5px)] opacity-70 hover:opacity-100"
                        title={`${ocultasAqui.length} coluna(s) oculta(s) aqui: ${ocultasAqui.map(nomeDaColuna).join(", ")}. Clique para reexibir.`}
                        aria-label={`Reexibir ${ocultasAqui.length} coluna(s) oculta(s)`}
                        data-marca-ocultas
                        onClick={(e) => {
                          e.stopPropagation();
                          reexibir(ocultasAqui);
                        }}
                      />
                    )}
                    {ocultasNoFim && (
                      <button
                        type="button"
                        className="absolute top-0 right-1.5 z-30 h-full w-[6px] cursor-pointer bg-[repeating-linear-gradient(90deg,var(--primary)_0_1.5px,transparent_1.5px_3.5px)] opacity-70 hover:opacity-100"
                        title={`${ocultasNoFim.length} coluna(s) oculta(s) depois desta: ${ocultasNoFim.map(nomeDaColuna).join(", ")}. Clique para reexibir.`}
                        aria-label={`Reexibir ${ocultasNoFim.length} coluna(s) oculta(s)`}
                        data-marca-ocultas
                        onClick={(e) => {
                          e.stopPropagation();
                          reexibir(ocultasNoFim);
                        }}
                      />
                    )}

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
                );
              })}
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
              // A mesma linha pode vir em dois blocos do modo "Todos" se a base
              // mudar entre um pedido e outro. Chave repetida faz o React deixar
              // linhas órfãs na tela, que ficam mesmo depois de um novo filtro.
              const chaveDaLinha = chavesDaJanela.has(rid) ? `${rid}#${idx}` : rid;
              chavesDaJanela.add(rid);
              const isSelected = selected?.has(rid);
              // Linha inteira selecionada pela faixa de números (1.1.8), ou
              // linha que a seleção atravessa — o Excel acende o número das duas.
              const linhaInteira = !!faixa?.linhaInteira && linhasDaFaixa.has(idx);
              const naLinhaDaFaixa = !linhaInteira && totalNaFaixa > 1 && linhasDaFaixa.has(idx);
              const marca = marcaDaLinha?.(rid) ?? null;
              const tomMarca = marca ? TOM_DA_MARCA[marca] : null;
              return (
                <tr
                  key={chaveDaLinha}
                  data-index={vi.index}
                  data-marca-linha={marca ?? undefined}
                  ref={rowVirtualizer.measureElement}
                  className={cn(
                    "border-b border-[color-mix(in_oklch,var(--border)_45%,transparent)] transition-colors duration-700 hover:bg-muted/40",
                    idx % 2 === 1 && "bg-[var(--vidro-zebra)]",
                    onRowClick && "cursor-pointer",
                    isSelected && "bg-primary/5",
                  )}
                  style={
                    tomMarca
                      ? { background: `color-mix(in srgb, ${tomMarca} 16%, transparent)` }
                      : undefined
                  }
                  title={
                    marca === "novo"
                      ? "Conexo incluído agora (Ctrl+Z desfaz)"
                      : marca === "restaurado"
                        ? "Conexo restaurado agora"
                        : undefined
                  }
                  onClick={() => onRowClick?.(row)}
                >
                  {comNumeracao && (
                    <td
                      className={cn(
                        "sticky left-0 z-[1] cursor-pointer px-1 py-0 text-center align-middle font-mono text-[10px] tabular-nums select-none",
                        linhaInteira
                          ? "font-semibold text-primary-foreground"
                          : "text-muted-foreground",
                      )}
                      data-fixa="1"
                      data-numero-linha={rid}
                      title="Selecionar a linha (Shift: um bloco; Ctrl: somar linhas)"
                      style={{
                        left: 0,
                        width: LARGURA_NUMERO,
                        minWidth: LARGURA_NUMERO,
                        background: linhaInteira
                          ? "var(--primary)"
                          : naLinhaDaFaixa || !tomMarca
                            ? fundoFixo("var(--muted)", naLinhaDaFaixa && "var(--primary) 18%")
                            : fundoMarcado("var(--muted)", tomMarca, 45),
                        // A faixa de 3 px à esquerda diz "esta é nova" mesmo
                        // com a linha selecionada por cima.
                        boxShadow: tomMarca ? `inset 3px 0 0 ${tomMarca}` : undefined,
                      }}
                      onClick={(e) => e.stopPropagation()}
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        selecionarLinha(rid, e);
                      }}
                      onPointerEnter={(e) => {
                        if (!arrastandoLinhasRef.current || e.buttons !== 1) return;
                        estenderLinhasAte(rid);
                      }}
                    >
                      {(safePage * pageSize + idx + 1).toLocaleString("pt-BR")}
                    </td>
                  )}
                  {selectionEnabled && (
                    <td
                      className={cn("sticky z-[1] px-[5px] py-0 align-middle")}
                      data-fixa="1"
                      style={{
                        left: comNumeracao ? LARGURA_NUMERO : 0,
                        width: LARGURA_SELECAO,
                        minWidth: LARGURA_SELECAO,
                        background:
                          tomMarca && !isSelected
                            ? fundoMarcado("var(--card)", tomMarca, 16)
                            : fundoFixo("var(--card)", isSelected && "var(--primary) 5%"),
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
                  {colsWithSticky.map(({ col, left }, ci) => {
                    const v = col.accessor(row);
                    // Na seleção de intervalo (1.1.7) — a célula ativa fica de
                    // fora do tom, como no Excel: ela tem o anel.
                    const naSelecao = naFaixa(idx, ci);
                    const moldura = sombraDaMoldura(idx, ci);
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
                          naSelecao && !isFocused && !col.sticky && "bg-primary/10",
                        )}
                        data-na-selecao={naSelecao ? "1" : undefined}
                        // O nome só aparece quando se PERGUNTA (passar o
                        // mouse): na célula fica apenas a borda fina. No modo
                        // planilha a dica traz também o valor com todas as
                        // casas — a célula mostra o arredondado.
                        title={
                          [
                            modoPlanilha && isNumeric
                              ? valorCompleto(col.type, v, casasDoCampo(col.id))
                              : "",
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
                            ? tomMarca && !(naSelecao && !isFocused) && !isSalvando && !isSelected
                              ? fundoMarcado("var(--card)", tomMarca, 16)
                              : fundoFixo(
                                  "var(--card)",
                                  naSelecao && !isFocused
                                    ? "var(--primary) 10%"
                                    : (isSalvando || isSelected) && "var(--primary) 5%",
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
                          // A moldura do bloco copiado também é sombra por
                          // dentro, e soma com a de quem ocupa a célula.
                          ...(ocupante || moldura
                            ? {
                                boxShadow: [
                                  ocupante
                                    ? `inset 0 0 0 1px ${presenca!.corDe(ocupante.userId)}`
                                    : "",
                                  moldura ?? "",
                                ]
                                  .filter(Boolean)
                                  .join(", "),
                              }
                            : null),
                        }}
                        onPointerDown={
                          modoPlanilha
                            ? (e) => {
                                if (e.button !== 0 || isEditing) return;
                                // Shift+clique estende a seleção a partir da
                                // célula ativa; o clique simples começa outra
                                // e, arrastando, ela cresce até onde o mouse for.
                                if (e.shiftKey && focusedCell) {
                                  setColsSel(null);
                                  setLinhasSel(null);
                                  setExtremo({ rowId: rid, colId: col.id });
                                  return;
                                }
                                setFocusedCell({ rowId: rid, colId: col.id });
                                setExtremo(null);
                                setColsSel(null);
                                setLinhasSel(null);
                                arrastandoSelRef.current = true;
                              }
                            : undefined
                        }
                        onPointerEnter={
                          modoPlanilha
                            ? (e) => {
                                if (!arrastandoSelRef.current || e.buttons !== 1) return;
                                setExtremo({ rowId: rid, colId: col.id });
                              }
                            : undefined
                        }
                        onContextMenu={
                          modoPlanilha
                            ? (e) => {
                                e.preventDefault();
                                // Botão direito FORA da seleção seleciona a
                                // célula; dentro, mantém a seleção para copiar.
                                if (!naSelecao && !isFocused) {
                                  setFocusedCell({ rowId: rid, colId: col.id });
                                  setExtremo(null);
                                  setColsSel(null);
                                  setLinhasSel(null);
                                }
                                scrollRef.current?.focus({ preventScroll: true });
                                setMenu({
                                  x: e.clientX,
                                  y: e.clientY,
                                  tipo: "celula",
                                  rowId: rid,
                                  colId: col.id,
                                });
                              }
                            : undefined
                        }
                        onClick={(e) => {
                          // Modo planilha: o clique só SELECIONA (quem selecionou
                          // foi o `pointerdown`, que conhece o Shift). Editar é
                          // duplo clique, F2 ou a barra de valor.
                          if (modoPlanilha) {
                            e.stopPropagation();
                            return;
                          }
                          setFocusedCell({ rowId: rid, colId: col.id });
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
                            onIncluir={
                              col.incluirOpcao
                                ? (texto) => {
                                    const rid = edicaoRef.current?.rowId;
                                    fecharEdicao(false);
                                    if (rid) col.incluirOpcao!.aoIncluir(texto, rid);
                                  }
                                : undefined
                            }
                            onCorrigir={
                              col.corrigirOpcao
                                ? (texto) => {
                                    const rid = edicaoRef.current?.rowId;
                                    fecharEdicao(false);
                                    if (rid) col.corrigirOpcao!.aoCorrigir(texto, rid);
                                  }
                                : undefined
                            }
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
                {/* "Totais" mora nas faixas da esquerda (# e seleção) quando há
                    espaço nelas. Até a 1.1.14 ele ocupava SEMPRE a primeira
                    coluna — na grade de Conexos, o ID —, e o total que se
                    pedisse para ela era calculado e nunca aparecia (1.1.15). */}
                {larguraFaixas > 0 && (
                  <td
                    colSpan={(comNumeracao ? 1 : 0) + (selectionEnabled ? 1 : 0)}
                    className="sticky left-0 z-[1] overflow-hidden px-2 py-1.5"
                    style={{
                      left: 0,
                      width: larguraFaixas,
                      minWidth: larguraFaixas,
                      background: fundoFixo("var(--muted)"),
                    }}
                  >
                    {rotuloNasFaixas && (
                      <span className="text-xs text-muted-foreground">Totais</span>
                    )}
                  </td>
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
                    {i === 0 && !rotuloNasFaixas && !totalizadas[col.id] ? (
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
      <div className="vidro flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-[14px] bg-[var(--vidro-controle)] px-2 py-[3px] text-xs">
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
                className="h-6 px-2 text-xs"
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

          {/* Barra de status da seleção, como a do Excel (1.1.7). */}
          {estatisticas && (
            <span className="tabular-nums text-muted-foreground" data-status-selecao>
              Contagem:{" "}
              <b className="text-foreground">{estatisticas.contagem.toLocaleString("pt-BR")}</b>
              {estatisticas.numeros > 0 && (
                <>
                  {" · "}Soma:{" "}
                  <b className="text-foreground">
                    {estatisticas.soma.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}
                  </b>
                  {" · "}Média:{" "}
                  <b className="text-foreground">
                    {estatisticas.media.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}
                  </b>
                </>
              )}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {Object.values(filters).some(Boolean) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setFilters({})}
              className="h-6 px-2 text-xs"
            >
              <X className="mr-1 h-3 w-3" /> Limpar filtros
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            className="h-6"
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
            className="h-6"
            disabled={safePage >= totalPages - 1}
            onClick={() => setPage(safePage + 1)}
          >
            Próxima
          </Button>
        </div>
      </div>

      {/* MENU DO BOTÃO DIREITO (1.1.7). Fixo na posição do clique e preso
          dentro da janela. */}
      {menu && (
        <div
          role="menu"
          data-menu-grade
          className="fixed z-50 w-60 rounded-lg border bg-popover p-1 text-xs text-popover-foreground shadow-lg"
          style={{
            left: Math.min(menu.x, window.innerWidth - 248),
            top: Math.max(
              8,
              Math.min(menu.y, window.innerHeight - (menu.tipo === "celula" ? 420 : 320)),
            ),
          }}
          onContextMenu={(e) => e.preventDefault()}
        >
          {(() => {
            const item = (
              rotulo: React.ReactNode,
              acao: (() => void) | null,
              atalho?: string,
              icone?: React.ReactNode,
            ) => (
              <button
                type="button"
                role="menuitem"
                disabled={!acao}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-muted disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent"
                onClick={() => {
                  setMenu(null);
                  acao?.();
                }}
              >
                <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center text-muted-foreground">
                  {icone}
                </span>
                <span className="flex-1">{rotulo}</span>
                {atalho && (
                  <span className="font-mono text-[10px] text-muted-foreground">{atalho}</span>
                )}
              </button>
            );
            const sep = <div className="my-1 border-t" />;
            const sel = colunasDoMenu();
            const voltar = ocultasDoMenu();
            const colUnica = sel.length === 1 ? sel[0] : null;
            const linhaDoMenu =
              menu.tipo === "celula" && menu.rowId
                ? paged.find((r) => r && getRowId(r) === menu.rowId)
                : undefined;
            const extras =
              linhaDoMenu && menu.colId && modoPlanilha?.acoesDaCelula
                ? modoPlanilha.acoesDaCelula(linhaDoMenu, menu.colId)
                : [];
            return (
              <>
                {extras.length > 0 && (
                  <>
                    {extras.map((a, i) => (
                      <Fragment key={i}>{item(a.rotulo, a.acao, undefined, a.icone)}</Fragment>
                    ))}
                    {sep}
                  </>
                )}
                {item("Copiar", copiarPeloMenu, "Ctrl+C", <Copy className="h-3 w-3" />)}
                {item(
                  <span>
                    Colar <span className="text-muted-foreground">(use o teclado)</span>
                  </span>,
                  null,
                  "Ctrl+V",
                )}
                {onColarComoNovas &&
                  item(
                    copiado?.linhas?.length
                      ? `Inserir ${copiado.linhas.length === 1 ? "1 linha copiada" : `${copiado.linhas.length} linhas copiadas`}`
                      : "Inserir linhas copiadas",
                    copiado?.linhas?.length ? colarComoNovas : null,
                    "Ctrl+Shift+V",
                    <ClipboardPaste className="h-3 w-3" />,
                  )}
                {sep}
                {item(
                  "Desfazer",
                  desfazerRef.current.length ? () => void voltarAcao("desfazer") : null,
                  "Ctrl+Z",
                )}
                {item(
                  "Refazer",
                  refazerRef.current.length ? () => void voltarAcao("refazer") : null,
                  "Ctrl+Y",
                )}
                {menu.tipo === "coluna" && onOcultasChange && (
                  <>
                    {sep}
                    {item(
                      sel.length > 1 ? `Ocultar ${sel.length} colunas` : "Ocultar coluna",
                      ocultarSelecionadas,
                      undefined,
                      <EyeOff className="h-3 w-3" />,
                    )}
                    {item(
                      voltar.length
                        ? `Reexibir ${voltar.length === 1 ? "1 coluna" : `${voltar.length} colunas`}`
                        : "Reexibir",
                      voltar.length ? () => reexibir(voltar) : null,
                      undefined,
                      <Eye className="h-3 w-3" />,
                    )}
                    {(ocultas?.length ?? 0) > 0 &&
                      item(`Reexibir todas as ocultas (${ocultas!.length})`, () =>
                        onOcultasChange([]),
                      )}
                  </>
                )}
                {menu.tipo === "coluna" && colUnica && (
                  <>
                    {sep}
                    {item(
                      "Ordenar crescente",
                      () => setSort({ id: colUnica, dir: "asc" }),
                      undefined,
                      <ArrowUp className="h-3 w-3" />,
                    )}
                    {item(
                      "Ordenar decrescente",
                      () => setSort({ id: colUnica, dir: "desc" }),
                      undefined,
                      <ArrowDown className="h-3 w-3" />,
                    )}
                    {item(
                      "Filtrar…",
                      () => abrirFiltro(colUnica),
                      undefined,
                      <Filter className="h-3 w-3" />,
                    )}
                    {filters[colUnica] &&
                      item("Tirar o filtro desta coluna", () => {
                        setFilters((p) => ({ ...p, [colUnica]: undefined }));
                        setPage(0);
                      })}
                  </>
                )}
              </>
            );
          })()}
        </div>
      )}

      {/* Linhas inteiras copiadas (1.1.11): o atalho de colar como novas, à
          vista. Some no Esc, como a moldura do que foi copiado. */}
      {onColarComoNovas && !!copiado?.linhas?.length && (
        <div
          data-barra-copiadas
          role="status"
          className="fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-full border bg-popover py-1.5 pr-1.5 pl-4 text-xs shadow-lg animate-in fade-in slide-in-from-bottom-2 duration-200"
        >
          <ClipboardPaste className="h-3.5 w-3.5 text-muted-foreground" />
          <span>
            <b className="font-semibold">
              {copiado.linhas.length === 1
                ? "1 linha copiada"
                : `${copiado.linhas.length.toLocaleString("pt-BR")} linhas copiadas`}
            </b>
            {copiado.linhas.length <= 3 && (
              <span className="text-muted-foreground"> · {copiado.linhas.join(", ")}</span>
            )}
          </span>
          <Button
            size="sm"
            className="h-7 rounded-full px-3 text-xs"
            onClick={colarComoNovas}
            data-colar-como-novas
          >
            Colar como novas
            <span className="ml-2 font-mono text-[10px] opacity-80">Ctrl+Shift+V</span>
          </Button>
          <button
            type="button"
            aria-label="Esquecer o que foi copiado"
            className="flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
            onClick={() => setCopiado(null)}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <AlertDialog open={!!confirmacao} onOpenChange={(o) => !o && setConfirmacao(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmacao?.titulo}</AlertDialogTitle>
            <AlertDialogDescription>{confirmacao?.texto}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const ok = confirmacao?.onOk;
                setConfirmacao(null);
                ok?.();
                scrollRef.current?.focus({ preventScroll: true });
              }}
            >
              {confirmacao?.acao ?? "Confirmar"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
