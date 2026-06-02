import { useEffect, useMemo, useRef, useState } from "react";
import { Filter, ArrowUp, ArrowDown, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";


export type ColumnType = "text" | "number" | "money" | "percent" | "date" | "enum";

export interface ColumnDef<T> {
  id: string;
  header: string;
  type: ColumnType;
  accessor: (row: T) => unknown;
  width?: number;
  sticky?: boolean;
  totalizer?: boolean;
  /** Para colunas enum, lista de valores possíveis (label). */
  enumOptions?: string[];
  /** Render customizado de célula. */
  render?: (row: T) => React.ReactNode;
  /** Texto de ajuda exibido como tooltip no header. */
  tooltip?: string;
}

export type SortDir = "asc" | "desc" | null;

export type FilterValue =
  | { kind: "text"; op: "contains" | "equals" | "starts" | "empty"; value: string }
  | { kind: "number"; op: "eq" | "neq" | "gt" | "lt" | "between" | "empty"; a: string; b: string }
  | { kind: "date"; op: "eq" | "before" | "after" | "between" | "empty"; a: string; b: string }
  | { kind: "enum"; selected: string[] };

export interface DataTableProps<T> {
  rows: T[];
  columns: ColumnDef<T>[];
  search: string;
  pageSize: number;
  onRowClick?: (row: T) => void;
  getRowId: (row: T) => string;
  /** Filtros controlados (opcional). Quando informado, o estado é externo. */
  filters?: Record<string, FilterValue | undefined>;
  onFiltersChange?: (f: Record<string, FilterValue | undefined>) => void;
  /** Notifica linhas filtradas + ordenadas (útil para exportação). */
  onFilteredRowsChange?: (rows: T[]) => void;
  /** Seleção de linhas (estilo Excel). Quando informado, habilita checkboxes. */
  selected?: Set<string>;
  onSelectedChange?: (s: Set<string>) => void;
}


const fmtMoney = (n: unknown) =>
  typeof n === "number" && Number.isFinite(n)
    ? n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : "—";
const fmtNumber = (n: unknown) =>
  typeof n === "number" && Number.isFinite(n) ? n.toLocaleString("pt-BR") : "—";
const fmtPercent = (n: unknown) =>
  typeof n === "number" && Number.isFinite(n)
    ? `${n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`
    : "—";
const fmtDate = (s: unknown) => {
  if (typeof s !== "string" || !s) return "—";
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleDateString("pt-BR");
};
const fmtText = (s: unknown) => (s == null || s === "" ? "—" : String(s));

function defaultFormatter(type: ColumnType, v: unknown) {
  switch (type) {
    case "money":
      return fmtMoney(v);
    case "number":
      return fmtNumber(v);
    case "percent":
      return fmtPercent(v);
    case "date":
      return fmtDate(v);
    default:
      return fmtText(v);
  }
}

function matchFilter(type: ColumnType, value: unknown, f: FilterValue | undefined): boolean {
  if (!f) return true;
  if (f.kind === "text") {
    const s = (value == null ? "" : String(value)).toLowerCase();
    const q = f.value.toLowerCase();
    switch (f.op) {
      case "contains":
        return !q || s.includes(q);
      case "equals":
        return s === q;
      case "starts":
        return s.startsWith(q);
      case "empty":
        return !s;
    }
  }
  if (f.kind === "number") {
    const n = typeof value === "number" ? value : Number(value);
    const a = Number(f.a);
    const b = Number(f.b);
    if (f.op === "empty") return value == null || value === "";
    if (!Number.isFinite(n)) return false;
    switch (f.op) {
      case "eq":
        return n === a;
      case "neq":
        return n !== a;
      case "gt":
        return n > a;
      case "lt":
        return n < a;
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
    switch (f.op) {
      case "eq":
        return s.slice(0, 10) === f.a;
      case "before":
        return t < a;
      case "after":
        return t > a;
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

function ColumnFilter<T>({
  column,
  value,
  onChange,
}: {
  column: ColumnDef<T>;
  value?: FilterValue;
  onChange: (v: FilterValue | undefined) => void;
}) {
  const active = !!value;
  const isNum = column.type === "number" || column.type === "money" || column.type === "percent";
  const isDate = column.type === "date";
  const isEnum = column.type === "enum";

  const [draft, setDraft] = useState<FilterValue | undefined>(value);

  return (
    <Popover onOpenChange={(o) => o && setDraft(value)}>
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
      <PopoverContent className="w-64 p-3" align="start">
        <div className="mb-2 text-xs font-medium">{column.header}</div>
        {isEnum && (
          <div className="max-h-56 space-y-1 overflow-auto">
            {(column.enumOptions ?? []).map((opt) => {
              const sel =
                draft && draft.kind === "enum" ? draft.selected.includes(opt) : false;
              return (
                <label key={opt} className="flex items-center gap-2 text-xs">
                  <Checkbox
                    checked={sel}
                    onCheckedChange={(c) => {
                      const cur =
                        draft && draft.kind === "enum" ? draft.selected : [];
                      const next = c
                        ? [...cur, opt]
                        : cur.filter((x) => x !== opt);
                      setDraft({ kind: "enum", selected: next });
                    }}
                  />
                  <span>{opt || "(vazio)"}</span>
                </label>
              );
            })}
          </div>
        )}
        {!isEnum && isNum && (
          <NumberDateFilter draft={draft} setDraft={setDraft} kind="number" />
        )}
        {!isEnum && isDate && (
          <NumberDateFilter draft={draft} setDraft={setDraft} kind="date" />
        )}
        {!isEnum && !isNum && !isDate && (
          <TextFilter draft={draft} setDraft={setDraft} />
        )}
        <div className="mt-3 flex justify-between gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setDraft(undefined);
              onChange(undefined);
            }}
          >
            Limpar
          </Button>
          <Button size="sm" onClick={() => onChange(draft)}>
            Aplicar
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function TextFilter({
  draft,
  setDraft,
}: {
  draft?: FilterValue;
  setDraft: (v: FilterValue | undefined) => void;
}) {
  const cur = draft && draft.kind === "text" ? draft : { kind: "text" as const, op: "contains" as const, value: "" };
  return (
    <div className="space-y-2">
      <select
        className="h-8 w-full rounded border bg-background px-2 text-xs"
        value={cur.op}
        onChange={(e) => setDraft({ ...cur, op: e.target.value as typeof cur.op })}
      >
        <option value="contains">Contém</option>
        <option value="equals">Igual a</option>
        <option value="starts">Começa com</option>
        <option value="empty">Vazio</option>
      </select>
      {cur.op !== "empty" && (
        <Input
          value={cur.value}
          onChange={(e) => setDraft({ ...cur, value: e.target.value })}
          className="h-8 text-xs"
        />
      )}
    </div>
  );
}

function NumberDateFilter({
  draft,
  setDraft,
  kind,
}: {
  draft?: FilterValue;
  setDraft: (v: FilterValue | undefined) => void;
  kind: "number" | "date";
}) {
  const isNumber = kind === "number";
  const fallback: FilterValue = isNumber
    ? { kind: "number", op: "eq", a: "", b: "" }
    : { kind: "date", op: "eq", a: "", b: "" };
  const cur = draft && draft.kind === kind ? draft : fallback;
  return (
    <div className="space-y-2">
      <select
        className="h-8 w-full rounded border bg-background px-2 text-xs"
        value={cur.op}
        onChange={(e) =>
          setDraft({ ...cur, op: e.target.value as never })
        }
      >
        {isNumber ? (
          <>
            <option value="eq">=</option>
            <option value="neq">≠</option>
            <option value="gt">&gt;</option>
            <option value="lt">&lt;</option>
            <option value="between">Entre</option>
            <option value="empty">Vazio</option>
          </>
        ) : (
          <>
            <option value="eq">Igual</option>
            <option value="before">Antes de</option>
            <option value="after">Depois de</option>
            <option value="between">Entre</option>
            <option value="empty">Vazio</option>
          </>
        )}
      </select>
      {cur.op !== "empty" && (
        <Input
          type={isNumber ? "number" : "date"}
          value={cur.a}
          onChange={(e) => setDraft({ ...cur, a: e.target.value })}
          className="h-8 text-xs"
        />
      )}
      {cur.op === "between" && (
        <Input
          type={isNumber ? "number" : "date"}
          value={cur.b}
          onChange={(e) => setDraft({ ...cur, b: e.target.value })}
          className="h-8 text-xs"
        />
      )}
    </div>
  );
}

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
}: DataTableProps<T>) {
  const selectionEnabled = !!onSelectedChange;
  const [sort, setSort] = useState<{ id: string; dir: SortDir }>({ id: "", dir: null });
  const [filtersState, setFiltersState] = useState<Record<string, FilterValue | undefined>>({});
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
  const [page, setPage] = useState(0);


  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      // Global search across visible columns
      if (q) {
        const hit = columns.some((c) => {
          const v = c.accessor(row);
          return v != null && String(v).toLowerCase().includes(q);
        });
        if (!hit) return false;
      }
      // Per-column filters
      for (const c of columns) {
        const f = filters[c.id];
        if (f && !matchFilter(c.type, c.accessor(row), f)) return false;
      }
      return true;
    });
  }, [rows, columns, search, filters]);

  const sorted = useMemo(() => {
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
      return String(va).localeCompare(String(vb), "pt-BR") * factor;
    });
  }, [filtered, sort, columns]);

  const lastEmittedRef = useRef<T[] | null>(null);
  useEffect(() => {
    if (!onFilteredRowsChange) return;
    const prev = lastEmittedRef.current;
    if (
      prev &&
      prev.length === sorted.length &&
      prev.every((r, i) => r === sorted[i])
    ) {
      return;
    }
    lastEmittedRef.current = sorted;
    onFilteredRowsChange(sorted);
  }, [sorted, onFilteredRowsChange]);


  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const paged = sorted.slice(safePage * pageSize, safePage * pageSize + pageSize);

  // Totalizadores sobre a visão filtrada (não paginada)
  const totals = useMemo(() => {
    const out: Record<string, number> = {};
    for (const c of columns) {
      if (!c.totalizer) continue;
      let s = 0;
      for (const r of sorted) {
        const v = c.accessor(r);
        if (typeof v === "number" && Number.isFinite(v)) s += v;
      }
      out[c.id] = s;
    }
    return out;
  }, [sorted, columns]);

  let stickyOffset = 0;
  const colsWithSticky = columns.map((c) => {
    const left = c.sticky ? stickyOffset : undefined;
    if (c.sticky) stickyOffset += c.width ?? 160;
    return { col: c, left };
  });

  return (
    <div className="space-y-2">
      <div className="relative max-h-[70vh] overflow-auto rounded-md border bg-card">
        <table className="w-max min-w-full caption-bottom text-xs">
          <thead className="sticky top-0 z-20 bg-muted/95 backdrop-blur">
            <tr>
              {selectionEnabled && (
                <th className="sticky left-0 z-10 w-9 border-b bg-muted/95 px-2 py-1.5">
                  <Checkbox
                    checked={
                      paged.length > 0 && paged.every((r) => selected?.has(getRowId(r)))
                    }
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
              {colsWithSticky.map(({ col, left }) => {
                const isSorted = sort.id === col.id ? sort.dir : null;
                return (
                  <th
                    key={col.id}
                    className={cn(
                      "border-b px-2 py-1.5 text-left font-medium text-muted-foreground",
                      col.sticky && "sticky z-10 bg-muted/95",
                    )}
                    style={{ minWidth: col.width ?? 140, left: col.sticky ? (left ?? 0) + (selectionEnabled ? 36 : 0) : undefined }}
                  >
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        className="flex-1 truncate text-left hover:text-foreground"
                        onClick={() => {
                          setSort((prev) => {
                            if (prev.id !== col.id) return { id: col.id, dir: "asc" };
                            if (prev.dir === "asc") return { id: col.id, dir: "desc" };
                            return { id: "", dir: null };
                          });
                        }}
                        title={col.tooltip ? `${col.header}\n\nFonte: ${col.tooltip}` : col.header}
                      >
                        {col.header}
                        {isSorted === "asc" && <ArrowUp className="ml-1 inline h-3 w-3" />}
                        {isSorted === "desc" && <ArrowDown className="ml-1 inline h-3 w-3" />}
                      </button>
                      <ColumnFilter
                        column={col}
                        value={filters[col.id]}
                        onChange={(v) => {
                          setFilters((p) => ({ ...p, [col.id]: v }));
                          setPage(0);
                        }}
                      />
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {paged.length === 0 && (
              <tr>
                <td
                  colSpan={columns.length + (selectionEnabled ? 1 : 0)}
                  className="h-24 text-center text-muted-foreground"
                >
                  Nenhum registro encontrado.
                </td>
              </tr>
            )}
            {paged.map((row, idx) => {
              const rid = getRowId(row);
              const isSelected = selected?.has(rid);
              return (
                <tr
                  key={rid}
                  className={cn(
                    "border-b hover:bg-muted/40",
                    idx % 2 === 1 && "bg-muted/20",
                    onRowClick && "cursor-pointer",
                    isSelected && "bg-primary/5",
                  )}
                  onClick={() => onRowClick?.(row)}
                >
                  {selectionEnabled && (
                    <td
                      className={cn(
                        "sticky left-0 z-[1] w-9 bg-card px-2 py-1",
                        idx % 2 === 1 && "bg-muted/20",
                        isSelected && "bg-primary/5",
                      )}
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
                    const content = col.render ? col.render(row) : defaultFormatter(col.type, v);
                    const numericRight =
                      col.type === "money" ||
                      col.type === "number" ||
                      col.type === "percent";
                    return (
                      <td
                        key={col.id}
                        className={cn(
                          "px-2 py-1 align-middle",
                          numericRight && "text-right tabular-nums",
                          col.sticky && "sticky z-[1] bg-card",
                          idx % 2 === 1 && col.sticky && "bg-muted/20",
                        )}
                        style={{ minWidth: col.width ?? 140, left: col.sticky ? (left ?? 0) + (selectionEnabled ? 36 : 0) : undefined }}
                      >
                        <div className="truncate" style={{ maxWidth: (col.width ?? 140) + 80 }}>
                          {content}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
          {Object.keys(totals).length > 0 && (
            <tfoot className="sticky bottom-0 bg-muted/95 font-medium">
              <tr>
                {selectionEnabled && (
                  <td className="sticky left-0 z-[1] w-9 border-t bg-muted/95" />
                )}
                {colsWithSticky.map(({ col, left }, i) => (
                  <td
                    key={col.id}
                    className={cn(
                      "border-t px-2 py-1.5",
                      (col.type === "money" || col.type === "number" || col.type === "percent") &&
                        "text-right tabular-nums",
                      col.sticky && "sticky z-[1] bg-muted/95",
                    )}
                    style={{ minWidth: col.width ?? 140, left: col.sticky ? (left ?? 0) + (selectionEnabled ? 36 : 0) : undefined }}
                  >
                    {i === 0 ? (
                      <span className="text-xs text-muted-foreground">Totais</span>
                    ) : col.totalizer ? (
                      defaultFormatter(col.type, totals[col.id])
                    ) : null}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="text-muted-foreground">
          {sorted.length === 0
            ? "0 registros"
            : `${safePage * pageSize + 1}–${Math.min(
                (safePage + 1) * pageSize,
                sorted.length,
              )} de ${sorted.length}`}
          {sorted.length !== rows.length && (
            <span className="ml-2 text-muted-foreground/70">
              (filtrado de {rows.length})
            </span>
          )}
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
