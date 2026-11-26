/**
 * Cadastros com o mesmo nome — ver `IrmaosBadge` (components/ui/irmaos-badge).
 * Separado do componente para o Fast Refresh do Vite, que só recarrega arquivo
 * que exporta apenas componentes.
 */
/**
 * Agrupa os itens pela chave do nome e devolve, para cada id, a lista de
 * irmãos na ordem de criação. Só entram grupos com mais de um item.
 */
export function agruparIrmaos<T extends { id: string; criadoEm: string }>(
  itens: T[],
  chave: (t: T) => string | null,
): Map<string, T[]> {
  const grupos = new Map<string, T[]>();
  for (const item of itens) {
    const chaveDoItem = chave(item);
    if (!chaveDoItem) continue;
    (grupos.get(chaveDoItem) ?? grupos.set(chaveDoItem, []).get(chaveDoItem)!).push(item);
  }
  const porId = new Map<string, T[]>();
  for (const grupo of grupos.values()) {
    if (grupo.length < 2) continue;
    grupo.sort(
      (itemA, itemB) =>
        itemA.criadoEm.localeCompare(itemB.criadoEm) || itemA.id.localeCompare(itemB.id),
    );
    for (const item of grupo) porId.set(item.id, grupo);
  }
  return porId;
}
