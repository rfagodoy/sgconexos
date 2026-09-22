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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
            uma. A numeração conta apenas as colunas VISÍVEIS, na mesma contagem da grade; colunas
            ocultas aparecem com "—" e guardam sua posição para quando forem reexibidas. As colunas
            (quais aparecem, a ordem, as fixadas e as larguras) pertencem à visão em uso: numa visão
            do sistema (como a Padrão) elas são as mesmas para todos, e qualquer alteração pede para
            salvar uma visão sua; numa visão sua, a alteração a deixa “(alterada)” até você salvar.
            Renomear uma coluna vale para todos os usuários e não altera fórmulas nem regras
            internas — o sistema sempre usa o nome técnico estável.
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

  // ── NUMERAÇÃO: conta só o que aparece na grade ────────────────────────────
  //
  // Antes a posição era o índice em TODAS as colunas, ocultas inclusive. Como a
  // grade só desenha as visíveis, o número digitado aqui não correspondia à
  // posição na tela — pedir "73" numa base com 32 colunas ocultas antes dela
  // colocava a coluna em outro lugar, e o usuário via o sistema desobedecendo.
  // Agora a numeração é a mesma que se conta na tela.
  //
  // A ORDEM persistida continua cobrindo todas as colunas: as ocultas mantêm
  // sua posição relativa e voltam ao lugar certo quando reexibidas. Só a
  // NUMERAÇÃO mudou de referência.
  const visiveisNonId = useMemo(
    () => keys.filter((k) => k !== "id" && visivel(k)),
    [keys, visivel],
  );

  /** Posição exibida: 1 = "id"; 0 = coluna oculta (não tem lugar na grade). */
  const positionOf = (key: string) => {
    if (key === "id") return 1;
    if (!visivel(key)) return 0;
    return visiveisNonId.indexOf(key) + 2;
  };

  /** Lista sobre a qual a coluna se move: mesma aba E mesma visibilidade. */
  const listaDe = (key: string) =>
    keys.filter(
      (k) => k !== "id" && isCustomKey(k) === isCustomKey(key) && visivel(k) === visivel(key),
    );

  /**
   * Reinsere `key` de modo que ela passe a ocupar `alvo` na lista de irmãs
   * (mesma aba e visibilidade), preservando a posição relativa de todo o resto
   * — inclusive das ocultas, que não aparecem em nenhuma dessas listas.
   */
  const reinserir = (key: string, alvo: number) => {
    const irmas = listaDe(key);
    const atual = irmas.indexOf(key);
    const destino = Math.min(Math.max(alvo, 0), irmas.length - 1);
    if (atual === -1 || destino === atual) return;
    const ancora = irmas[destino];
    const semChave = keys.filter((k) => k !== "id" && k !== key);
    const iAncora = semChave.indexOf(ancora);
    // Descendo, a coluna entra DEPOIS da âncora; subindo, ANTES dela.
    semChave.splice(destino > atual ? iAncora + 1 : iAncora, 0, key);
    onReorderColumns?.(semChave);
  };

  // Move uma posição acima/abaixo entre as irmãs — pular uma coluna oculta não
  // produziria mudança nenhuma na tela e pareceria um botão quebrado.
  const moveColumn = (key: string, dir: "up" | "down") => {
    if (key === "id") return;
    const atual = listaDe(key).indexOf(key);
    if (atual === -1) return;
    reinserir(key, dir === "up" ? atual - 1 : atual + 1);
  };

  // Move para uma POSIÇÃO ABSOLUTA da grade (1 = "id", fixa). O número digitado
  // é contado sobre as colunas VISÍVEIS, igual ao que se enxerga na tela.
  const moveToPosition = (key: string, globalPos: number) => {
    if (key === "id" || Number.isNaN(globalPos) || !visivel(key)) return;
    reinserir(key, globalPos - 2);
  };

  // Helpers de borda para desabilitar os botões nas pontas de cada lista.
  const tabPosition = (key: string) => {
    const irmas = listaDe(key);
    return { index: irmas.indexOf(key), last: irmas.length - 1 };
  };

  const sortedNativeColumns = useMemo(
    () =>
      keys
        .filter((k) => !isCustomKey(k))
        .map((k) => nativeColumns.find((c) => c.id === k))
        .filter((c): c is NativeColumnMeta => c !== undefined),
    [keys, nativeColumns],
  );

  const sortedCustomColumns = useMemo(
    () =>
      keys
        .filter((k) => isCustomKey(k))
        .map((k) => cfg.custom.find((c) => `cf:${c.technicalName}` === k))
        .filter((c): c is CustomColumn => c !== undefined),
    [keys, cfg.custom],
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

  const chavesNativas = sortedNativeColumns.map((c) => c.id).filter((k) => k !== "id");
  const chavesCustom = sortedCustomColumns.map((c) => `cf:${c.technicalName}`);

  return (
    <Tabs defaultValue="nativas" className="mt-2">
      <div className="flex items-center justify-between">
        <TabsList>
          <TabsTrigger value="nativas">Colunas nativas ({nativeColumns.length})</TabsTrigger>
          <TabsTrigger value="custom">Colunas do usuário ({cfg.custom.length})</TabsTrigger>
        </TabsList>
        <Button size="sm" onClick={() => setCreating(true)}>
          <Plus className="mr-1 h-4 w-4" /> Nova coluna
        </Button>
      </div>

      <TabsContent value="nativas" className="mt-3 max-h-[60vh] overflow-y-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8" />
              <TableHead>Rótulo</TableHead>
              <TableHead className="w-32">Tipo</TableHead>
              <TableHead className="w-44">Entidade</TableHead>
              <TableHead className="w-20 text-center">Ordem</TableHead>
              <TableHead className="w-16 text-center">Fixar</TableHead>
              <VisivelHead
                todasVisiveis={chavesNativas.every(visivel)}
                nenhumaVisivel={!chavesNativas.some(visivel)}
                onTodas={() => alternarTodas(chavesNativas, true)}
                onNenhuma={() => alternarTodas(chavesNativas, false)}
              />
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {sortedNativeColumns.map((c) => {
              const label = effectiveLabel(c.id, c.defaultLabel, cfg.rotulos);
              const visible = visivel(c.id);
              const isIdCol = c.id === "id";
              const nativePos = tabPosition(c.id);
              const pinned =
                colPinned?.[c.id] !== undefined ? colPinned[c.id] : (c.defaultSticky ?? false);
              return (
                <TableRow key={c.id}>
                  <TableCell>
                    <Lock className="h-3 w-3 text-muted-foreground" aria-label="Nativa" />
                  </TableCell>
                  <TableCell>
                    <div className="font-medium">{label}</div>
                    <div className="font-mono text-[10px] text-muted-foreground">
                      {c.technicalName}
                    </div>
                  </TableCell>
                  <TableCell className="text-xs">{CAMPO_TIPO_LABEL[c.type]}</TableCell>
                  <TableCell className="text-xs">{ENTIDADE_LABEL[c.entidade]}</TableCell>
                  <TableCell>
                    <OrderCell
                      position={positionOf(c.id)}
                      locked={isIdCol}
                      canUp={!isIdCol && nativePos.index > 0}
                      canDown={!isIdCol && nativePos.index < nativePos.last}
                      onUp={() => moveColumn(c.id, "up")}
                      onDown={() => moveColumn(c.id, "down")}
                      onSetPosition={(p) => moveToPosition(c.id, p)}
                    />
                  </TableCell>
                  <TableCell className="text-center">
                    <Button
                      size="sm"
                      variant={pinned ? "secondary" : "ghost"}
                      className="h-7 w-7 p-0"
                      onClick={() => onTogglePin?.(c.id, !pinned)}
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
                    <Switch checked={visible} onCheckedChange={(v) => alternarVisivel(c.id, v)} />
                  </TableCell>
                  <TableCell>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 w-7 p-0"
                      onClick={() => setEditingNativeId(c.id)}
                    >
                      <Pencil className="h-3 w-3" />
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TabsContent>

      <TabsContent value="custom" className="mt-3 max-h-[60vh] overflow-y-auto">
        {cfg.custom.length === 0 ? (
          <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
            Nenhuma coluna criada pelo usuário. Use “Nova coluna” para incluir.
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Rótulo</TableHead>
                <TableHead className="w-32">Tipo</TableHead>
                <TableHead className="w-44">Entidade</TableHead>
                <TableHead className="w-20 text-center">Ordem</TableHead>
                <TableHead className="w-16 text-center">Fixar</TableHead>
                <VisivelHead
                  todasVisiveis={chavesCustom.every(visivel)}
                  nenhumaVisivel={!chavesCustom.some(visivel)}
                  onTodas={() => alternarTodas(chavesCustom, true)}
                  onNenhuma={() => alternarTodas(chavesCustom, false)}
                />
                <TableHead className="w-20" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {sortedCustomColumns.map((c) => {
                const customKey = `cf:${c.technicalName}`;
                const customPos = tabPosition(customKey);
                const pinned = colPinned?.[customKey] ?? false;
                return (
                  <TableRow key={c.id}>
                    <TableCell>
                      <div className="flex items-center gap-2 font-medium">
                        {c.label}
                        <Badge variant="secondary" className="text-[10px]">
                          usuário
                        </Badge>
                      </div>
                      <div className="font-mono text-[10px] text-muted-foreground">
                        {c.technicalName}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs">
                      {CAMPO_TIPO_LABEL[c.type]}
                      {c.type === "lista" && c.opcoes?.length ? (
                        <div className="text-[10px] text-muted-foreground">
                          {c.opcoes.length} opção(ões)
                        </div>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-xs">{ENTIDADE_LABEL[c.entidade]}</TableCell>
                    <TableCell>
                      <OrderCell
                        position={positionOf(customKey)}
                        canUp={customPos.index > 0}
                        canDown={customPos.index < customPos.last}
                        onUp={() => moveColumn(customKey, "up")}
                        onDown={() => moveColumn(customKey, "down")}
                        onSetPosition={(p) => moveToPosition(customKey, p)}
                      />
                    </TableCell>
                    <TableCell className="text-center">
                      <Button
                        size="sm"
                        variant={pinned ? "secondary" : "ghost"}
                        className="h-7 w-7 p-0"
                        onClick={() => onTogglePin?.(`cf:${c.technicalName}`, !pinned)}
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
                        checked={visivel(customKey)}
                        onCheckedChange={(v) => alternarVisivel(customKey, v)}
                      />
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 p-0"
                          onClick={() => setEditingCustomId(c.id)}
                        >
                          <Pencil className="h-3 w-3" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 p-0"
                          onClick={() => {
                            if (!window.confirm(`Remover a coluna "${c.label}"?`)) return;
                            void (async () => {
                              try {
                                const { conexosComValor } = await removeCustomColumn(c.id);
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
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </TabsContent>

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
    </Tabs>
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

/** Cabeçalho "Visível" com os atalhos Todas/Nenhuma — o mesmo nas duas abas. */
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
            title="Mostrar todas as colunas desta aba"
          >
            Todas
          </button>
          <button
            type="button"
            className="rounded px-1 py-0.5 text-[9px] font-medium bg-muted hover:bg-muted/80 text-muted-foreground transition-colors disabled:pointer-events-none disabled:opacity-40"
            onClick={onNenhuma}
            disabled={nenhumaVisivel}
            title="Ocultar todas as colunas desta aba"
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
}: {
  position: number;
  canUp: boolean;
  canDown: boolean;
  onUp: () => void;
  onDown: () => void;
  onSetPosition?: (pos: number) => void;
  locked?: boolean;
}) {
  // Valor digitado no campo; ressincroniza sempre que a posição muda (após
  // qualquer reordenação, seta ou edição de outra linha).
  const [val, setVal] = useState(String(position));
  useEffect(() => setVal(String(position)), [position]);

  // position 0 = coluna oculta: ela não ocupa lugar na grade, então não há
  // número honesto a exibir. Mostrar um número aqui foi justamente o que fazia
  // a numeração não bater com a tela.
  const oculta = position === 0;

  const commit = () => {
    const n = parseInt(val, 10);
    if (!Number.isNaN(n) && n !== position) onSetPosition?.(n);
    else setVal(String(position)); // valor inválido/igual: volta ao atual
  };

  return (
    <div className="flex items-center justify-center gap-1.5">
      {oculta ? (
        <span
          className="w-8 text-center text-xs text-muted-foreground"
          title="Coluna oculta: não ocupa posição na grade. Exiba-a para poder numerá-la; as setas continuam ordenando entre as ocultas."
        >
          —
        </span>
      ) : locked ? (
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
          title="Digite a posição de destino e tecle Enter"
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
