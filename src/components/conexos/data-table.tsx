import { toast } from "@/lib/toast";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  Filter,
  ArrowUp,
  ArrowDown,
  X,
  Calculator,
  Rows3,
  Info,
  Loader2,
  ArrowUpDown,
  EyeOff,
  Eye,
  Copy,
  ClipboardPaste,
} from "lucide-react";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { decimalDaPlanilha } from "@/lib/conexos/import";
import { casasDoCampo } from "@/lib/decimal";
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
  opcaoDaCelula,
  valorDeGravacao,
  type AcaoDesfazivel,
  type CelulaAlterada,
} from "./grade-planilha";
import {
  type Agregado,
  AGREGADOS,
  type ColumnDef,
  type ColumnType,
  type DataTableProps,
  DENSIDADES,
  type FilterValue,
  formatarTotal,
  type GridPrefs,
  LARGURA_MAX,
  LARGURA_MIN,
  LARGURA_NUMERO,
  LARGURA_SELECAO,
  lerTotalizadas,
  type SortDir,
} from "./data-table-tipos";
import {
  comoDecimal,
  defaultFormatter,
  ehNumerica,
  numeroParaEdicao,
  textoOcupante,
  valorCompleto,
} from "./data-table-formatacao";
import { matchFilter, resumoDoFiltro } from "./data-table-filtro-logica";
import { ColumnFilter } from "./data-table-filtro";
import { BarraDeValor, InlineCellEditor, TEXTO_FORA_DA_LISTA } from "./data-table-editores";

import type { Densidade } from "@/lib/densidade";
export type { Densidade };
// O que este arquivo exportava antes da divisão (1.4.25) continua saindo daqui.
export { AGREGADOS, DENSIDADES, agregadosDe, formatarTotal } from "./data-table-tipos";
export type {
  AcaoDaCelula,
  Agregado,
  ColumnDef,
  ColumnType,
  DataTableProps,
  DateOp,
  FilterExpression,
  FilterValue,
  GridPrefs,
  NumberOp,
  SortDir,
  TextOp,
} from "./data-table-tipos";
export { defaultFormatter } from "./data-table-formatacao";
export type { CarregarValores, ValorDeColuna } from "./data-table-filtro";

// ─── TIPOS EXPORTADOS ────────────────────────────────────────────────────────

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
    () =>
      ocultasSet.size ? todasColunas.filter((coluna) => !ocultasSet.has(coluna.id)) : todasColunas,
    [todasColunas, ocultasSet],
  );
  /** Para cada coluna visível, as ocultas logo antes dela; e as do fim. */
  const marcasOcultas = useMemo(() => {
    const antes = new Map<string, string[]>();
    let pendentes: string[] = [];
    for (const coluna of todasColunas) {
      if (ocultasSet.has(coluna.id)) pendentes.push(coluna.id);
      else {
        if (pendentes.length) antes.set(coluna.id, pendentes);
        pendentes = [];
      }
    }
    return { antes, fim: pendentes };
  }, [todasColunas, ocultasSet]);
  const nomeDaColuna = (id: string) =>
    todasColunas.find((coluna) => coluna.id === id)?.header ?? id;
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
      if (gridId) gravarPrefs((anteriores) => ({ ...anteriores, ...patch }));
      else setPrefsLocais((anteriores) => ({ ...anteriores, ...patch }));
    },
    [gridId, gravarPrefs],
  );

  // "Compacta" (20 px) é o padrão desde a 1.2.1 (escala aprovada em 16/10).
  // Quem escolheu outra no seletor continua com a sua.
  const densidade = prefs.densidade ?? "compacta";

  const larguras = onLargurasChange ? (largurasControladas ?? {}) : prefs.larguras;
  const gravarLarguras = (novas: Record<string, number>) =>
    onLargurasChange ? onLargurasChange(novas) : setPrefs({ larguras: novas });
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
      columns.filter((coluna) => coluna.totalizer).map((coluna) => [coluna.id, "soma" as Agregado]),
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
      .map((chave) => [chave, totalizadas[chave]]),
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
      setSalvando((anteriores) => new Set(anteriores).add(chave));
      // `onCellEdit` só termina depois da recarga da linha: esperar por ele é
      // esperar a tela mostrar o valor gravado.
      const tarefa = Promise.resolve(onCellEdit(rowId, colId, valor));
      pendentesRef.current.add(tarefa);
      try {
        await tarefa;
      } finally {
        pendentesRef.current.delete(tarefa);
        setSalvando((anteriores) => {
          const proximo = new Set(anteriores);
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
    const espera = setTimeout(() => setDebouncedSearch(search), 250);
    return () => clearTimeout(espera);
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
    .filter((coluna) => !!filters[coluna.id])
    .map((coluna) => ({
      col: coluna,
      f: filters[coluna.id]!,
      visivel: !ocultasSet.has(coluna.id),
    }));

  // Filtragem (busca global + filtros por coluna). No modo servidor `rows` já é
  // a página pronta — não há filtragem no cliente.
  const filtered = useMemo(() => {
    if (serverMode) return rows;
    const termo = debouncedSearch.trim().toLowerCase();
    return rows.filter((row) => {
      if (termo) {
        const hit = columns.some((coluna) => {
          const valor = coluna.accessor(row);
          if (valor == null) return false;
          if (String(valor).toLowerCase().includes(termo)) return true;
          return String(defaultFormatter(coluna.type, valor, coluna.decimals))
            .toLowerCase()
            .includes(termo);
        });
        if (!hit) return false;
      }
      for (const coluna of columns) {
        const filtro = filters[coluna.id];
        if (filtro && !matchFilter(coluna.type, coluna.accessor(row), filtro)) return false;
      }
      return true;
    });
  }, [rows, columns, debouncedSearch, filters, serverMode]);

  // Ordenação (no modo servidor já vem ordenado do backend)
  const sorted = useMemo(() => {
    if (serverMode) return filtered;
    if (!sort.dir || !sort.id) return filtered;
    const col = columns.find((coluna) => coluna.id === sort.id);
    if (!col) return filtered;
    const factor = sort.dir === "asc" ? 1 : -1;
    return [...filtered].sort((linhaA, linhaB) => {
      const va = col.accessor(linhaA);
      const vb = col.accessor(linhaB);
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
    if (prev && prev.length === sorted.length && prev.every((linha, i) => linha === sorted[i]))
      return;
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
    for (const coluna of columns) {
      const agregado = totalizadas[coluna.id];
      if (!agregado) continue;
      const brutos = sorted.map((linha) => coluna.accessor(linha));
      // "Vazio" cobre nulo, indefinido e texto em branco: é o que a própria
      // grade desenha como "—". Contar só o nulo diria que uma coluna de texto
      // está 100% preenchida quando está cheia de célula vazia.
      const vazio = (valor: unknown) =>
        valor == null || (typeof valor === "string" && valor.trim() === "") || valor === "—";
      if (agregado === "preenchidos")
        out[coluna.id] = brutos.filter((valor) => !vazio(valor)).length;
      else if (agregado === "vazios") out[coluna.id] = brutos.filter(vazio).length;
      else if (coluna.type === "date") {
        const datas = brutos
          .filter((valor): valor is string => typeof valor === "string" && valor !== "")
          .sort();
        if (datas.length) out[coluna.id] = agregado === "min" ? datas[0] : datas[datas.length - 1];
      } else {
        const nums = brutos.filter(
          (valor): valor is number => typeof valor === "number" && Number.isFinite(valor),
        );
        if (agregado === "soma") out[coluna.id] = nums.reduce((total, numero) => total + numero, 0);
        else if (nums.length) {
          if (agregado === "media")
            out[coluna.id] = nums.reduce((total, numero) => total + numero, 0) / nums.length;
          // `reduce`, não `Math.min(...nums)`: o spread passa um argumento por
          // linha e estoura a pilha do V8 em tabela grande.
          else if (agregado === "min")
            out[coluna.id] = nums.reduce((menor, numero) => (numero < menor ? numero : menor));
          else out[coluna.id] = nums.reduce((maior, numero) => (numero > maior ? numero : maior));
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
      if (head)
        setColWidths(
          Array.from(head.children).map((celula) => (celula as HTMLElement).offsetWidth),
        );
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
  const colIdAtX = (posicaoX: number): string | null => {
    const head = headRowRef.current;
    if (!head) return null;
    for (const child of Array.from(head.children) as HTMLElement[]) {
      const id = child.dataset.colId;
      if (!id) continue;
      const retangulo = child.getBoundingClientRect();
      if (posicaoX >= retangulo.left && posicaoX <= retangulo.right) return id;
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

  const abrirEdicao = (
    rid: string,
    col: ColumnDef<T>,
    valor: unknown,
    onde: "celula" | "barra",
  ) => {
    if (!col.editable || !onCellEdit) return;
    const numero = !!modoPlanilha && ehNumerica(col.type) && !col.editOptions;
    let init = "";
    if (col.editOptions) {
      init = opcaoDaCelula(col.editOptions, String(valor ?? ""))?.value ?? "";
    } else if (col.type === "date") {
      init = typeof valor === "string" ? valor.slice(0, 10) : "";
    } else if (numero) {
      init = numeroParaEdicao(valor, casasDoCampo(col.id));
    } else {
      init = valor == null ? "" : String(valor === "—" ? "" : valor);
    }
    const abrir = () => {
      edicaoRef.current = {
        rowId: rid,
        colId: col.id,
        inicial: init,
        numero,
        antes: valorDeGravacao(col, valor),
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
        const decimal = decimalDaPlanilha(limpo, casasDoCampo(sessao.colId));
        if (limpo === "") valor = "";
        else if (decimal !== null) valor = decimal;
        else {
          valido = false;
          toast.error(`"${texto}" não é um número. O valor da célula não foi alterado.`);
        }
      }
      if (valido) {
        const gravacao = gravarCelula(sessao.rowId, sessao.colId, valor);
        const col = todasColunas.find((coluna) => coluna.id === sessao.colId);
        if (modoPlanilha && !col?.foraDoDesfazer) {
          const row = paged.find((linha) => linha && getRowId(linha) === sessao.rowId);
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
  const indiceDaLinha = (rowId: string) =>
    paged.findIndex((linha) => linha && getRowId(linha) === rowId);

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
      const retangulo = td.getBoundingClientRect();
      const topo = caixa.top + el.clientTop + (headRowRef.current?.offsetHeight ?? 0);
      const base = caixa.top + el.clientTop + el.clientHeight;
      if (retangulo.top < topo) el.scrollTop -= topo - retangulo.top;
      else if (retangulo.bottom > base) el.scrollTop += retangulo.bottom - base;
      const direita = caixa.left + el.clientLeft + el.clientWidth;
      if (td.dataset.fixa) {
        // Fixa que ainda não grudou (o Participante, antes de a grade rolar até
        // ele) está na posição natural e pode estar além da borda direita.
        // Grudada, ela nunca sai pela esquerda: só a direita precisa de ajuste.
        if (retangulo.right > direita) el.scrollLeft += retangulo.right - direita;
      } else {
        let esquerda = caixa.left + el.clientLeft;
        // Só as fixas que vêm ANTES da célula podem cobri-la. Uma fixa que vem
        // depois (o Participante, para as colunas entre Obra e Participante)
        // ainda está na posição natural, mais à direita, e não cobre nada. Até
        // a 1.4.17 ela também contava: a borda esquerda ia para depois dela, e
        // a seta rolava a grade de volta a cada passo até o cursor passar dela.
        td.parentElement?.querySelectorAll<HTMLElement>("[data-fixa]").forEach((fixa) => {
          if (fixa.compareDocumentPosition(td) & Node.DOCUMENT_POSITION_FOLLOWING)
            esquerda = Math.max(esquerda, fixa.getBoundingClientRect().right);
        });
        if (retangulo.left < esquerda) el.scrollLeft -= esquerda - retangulo.left;
        else if (retangulo.right > direita) el.scrollLeft += retangulo.right - direita;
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
    const indiceLinha = Math.max(0, Math.min(paged.length - 1, ri));
    const indiceColuna = Math.max(0, Math.min(columns.length - 1, ci));
    const row = paged[indiceLinha];
    // Linha do modo "Todos" cujo bloco ainda não chegou: rola até ela, e o
    // bloco chega pela janela deslizante. Selecionar exige o id da linha.
    if (!row) {
      rowVirtualizer.scrollToIndex(indiceLinha, { align: "auto" });
      return;
    }
    setFocusedCell({ rowId: getRowId(row), colId: columns[indiceColuna].id });
    setExtremo(null);
    setColsSel(null);
    setLinhasSel(null);
    garantirVisivel(indiceLinha, columns[indiceColuna].id);
  };

  /** Shift+seta: o canto ATIVO fica, e o outro canto da seleção anda. */
  const estender = (ri: number, ci: number) => {
    const indiceLinha = Math.max(0, Math.min(paged.length - 1, ri));
    const indiceColuna = Math.max(0, Math.min(columns.length - 1, ci));
    const row = paged[indiceLinha];
    if (!row) {
      rowVirtualizer.scrollToIndex(indiceLinha, { align: "auto" });
      return;
    }
    setColsSel(null);
    setLinhasSel(null);
    setExtremo({ rowId: getRowId(row), colId: columns[indiceColuna].id });
    garantirVisivel(indiceLinha, columns[indiceColuna].id);
  };

  function moverDe(rowId: string, colId: string, dLinha: number, dColuna: number) {
    const ri = indiceDaLinha(rowId);
    const ci = columns.findIndex((coluna) => coluna.id === colId);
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
    const col = columns.find((coluna) => coluna.id === focusedCell.colId);
    const row = paged.find((linha) => linha && getRowId(linha) === focusedCell.rowId);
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
    const ci0 = columns.findIndex((coluna) => coluna.id === focusedCell.colId);
    if (colsSel?.length) {
      const cols = colsSel
        .map((id) => columns.findIndex((coluna) => coluna.id === id))
        .filter((i) => i >= 0)
        .sort((indiceA, indiceB) => indiceA - indiceB);
      if (!cols.length || !paged.length) return null;
      return { r0: 0, r1: paged.length - 1, cols, colunaInteira: true };
    }
    if (linhasSel?.length) {
      const linhas = linhasSel
        .map((id) => indiceDaLinha(id))
        .filter((i) => i >= 0)
        .sort((indiceA, indiceB) => indiceA - indiceB);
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
      const indiceLinha = indiceDaLinha(extremo.rowId);
      const indiceColuna = columns.findIndex((coluna) => coluna.id === extremo.colId);
      if (indiceLinha >= 0 && indiceColuna >= 0) {
        ri1 = indiceLinha;
        ci1 = indiceColuna;
      }
    }
    const cols: number[] = [];
    for (let indiceColuna = Math.min(ci0, ci1); indiceColuna <= Math.max(ci0, ci1); indiceColuna++)
      cols.push(indiceColuna);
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
    for (let indiceLinha = faixa.r0; indiceLinha <= faixa.r1; indiceLinha++) out.push(indiceLinha);
    return out;
  }, [faixa]);
  const linhasDaFaixa = useMemo(() => new Set(linhasDaLista), [linhasDaLista]);
  const totalNaFaixa = faixa ? linhasDaLista.length * faixa.cols.length : 0;
  const naFaixa = (ri: number, ci: number) =>
    !!faixa && totalNaFaixa > 1 && linhasDaFaixa.has(ri) && colsDaFaixa.has(ci);

  /** Moldura do bloco copiado: só as bordas de fora, como no Excel. */
  const molduraCopiada = useMemo(() => {
    if (!copiado) return null;
    const primeira = indiceDaLinha(copiado.rowIds[0]);
    const ultima = indiceDaLinha(copiado.rowIds[1]);
    const cols = copiado.colIds
      .map((id) => columns.findIndex((coluna) => coluna.id === id))
      .filter((i) => i >= 0);
    if (primeira < 0 || ultima < 0 || !cols.length) return null;
    return {
      r0: Math.min(primeira, ultima),
      r1: Math.max(primeira, ultima),
      c0: Math.min(...cols),
      c1: Math.max(...cols),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [copiado, columns, paged]);

  const sombraDaMoldura = (ri: number, ci: number): string | null => {
    const moldura = molduraCopiada;
    if (!moldura || ri < moldura.r0 || ri > moldura.r1 || ci < moldura.c0 || ci > moldura.c1)
      return null;
    const cor = "color-mix(in oklch, var(--primary) 75%, transparent)";
    const partes: string[] = [];
    if (ri === moldura.r0) partes.push(`inset 0 2px 0 0 ${cor}`);
    if (ri === moldura.r1) partes.push(`inset 0 -2px 0 0 ${cor}`);
    if (ci === moldura.c0) partes.push(`inset 2px 0 0 0 ${cor}`);
    if (ci === moldura.c1) partes.push(`inset -2px 0 0 0 ${cor}`);
    return partes.join(", ");
  };

  /** Contagem, soma e média da seleção — a barra de status do Excel. */
  const estatisticas = useMemo(() => {
    if (!faixa || totalNaFaixa < 2) return null;
    let contagem = 0;
    let numeros = 0;
    let soma = 0;
    for (const indiceLinha of linhasDaLista) {
      const row = paged[indiceLinha];
      if (!row) continue;
      for (const ci of faixa.cols) {
        const col = columns[ci];
        const valor = col.accessor(row);
        if (valor == null || valor === "" || valor === "—") continue;
        contagem++;
        if (ehNumerica(col.type)) {
          const decimal = comoDecimal(valor);
          if (decimal !== null) {
            numeros++;
            soma += Number(decimal);
          }
        }
      }
    }
    return { contagem, numeros, soma, media: numeros ? soma / numeros : 0 };
  }, [faixa, linhasDaLista, totalNaFaixa, paged, columns]);

  /** Seleciona colunas inteiras pelo cabeçalho: clique, Ctrl+clique, Shift+clique. */
  const selecionarColuna = (
    colId: string,
    evento: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean },
  ) => {
    const atual = colsSel ?? (focusedCell ? [focusedCell.colId] : []);
    let proxima: string[];
    if (evento.ctrlKey || evento.metaKey) {
      proxima = atual.includes(colId) ? atual.filter((id) => id !== colId) : [...atual, colId];
      if (!proxima.length) proxima = [colId];
    } else if (evento.shiftKey && atual.length) {
      const indiceA = columns.findIndex((coluna) => coluna.id === atual[atual.length - 1]);
      const indiceB = columns.findIndex((coluna) => coluna.id === colId);
      proxima = columns
        .slice(Math.min(indiceA, indiceB), Math.max(indiceA, indiceB) + 1)
        .map((coluna) => coluna.id);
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
    evento: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean },
  ) => {
    const atual = linhasSel ?? [];
    let proxima: string[];
    if ((evento.ctrlKey || evento.metaKey) && atual.length) {
      proxima = atual.includes(rowId) ? atual.filter((id) => id !== rowId) : [...atual, rowId];
      if (!proxima.length) proxima = [rowId];
    } else if (evento.shiftKey && ancoraLinhaRef.current) {
      proxima = idsEntre(ancoraLinhaRef.current, rowId);
    } else {
      proxima = [rowId];
      arrastandoLinhasRef.current = true;
    }
    if (!evento.shiftKey) ancoraLinhaRef.current = rowId;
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
  const idsEntre = (idA: string, idB: string): string[] => {
    const ia = indiceDaLinha(idA);
    const ib = indiceDaLinha(idB);
    if (ia < 0 || ib < 0) return [idB];
    const out: string[] = [];
    for (let i = Math.min(ia, ib); i <= Math.max(ia, ib); i++) {
      const linha = paged[i];
      if (linha) out.push(getRowId(linha));
    }
    return out;
  };

  /** O "#" do canto: todas as linhas carregadas, todas as colunas. */
  const selecionarTodasAsLinhas = () => {
    const ids = paged.filter(Boolean).map((linha) => getRowId(linha));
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
  const gravarLote = async (
    cels: { rowId: string; colId: string; valor: string }[],
    opcoes?: { desfazendo?: boolean },
  ) => {
    if (!cels.length) return 0;
    const chaves = cels.map((celula) => chaveCelula(celula.rowId, celula.colId));
    setSalvando((anteriores) => {
      const proximo = new Set(anteriores);
      for (const chave of chaves) proximo.add(chave);
      return proximo;
    });
    const tarefa = (async () => {
      if (onCellsEdit) {
        const resultado = await onCellsEdit(
          cels.map((celula) => ({ rowId: celula.rowId, colId: celula.colId, value: celula.valor })),
          opcoes,
        );
        return resultado?.conflitos ?? 0;
      }
      for (const celula of cels) await onCellEdit?.(celula.rowId, celula.colId, celula.valor);
      return 0;
    })();
    pendentesRef.current.add(tarefa);
    try {
      return await tarefa;
    } finally {
      pendentesRef.current.delete(tarefa);
      setSalvando((anteriores) => {
        const proximo = new Set(anteriores);
        for (const chave of chaves) proximo.delete(chave);
        return proximo;
      });
    }
  };

  const desfazerRef = useRef<AcaoDesfazivel[]>([]);
  const refazerRef = useRef<AcaoDesfazivel[]>([]);
  /** Avisa a tela que a pilha mudou — é o que o histórico da barra mostra. */
  const avisarPilha = () => {
    const resumo = (acao: AcaoDesfazivel) => ({
      rotulo: acao.rotulo,
      tipo: acao.tipo ?? (acao.celulas.length > 1 ? "colagem" : "edicao"),
      quando: acao.quando ?? 0,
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
        new Promise<void>((resolver) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolver())),
        ),
        new Promise<void>((resolver) => setTimeout(resolver, 500)),
      ]);
    }
    const verbo = sentido === "desfazer" ? "Desfeito" : "Refeito";
    const desfazerDeNovo = {
      label: sentido === "desfazer" ? "Refazer" : "Desfazer",
      onClick: () => void voltarAcao(sentido === "desfazer" ? "refazer" : "desfazer"),
    };

    // Linhas inteiras (1.1.11): quem grava é a tela.
    if (acao.linhas) {
      let resultado: { feito: boolean; aviso?: string };
      try {
        resultado = desfazer ? await desfazer.linhas(acao.linhas, sentido) : { feito: false };
      } catch (erro) {
        console.error("[grade] falha ao voltar ação de linhas", erro);
        toast.error(
          `Não foi possível ${sentido === "desfazer" ? "desfazer" : "refazer"}: ${acao.rotulo}.`,
        );
        resultado = { feito: false };
      }
      (resultado.feito ? para : de).current.push(acao);
      avisarPilha();
      if (resultado.feito && sentido === "desfazer") limparCopia();
      if (resultado.feito) {
        toast(`${verbo}: ${acao.rotulo}`, {
          description: resultado.aviso,
          duration: resultado.aviso ? 8000 : undefined,
          action: desfazerDeNovo,
        });
      }
      return resultado.feito;
    }

    const linhas = pagedRef.current;
    const gravar: { rowId: string; colId: string; valor: string }[] = [];
    let mudaram = 0;
    for (const celula of acao.celulas) {
      const col = todasColunas.find((coluna) => coluna.id === celula.colId);
      const row = linhas.find((linha) => linha && getRowId(linha) === celula.rowId);
      const esperado = sentido === "desfazer" ? celula.depois : celula.antes;
      const alvo = sentido === "desfazer" ? celula.antes : celula.depois;
      // Linha fora da tela (outra página): não há como conferir; a versão da
      // linha, no servidor, ainda recusa se alguém tiver gravado nela.
      if (col && row && !mesmoValor(col, valorDeGravacao(col, col.accessor(row)), esperado)) {
        mudaram++;
        continue;
      }
      gravar.push({ rowId: celula.rowId, colId: celula.colId, valor: alvo });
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
    const conflitos = gravar.length
      ? await gravarLote(gravar, { desfazendo: sentido === "desfazer" })
      : 0;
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
        for (let passo = 0; passo <= i; passo++) if (!(await voltarAcao("desfazer"))) break;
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
      await new Promise((resolver) => setTimeout(resolver, 100));
    }
    if (pagedRef.current === antes) return;
    if (pagedRef.current.some((linha) => linha && getRowId(linha) === rowId)) return;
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
    for (const indiceLinha of linhasDaLista) {
      const row = paged[indiceLinha];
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
          ? linhasDaLista.flatMap((indiceLinha) =>
              paged[indiceLinha] ? [getRowId(paged[indiceLinha] as T)] : [],
            )
          : undefined,
      });
    }
    const quantidade = matriz.length * faixa.cols.length;
    if (quantidade > 1) toast.success(`${quantidade.toLocaleString("pt-BR")} células copiadas.`);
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
      for (const indiceLinha of linhasDaLista)
        for (const ci of faixa.cols) alvos.push({ ri: indiceLinha, ci, texto: matriz[0][0] });
    } else {
      // Linhas inteiras (1.1.8): cola a partir da PRIMEIRA linha selecionada,
      // uma linha copiada por linha da grade, coluna a coluna da esquerda.
      const r0 = faixa.colunaInteira ? 0 : faixa.r0;
      matriz.forEach((linha, i) =>
        linha.forEach((colado, j) => {
          const ci =
            (faixa.colunaInteira || faixa.linhaInteira) && j < faixa.cols.length
              ? faixa.cols[j]
              : faixa.cols[0] + j;
          alvos.push({ ri: r0 + i, ci, texto: colado });
        }),
      );
    }

    const celulas: CelulaAlterada[] = [];
    let leitura = 0;
    let ocupadas = 0;
    let foraDaTela = 0;
    const invalidas: string[] = [];
    for (const alvo of alvos) {
      const row = paged[alvo.ri];
      const col = columns[alvo.ci];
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
      const conv = converterColado(col, alvo.texto);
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

    const colunas = new Set(celulas.map((celula) => celula.colId));
    const rotulo =
      celulas.length === 1
        ? `colagem em ${nomeDaColuna(celulas[0].colId)}`
        : `colagem de ${celulas.length.toLocaleString("pt-BR")} células em ${
            colunas.size === 1 ? nomeDaColuna([...colunas][0]) : `${colunas.size} colunas`
          }`;

    const executar = () => {
      registrarAcao({ tipo: "colagem", rotulo, celulas });
      void gravarLote(
        celulas.map((celula) => ({
          rowId: celula.rowId,
          colId: celula.colId,
          valor: celula.depois,
        })),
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
      const ativo = document.activeElement as HTMLElement | null;
      if (!ativo || !scrollRef.current?.contains(ativo)) return false;
      return !ativo.closest("input, textarea, select, [contenteditable]");
    };
    const aoCopiar = (evento: ClipboardEvent) => {
      const forcada = copiaForcadaRef.current;
      copiaForcadaRef.current = false;
      if (!forcada && (!naGrade() || edicaoRef.current)) return;
      const tsv = copiarRef.current();
      if (tsv == null || !evento.clipboardData) return;
      evento.clipboardData.setData("text/plain", tsv);
      evento.preventDefault();
    };
    const aoColar = (evento: ClipboardEvent) => {
      if (!naGrade() || edicaoRef.current) return;
      const texto = evento.clipboardData?.getData("text/plain");
      if (texto == null) return;
      evento.preventDefault();
      colarRef.current(texto);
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
    const fechar = (evento: Event) => {
      if (evento instanceof KeyboardEvent && evento.key !== "Escape") return;
      if (
        evento.type === "pointerdown" &&
        (evento.target as HTMLElement).closest("[data-menu-grade]")
      )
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
    const idx = sel
      .map((id) => todasColunas.findIndex((coluna) => coluna.id === id))
      .filter((i) => i >= 0);
    if (!idx.length) return [];
    const min = Math.min(...idx);
    const max = Math.max(...idx);
    const entre = todasColunas.slice(min, max + 1).filter((coluna) => ocultasSet.has(coluna.id));
    if (entre.length) return entre.map((coluna) => coluna.id);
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
  const acionarCelula = (rid: string, col: ColumnDef<T>, valor: unknown) => {
    if (col.computed && onExplicarCelula) onExplicarCelula(rid, col.id);
    else if (col.editable && onCellEdit && presenca?.donoDaCelula(rid, col.id))
      avisarOcupada(rid, col.id);
    else abrirEdicao(rid, col, valor, "celula");
  };

  /** Teclas do modo planilha. Devolve `true` quando tratou a tecla. */
  function teclaDePlanilha(evento: React.KeyboardEvent): boolean {
    if (!modoPlanilha || !focusedCell || edicaoRef.current) return false;
    // Tecla vinda de um campo dentro da área rolável (o filtro do cabeçalho,
    // por exemplo) é daquele campo, não da grade.
    const alvo = evento.target as HTMLElement;
    if (alvo !== evento.currentTarget && alvo.closest("input, textarea, select, [contenteditable]"))
      return false;
    const ctrl = evento.ctrlKey || evento.metaKey;
    const tecla = evento.key.toLowerCase();
    // Desfazer / refazer (1.1.7). Ctrl+Y e Ctrl+Shift+Z, como no Excel.
    if (ctrl && tecla === "z") {
      evento.preventDefault();
      void voltarAcao(evento.shiftKey ? "refazer" : "desfazer");
      return true;
    }
    if (ctrl && tecla === "y") {
      evento.preventDefault();
      void voltarAcao("refazer");
      return true;
    }
    // Ctrl+Shift+V: as linhas copiadas viram conexos NOVOS (1.1.11). Cancelar
    // a tecla impede o `paste` do navegador — que colaria por cima.
    if (ctrl && evento.shiftKey && tecla === "v" && onColarComoNovas) {
      evento.preventDefault();
      colarComoNovas();
      return true;
    }
    // Ctrl+A: a grade inteira carregada.
    if (ctrl && tecla === "a") {
      evento.preventDefault();
      setColsSel(columns.map((coluna) => coluna.id));
      setLinhasSel(null);
      setExtremo(null);
      return true;
    }
    if (evento.key === "Escape") {
      setCopiado(null);
      setExtremo(null);
      setColsSel(null);
      setLinhasSel(null);
      return true;
    }
    // Shift+Espaço: a linha inteira da célula ativa, como no Excel (1.1.8).
    if (evento.shiftKey && !ctrl && evento.key === " ") {
      evento.preventDefault();
      selecionarLinha(focusedCell.rowId, { ctrlKey: false, metaKey: false, shiftKey: false });
      arrastandoLinhasRef.current = false;
      return true;
    }
    const ri = indiceDaLinha(focusedCell.rowId);
    const ci = columns.findIndex((coluna) => coluna.id === focusedCell.colId);
    if (ri < 0 || ci < 0) return false;
    const ultimaLinha = paged.length - 1;
    const ultimaCol = columns.length - 1;
    // Shift + seta/Home/End/PageUp/PageDown estende a seleção a partir do
    // canto que já andou (o `extremo`), não da célula ativa.
    const estende =
      evento.shiftKey &&
      [
        "ArrowUp",
        "ArrowDown",
        "ArrowLeft",
        "ArrowRight",
        "Home",
        "End",
        "PageUp",
        "PageDown",
      ].includes(evento.key);
    const base: [number, number] = (() => {
      if (!estende || !extremo) return [ri, ci];
      const indiceLinha = indiceDaLinha(extremo.rowId);
      const indiceColuna = columns.findIndex((coluna) => coluna.id === extremo.colId);
      return indiceLinha >= 0 && indiceColuna >= 0 ? [indiceLinha, indiceColuna] : [ri, ci];
    })();
    let destino: [number, number];
    const [br, bc] = base;
    switch (evento.key) {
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
        destino = [ri, ci + (evento.shiftKey ? -1 : 1)];
        break;
      case "Enter":
        destino = [ri + (evento.shiftKey ? -1 : 1), ci];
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
        evento.preventDefault();
        const row = paged[ri];
        if (row) acionarCelula(focusedCell.rowId, columns[ci], columns[ci].accessor(row));
        return true;
      }
      default:
        return false;
    }
    evento.preventDefault();
    if (estende) estender(destino[0], destino[1]);
    else selecionar(destino[0], destino[1]);
    return true;
  }

  function handleTableKeyDown(evento: React.KeyboardEvent) {
    if (teclaDePlanilha(evento)) return;
    // No modo planilha, Ctrl+C / Ctrl+V seguem para os eventos `copy` e
    // `paste` do navegador (ver acima). Um `preventDefault` aqui os cancelaria.
    if (modoPlanilha) return;
    if (!focusedCell) return;
    const col = columns.find((coluna) => coluna.id === focusedCell.colId);
    if (!col) return;

    if ((evento.ctrlKey || evento.metaKey) && evento.key === "c") {
      // Find the row
      const row = paged.find((linha) => getRowId(linha) === focusedCell.rowId);
      if (!row) return;
      const raw = col.accessor(row);
      clipRef.current = { rawValue: raw, colType: col.type };
      // No modo planilha copia o valor INTEIRO, o mesmo da barra: colar no
      // Excel um 12.345,68 que no sistema é 12.345,67891234 perderia as casas.
      const formatted = modoPlanilha
        ? valorCompleto(col.type, raw, casasDoCampo(col.id))
        : defaultFormatter(col.type, raw, col.decimals);
      navigator.clipboard.writeText(formatted === "—" ? "" : formatted).catch(() => {});
      evento.preventDefault();
    }

    if ((evento.ctrlKey || evento.metaKey) && evento.key === "v") {
      if (!col.editable || !onCellEdit || !clipRef.current) return;
      const { rawValue, colType } = clipRef.current;
      let pasteVal = rawValue == null ? "" : String(rawValue === "—" ? "" : rawValue);
      // For date columns, ensure ISO format slice
      if (colType === "date" && typeof rawValue === "string") pasteVal = rawValue.slice(0, 10);
      void gravarCelula(focusedCell.rowId, focusedCell.colId, pasteVal);
      evento.preventDefault();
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
                  setFilters((anteriores) => ({ ...anteriores, [col.id]: undefined }));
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
        onScroll={(evento) => {
          // Mantém a barra de totais alinhada na rolagem horizontal.
          if (totalsRef.current) totalsRef.current.scrollLeft = evento.currentTarget.scrollLeft;
        }}
      >
        <table
          className={cn(
            // Caixa sempre cheia: com coluna "grow", ela ocupa o espaço livre;
            // sem grow, a tabela fica no tamanho do conteúdo (rola na horizontal
            // quando ultrapassa a largura).
            columns.some((coluna) => coluna.grow) ? "w-full" : "w-max",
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
                  onPointerDown={(evento) => {
                    if (evento.button !== 0) return;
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
                    checked={
                      paged.length > 0 && paged.every((linha) => selected?.has(getRowId(linha)))
                    }
                    onCheckedChange={(marcado) => {
                      const next = new Set(selected ?? []);
                      if (marcado) paged.forEach((linha) => next.add(getRowId(linha)));
                      else paged.forEach((linha) => next.delete(getRowId(linha)));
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
                        ? (evento) => {
                            evento.preventDefault();
                            if (!colsSel?.includes(col.id))
                              selecionarColuna(col.id, {
                                ctrlKey: false,
                                metaKey: false,
                                shiftKey: false,
                              });
                            setMenu({ x: evento.clientX, y: evento.clientY, tipo: "coluna" });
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
                    onPointerDown={(evento) => {
                      // Só arrasta colunas não-fixas, com botão esquerdo e quando o
                      // gesto NÃO começa sobre um botão (ex.: filtro/ordenar fica em
                      // <span>, não em <button>).
                      if (!onColumnReorder || col.sticky || evento.button !== 0) return;
                      if ((evento.target as HTMLElement).closest("button")) return;
                      dragColRef.current = col.id;
                      dragStartXRef.current = evento.clientX;
                      draggingRef.current = false;
                      // A captura do ponteiro só começa quando o gesto VIRA
                      // arrasto (ver `onPointerMove`). Capturar já aqui fazia o
                      // clique cair no <th>, e não no rótulo — e o clique que
                      // seleciona a coluna (1.1.7) nunca chegava a ele.
                    }}
                    onPointerMove={(evento) => {
                      if (!onColumnReorder || dragColRef.current == null) return;
                      if (!draggingRef.current) {
                        if (Math.abs(evento.clientX - dragStartXRef.current) < 5) return;
                        draggingRef.current = true; // virou arrasto
                        // Daqui em diante, move/up chegam mesmo fora da célula.
                        (evento.currentTarget as HTMLElement).setPointerCapture(evento.pointerId);
                      }
                      const target = colIdAtX(evento.clientX);
                      setDragOverCol(target && target !== dragColRef.current ? target : null);
                    }}
                    onPointerUp={(evento) => {
                      const from = dragColRef.current;
                      (evento.currentTarget as HTMLElement).releasePointerCapture?.(
                        evento.pointerId,
                      );
                      if (onColumnReorder && draggingRef.current && from) {
                        const target = colIdAtX(evento.clientX);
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
                        onClick={(evento) => {
                          // Suprime o clique que o navegador dispara logo após
                          // concluir um arrasto de reordenação.
                          if (didDragRef.current) {
                            didDragRef.current = false;
                            return;
                          }
                          // Modo planilha (1.1.7): o clique SELECIONA a coluna,
                          // como no Excel. Ordenar foi para a setinha ao lado.
                          if (modoPlanilha) {
                            selecionarColuna(col.id, evento);
                            return;
                          }
                          setSort((prev) => {
                            if (prev.id !== col.id) return { id: col.id, dir: "asc" };
                            if (prev.dir === "asc") return { id: col.id, dir: "desc" };
                            return { id: "", dir: null };
                          });
                        }}
                        onKeyDown={(evento) => {
                          if (evento.key !== "Enter" && evento.key !== " ") return;
                          evento.preventDefault();
                          if (modoPlanilha) {
                            selecionarColuna(col.id, evento);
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
                                  onClick={(evento) => evento.stopPropagation()}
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
                                        {col.explicacao.condicoes.map((condicao) => (
                                          <li key={condicao} className="flex gap-2 leading-snug">
                                            <span
                                              aria-hidden
                                              className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-muted-foreground/60"
                                            />
                                            <span className="min-w-0">{condicao}</span>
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
                                onClick={(evento) => evento.stopPropagation()}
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
                        onChange={(filtro) => {
                          setFilters((anteriores) => ({ ...anteriores, [col.id]: filtro }));
                          setPage(0);
                        }}
                        agregado={totalizadas[col.id]}
                        onAgregadoChange={(agregado) => definirAgregado(col.id, agregado)}
                        carregarValores={
                          carregarValores
                            ? (busca, previa, offset) =>
                                carregarValores(col.id, busca, previa, offset)
                            : undefined
                        }
                        aberto={filtroAberto === col.id}
                        onAbertoChange={(aberto) => setFiltroAberto(aberto ? col.id : null)}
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
                        onClick={(evento) => {
                          evento.stopPropagation();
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
                        onClick={(evento) => {
                          evento.stopPropagation();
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
                      onPointerDown={(evento) => {
                        evento.stopPropagation();
                        evento.preventDefault();
                        const inicioX = evento.clientX;
                        const alvo = evento.currentTarget;
                        // Parte da largura RENDERIZADA, não da declarada: sem
                        // largura manual a coluna costuma estar mais larga que o
                        // `col.width` (o `minWidth` é um piso, e a tabela estica
                        // com o conteúdo). Partir da declarada faria a coluna
                        // saltar para trás no primeiro pixel de arraste.
                        const th = alvo.closest("th");
                        const inicioW = th
                          ? Math.round(th.getBoundingClientRect().width)
                          : larguraDe(col);
                        alvo.setPointerCapture(evento.pointerId);
                        const mover = (ev: PointerEvent) => {
                          const largura = Math.min(
                            LARGURA_MAX,
                            Math.max(LARGURA_MIN, inicioW + (ev.clientX - inicioX)),
                          );
                          setArrastando({ colId: col.id, largura: largura });
                        };
                        const soltar = (ev: PointerEvent) => {
                          alvo.releasePointerCapture?.(ev.pointerId);
                          alvo.removeEventListener("pointermove", mover);
                          alvo.removeEventListener("pointerup", soltar);
                          alvo.removeEventListener("pointercancel", soltar);
                          const largura = Math.min(
                            LARGURA_MAX,
                            Math.max(LARGURA_MIN, inicioW + (ev.clientX - inicioX)),
                          );
                          setArrastando(null);
                          // Só grava se de fato mudou: um clique seco na alça não
                          // deve criar preferência para a coluna.
                          if (largura !== inicioW) {
                            gravarLarguras({ ...(larguras ?? {}), [col.id]: largura });
                          }
                        };
                        alvo.addEventListener("pointermove", mover);
                        alvo.addEventListener("pointerup", soltar);
                        alvo.addEventListener("pointercancel", soltar);
                      }}
                      onDoubleClick={(evento) => {
                        // Duplo clique devolve a largura original da coluna.
                        evento.stopPropagation();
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
                      onClick={(evento) => evento.stopPropagation()}
                      onPointerDown={(evento) => {
                        if (evento.button !== 0) return;
                        selecionarLinha(rid, evento);
                      }}
                      onPointerEnter={(evento) => {
                        if (!arrastandoLinhasRef.current || evento.buttons !== 1) return;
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
                      onClick={(evento) => evento.stopPropagation()}
                    >
                      <Checkbox
                        checked={!!isSelected}
                        onCheckedChange={(marcado) => {
                          const next = new Set(selected ?? []);
                          if (marcado) next.add(rid);
                          else next.delete(rid);
                          onSelectedChange?.(next);
                        }}
                        aria-label="Selecionar linha"
                      />
                    </td>
                  )}
                  {colsWithSticky.map(({ col, left }, ci) => {
                    const valor = col.accessor(row);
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
                      : defaultFormatter(col.type, valor, col.decimals);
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
                              ? valorCompleto(col.type, valor, casasDoCampo(col.id))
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
                            ? (evento) => {
                                if (evento.button !== 0 || isEditing) return;
                                // Shift+clique estende a seleção a partir da
                                // célula ativa; o clique simples começa outra
                                // e, arrastando, ela cresce até onde o mouse for.
                                if (evento.shiftKey && focusedCell) {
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
                            ? (evento) => {
                                if (!arrastandoSelRef.current || evento.buttons !== 1) return;
                                setExtremo({ rowId: rid, colId: col.id });
                              }
                            : undefined
                        }
                        onContextMenu={
                          modoPlanilha
                            ? (evento) => {
                                evento.preventDefault();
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
                                  x: evento.clientX,
                                  y: evento.clientY,
                                  tipo: "celula",
                                  rowId: rid,
                                  colId: col.id,
                                });
                              }
                            : undefined
                        }
                        onClick={(evento) => {
                          // Modo planilha: o clique só SELECIONA (quem selecionou
                          // foi o `pointerdown`, que conhece o Shift). Editar é
                          // duplo clique, F2 ou a barra de valor.
                          if (modoPlanilha) {
                            evento.stopPropagation();
                            return;
                          }
                          setFocusedCell({ rowId: rid, colId: col.id });
                          // Ocupada por outra pessoa: o editor não abre. O
                          // clique ainda FOCA a célula, para copiar o valor e
                          // navegar com o teclado continuarem funcionando —
                          // travar a edição não é travar a leitura.
                          if (ocupante) {
                            evento.stopPropagation();
                            avisarOcupada(rid, col.id);
                            return;
                          }
                          // Coluna calculada não é editável: o clique fica livre
                          // para abrir a memória de cálculo daquela linha.
                          if (col.computed && onExplicarCelula) {
                            evento.stopPropagation();
                            onExplicarCelula(rid, col.id);
                            return;
                          }
                          if (!col.editable || !onCellEdit || isEditing) return;
                          evento.stopPropagation();
                          abrirEdicao(rid, col, valor, "celula");
                        }}
                        onDoubleClick={
                          modoPlanilha
                            ? (evento) => {
                                evento.stopPropagation();
                                if (isEditing) return;
                                acionarCelula(rid, col, valor);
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
            style={{
              tableLayout: "fixed",
              width: colWidths.reduce((total, largura) => total + largura, 0) || "100%",
            }}
          >
            <colgroup>
              {colWidths.map((largura, i) => (
                <col key={i} style={{ width: largura }} />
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
              {(Object.keys(DENSIDADES) as Densidade[]).map((densidadeOpcao) => (
                <button
                  key={densidadeOpcao}
                  type="button"
                  className={cn(
                    "flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs hover:bg-muted",
                    densidadeOpcao === densidade && "bg-muted font-medium",
                  )}
                  onClick={() => setPrefs({ densidade: densidadeOpcao })}
                >
                  {DENSIDADES[densidadeOpcao].rotulo}
                  <span className="text-muted-foreground/70">
                    {DENSIDADES[densidadeOpcao].linha}px
                  </span>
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
          onContextMenu={(evento) => evento.preventDefault()}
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
                ? paged.find((linha) => linha && getRowId(linha) === menu.rowId)
                : undefined;
            const extras =
              linhaDoMenu && menu.colId && modoPlanilha?.acoesDaCelula
                ? modoPlanilha.acoesDaCelula(linhaDoMenu, menu.colId)
                : [];
            return (
              <>
                {extras.length > 0 && (
                  <>
                    {extras.map((extra, i) => (
                      <Fragment key={i}>
                        {item(extra.rotulo, extra.acao, undefined, extra.icone)}
                      </Fragment>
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
                        setFilters((anteriores) => ({ ...anteriores, [colUnica]: undefined }));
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

      <AlertDialog open={!!confirmacao} onOpenChange={(aberto) => !aberto && setConfirmacao(null)}>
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
