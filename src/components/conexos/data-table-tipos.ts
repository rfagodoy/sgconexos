/**
 * Grade de Conexos — tipos, densidades e totalizadores (1.4.25).
 *
 * Saiu de `data-table.tsx`, que tinha 5.578 linhas. O código é o mesmo, movido
 * sem alteração; o que era exportado de lá continua saindo de lá.
 */
import { type AcaoDeLinhas, type ControleDesfazer, type EstadoDaPilha } from "./grade-planilha";
import { defaultFormatter } from "./data-table-formatacao";
import { type CarregarValores } from "./data-table-filtro";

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
export const LARGURA_SELECAO = 28;
/**
 * Faixa de números das linhas (1.1.8), no modo planilha: clicar no número
 * seleciona a linha inteira, como no Excel.
 */
export const LARGURA_NUMERO = 40;

/** Limites do arraste de largura, em pixels. */
export const LARGURA_MIN = 60;
export const LARGURA_MAX = 900;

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

export const ORDEM_AGREGADOS = Object.keys(AGREGADOS) as Agregado[];

/** Agregados oferecidos para um tipo de coluna, na ordem do menu. */
export const agregadosDe = (tipo: ColumnType): Agregado[] =>
  ORDEM_AGREGADOS.filter((agregado) => AGREGADOS[agregado].tipos.includes(tipo));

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
export function lerTotalizadas(
  totalizadas: GridPrefs["totalizadas"],
): Record<string, Agregado> | undefined {
  if (!totalizadas) return undefined;
  if (!Array.isArray(totalizadas)) return totalizadas;
  return Object.fromEntries(totalizadas.map((id) => [id, "soma" as Agregado]));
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
  /**
   * `texto` (1.4.31): o que a CÉLULA mostra, quando é diferente do rótulo da
   * lista — o orçamento aparece na lista como "código — nome" e na célula só
   * com o nome. Sem ele, abrir a edição vinha em branco e o Ctrl+Z de um
   * orçamento gravava o anterior como vazio (apagava).
   */
  editOptions?: { value: string; label: string; texto?: string }[];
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
    /**
     * `desfazendo` (1.4.31): o lote é um Ctrl+Z, e cada célula volta ao valor
     * que a edição sobrescreveu — o servidor aceita pôr de volta um cadastro
     * hoje inativo ou um valor da carga fora da regra.
     */
    opcoes?: { desfazendo?: boolean },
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
