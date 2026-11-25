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
  const padrao = (chave: string | null) => {
    if (padraoGeral !== null) return padraoGeral;
    if (!inicial) return true;
    const naLista = chave === null ? inicial.vazias : inicial.valores.includes(chave);
    return inicial.exceto ? !naLista : naLista;
  };
  const marcado = (chave: string | null) => marcas.get(chave) ?? padrao(chave);

  const exceto = padraoGeral !== null ? padraoGeral : !inicial || inicial.exceto === true;
  const chaves = new Set<string | null>(carregadas);
  for (const chave of marcas.keys()) chaves.add(chave);
  if (padraoGeral === null && inicial) {
    for (const valor of inicial.valores) chaves.add(valor);
    if (inicial.vazias) chaves.add(null);
  }
  const escolhidas = [...chaves].filter((chave) => marcado(chave) !== exceto);
  const valores = escolhidas.filter((chave): chave is string => chave !== null);
  const vazias = escolhidas.includes(null);
  if (exceto) return escolhidas.length ? { valores, vazias, exceto: true } : undefined;
  return escolhidas.length ? { valores, vazias } : "nada";
}
