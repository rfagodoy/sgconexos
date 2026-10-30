/**
 * O que a lista de valores do filtro grava quando NÃO trouxe todos os valores
 * da coluna (1.4.7).
 *
 * Até a 1.4.6 a lista parava nos primeiros 1.000 valores, e a seleção virava
 * "só os marcados entre os que apareceram": desmarcar um único valor escondia
 * da grade, sem aviso, todas as linhas dos valores que a lista nem mostrou.
 * Agora os valores não vistos seguem o PADRÃO:
 *  - padrão marcado (não havia filtro, havia um "exceto", ou a pessoa clicou
 *    em "Selecionar tudo"): grava "tudo, exceto os desmarcados";
 *  - padrão desmarcado (havia um filtro de marcados, ou a pessoa desmarcou
 *    tudo): grava só os marcados.
 * As chaves do filtro anterior entram na conta mesmo que a lista não as tenha
 * trazido, para não se perderem.
 *
 * Pura e fora do componente para poder ser testada (`selecao-valores.test.ts`).
 */

/** O que a lista de valores grava no filtro — ver o `kind: "valores"`. */
export type SelecaoDeValores = { valores: string[]; vazias: boolean; exceto?: boolean };

export function selecaoComValoresNaoVistos(entrada: {
  /** Chaves que a lista já trouxe (`null` = "(Vazias)"). */
  carregadas: (string | null)[];
  /** O que a pessoa marcou ou desmarcou à mão. */
  marcas: Map<string | null, boolean>;
  /** O filtro que estava aplicado ao abrir o painel. */
  inicial: SelecaoDeValores | null;
  /** "(Selecionar tudo)" clicado sem pesquisa: o padrão de todos os valores. */
  padraoGeral: boolean | null;
}): SelecaoDeValores | undefined | "nada" {
  const { carregadas, marcas, inicial, padraoGeral } = entrada;
  const padrao = (k: string | null) => {
    if (padraoGeral !== null) return padraoGeral;
    if (!inicial) return true;
    const naLista = k === null ? inicial.vazias : inicial.valores.includes(k);
    return inicial.exceto ? !naLista : naLista;
  };
  const marcado = (k: string | null) => marcas.get(k) ?? padrao(k);

  const exceto = padraoGeral !== null ? padraoGeral : !inicial || inicial.exceto === true;
  const chaves = new Set<string | null>(carregadas);
  for (const k of marcas.keys()) chaves.add(k);
  if (padraoGeral === null && inicial) {
    for (const v of inicial.valores) chaves.add(v);
    if (inicial.vazias) chaves.add(null);
  }
  const escolhidas = [...chaves].filter((k) => marcado(k) !== exceto);
  const valores = escolhidas.filter((k): k is string => k !== null);
  const vazias = escolhidas.includes(null);
  if (exceto) return escolhidas.length ? { valores, vazias, exceto: true } : undefined;
  return escolhidas.length ? { valores, vazias } : "nada";
}
