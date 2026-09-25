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
import { toast } from "sonner";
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
const tecnicoDe = (l: Linha) => (l.tipo === "nativa" ? l.nat.technicalName : l.cus.technicalName);
const tipoDe = (l: Linha) => (l.tipo === "nativa" ? l.nat.type : l.cus.type);
const entidadeDe = (l: Linha) => (l.tipo === "nativa" ? l.nat.entidade : l.cus.entidade);

export function ColumnsManagerButton({ aberto, onAbertoChange, ...props }: Props) {
  const [abertoLocal, setAbertoLocal] = useState(false);
  const open = aberto ?? abertoLocal;
  const setOpen = (o: boolean) => {
    setAbertoLocal(o);
    onAbertoChange?.(o);
  };
  const { has } = usePermissions();
  const podeGerenciar = has("conexos.gerenciar_colunas") || has("conexos.editar");

  if (!podeGerenciar) return null;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="h-9">
          <Settings2 className="mr-1 h-4 w-4" /> Gerenciar colunas
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>Manutenção de colunas — Conexos</DialogTitle>
          {/*
            Uma linha, e só. Isto já foram treze: a explicação inteira ficava
            aqui, no topo, relida à força por quem abria o diálogo pela
            quinquagésima vez só para esconder uma coluna. Ela mudou-se para
            trás do “Como funciona”, dentro do gerenciador.
          */}
          <DialogDescription>
            A lista da direita é a grade: o que estiver nela aparece na tela, nessa ordem.
          </DialogDescription>
        </DialogHeader>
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
  const visivel = useCallback((k: string) => colunaVisivel?.(k) ?? true, [colunaVisivel]);

  /** Todas as colunas menos o "id", na ordem gravada. É sobre ela que se move. */
  const nonId = useMemo(() => keys.filter((k) => k !== "id"), [keys]);

  const linhaDe = useCallback(
    (k: string): Linha | null => {
      if (isCustomKey(k)) {
        const c = cfg.custom.find((x) => `cf:${x.technicalName}` === k);
        return c ? { key: k, tipo: "usuario", cus: c } : null;
      }
      const n = nativeColumns.find((x) => x.id === k);
      return n ? { key: k, tipo: "nativa", nat: n } : null;
    },
    [cfg.custom, nativeColumns],
  );

  const rotuloDe = useCallback(
    (l: Linha) =>
      l.tipo === "nativa" ? effectiveLabel(l.nat.id, l.nat.defaultLabel, cfg.rotulos) : l.cus.label,
    [cfg.rotulos],
  );
  /** O que está NA GRADE, na ordem — sem o "id", que é sempre a primeira. */
  const naGrade = useMemo(
    () =>
      nonId
        .filter((k) => visivel(k))
        .map(linhaDe)
        .filter((l): l is Linha => l !== null),
    [nonId, visivel, linhaDe],
  );

  /** O que está FORA da grade, agrupado por entidade e filtrado pela busca. */
  const disponiveis = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    const fora = nonId
      .filter((k) => !visivel(k))
      .map(linhaDe)
      .filter((l): l is Linha => l !== null)
      .filter(
        (l) =>
          !termo ||
          rotuloDe(l).toLowerCase().includes(termo) ||
          tecnicoDe(l).toLowerCase().includes(termo),
      );
    const grupos = new Map<EntidadeVinculada, Linha[]>();
    for (const l of fora) {
      const e = entidadeDe(l);
      const atual = grupos.get(e);
      if (atual) atual.push(l);
      else grupos.set(e, [l]);
    }
    return [...grupos.entries()];
  }, [nonId, visivel, linhaDe, rotuloDe, busca]);

  const totalFora = useMemo(() => nonId.filter((k) => !visivel(k)).length, [nonId, visivel]);

  // ── MOVER ─────────────────────────────────────────────────────────────────
  //
  // A tela move sobre a lista VISÍVEL; a gravação é sobre a lista COMPLETA.
  // `antesDe` é a chave visível diante da qual `key` deve parar (null = no fim).
  const moverPara = (key: string, antesDe: string | null) => {
    if (key === "id" || key === antesDe) return;
    const sem = nonId.filter((k) => k !== key);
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
    const vis = naGrade.map((l) => l.key);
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
      const r = el.getBoundingClientRect();
      if (clientY < r.top + r.height / 2) return el.dataset.colKey ?? null;
    }
    return null;
  };

  const aoArrastar = (e: React.PointerEvent, key: string) => {
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    arrastadoRef.current = key;
    setArrastado(key);
    setAlvo(undefined);
  };
  const aoMover = (e: React.PointerEvent) => {
    if (!arrastadoRef.current) return;
    setAlvo(alvoEm(e.clientY));
  };
  const aoSoltar = (e: React.PointerEvent) => {
    const key = arrastadoRef.current;
    arrastadoRef.current = null;
    setArrastado(null);
    const destino = alvo;
    setAlvo(undefined);
    if (!key || destino === undefined) return;
    (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
    moverPara(key, destino);
  };

  // ── VISIBILIDADE ──────────────────────────────────────────────────────────
  //
  // Quem decide é a VISÃO em uso, na rota: este gerenciador só avisa, e cada
  // controle LÊ de `visivel()` — a mesma função da grade.
  function alternarVisivel(key: string, v: boolean) {
    onToggleVisible?.(key, v);
  }
  // Várias colunas numa alteração só: numa visão do sistema, uma por coluna
  // pediria uma visão nova por coluna.
  function alternarTodas(chaves: string[], v: boolean) {
    const alvos = chaves.filter((k) => k !== "id");
    if (onToggleVisibleEmLote) onToggleVisibleEmLote(alvos, v);
    else for (const k of alvos) onToggleVisible?.(k, v);
  }

  const fixada = (l: Linha) =>
    colPinned?.[l.key] !== undefined
      ? colPinned[l.key]
      : l.tipo === "nativa"
        ? (l.nat.defaultSticky ?? false)
        : false;

  const editar = (l: Linha) =>
    l.tipo === "nativa" ? setEditingNativeId(l.nat.id) : setEditingCustomId(l.cus.id);

  return (
    <div className="mt-1 flex flex-col gap-3">
      {/* Barra: ajuda + criar */}
      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          size="sm"
          className="h-8 gap-1.5 px-2 text-xs text-muted-foreground"
          onClick={() => setAjudaAberta((a) => !a)}
          aria-expanded={ajudaAberta}
        >
          <HelpCircle className="h-4 w-4" />
          Como funciona
        </Button>
        <div className="flex-1" />
        <Button size="sm" className="h-8" onClick={() => setCreating(true)}>
          <Plus className="mr-1 h-4 w-4" /> Nova coluna
        </Button>
      </div>

      {/*
        A explicação vive AQUI, fechada por padrão. Ela era oito linhas de texto
        no topo do diálogo, lidas uma vez e reencontradas para sempre por quem
        só queria mexer numa coluna.
      */}
      {ajudaAberta && (
        <div className="rounded-lg border border-primary/25 bg-primary/5 p-3 text-xs leading-relaxed text-foreground/80">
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

      <div className="flex h-[54vh] overflow-hidden rounded-lg border">
        {/* ── DISPONÍVEIS ─────────────────────────────────────────────── */}
        {/* `data-painel` é ponto de apoio do e2e: sem ele o teste teria de
            distinguir os dois lados por posição, e qualquer ajuste de layout o
            quebraria de novo. */}
        <div data-painel="disponiveis" className="flex w-[44%] flex-col border-r">
          <div className="flex flex-col gap-2 px-3 pb-2 pt-3">
            <div className="flex items-baseline gap-2">
              <span className="text-xs font-semibold">Disponíveis</span>
              <span className="text-[11px] text-muted-foreground">· {totalFora} fora da grade</span>
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder={`Buscar entre ${nonId.length + 1} colunas…`}
                className="h-8 pl-8 text-xs"
                aria-label="Buscar coluna"
              />
            </div>
          </div>
          <div className="flex-1 overflow-y-auto px-2 pb-2">
            {disponiveis.length === 0 ? (
              <div className="px-2 py-6 text-center text-xs text-muted-foreground">
                {busca.trim()
                  ? "Nenhuma coluna fora da grade com esse termo."
                  : "Todas as colunas já estão na grade."}
              </div>
            ) : (
              disponiveis.map(([entidade, itens]) => (
                <div key={entidade}>
                  <div className="flex items-center justify-between px-2 pb-1 pt-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {ENTIDADE_LABEL[entidade]}
                    </span>
                    <button
                      type="button"
                      className="rounded px-1 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/10"
                      onClick={() =>
                        alternarTodas(
                          itens.map((l) => l.key),
                          true,
                        )
                      }
                    >
                      Adicionar todas
                    </button>
                  </div>
                  {itens.map((l) => (
                    <div
                      key={l.key}
                      data-col-key={l.key}
                      className="group flex h-10 items-center gap-2 rounded-md px-2 hover:bg-muted/60"
                    >
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-6 w-6 shrink-0 border-primary/30 bg-primary/5 p-0 text-primary"
                        onClick={() => alternarVisivel(l.key, true)}
                        title="Trazer para a grade"
                        aria-label={`Trazer ${rotuloDe(l)} para a grade`}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </Button>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 truncate text-xs">
                          <span className="truncate">{rotuloDe(l)}</span>
                          {l.tipo === "usuario" && (
                            <Badge variant="secondary" className="shrink-0 text-[9px]">
                              usuário
                            </Badge>
                          )}
                        </div>
                        <div className="truncate font-mono text-[9.5px] text-muted-foreground">
                          {tecnicoDe(l)}
                        </div>
                      </div>
                      <span className="shrink-0 text-[10px] text-muted-foreground">
                        {CAMPO_TIPO_LABEL[tipoDe(l)]}
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-6 w-6 shrink-0 p-0 opacity-0 group-hover:opacity-100"
                        onClick={() => editar(l)}
                        title="Editar coluna"
                        aria-label={`Editar ${rotuloDe(l)}`}
                      >
                        <Pencil className="h-3 w-3" />
                      </Button>
                    </div>
                  ))}
                </div>
              ))
            )}
          </div>
        </div>

        {/* ── NA GRADE ────────────────────────────────────────────────── */}
        <div data-painel="grade" className="flex flex-1 flex-col bg-muted/20">
          <div className="flex items-center gap-2 px-3 pb-2 pt-3">
            <span className="text-xs font-semibold">Na grade</span>
            <span className="text-[11px] text-muted-foreground">
              · {naGrade.length + 1} {naGrade.length === 0 ? "coluna" : "colunas"}, nesta ordem
            </span>
            <div className="flex-1" />
            <button
              type="button"
              className="rounded px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:bg-muted disabled:pointer-events-none disabled:opacity-40"
              onClick={() =>
                alternarTodas(
                  naGrade.map((l) => l.key),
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
            className="flex-1 space-y-1 overflow-y-auto px-2 pb-2"
            onPointerMove={aoMover}
            onPointerUp={aoSoltar}
          >
            {/* A coluna ID é sempre a primeira e não sai da grade. */}
            <div className="flex h-10 items-center gap-2 rounded-md border bg-background/60 px-2">
              <span className="w-4" />
              <span className="w-5 text-right text-[10px] text-muted-foreground">1</span>
              <span className="flex-1 truncate text-xs text-muted-foreground">ID</span>
              <Lock className="h-3 w-3 text-muted-foreground" aria-label="Sempre a primeira" />
            </div>

            {naGrade.map((l, i) => (
              <div key={l.key}>
                {alvo === l.key && arrastado && (
                  <div className="mx-1 mb-1 h-0.5 rounded-full bg-primary" aria-hidden="true" />
                )}
                <div
                  data-col-key={l.key}
                  className={cn(
                    "flex h-10 items-center gap-2 rounded-md border bg-background px-2",
                    arrastado === l.key && "border-primary opacity-60 shadow-sm",
                  )}
                >
                  <button
                    type="button"
                    className="w-4 shrink-0 cursor-grab text-muted-foreground/60 hover:text-foreground"
                    onPointerDown={(e) => aoArrastar(e, l.key)}
                    title="Arraste para reordenar"
                    aria-label={`Arrastar ${rotuloDe(l)}`}
                  >
                    <GripVertical className="h-4 w-4" />
                  </button>
                  <span className="w-5 shrink-0 text-right text-[10px] tabular-nums text-muted-foreground">
                    {i + 2}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 truncate text-xs">
                      <span className="truncate">{rotuloDe(l)}</span>
                      {l.tipo === "usuario" && (
                        <Badge variant="secondary" className="shrink-0 text-[9px]">
                          usuário
                        </Badge>
                      )}
                    </div>
                  </div>
                  {/* Setas: o caminho de teclado, e a saída de quem não quer arrastar. */}
                  <div className="flex shrink-0 flex-col">
                    <button
                      type="button"
                      onClick={() => moverUmaCasa(l.key, "up")}
                      disabled={i === 0}
                      title="Mover para cima"
                      aria-label={`Subir ${rotuloDe(l)}`}
                      className="flex h-3.5 w-5 items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-30"
                    >
                      <ChevronUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moverUmaCasa(l.key, "down")}
                      disabled={i === naGrade.length - 1}
                      title="Mover para baixo"
                      aria-label={`Descer ${rotuloDe(l)}`}
                      className="flex h-3.5 w-5 items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-30"
                    >
                      <ChevronDown className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <Button
                    size="sm"
                    variant={fixada(l) ? "secondary" : "ghost"}
                    className="h-6 w-6 shrink-0 p-0"
                    onClick={() => onTogglePin?.(l.key, !fixada(l))}
                    title={fixada(l) ? "Desafixar coluna" : "Fixar coluna à esquerda"}
                    aria-label={`${fixada(l) ? "Desafixar" : "Fixar"} ${rotuloDe(l)}`}
                  >
                    {/*
                      Alfinete simples nos dois estados, mudando só a cor e o
                      preenchimento. O `PinOff` (alfinete CORTADO) dizia "não dá
                      para fixar", e não "não está fixada" — era o ícone errado
                      para o estado de repouso.
                    */}
                    <Pin
                      className={cn(
                        "h-3 w-3",
                        fixada(l) ? "fill-primary text-primary" : "text-muted-foreground/60",
                      )}
                    />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-6 w-6 shrink-0 p-0"
                    onClick={() => editar(l)}
                    title="Editar coluna"
                    aria-label={`Editar ${rotuloDe(l)}`}
                  >
                    <Pencil className="h-3 w-3" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-6 w-6 shrink-0 p-0 text-muted-foreground hover:text-foreground"
                    onClick={() => alternarVisivel(l.key, false)}
                    title="Tirar da grade"
                    aria-label={`Tirar ${rotuloDe(l)} da grade`}
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </Button>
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
        </div>
      </div>

      <div className="flex items-center gap-3">
        <span className="text-xs text-muted-foreground">
          O que está à direita é o que aparece na grade, nesta ordem.
        </span>
      </div>
      {/* Editor coluna nativa */}
      {editingNativeId && (
        <NativeEditor
          column={nativeColumns.find((c) => c.id === editingNativeId)!}
          override={cfg.overrides[editingNativeId] ?? {}}
          rotulo={cfg.rotulos[editingNativeId]}
          visivel={visivel(editingNativeId)}
          podeRenomear={podeRenomear}
          onClose={() => setEditingNativeId(null)}
          onVisivel={(v) => alternarVisivel(editingNativeId, v)}
        />
      )}

      {/* Editor coluna custom */}
      {editingCustomId &&
        (() => {
          const col = cfg.custom.find((c) => c.id === editingCustomId)!;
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
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "Não foi possível renomear a coluna.");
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
    <Dialog open onOpenChange={(o) => !o && onClose()}>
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
              onChange={(e) => setLabel(e.target.value)}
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
                onChange={(e) => {
                  const n = e.target.value === "" ? undefined : Number(e.target.value);
                  if (n != null && n < minMax) return;
                  setMaxLength(n);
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
            .map((o) => o.trim())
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
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Não foi possível salvar a coluna.");
      }
    })();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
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
            <Input value={label} onChange={(e) => setLabel(e.target.value)} />
            <p className="mt-1 text-[11px] text-muted-foreground">Vale para todos os usuários.</p>
          </div>

          {mode === "create" ? (
            <>
              <div>
                <Label className="text-xs">Nome técnico (estável)</Label>
                <Input
                  value={technicalName || suggestedTech}
                  onChange={(e) =>
                    setTechnicalName(e.target.value.replace(/[^a-zA-Z0-9_]/g, "").toLowerCase())
                  }
                  placeholder={suggestedTech}
                />
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Será usado por regras internas e não muda mais.
                </p>
              </div>
              <div>
                <Label className="text-xs">Tipo *</Label>
                <Select value={type} onValueChange={(v) => setType(v as CampoTipo)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TIPOS.map((t) => (
                      <SelectItem key={t} value={t}>
                        {CAMPO_TIPO_LABEL[t]}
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
            <Select value={entidade} onValueChange={(v) => setEntidade(v as EntidadeVinculada)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ENTIDADES.map((e) => (
                  <SelectItem key={e} value={e}>
                    {ENTIDADE_LABEL[e]}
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
                onChange={(e) => {
                  const n = e.target.value === "" ? undefined : Number(e.target.value);
                  if (n != null && mode === "edit" && n < minMax) return;
                  setMaxLength(n);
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
                onChange={(e) => setOpcoes(e.target.value)}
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
