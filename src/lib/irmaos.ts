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
  for (const t of itens) {
    const k = chave(t);
    if (!k) continue;
    (grupos.get(k) ?? grupos.set(k, []).get(k)!).push(t);
  }
  const porId = new Map<string, T[]>();
  for (const g of grupos.values()) {
    if (g.length < 2) continue;
    g.sort((a, b) => a.criadoEm.localeCompare(b.criadoEm) || a.id.localeCompare(b.id));
    for (const t of g) porId.set(t.id, g);
  }
  return porId;
}
