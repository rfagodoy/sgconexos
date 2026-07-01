import { useEffect, useMemo, useState } from "react";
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
import { useAuth } from "@/lib/auth";
import { usePermissions } from "@/lib/auth/permissions";
import {
  CAMPO_TIPO_LABEL,
  ENTIDADE_LABEL,
  addCustomColumn,
  defaultMaxLengthForType,
  removeCustomColumn,
  setNativeOverride,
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
  /** Persiste a nova ordem das colunas como lista densa de ids (sem "id"). */
  onReorderColumns?: (orderedNonIdKeys: string[]) => void;
  onTogglePin?: (id: string, pinned: boolean) => void;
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

export function ColumnsManagerButton(props: Props) {
  const [open, setOpen] = useState(false);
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
            uma. Renomear uma coluna não altera fórmulas nem regras internas — o sistema sempre usa
            o nome técnico estável.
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
  onReorderColumns,
  onTogglePin,
}: Props) {
  const cfg = useColumnsConfig();
  const { user } = useAuth();
  const userInfo = user ? { username: user.username, displayName: user.displayName } : undefined;

  const [editingNativeId, setEditingNativeId] = useState<string | null>(null);
  const [editingCustomId, setEditingCustomId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // Lista única de chaves na ordem do grid (vinda da rota, fonte da verdade).
  // "id" sempre primeiro; a ordem é calculada pelo sistema — o usuário só
  // reordena pelas setas, sem digitar números.
  const keys = useMemo(() => orderedKeys ?? [], [orderedKeys]);
  const isCustomKey = (key: string) => key.startsWith("cf:");

  // Posição (1-based) exibida na coluna "Ordem" — gerada pelo sistema.
  const positionOf = (key: string) => keys.indexOf(key) + 1;

  // Move uma coluna uma posição acima/abaixo DENTRO da sua aba (nativa ou
  // custom), trocando-a com a vizinha do mesmo tipo, e persiste a ordem densa.
  const moveColumn = (key: string, dir: "up" | "down") => {
    if (key === "id") return;
    const custom = isCustomKey(key);
    const tabKeys = keys.filter((k) => k !== "id" && isCustomKey(k) === custom);
    const pos = tabKeys.indexOf(key);
    const swapWith = tabKeys[dir === "up" ? pos - 1 : pos + 1];
    if (swapWith === undefined) return;
    const nonId = keys.filter((k) => k !== "id");
    const i = nonId.indexOf(key);
    const j = nonId.indexOf(swapWith);
    [nonId[i], nonId[j]] = [nonId[j], nonId[i]];
    onReorderColumns?.(nonId);
  };

  // Move uma coluna para uma POSIÇÃO ABSOLUTA na grade (1 = "id", fixa).
  // O usuário digita o número da posição de destino e o sistema reinsere a
  // coluna ali, renumerando todas as outras densamente (1..N) — sem buracos
  // nem conflitos. Resolve o caso "mover a última para a 2ª" em uma ação.
  const moveToPosition = (key: string, globalPos: number) => {
    if (key === "id" || Number.isNaN(globalPos)) return;
    const nonId = keys.filter((k) => k !== "id");
    const from = nonId.indexOf(key);
    if (from === -1) return;
    // Posição global: 1 = "id"; 2 = primeira coluna não-fixa. Converte para
    // índice na lista sem "id" e limita ao intervalo válido.
    const target = Math.min(Math.max(globalPos - 2, 0), nonId.length - 1);
    if (target === from) return;
    nonId.splice(from, 1);
    nonId.splice(target, 0, key);
    onReorderColumns?.(nonId);
  };

  // Helpers de borda para desabilitar os botões nas pontas de cada aba.
  const tabPosition = (key: string) => {
    const custom = isCustomKey(key);
    const tabKeys = keys.filter((k) => k !== "id" && isCustomKey(k) === custom);
    return { index: tabKeys.indexOf(key), last: tabKeys.length - 1 };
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

  const allNativeVisible = sortedNativeColumns.every((c) => cfg.overrides[c.id]?.visible !== false);
  const anyNativeVisible = sortedNativeColumns.some((c) => cfg.overrides[c.id]?.visible !== false);

  function toggleAllNative(visible: boolean) {
    for (const c of nativeColumns) {
      if (c.id === "id") continue;
      setNativeOverride(c.id, { visible });
      onToggleVisible?.(c.id, visible);
    }
  }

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
              <TableHead className="w-20 text-center">
                <div className="flex flex-col items-center gap-1">
                  <span>Visível</span>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      className="rounded px-1 py-0.5 text-[9px] font-medium bg-primary/10 hover:bg-primary/20 text-primary transition-colors"
                      onClick={() => toggleAllNative(true)}
                      title="Mostrar todas as colunas"
                    >
                      Todas
                    </button>
                    <button
                      type="button"
                      className="rounded px-1 py-0.5 text-[9px] font-medium bg-muted hover:bg-muted/80 text-muted-foreground transition-colors"
                      onClick={() => toggleAllNative(false)}
                      title="Ocultar todas as colunas"
                    >
                      Nenhuma
                    </button>
                  </div>
                </div>
              </TableHead>
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {sortedNativeColumns.map((c) => {
              const ov: NativeOverride = cfg.overrides[c.id] ?? {};
              const label = ov.label?.trim() || c.defaultLabel;
              const visible = ov.visible !== false;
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
                    <Switch
                      checked={visible}
                      onCheckedChange={(v) => {
                        setNativeOverride(c.id, { visible: v });
                        onToggleVisible?.(c.id, v);
                      }}
                    />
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
                <TableHead className="w-20 text-center">Visível</TableHead>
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
                        checked={c.visible}
                        onCheckedChange={(v) => updateCustomColumn(c.id, { visible: v }, userInfo)}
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
                            if (window.confirm(`Remover a coluna "${c.label}"?`))
                              removeCustomColumn(c.id);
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
          onClose={() => setEditingNativeId(null)}
          onToggleVisible={onToggleVisible}
        />
      )}

      {/* Editor coluna custom */}
      {editingCustomId && (
        <CustomEditor
          column={cfg.custom.find((c) => c.id === editingCustomId)!}
          mode="edit"
          onClose={() => setEditingCustomId(null)}
        />
      )}

      {creating && <CustomEditor mode="create" onClose={() => setCreating(false)} />}
    </Tabs>
  );
}

function NativeEditor({
  column,
  override,
  onClose,
  onToggleVisible,
}: {
  column: NativeColumnMeta;
  override: NativeOverride;
  onClose: () => void;
  onToggleVisible?: (id: string, visible: boolean) => void;
}) {
  const [label, setLabel] = useState(override.label ?? column.defaultLabel);
  const [visible, setVisible] = useState(override.visible !== false);
  const minMax = Math.max(column.defaultMaxLength ?? 0, override.maxLength ?? 0);
  const [maxLength, setMaxLength] = useState<number | undefined>(
    override.maxLength ?? column.defaultMaxLength,
  );

  const save = () => {
    setNativeOverride(
      column.id,
      {
        label: label.trim() || undefined,
        visible,
        maxLength,
      },
      column.defaultMaxLength,
    );
    onToggleVisible?.(column.id, visible);
    onClose();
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
            <Input value={label} onChange={(e) => setLabel(e.target.value)} />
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
          <Button onClick={save}>Salvar</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CustomEditor({
  column,
  mode,
  onClose,
}: {
  column?: CustomColumn;
  mode: "create" | "edit";
  onClose: () => void;
}) {
  const { user } = useAuth();
  const userInfo = user ? { username: user.username, displayName: user.displayName } : undefined;

  const [label, setLabel] = useState(column?.label ?? "");
  const [technicalName, setTechnicalName] = useState(column?.technicalName ?? "");
  const [type, setType] = useState<CampoTipo>(column?.type ?? "texto");
  const [entidade, setEntidade] = useState<EntidadeVinculada>(
    column?.entidade ?? "MANUTENCAO_CONEXOS",
  );
  const [visible, setVisible] = useState(column?.visible ?? true);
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
    if (mode === "create") {
      const tech = (technicalName || suggestedTech || "campo").trim();
      addCustomColumn(
        {
          technicalName: tech,
          label: label.trim(),
          type,
          entidade,
          visible,
          maxLength,
          opcoes: opcoesArr,
        },
        userInfo,
      );
    } else if (column) {
      updateCustomColumn(
        column.id,
        {
          label: label.trim(),
          visible,
          entidade,
          maxLength,
          opcoes: opcoesArr,
        },
        userInfo,
      );
    }
    onClose();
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
