import { useCallback, useMemo } from "react";
import type { ColumnDef } from "@/components/conexos/data-table";
import { usePreference, setPreference } from "@/lib/preferences/store";

/**
 * Persists column order per user in the database (via preferences store).
 * Falls back to localStorage on first render for an instant initial paint.
 *
 * @param storageKey  Unique key shared with the preferences store.
 * @param columns     Base column definitions in their default order.
 */
export function useColumnOrder<T>(storageKey: string, columns: ColumnDef<T>[]) {
  const savedOrder = usePreference<string[]>(storageKey);

  const effectiveOrder = useMemo(() => {
    if (savedOrder) {
      const ids = columns.map((coluna) => coluna.id);
      if (savedOrder.length === ids.length && ids.every((id) => savedOrder.includes(id))) {
        return savedOrder;
      }
    }
    return columns.map((coluna) => coluna.id);
  }, [savedOrder, columns]);

  const orderedColumns = useMemo(
    () =>
      [...columns].sort(
        (colunaA, colunaB) =>
          effectiveOrder.indexOf(colunaA.id) - effectiveOrder.indexOf(colunaB.id),
      ),
    [columns, effectiveOrder],
  );

  const handleColumnReorder = useCallback(
    (fromId: string, toId: string) => {
      const next = [...effectiveOrder];
      const fromIdx = next.indexOf(fromId);
      const toIdx = next.indexOf(toId);
      if (fromIdx === -1 || toIdx === -1) return;
      next.splice(fromIdx, 1);
      next.splice(toIdx, 0, fromId);
      setPreference(storageKey, next);
    },
    [effectiveOrder, storageKey],
  );

  return { orderedColumns, handleColumnReorder };
}
