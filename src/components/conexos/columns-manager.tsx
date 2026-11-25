import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Plus,
  Minus,
  Pencil,
  Eye,
  EyeOff,
  Trash2,
  Lock,
  AlertCircle,
  Settings2,
  Pin,
  ChevronUp,
  ChevronDown,
  GripVertical,
  HelpCircle,
  Search,
} from "lucide-react";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { toast } from "@/lib/toast";
import { usePermissions } from "@/lib/auth/permissions";
import {
  CAMPO_TIPO_LABEL,
  ENTIDADE_LABEL,
  addCustomColumn,
  defaultMaxLengthForType,
  effectiveLabel,
  removeCustomColumn,
  setNativeOverride,
  setRotuloNativo,
  updateCustomColumn,
  useColumnsConfig,
  type CampoTipo,
  type CustomColumn,
  type EntidadeVinculada,
  type NativeOverride,
} from "@/lib/conexos/custom-columns";

export interface NativeColumnMeta {
  id: string;
  technicalName: string;
  defaultLabel: string;
  type: CampoTipo;
  entidade: EntidadeVinculada;
  defaultMaxLength?: number;
  defaultSticky?: boolean;
}

interface Props {
  nativeColumns: NativeColumnMeta[];
  /** Todas as chaves de coluna (incl. ocultas) já na ordem do grid. */
  orderedKeys?: string[];
  colPinned?: Record<string, boolean>;
  onToggleVisible?: (id: string, visible: boolean) => void;
  /** Igual a `onToggleVisible`, para várias colunas com uma gravação só. */
  onToggleVisibleEmLote?: (ids: string[], visible: boolean) => void;
  /** Persiste a nova ordem das colunas como lista densa de ids (sem "id"). */
  onReorderColumns?: (orderedNonIdKeys: string[]) => void;
  onTogglePin?: (id: string, pinned: boolean) => void;
  /**
   * Se a coluna aparece na grade. Vem da ROTA, que decide pela VISÃO em uso — é
   * a mesma função que a grade usa, e é o que faz a numeração bater com a tela.
   * Ausente = tudo visível.
   */
  colunaVisivel?: (id: string) => boolean;
  /**
   * Controle opcional de aberto/fechado. A rota usa para FECHAR o gerenciador
   * quando uma alteração de coluna vira visão nova: a tarefa terminou e o resultado
   * está na grade, atrás da janela. Ausente = o botão cuida sozinho.
   */
  aberto?: boolean;
  onAbertoChange?: (aberto: boolean) => void;
}

const TIPOS: CampoTipo[] = [
  "texto",
  "numero",
  "valor",
  "data",
  "hora",
  "datahora",
  "checkbox",
  "lista",
];
const ENTIDADES: EntidadeVinculada[] = [
  "MANUTENCAO_CONEXOS",
  "CONTRATO",
  "PRODUTO",
  "PESSOA",
  "ELENCO",
  "LICENCIAMENTO",
  "REEXIBICAO",
];

/**
 * Uma linha da tela: uma coluna nativa ou uma criada por usuário.
 *
 * ⚠️ A ORDEM GRAVADA cobre TODAS as colunas, visíveis e ocultas — isso não
 * mudou e não pode mudar, porque é o que faz uma coluna voltar ao seu lugar
 * quando é trazida de volta para a grade. As duas listas desta tela são apenas
 * as duas fatias dela; toda reordenação feita aqui é traduzida de volta para a
 * lista completa em `moverPara`, que mantém as ocultas ancoradas entre as
 * vizinhas que tinham.
 */
type Linha =
  | { key: string; tipo: "nativa"; nat: NativeColumnMeta }
  | { key: string; tipo: "usuario"; cus: CustomColumn };

// Puras, e fora do componente de propósito: dentro dele seriam recriadas a cada
// render e obrigariam os `useMemo` que as usam a recalcular sempre.
const tecnicoDe = (linha: Linha) =>
  linha.tipo === "nativa" ? linha.nat.technicalName : linha.cus.technicalName;
const tipoDe = (linha: Linha) => (linha.tipo === "nativa" ? linha.nat.type : linha.cus.type);
const entidadeDe = (linha: Linha) =>
  linha.tipo === "nativa" ? linha.nat.entidade : linha.cus.entidade;

export function ColumnsManagerButton({ aberto, onAbertoChange, ...props }: Props) {
  const [abertoLocal, setAbertoLocal] = useState(false);
  const open = aberto ?? abertoLocal;
  const setOpen = (novoEstado: boolean) => {
    setAbertoLocal(novoEstado);
    onAbertoChange?.(novoEstado);
  };
  // Pelo perfil (1.4.7): mostrar, ocultar e ordenar colunas segue valendo
  // durante uma importação; o que grava para todos (rótulo) usa `has`.
  const { doPerfil } = usePermissions();
  const podeGerenciar = doPerfil("conexos.gerenciar_colunas") || doPerfil("conexos.editar");

  if (!podeGerenciar) return null;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="h-9">
          <Settings2 className="mr-1 h-4 w-4" /> Gerenciar colunas
        </Button>
      </DialogTrigger>
      {/*
        ⚠️ `flex` no lugar do `grid` do DialogContent, e `min-w-0` em toda a
        descida. Com `grid`, a trilha é `auto` e o item tem `min-width: auto`:
        um rótulo longo na lista da direita (os de contrato passam de 60
        caracteres) empurrava a largura mínima para cima e o gerenciador vazava
        para FORA do diálogo. Só aparece com a grade cheia numa tela estreita —
        foi como o cliente viu (1366×768 com zoom de 125%).

        Altura FIXA (limitada à janela), e não pelo conteúdo: o diálogo não
        pula de tamanho quando a busca esvazia a lista da esquerda.
      */}
      <DialogContent
        className="flex h-[min(760px,calc(100dvh-2rem))] w-[calc(100vw-2rem)] max-w-5xl flex-col gap-0 overflow-hidden p-0"
        onEscapeKeyDown={(evento) => {
          // Esc no número de ordem desiste da edição; não fecha a janela.
          if ((evento.target as HTMLElement | null)?.closest?.("[data-numero-ordem]"))
            evento.preventDefault();
        }}
      >
        <ColumnsManager {...props} />
      </DialogContent>
    </Dialog>
  );
}

function ColumnsManager({
  nativeColumns,
  orderedKeys,
  colPinned,
  onToggleVisible,
  onToggleVisibleEmLote,
  onReorderColumns,
  onTogglePin,
  colunaVisivel,
}: Props) {
  const cfg = useColumnsConfig();
  const { has } = usePermissions();
  // Renomear vale para TODOS os usuários, então é o que o servidor cobra em
  // `definirRotuloColuna`. Quem abre o gerenciador só com `conexos.editar`
  // continua podendo mostrar, esconder, ordenar e fixar — isso é só dele.
  const podeRenomear = has("conexos.gerenciar_colunas");
  // O autor da coluna passou a ser lido da SESSÃO, no servidor — identidade
  // vinda do cliente não é mais aceita.

  const [editingNativeId, setEditingNativeId] = useState<string | null>(null);
  const [editingCustomId, setEditingCustomId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [busca, setBusca] = useState("");
  const [ajudaAberta, setAjudaAberta] = useState(false);

  // Lista única de chaves na ordem do grid (vinda da rota, fonte da verdade).
  const keys = useMemo(() => orderedKeys ?? [], [orderedKeys]);
  const isCustomKey = (key: string) => key.startsWith("cf:");
  const visivel = useCallback((chave: string) => colunaVisivel?.(chave) ?? true, [colunaVisivel]);

  /** Todas as colunas menos o "id", na ordem gravada. É sobre ela que se move. */
  const nonId = useMemo(() => keys.filter((chave) => chave !== "id"), [keys]);

  const linhaDe = useCallback(
    (chave: string): Linha | null => {
      if (isCustomKey(chave)) {
        const personalizada = cfg.custom.find((coluna) => `cf:${coluna.technicalName}` === chave);
        return personalizada ? { key: chave, tipo: "usuario", cus: personalizada } : null;
      }
      const nativa = nativeColumns.find((coluna) => coluna.id === chave);
      return nativa ? { key: chave, tipo: "nativa", nat: nativa } : null;
    },
    [cfg.custom, nativeColumns],
  );

  const rotuloDe = useCallback(
    (linha: Linha) =>
      linha.tipo === "nativa"
        ? effectiveLabel(linha.nat.id, linha.nat.defaultLabel, cfg.rotulos)
        : linha.cus.label,
    [cfg.rotulos],
  );
  /** O que está NA GRADE, na ordem — sem o "id", que é sempre a primeira. */
  const naGrade = useMemo(
    () =>
      nonId
        .filter((chave) => visivel(chave))
        .map(linhaDe)
        .filter((linha): linha is Linha => linha !== null),
    [nonId, visivel, linhaDe],
  );

  /** O que está FORA da grade, agrupado por entidade e filtrado pela busca. */
  const disponiveis = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    const fora = nonId
      .filter((chave) => !visivel(chave))
      .map(linhaDe)
      .filter((linha): linha is Linha => linha !== null)
      .filter(
        (linha) =>
          !termo ||
          rotuloDe(linha).toLowerCase().includes(termo) ||
          tecnicoDe(linha).toLowerCase().includes(termo),
      );
    const grupos = new Map<EntidadeVinculada, Linha[]>();
    for (const linha of fora) {
      const entidade = entidadeDe(linha);
      const atual = grupos.get(entidade);
      if (atual) atual.push(linha);
      else grupos.set(entidade, [linha]);
    }
    return [...grupos.entries()];
  }, [nonId, visivel, linhaDe, rotuloDe, busca]);

  const totalFora = useMemo(
    () => nonId.filter((chave) => !visivel(chave)).length,
    [nonId, visivel],
  );

  // ── MOVER ─────────────────────────────────────────────────────────────────
  //
  // A tela move sobre a lista VISÍVEL; a gravação é sobre a lista COMPLETA.
  // `antesDe` é a chave visível diante da qual `key` deve parar (null = no fim).
  const moverPara = (key: string, antesDe: string | null) => {
    if (key === "id" || key === antesDe) return;
    const sem = nonId.filter((chave) => chave !== key);
    const destino = antesDe === null ? sem.length : sem.indexOf(antesDe);
    if (destino === -1) return;
    sem.splice(destino, 0, key);
    onReorderColumns?.(sem);
  };

  /**
   * Sobe/desce uma posição ENTRE AS VISÍVEIS.
   *
   * Mover de um na lista completa não servia: se a vizinha estivesse oculta, a
   * grade não mudava e a seta parecia quebrada. Pulando direto para antes (ou
   * depois) da próxima coluna visível, um clique é sempre um passo na tela.
   */
  const moverUmaCasa = (key: string, dir: "up" | "down") => {
    const vis = naGrade.map((linha) => linha.key);
    const i = vis.indexOf(key);
    if (i === -1) return;
    if (dir === "up") {
      if (i === 0) return;
      moverPara(key, vis[i - 1]);
    } else {
      if (i >= vis.length - 1) return;
      moverPara(key, vis[i + 2] ?? null);
    }
  };

  /**
   * Leva a coluna à posição `posicao` da grade, como o número da lista mostra (o ID
   * é a 1; a primeira movível é a 2). A coluna que estava ali, e as seguintes,
   * descem uma casa.
   */
  const moverParaPosicao = (key: string, posicao: number) => {
    const semEla = naGrade.map((linha) => linha.key).filter((chave) => chave !== key);
    moverPara(key, semEla[posicao - 2] ?? null);
  };

  // ── ARRASTAR ──────────────────────────────────────────────────────────────
  //
  // Pointer Events, não a API nativa de arrastar: a nativa não inicia o gesto
  // quando ele começa sobre um controle de formulário e é instável a mudanças
  // de layout. É a mesma escolha (e o mesmo motivo) do arraste de cabeçalho em
  // `data-table.tsx`.
  const listaRef = useRef<HTMLDivElement | null>(null);
  const arrastadoRef = useRef<string | null>(null);
  const [arrastado, setArrastado] = useState<string | null>(null);
  const [alvo, setAlvo] = useState<string | null | undefined>(undefined);

  /** Diante de qual item o ponteiro está — `null` = depois do último. */
  const alvoEm = (clientY: number): string | null => {
    const cont = listaRef.current;
    if (!cont) return null;
    const itens = [...cont.querySelectorAll<HTMLElement>("[data-col-key]")];
    for (const el of itens) {
      const retangulo = el.getBoundingClientRect();
      if (clientY < retangulo.top + retangulo.height / 2) return el.dataset.colKey ?? null;
    }
    return null;
  };

  const aoArrastar = (evento: React.PointerEvent, key: string) => {
    evento.preventDefault();
    (evento.currentTarget as HTMLElement).setPointerCapture(evento.pointerId);
    arrastadoRef.current = key;
    setArrastado(key);
    setAlvo(undefined);
  };
  const aoMover = (evento: React.PointerEvent) => {
    if (!arrastadoRef.current) return;
    setAlvo(alvoEm(evento.clientY));
  };
  const aoSoltar = (evento: React.PointerEvent) => {
    const key = arrastadoRef.current;
    arrastadoRef.current = null;
    setArrastado(null);
    const destino = alvo;
    setAlvo(undefined);
    if (!key || destino === undefined) return;
    (evento.currentTarget as HTMLElement).releasePointerCapture?.(evento.pointerId);
    moverPara(key, destino);
  };

  // ── VISIBILIDADE ──────────────────────────────────────────────────────────
  //
  // Quem decide é a VISÃO em uso, na rota: este gerenciador só avisa, e cada
  // controle LÊ de `visivel()` — a mesma função da grade.
  function alternarVisivel(key: string, mostrar: boolean) {
    onToggleVisible?.(key, mostrar);
  }
  // Várias colunas numa alteração só: numa visão do sistema, uma por coluna
  // pediria uma visão nova por coluna.
  function alternarTodas(chaves: string[], mostrar: boolean) {
    const alvos = chaves.filter((chave) => chave !== "id");
    if (onToggleVisibleEmLote) onToggleVisibleEmLote(alvos, mostrar);
    else for (const chave of alvos) onToggleVisible?.(chave, mostrar);
  }

  const fixada = (linha: Linha) =>
    colPinned?.[linha.key] !== undefined
      ? colPinned[linha.key]
      : linha.tipo === "nativa"
        ? (linha.nat.defaultSticky ?? false)
        : false;

  const editar = (linha: Linha) =>
    linha.tipo === "nativa" ? setEditingNativeId(linha.nat.id) : setEditingCustomId(linha.cus.id);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {/*
        Cabeçalho: título à esquerda, as duas ações da tela à direita. A ajuda e
        o "Nova coluna" ocupavam uma faixa só deles entre o título e as listas.
        O `pr-12` deixa o X do diálogo respirar.
      */}
      <div className="flex items-start gap-4 border-b px-6 pb-4 pt-5 pr-12">
        <DialogHeader className="min-w-0 flex-1 space-y-1">
          <DialogTitle>Manutenção de colunas — Conexos</DialogTitle>
          {/*
            Uma linha, e só. Isto já foram treze: a explicação inteira ficava
            aqui, no topo, relida à força por quem abria o diálogo pela
            quinquagésima vez só para esconder uma coluna. Ela mudou-se para
            trás do “Como funciona”.
          */}
          <DialogDescription>Escolha o que aparece na grade e em que ordem.</DialogDescription>
        </DialogHeader>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            variant={ajudaAberta ? "secondary" : "ghost"}
            size="sm"
            className="h-8 gap-1.5 px-2.5 text-xs text-muted-foreground"
            onClick={() => setAjudaAberta((anterior) => !anterior)}
            aria-expanded={ajudaAberta}
          >
            <HelpCircle className="h-4 w-4" />
            Como funciona
          </Button>
          <Button size="sm" className="h-8 gap-1 px-3 text-xs" onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" /> Nova coluna
          </Button>
        </div>
      </div>

      {/*
        A explicação vive AQUI, fechada por padrão. Ela era oito linhas de texto
        no topo do diálogo, lidas uma vez e reencontradas para sempre por quem
        só queria mexer numa coluna.
      */}
      {ajudaAberta && (
        <div className="mx-6 mt-4 rounded-lg border border-primary/20 bg-primary/5 px-4 py-3 text-xs leading-relaxed text-foreground/80">
          <p className="mb-1.5">
            <strong className="text-foreground">À direita está a grade.</strong> O que estiver na
            lista da direita é o que aparece na tela de Conexos, nessa mesma ordem — arraste pela
            alça para reordenar, ou use as setas.
          </p>
          <p className="mb-1.5">
            <strong className="text-foreground">À esquerda, o que está fora.</strong> Use o “+” para
            trazer uma coluna para a grade; ela volta para a posição que ocupava.
          </p>
          <p className="mb-1.5">
            As colunas — quais aparecem, a ordem, as fixadas e as larguras — pertencem à{" "}
            <strong className="text-foreground">visão em uso</strong>. Numa visão do sistema (como a
            Padrão) elas valem para todos, e qualquer alteração pede para salvar uma visão sua.
          </p>
          <p>
            Renomear vale para todos os usuários e não altera fórmulas nem regras internas — o
            sistema sempre usa o nome técnico estável.
          </p>
        </div>
      )}

      {/*
        Os dois painéis são cartões lado a lado, com `minmax(0, …)` nas trilhas:
        sem o zero, a largura mínima de um rótulo longo vence a fração e o
        painel empurra o vizinho (e o diálogo) para fora. Numa tela estreita
        eles empilham.
      */}
      <div className="grid min-h-0 min-w-0 flex-1 grid-cols-1 grid-rows-2 gap-3 px-6 py-4 md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] md:grid-rows-1">
        {/* ── DISPONÍVEIS ─────────────────────────────────────────────── */}
        {/* `data-painel` é ponto de apoio do e2e: sem ele o teste teria de
            distinguir os dois lados por posição, e qualquer ajuste de layout o
            quebraria de novo. */}
        <section
          data-painel="disponiveis"
          aria-label="Colunas disponíveis"
          className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border bg-card"
        >
          <div className="flex flex-col gap-2.5 border-b px-4 pb-3 pt-3.5">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold">Disponíveis</h3>
              <Contagem n={totalFora} />
              <span className="ml-auto text-[11px] text-muted-foreground">fora da grade</span>
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={busca}
                onChange={(evento) => setBusca(evento.target.value)}
                placeholder={`Buscar entre ${nonId.length + 1} colunas…`}
                className="h-8 pl-8 text-xs"
                aria-label="Buscar coluna"
              />
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
            {disponiveis.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-1 px-6 py-8 text-center text-xs text-muted-foreground">
                <Search className="mb-1 h-5 w-5 opacity-40" />
                {busca.trim()
                  ? "Nenhuma coluna fora da grade com esse termo."
                  : "Todas as colunas já estão na grade."}
              </div>
            ) : (
              disponiveis.map(([entidade, itens]) => (
                <div key={entidade}>
                  {/* Cabeçalho do grupo gruda no topo ao rolar: com 100 colunas,
                      é ele que diz de qual cadastro é a linha que se está vendo. */}
                  <div className="sticky top-0 z-10 flex items-center gap-2 bg-card px-2 pb-1 pt-3">
                    <span className="truncate text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      {ENTIDADE_LABEL[entidade]}
                    </span>
                    <span className="text-[10px] tabular-nums text-muted-foreground/70">
                      {itens.length}
                    </span>
                    <button
                      type="button"
                      className="ml-auto shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/10"
                      onClick={() =>
                        alternarTodas(
                          itens.map((linha) => linha.key),
                          true,
                        )
                      }
                    >
                      Adicionar todas
                    </button>
                  </div>
                  {itens.map((linha) => (
                    // A linha inteira traz a coluna — o "+" é o alvo de
                    // teclado e de leitor de tela; o clique no resto da linha
                    // é atalho de mouse.
                    <div
                      key={linha.key}
                      data-col-key={linha.key}
                      onClick={() => alternarVisivel(linha.key, true)}
                      className="group flex h-11 cursor-pointer items-center gap-2.5 rounded-lg px-2 transition-colors hover:bg-primary/5"
                    >
                      {/* `button` puro, não o `Button` outline: o hover próprio
                          da variante vencia o `group-hover` e o "+" não
                          acendia junto com a linha. */}
                      <button
                        type="button"
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-dashed border-muted-foreground/40 text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover:border-solid group-hover:border-primary group-hover:bg-primary group-hover:text-primary-foreground"
                        onClick={(evento) => {
                          evento.stopPropagation();
                          alternarVisivel(linha.key, true);
                        }}
                        title="Trazer para a grade"
                        aria-label={`Trazer ${rotuloDe(linha)} para a grade`}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex min-w-0 items-center gap-1.5 text-xs">
                          <span className="truncate" title={rotuloDe(linha)}>
                            {rotuloDe(linha)}
                          </span>
                          {linha.tipo === "usuario" && (
                            <Badge variant="secondary" className="shrink-0 px-1.5 py-0 text-[9px]">
                              usuário
                            </Badge>
                          )}
                        </div>
                        <div className="truncate font-mono text-[9.5px] text-muted-foreground/80">
                          {tecnicoDe(linha)}
                        </div>
                      </div>
                      <TipoChip tipo={tipoDe(linha)} />
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 w-7 shrink-0 p-0 text-muted-foreground opacity-0 hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
                        onClick={(evento) => {
                          evento.stopPropagation();
                          editar(linha);
                        }}
                        title="Editar coluna"
                        aria-label={`Editar ${rotuloDe(linha)}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              ))
            )}
          </div>
        </section>

        {/* ── NA GRADE ────────────────────────────────────────────────── */}
        <section
          data-painel="grade"
          aria-label="Colunas na grade"
          className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border bg-muted/40"
        >
          <div className="flex items-center gap-2 border-b bg-card px-4 py-3.5">
            <h3 className="text-sm font-semibold">Na grade</h3>
            <Contagem n={naGrade.length + 1} destaque />
            <span className="truncate text-[11px] text-muted-foreground">nesta ordem</span>
            <button
              type="button"
              className="ml-auto shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:pointer-events-none disabled:opacity-40"
              onClick={() =>
                alternarTodas(
                  naGrade.map((linha) => linha.key),
                  false,
                )
              }
              disabled={naGrade.length === 0}
            >
              Tirar todas
            </button>
          </div>

          <div
            ref={listaRef}
            className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2"
            onPointerMove={aoMover}
            onPointerUp={aoSoltar}
          >
            {/* A coluna ID é sempre a primeira e não sai da grade. */}
            <div className="flex h-10 items-center gap-2 rounded-lg border border-dashed px-2 text-muted-foreground">
              <Lock className="h-3.5 w-4 shrink-0 opacity-60" aria-hidden="true" />
              <span className="w-5 shrink-0 text-right text-[10px] tabular-nums">1</span>
              <span className="min-w-0 flex-1 truncate text-xs font-medium">ID</span>
              <span className="shrink-0 pr-1 text-[10px]">sempre a primeira</span>
            </div>

            {naGrade.map((linha, i) => (
              <div key={linha.key}>
                {alvo === linha.key && arrastado && (
                  <div className="mx-1 mb-1 h-0.5 rounded-full bg-primary" aria-hidden="true" />
                )}
                {/*
                  As ações ficam discretas até o mouse (ou o foco) chegar à
                  linha: com 70 colunas, cinco ícones acesos em cada uma viravam
                  um paredão. O alfinete de uma coluna FIXADA fica sempre à
                  vista — é estado, não só ação.
                */}
                <div
                  data-col-key={linha.key}
                  className={cn(
                    "group flex h-10 items-center gap-2 rounded-lg border bg-card pl-1 pr-1.5 shadow-[0_1px_0_0_rgb(0_0_0/0.03)] transition-colors hover:border-primary/30",
                    fixada(linha) && "border-l-2 border-l-primary",
                    arrastado === linha.key && "border-primary opacity-60 shadow-md",
                  )}
                >
                  <button
                    type="button"
                    className="flex h-7 w-5 shrink-0 cursor-grab touch-none items-center justify-center rounded text-muted-foreground/50 hover:bg-muted hover:text-foreground active:cursor-grabbing"
                    onPointerDown={(evento) => aoArrastar(evento, linha.key)}
                    title="Arraste para reordenar"
                    aria-label={`Arrastar ${rotuloDe(linha)}`}
                  >
                    <GripVertical className="h-4 w-4" />
                  </button>
                  <NumeroDeOrdem
                    valor={i + 2}
                    max={naGrade.length + 1}
                    rotulo={rotuloDe(linha)}
                    onMudar={(posicao) => moverParaPosicao(linha.key, posicao)}
                  />
                  <div className="flex min-w-0 flex-1 items-center gap-1.5 text-xs">
                    <span className="truncate" title={rotuloDe(linha)}>
                      {rotuloDe(linha)}
                    </span>
                    {linha.tipo === "usuario" && (
                      <Badge variant="secondary" className="shrink-0 px-1.5 py-0 text-[9px]">
                        usuário
                      </Badge>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                    {/* Setas: o caminho de teclado, e a saída de quem não quer arrastar. */}
                    <AcaoLinha
                      onClick={() => moverUmaCasa(linha.key, "up")}
                      disabled={i === 0}
                      title="Mover para cima"
                      aria-label={`Subir ${rotuloDe(linha)}`}
                    >
                      <ChevronUp className="h-4 w-4" />
                    </AcaoLinha>
                    <AcaoLinha
                      onClick={() => moverUmaCasa(linha.key, "down")}
                      disabled={i === naGrade.length - 1}
                      title="Mover para baixo"
                      aria-label={`Descer ${rotuloDe(linha)}`}
                    >
                      <ChevronDown className="h-4 w-4" />
                    </AcaoLinha>
                    <AcaoLinha
                      onClick={() => editar(linha)}
                      title="Editar coluna"
                      aria-label={`Editar ${rotuloDe(linha)}`}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </AcaoLinha>
                  </div>
                  <AcaoLinha
                    onClick={() => onTogglePin?.(linha.key, !fixada(linha))}
                    title={fixada(linha) ? "Desafixar coluna" : "Fixar coluna à esquerda"}
                    aria-label={`${fixada(linha) ? "Desafixar" : "Fixar"} ${rotuloDe(linha)}`}
                    aria-pressed={fixada(linha)}
                    className={cn(
                      fixada(linha)
                        ? "bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary"
                        : "opacity-0 focus-visible:opacity-100 group-hover:opacity-100",
                    )}
                  >
                    {/*
                      Alfinete simples nos dois estados, mudando só a cor e o
                      preenchimento. O `PinOff` (alfinete CORTADO) dizia "não dá
                      para fixar", e não "não está fixada" — era o ícone errado
                      para o estado de repouso.
                    */}
                    <Pin className={cn("h-3.5 w-3.5", fixada(linha) && "fill-current")} />
                  </AcaoLinha>
                  <AcaoLinha
                    onClick={() => alternarVisivel(linha.key, false)}
                    title="Tirar da grade"
                    aria-label={`Tirar ${rotuloDe(linha)} da grade`}
                    className="hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Minus className="h-4 w-4" />
                  </AcaoLinha>
                </div>
              </div>
            ))}
            {/* Alvo de soltura no fim da lista. */}
            {arrastado && alvo === null && (
              <div className="mx-1 h-0.5 rounded-full bg-primary" aria-hidden="true" />
            )}

            {/*
              Grade só com o ID é o ponto de partida de quem ainda não tem visão
              — e sem uma palavra aqui a pessoa encara um painel vazio sem saber
              que a ação está do outro lado.
            */}
            {naGrade.length === 0 && (
              <div className="mt-6 px-4 text-center text-xs leading-relaxed text-muted-foreground">
                Só a coluna ID está na grade.
                <br />
                Use o <Plus className="inline h-3 w-3 align-[-1px]" /> à esquerda para trazer as
                colunas que você quer ver.
              </div>
            )}
          </div>
        </section>
      </div>

      {/*
        Rodapé: o placar e a saída. A frase que morava aqui repetia palavra por
        palavra a descrição do topo. Não há "Salvar": cada alteração já vale na
        hora — o "Concluir" só fecha, e diz isso.
      */}
      <div className="flex items-center gap-3 border-t px-6 py-3">
        <span className="text-xs text-muted-foreground">
          <strong className="font-semibold tabular-nums text-foreground">
            {naGrade.length + 1}
          </strong>{" "}
          de <span className="tabular-nums">{nonId.length + 1}</span> colunas na grade · as
          alterações valem na hora
        </span>
        <DialogClose asChild>
          <Button size="sm" variant="outline" className="ml-auto h-8 px-4 text-xs">
            Concluir
          </Button>
        </DialogClose>
      </div>
      {/* Editor coluna nativa */}
      {editingNativeId && (
        <NativeEditor
          column={nativeColumns.find((coluna) => coluna.id === editingNativeId)!}
          override={cfg.overrides[editingNativeId] ?? {}}
          rotulo={cfg.rotulos[editingNativeId]}
          visivel={visivel(editingNativeId)}
          podeRenomear={podeRenomear}
          onClose={() => setEditingNativeId(null)}
          onVisivel={(mostrar) => alternarVisivel(editingNativeId, mostrar)}
        />
      )}

      {/* Editor coluna custom */}
      {editingCustomId &&
        (() => {
          const col = cfg.custom.find((coluna) => coluna.id === editingCustomId)!;
          return (
            <CustomEditor
              column={col}
              mode="edit"
              visivel={visivel(`cf:${col.technicalName}`)}
              onVisivel={alternarVisivel}
              onClose={() => setEditingCustomId(null)}
            />
          );
        })()}

      {creating && (
        <CustomEditor
          mode="create"
          visivel
          onVisivel={alternarVisivel}
          onClose={() => setCreating(false)}
        />
      )}
    </div>
  );
}

function NativeEditor({
  column,
  override,
  rotulo,
  visivel,
  podeRenomear,
  onClose,
  onVisivel,
}: {
  column: NativeColumnMeta;
  override: NativeOverride;
  /** Rótulo compartilhado atual, se a coluna já foi renomeada. */
  rotulo?: string;
  visivel: boolean;
  podeRenomear: boolean;
  onClose: () => void;
  onVisivel: (visible: boolean) => void;
}) {
  const rotuloAtual = rotulo?.trim() || column.defaultLabel;
  const [label, setLabel] = useState(rotuloAtual);
  const [visible, setVisible] = useState(visivel);
  const [salvando, setSalvando] = useState(false);
  const minMax = Math.max(column.defaultMaxLength ?? 0, override.maxLength ?? 0);
  const [maxLength, setMaxLength] = useState<number | undefined>(
    override.maxLength ?? column.defaultMaxLength,
  );

  const save = () => {
    // O rótulo vai ao SERVIDOR (vale para todos) e pode ser recusado; o resto é
    // preferência de quem está editando. Só fecha depois de o rótulo gravar —
    // fechar antes deixaria a pessoa achando que renomeou.
    void (async () => {
      const novo = label.trim();
      if (podeRenomear && novo !== rotuloAtual) {
        setSalvando(true);
        try {
          await setRotuloNativo(column.id, novo === column.defaultLabel ? null : novo);
        } catch (erro) {
          toast.error(erro instanceof Error ? erro.message : "Não foi possível renomear a coluna.");
          setSalvando(false);
          return;
        }
      }
      setNativeOverride(column.id, { maxLength }, column.defaultMaxLength);
      if (visible !== visivel) onVisivel(visible);
      onClose();
    })();
  };

  return (
    <Dialog open onOpenChange={(aberto) => !aberto && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Editar coluna nativa</DialogTitle>
          <DialogDescription>
            Apenas rótulo, visibilidade e tamanho máximo (só para aumentar) podem ser alterados.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ReadOnly label="Nome técnico" value={column.technicalName} />
          <ReadOnly label="Tipo" value={CAMPO_TIPO_LABEL[column.type]} />
          <ReadOnly label="Entidade vinculada" value={ENTIDADE_LABEL[column.entidade]} />

          <div>
            <Label className="text-xs">Descrição / rótulo</Label>
            <Input
              value={label}
              disabled={!podeRenomear}
              placeholder={column.defaultLabel}
              onChange={(evento) => setLabel(evento.target.value)}
            />
            <p className="mt-1 text-[11px] text-muted-foreground">
              {podeRenomear
                ? `Vale para todos os usuários. Deixe em branco para voltar ao nome original ("${column.defaultLabel}").`
                : "O rótulo vale para todos os usuários; só quem tem a permissão de gerenciar colunas pode alterá-lo."}
            </p>
          </div>

          {column.defaultMaxLength != null && (
            <div>
              <Label className="text-xs">Qtd. máxima de caracteres (mínimo {minMax})</Label>
              <Input
                type="number"
                min={minMax}
                value={maxLength ?? ""}
                onChange={(evento) => {
                  const tamanho =
                    evento.target.value === "" ? undefined : Number(evento.target.value);
                  if (tamanho != null && tamanho < minMax) return;
                  setMaxLength(tamanho);
                }}
              />
            </div>
          )}

          <div className="flex items-center justify-between rounded-md border p-2">
            <Label className="text-xs">Visível</Label>
            <Switch checked={visible} onCheckedChange={setVisible} />
          </div>

          <Alert>
            <AlertCircle className="h-4 w-4" />
            <AlertDescription className="text-xs">
              O nome técnico <code className="font-mono">{column.technicalName}</code> é usado por
              todas as fórmulas, filtros e exportações. Mesmo após renomear o rótulo, regras
              continuam funcionando.
            </AlertDescription>
          </Alert>
        </div>
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={save} disabled={salvando}>
            Salvar
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CustomEditor({
  column,
  mode,
  visivel,
  onVisivel,
  onClose,
}: {
  column?: CustomColumn;
  mode: "create" | "edit";
  /** Se a coluna aparece hoje na grade (a mesma leitura dos interruptores). */
  visivel: boolean;
  /** Troca a visibilidade pelo mesmo caminho do interruptor da lista. */
  onVisivel: (key: string, visible: boolean) => void;
  onClose: () => void;
}) {
  const [label, setLabel] = useState(column?.label ?? "");
  const [technicalName, setTechnicalName] = useState(column?.technicalName ?? "");
  const [type, setType] = useState<CampoTipo>(column?.type ?? "texto");
  const [entidade, setEntidade] = useState<EntidadeVinculada>(
    column?.entidade ?? "MANUTENCAO_CONEXOS",
  );
  const [visible, setVisible] = useState(visivel);
  const [opcoes, setOpcoes] = useState<string>((column?.opcoes ?? []).join("\n"));
  const minMax = column?.maxLength ?? 0;
  const [maxLength, setMaxLength] = useState<number | undefined>(
    column?.maxLength ?? defaultMaxLengthForType(column?.type ?? "texto"),
  );

  // auto-gera nome técnico na criação
  const suggestedTech = useMemo(() => {
    if (mode === "edit") return technicalName;
    return label
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .toLowerCase();
  }, [label, mode, technicalName]);

  const save = () => {
    if (!label.trim()) {
      window.alert("Informe a descrição/rótulo.");
      return;
    }
    const opcoesArr =
      type === "lista"
        ? opcoes
            .split("\n")
            .map((opcao) => opcao.trim())
            .filter(Boolean)
        : undefined;
    if (type === "lista" && (!opcoesArr || opcoesArr.length === 0)) {
      window.alert("Informe ao menos uma opção para o tipo Lista de opções.");
      return;
    }
    // A definição agora é gravada no SERVIDOR (schema compartilhado), então isto
    // é assíncrono e pode ser recusado — por permissão ou por nome já em uso.
    // Falhar em silêncio deixaria o usuário achando que salvou.
    void (async () => {
      try {
        if (mode === "create") {
          const tech = (technicalName || suggestedTech || "campo").trim();
          const criada = await addCustomColumn({
            technicalName: tech,
            label: label.trim(),
            type,
            entidade,
            maxLength,
            opcoes: opcoesArr,
          });
          // Visibilidade é de cada usuário; entra depois de a coluna existir.
          if (!visible) onVisivel(`cf:${criada.technicalName}`, false);
          toast.success(`Coluna "${criada.label}" criada.`);
        } else if (column) {
          // Rótulo, entidade, tamanho e opções: schema, vale para todos.
          await updateCustomColumn(column.id, {
            label: label.trim(),
            entidade,
            maxLength,
            opcoes: opcoesArr,
          });
          // Visibilidade: só desta pessoa, e SÓ desta coluna.
          if (visible !== visivel) onVisivel(`cf:${column.technicalName}`, visible);
          toast.success("Coluna atualizada.");
        }
        onClose();
      } catch (erro) {
        toast.error(erro instanceof Error ? erro.message : "Não foi possível salvar a coluna.");
      }
    })();
  };

  return (
    <Dialog open onOpenChange={(aberto) => !aberto && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{mode === "create" ? "Nova coluna" : "Editar coluna"}</DialogTitle>
          <DialogDescription>
            Tipo e nome técnico não podem ser alterados após a criação.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label className="text-xs">Descrição / rótulo *</Label>
            <Input value={label} onChange={(evento) => setLabel(evento.target.value)} />
            <p className="mt-1 text-[11px] text-muted-foreground">Vale para todos os usuários.</p>
          </div>

          {mode === "create" ? (
            <>
              <div>
                <Label className="text-xs">Nome técnico (estável)</Label>
                <Input
                  value={technicalName || suggestedTech}
                  onChange={(evento) =>
                    setTechnicalName(
                      evento.target.value.replace(/[^a-zA-Z0-9_]/g, "").toLowerCase(),
                    )
                  }
                  placeholder={suggestedTech}
                />
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Será usado por regras internas e não muda mais.
                </p>
              </div>
              <div>
                <Label className="text-xs">Tipo *</Label>
                <Select value={type} onValueChange={(valor) => setType(valor as CampoTipo)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TIPOS.map((tipo) => (
                      <SelectItem key={tipo} value={tipo}>
                        {CAMPO_TIPO_LABEL[tipo]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </>
          ) : (
            <>
              <ReadOnly label="Nome técnico" value={column!.technicalName} />
              <ReadOnly label="Tipo" value={CAMPO_TIPO_LABEL[column!.type]} />
            </>
          )}

          <div>
            <Label className="text-xs">Entidade vinculada *</Label>
            <Select
              value={entidade}
              onValueChange={(valor) => setEntidade(valor as EntidadeVinculada)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ENTIDADES.map((opcao) => (
                  <SelectItem key={opcao} value={opcao}>
                    {ENTIDADE_LABEL[opcao]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Use “Manutenção de Conexos” quando o campo não pertencer a um cadastro existente.
            </p>
          </div>

          {(type === "texto" || type === "numero" || type === "valor") && (
            <div>
              <Label className="text-xs">
                Qtd. máxima de caracteres{" "}
                {mode === "edit" && minMax > 0 ? `(mínimo ${minMax})` : ""}
              </Label>
              <Input
                type="number"
                min={minMax}
                value={maxLength ?? ""}
                onChange={(evento) => {
                  const tamanho =
                    evento.target.value === "" ? undefined : Number(evento.target.value);
                  if (tamanho != null && mode === "edit" && tamanho < minMax) return;
                  setMaxLength(tamanho);
                }}
              />
            </div>
          )}

          {type === "lista" && (
            <div>
              <Label className="text-xs">Opções (uma por linha) *</Label>
              <textarea
                className="mt-1 min-h-24 w-full rounded-md border bg-background p-2 text-sm"
                value={opcoes}
                onChange={(evento) => setOpcoes(evento.target.value)}
                placeholder={"Opção A\nOpção B\nOpção C"}
              />
            </div>
          )}

          <div className="flex items-center justify-between rounded-md border p-2">
            <Label className="text-xs flex items-center gap-1">
              {visible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
              Visível na tabela e nas fichas
            </Label>
            <Switch checked={visible} onCheckedChange={setVisible} />
          </div>
        </div>
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={save}>Salvar</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Pílula de contagem ao lado do título de cada painel. */
function Contagem({ n, destaque }: { n: number; destaque?: boolean }) {
  return (
    <span
      className={cn(
        "rounded-full px-2 py-px text-[10px] font-semibold tabular-nums",
        destaque ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
      )}
    >
      {n}
    </span>
  );
}

/** O tipo da coluna como etiqueta — lê-se de relance, sem competir com o rótulo. */
function TipoChip({ tipo }: { tipo: CampoTipo }) {
  return (
    <span className="shrink-0 rounded-md border border-border/70 bg-muted/50 px-1.5 py-px text-[9.5px] text-muted-foreground">
      {CAMPO_TIPO_LABEL[tipo]}
    </span>
  );
}

/**
 * O número de ordem da coluna, editável no lugar. Parece o número de antes —
 * mesmo tamanho, sem borda — e só mostra o campo no foco. Enter ou sair do
 * campo aplica; Esc ou um valor inválido devolve o número atual.
 */
function NumeroDeOrdem({
  valor,
  max,
  rotulo,
  onMudar,
}: {
  valor: number;
  max: number;
  rotulo: string;
  onMudar: (n: number) => void;
}) {
  const [texto, setTexto] = useState(String(valor));
  useEffect(() => setTexto(String(valor)), [valor]);
  const aplicar = () => {
    const numero = Number.parseInt(texto, 10);
    if (!Number.isFinite(numero)) return setTexto(String(valor));
    const alvo = Math.min(Math.max(numero, 2), max);
    setTexto(String(valor));
    if (alvo !== valor) onMudar(alvo);
  };
  return (
    <input
      type="text"
      inputMode="numeric"
      data-numero-ordem=""
      value={texto}
      onChange={(evento) => setTexto(evento.target.value.replace(/\D/g, "").slice(0, 3))}
      onFocus={(evento) => evento.currentTarget.select()}
      onBlur={aplicar}
      onKeyDown={(evento) => {
        if (evento.key === "Enter") evento.currentTarget.blur();
        else if (evento.key === "Escape") {
          setTexto(String(valor));
          requestAnimationFrame(() => (evento.target as HTMLInputElement).blur());
        }
      }}
      title="Digite a posição da coluna na grade"
      aria-label={`Posição de ${rotulo}`}
      className="w-5 shrink-0 rounded-sm bg-transparent p-0 text-right text-[10px] tabular-nums text-muted-foreground outline-none hover:bg-muted focus:bg-background focus:text-foreground focus:ring-1 focus:ring-primary"
    />
  );
}

/** Botão de ícone das linhas da grade: mesmo tamanho e mesmo retorno em todos. */
function AcaoLinha({ className, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={cn(
        "flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-30",
        className,
      )}
      {...props}
    />
  );
}

function ReadOnly({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <Label className="text-xs text-muted-foreground">{label}</Label>
      <div className="mt-1 rounded-md border bg-muted/40 px-2 py-1.5 font-mono text-xs">
        {value}
      </div>
    </div>
  );
}
