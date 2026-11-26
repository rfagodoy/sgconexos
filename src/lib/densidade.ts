/**
 * Densidade da tela: Compacta, Média, Alta (a grade tem desde a 1.1.x; as
 * Conferências, desde a 1.2.3).
 *
 * A grade traduz cada uma na altura da linha (`DENSIDADES` em `data-table.tsx`).
 * As outras telas usam as variáveis CSS `--d-*` de `styles.css`, ligadas pelo
 * atributo `data-densidade` no contêiner: linha, cabeçalho de tabela, respiro,
 * texto. Uma escala só, nos mesmos degraus da grade (20 / 24 / 32 px).
 */
export type Densidade = "compacta" | "media" | "alta";

export const DENSIDADES_EM_ORDEM: readonly Densidade[] = ["compacta", "media", "alta"];

export const ROTULO_DENSIDADE: Record<Densidade, string> = {
  compacta: "Compacta",
  media: "Média",
  alta: "Alta",
};

/** Valor guardado (preferência) que não é uma densidade conhecida vira a padrão. */
export const densidadeValida = (valor: unknown): Densidade =>
  DENSIDADES_EM_ORDEM.includes(valor as Densidade) ? (valor as Densidade) : "compacta";
