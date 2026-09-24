import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Plus,
  Pencil,
  Eye,
  EyeOff,
  Trash2,
  Lock,
  AlertCircle,
  Settings2,
  Pin,
  PinOff,
  ChevronUp,
  ChevronDown,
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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
          <DialogDescription>
            Inclua, altere ou oculte colunas exibidas na tela de Manutenção de Conexos. Para
            reordenar, digite o número da posição desejada na coluna "Ordem" e tecle Enter (as
            demais colunas são renumeradas automaticamente) — ou use as setas para mover de uma em
            uma. A ordenação é ÚNICA: as colunas criadas por usuários entram no meio das nativas, e
            as colunas ocultas também ocupam posição — assim elas já ficam no lugar certo para
            quando forem exibidas. Por isso a numeração conta TODAS as colunas, e não só as
            visíveis: havendo uma oculta antes dela, a coluna de número 5 não é a quinta da grade.
            As colunas (quais aparecem, a ordem, as fixadas e as larguras) pertencem à visão em uso:
            numa visão do sistema (como a Padrão) elas são as mesmas para todos, e qualquer
            alteração pede para salvar uma visão sua; numa visão sua, a alteração a deixa
            “(alterada)” até você salvar. Renomear uma coluna vale para todos os usuários e não
            altera fórmulas nem regras internas — o sistema sempre usa o nome técnico estável.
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

  // Lista única de chaves na ordem do grid (vinda da rota, fonte da verdade).
  // "id" sempre primeiro; a ordem é calculada pelo sistema — o usuário só
  // reordena pelas setas, sem digitar números.
  const keys = useMemo(() => orderedKeys ?? [], [orderedKeys]);
  const isCustomKey = (key: string) => key.startsWith("cf:");
  const visivel = useCallback((k: string) => colunaVisivel?.(k) ?? true, [colunaVisivel]);

  // ── NUMERAÇÃO: uma ordem só, cobrindo TODAS as colunas ────────────────────
  //
  // A posição conta todas as colunas: nativas, do usuário e também as OCULTAS.
  //
  // Isto é uma troca consciente. Antes a numeração contava só as visíveis, para
  // bater com o que se enxerga na grade; o preço era a coluna oculta não ter
  // número nenhum (aparecia "—") nem poder ser posicionada. Como posicionar a
  // oculta é justamente o que permite deixá-la pronta para o dia em que for
  // exibida, a referência passou a ser a ordem completa. O efeito colateral,
  // aceito: havendo uma coluna oculta antes dela, a coluna de número 5 não é a
  // quinta da grade.
  const nonId = useMemo(() => keys.filter((k) => k !== "id"), [keys]);

  /** Posição exibida: 1 = "id" (fixa); as demais seguem a ordem completa. */
  const positionOf = (key: string) => {
    if (key === "id") return 1;
    const i = nonId.indexOf(key);
    return i === -1 ? 0 : i + 2;
  };

  /**
   * Lista sobre a qual a coluna se move: TODAS as colunas, menos o "id".
   *
   * Já foi restrita às "irmãs" — mesma aba e mesma visibilidade —, e era essa
   * única condição que impedia as duas coisas ao mesmo tempo: intercalar uma
   * coluna do usuário no meio das nativas e posicionar uma coluna oculta. A
   * ordem GRAVADA (`colOrder`) sempre foi um mapa único cobrindo as duas
   * famílias, e o arraste no cabeçalho da grade já as intercalava — só este
   * diálogo proibia. Por isso nada mudou no banco nem no servidor.
   */
  const listaDe = (key: string) => (key === "id" ? [] : nonId);

  /**
   * Reinsere `key` na posição `alvo` (0-based, sobre a lista sem o "id"),
   * preservando a ordem relativa de todo o resto.
   */
  const reinserir = (key: string, alvo: number) => {
    const todas = listaDe(key);
    const atual = todas.indexOf(key);
    if (atual === -1) return;
    const destino = Math.min(Math.max(alvo, 0), todas.length - 1);
    if (destino === atual) return;
    const sem = todas.filter((k) => k !== key);
    sem.splice(destino, 0, key);
    onReorderColumns?.(sem);
  };

  // Move uma posição acima/abaixo. Com a lista única, a seta atravessa a
  // fronteira entre nativas e colunas do usuário e também para sobre uma
  // coluna oculta — que agora ocupa lugar na contagem.
  const moveColumn = (key: string, dir: "up" | "down") => {
    if (key === "id") return;
    const atual = listaDe(key).indexOf(key);
    if (atual === -1) return;
    reinserir(key, dir === "up" ? atual - 1 : atual + 1);
  };

  // Move para uma POSIÇÃO ABSOLUTA (1 = "id", fixa). Vale inclusive para coluna
  // oculta: era exatamente o que faltava.
  const moveToPosition = (key: string, globalPos: number) => {
    if (key === "id" || Number.isNaN(globalPos)) return;
    reinserir(key, globalPos - 2);
  };

  /** Bordas da lista, para desabilitar as setas nas pontas. */
  const limitesDe = (key: string) => {
    const todas = listaDe(key);
    return { index: todas.indexOf(key), last: todas.length - 1 };
  };

  /**
   * As linhas da tabela, numa lista só e na ordem do grid. Nativas e colunas do
   * usuário convivem aqui: o que muda entre elas é o que cada linha OFERECE
   * (remover só existe na do usuário), não o lugar delas na ordenação.
   */
  type LinhaColuna =
    | { key: string; tipo: "nativa"; nat: NativeColumnMeta }
    | { key: string; tipo: "usuario"; cus: CustomColumn };

  const linhas = useMemo<LinhaColuna[]>(
    () =>
      keys
        .map((k): LinhaColuna | null => {
          if (isCustomKey(k)) {
            const c = cfg.custom.find((x) => `cf:${x.technicalName}` === k);
            return c ? { key: k, tipo: "usuario", cus: c } : null;
          }
          const n = nativeColumns.find((x) => x.id === k);
          return n ? { key: k, tipo: "nativa", nat: n } : null;
        })
        .filter((l): l is LinhaColuna => l !== null),
    [keys, nativeColumns, cfg.custom],
  );

  // ── VISIBILIDADE: um caminho só, para as duas abas ─────────────────────────
  //
  // Quem decide é a VISÃO em uso, na rota: este gerenciador só avisa, e cada
  // interruptor LÊ de `visivel()` — a mesma função da grade. (Houve um segundo
  // registro, o override por usuário deste store, e as duas fontes divergiam: o
  // interruptor da aba de colunas do usuário não se movia e as trocas
  // represadas apareciam todas juntas. Hoje ele não entra na visibilidade.)
  function alternarVisivel(key: string, v: boolean) {
    onToggleVisible?.(key, v);
  }

  // Várias colunas numa alteração só: numa visão do sistema, uma por coluna
  // pediria uma visão nova por coluna.
  function alternarTodas(chaves: string[], v: boolean) {
    const alvo = chaves.filter((k) => k !== "id");
    if (onToggleVisibleEmLote) onToggleVisibleEmLote(alvo, v);
    else for (const k of alvo) onToggleVisible?.(k, v);
  }

  const chavesTodas = linhas.map((l) => l.key).filter((k) => k !== "id");

  return (
    <div className="mt-2">
      <div className="flex items-center justify-between gap-4">
        <div className="text-xs text-muted-foreground">
          {linhas.length} coluna(s), {cfg.custom.length} criada(s) por usuários — numa ordenação só:
          uma coluna do usuário pode ficar no meio das nativas.
        </div>
        <Button size="sm" onClick={() => setCreating(true)}>
          <Plus className="mr-1 h-4 w-4" /> Nova coluna
        </Button>
      </div>

      <div className="mt-3 max-h-[60vh] overflow-y-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Rótulo</TableHead>
              <TableHead className="w-28">Tipo</TableHead>
              <TableHead className="w-40">Entidade</TableHead>
              <TableHead className="w-24">Origem</TableHead>
              <TableHead className="w-24 text-center">Ordem</TableHead>
              <TableHead className="w-16 text-center">Fixar</TableHead>
              <VisivelHead
                todasVisiveis={chavesTodas.every(visivel)}
                nenhumaVisivel={!chavesTodas.some(visivel)}
                onTodas={() => alternarTodas(chavesTodas, true)}
                onNenhuma={() => alternarTodas(chavesTodas, false)}
              />
              <TableHead className="w-20" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {linhas.map((l) => {
              const isIdCol = l.key === "id";
              const borda = limitesDe(l.key);
              const oculta = !visivel(l.key);
              const label =
                l.tipo === "nativa"
                  ? effectiveLabel(l.nat.id, l.nat.defaultLabel, cfg.rotulos)
                  : l.cus.label;
              const technicalName = l.tipo === "nativa" ? l.nat.technicalName : l.cus.technicalName;
              const tipoCampo = l.tipo === "nativa" ? l.nat.type : l.cus.type;
              const entidade = l.tipo === "nativa" ? l.nat.entidade : l.cus.entidade;
              // Só a nativa tem padrão de fábrica para a fixação.
              const pinned =
                colPinned?.[l.key] !== undefined
                  ? colPinned[l.key]
                  : l.tipo === "nativa"
                    ? (l.nat.defaultSticky ?? false)
                    : false;
              return (
                <TableRow key={l.key} className={oculta ? "opacity-60" : undefined}>
                  <TableCell>
                    <div className="flex items-center gap-2 font-medium">
                      {label}
                      {l.tipo === "usuario" && (
                        <Badge variant="secondary" className="text-[10px]">
                          usuário
                        </Badge>
                      )}
                    </div>
                    <div className="font-mono text-[10px] text-muted-foreground">
                      {technicalName}
                    </div>
                  </TableCell>
                  <TableCell className="text-xs">
                    {CAMPO_TIPO_LABEL[tipoCampo]}
                    {l.tipo === "usuario" && l.cus.type === "lista" && l.cus.opcoes?.length ? (
                      <div className="text-[10px] text-muted-foreground">
                        {l.cus.opcoes.length} opção(ões)
                      </div>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-xs">{ENTIDADE_LABEL[entidade]}</TableCell>
                  <TableCell>
                    {l.tipo === "nativa" ? (
                      <span
                        className="flex items-center gap-1 text-xs text-muted-foreground"
                        title="Coluna do sistema"
                      >
                        <Lock className="h-3 w-3" aria-hidden="true" /> Sistema
                      </span>
                    ) : (
                      <span className="text-xs text-primary">Usuário</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <OrderCell
                      position={positionOf(l.key)}
                      locked={isIdCol}
                      oculta={oculta}
                      canUp={!isIdCol && borda.index > 0}
                      canDown={!isIdCol && borda.index < borda.last}
                      onUp={() => moveColumn(l.key, "up")}
                      onDown={() => moveColumn(l.key, "down")}
                      onSetPosition={(p) => moveToPosition(l.key, p)}
                    />
                  </TableCell>
                  <TableCell className="text-center">
                    <Button
                      size="sm"
                      variant={pinned ? "secondary" : "ghost"}
                      className="h-7 w-7 p-0"
                      onClick={() => onTogglePin?.(l.key, !pinned)}
                      title={pinned ? "Desafixar coluna" : "Fixar coluna"}
                    >
                      {pinned ? (
                        <Pin className="h-3.5 w-3.5 text-primary" />
                      ) : (
                        <PinOff className="h-3.5 w-3.5 text-muted-foreground" />
                      )}
                    </Button>
                  </TableCell>
                  <TableCell className="text-center">
                    <Switch
                      checked={visivel(l.key)}
                      onCheckedChange={(v) => alternarVisivel(l.key, v)}
                    />
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 w-7 p-0"
                        onClick={() =>
                          l.tipo === "nativa"
                            ? setEditingNativeId(l.nat.id)
                            : setEditingCustomId(l.cus.id)
                        }
                      >
                        <Pencil className="h-3 w-3" />
                      </Button>
                      {l.tipo === "usuario" && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 p-0"
                          onClick={() => {
                            const alvo = l.cus;
                            if (!window.confirm(`Remover a coluna "${alvo.label}"?`)) return;
                            void (async () => {
                              try {
                                const { conexosComValor } = await removeCustomColumn(alvo.id);
                                // O DADO não é apagado junto — dizer isso importa:
                                // recriar a coluna com o mesmo nome técnico o traz
                                // de volta, e ninguém precisa temer o clique.
                                toast.success(
                                  conexosComValor > 0
                                    ? `Coluna removida. O valor segue guardado em ${conexosComValor.toLocaleString("pt-BR")} conexo(s) e reaparece se a coluna for recriada com o mesmo nome técnico.`
                                    : "Coluna removida.",
                                );
                              } catch (e) {
                                toast.error(
                                  e instanceof Error ? e.message : "Não foi possível remover.",
                                );
                              }
                            })();
                          }}
                        >
                          <Trash2 className="h-3 w-3 text-destructive" />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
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

/** Cabeçalho "Visível" com os atalhos Todas/Nenhuma, para a lista inteira. */
function VisivelHead({
  todasVisiveis,
  nenhumaVisivel,
  onTodas,
  onNenhuma,
}: {
  todasVisiveis: boolean;
  nenhumaVisivel: boolean;
  onTodas: () => void;
  onNenhuma: () => void;
}) {
  return (
    <TableHead className="w-20 text-center">
      <div className="flex flex-col items-center gap-1">
        <span>Visível</span>
        <div className="flex gap-1">
          <button
            type="button"
            className="rounded px-1 py-0.5 text-[9px] font-medium bg-primary/10 hover:bg-primary/20 text-primary transition-colors disabled:pointer-events-none disabled:opacity-40"
            onClick={onTodas}
            disabled={todasVisiveis}
            title="Mostrar todas as colunas"
          >
            Todas
          </button>
          <button
            type="button"
            className="rounded px-1 py-0.5 text-[9px] font-medium bg-muted hover:bg-muted/80 text-muted-foreground transition-colors disabled:pointer-events-none disabled:opacity-40"
            onClick={onNenhuma}
            disabled={nenhumaVisivel}
            title="Ocultar todas as colunas"
          >
            Nenhuma
          </button>
        </div>
      </div>
    </TableHead>
  );
}

/** Célula da coluna "Ordem": número editável (digite a posição) + setas. */
function OrderCell({
  position,
  canUp,
  canDown,
  onUp,
  onDown,
  onSetPosition,
  locked,
  oculta,
}: {
  position: number;
  canUp: boolean;
  canDown: boolean;
  onUp: () => void;
  onDown: () => void;
  onSetPosition?: (pos: number) => void;
  locked?: boolean;
  /** Só muda a explicação do campo — a coluna oculta é ordenável como as demais. */
  oculta?: boolean;
}) {
  // Valor digitado no campo; ressincroniza sempre que a posição muda (após
  // qualquer reordenação, seta ou edição de outra linha).
  const [val, setVal] = useState(String(position));
  useEffect(() => setVal(String(position)), [position]);

  const commit = () => {
    const n = parseInt(val, 10);
    if (!Number.isNaN(n) && n !== position) onSetPosition?.(n);
    else setVal(String(position)); // valor inválido/igual: volta ao atual
  };

  return (
    <div className="flex items-center justify-center gap-1.5">
      {locked ? (
        <span className="w-8 text-center text-xs tabular-nums text-muted-foreground">
          {position}
        </span>
      ) : (
        <input
          type="number"
          min={2}
          value={val}
          onChange={(e) => setVal(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              (e.target as HTMLInputElement).blur();
            }
          }}
          className="h-7 w-12 rounded border bg-background text-center text-xs tabular-nums focus:ring-1 focus:ring-primary"
          title={
            oculta
              ? "Digite a posição de destino e tecle Enter. Esta coluna está oculta: a posição fica guardada e vale a partir do momento em que você a exibir."
              : "Digite a posição de destino e tecle Enter"
          }
        />
      )}
      {!locked && (
        <div className="flex flex-col">
          <button
            type="button"
            onClick={onUp}
            disabled={!canUp}
            title="Mover para cima"
            className="flex h-3.5 w-5 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-30"
          >
            <ChevronUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onDown}
            disabled={!canDown}
            title="Mover para baixo"
            className="flex h-3.5 w-5 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-30"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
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
