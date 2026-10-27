import { densidadeValida, type Densidade } from "@/lib/densidade";
import { usePreferenciaPersistida } from "@/lib/preferences/persistido";
import type { GridPrefs } from "./data-table";

/**
 * A densidade que o usuário escolheu na grade `gridId` (1.4.1). Um diálogo
 * aberto da grade segue a mesma, em vez de um tamanho próprio que destoa da
 * tela atrás dele. Lê a MESMA preferência da `DataTable` (`grid:<id>:v1`).
 */
export function useDensidadeDaGrade(gridId: string): Densidade {
  const [prefs] = usePreferenciaPersistida<GridPrefs>(`grid:${gridId}:v1`, {});
  return densidadeValida(prefs.densidade);
}
