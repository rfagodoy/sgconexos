/**
 * Quando uma linha pode reaproveitar um cadastro compartilhado — e quando ela
 * precisa de um cadastro PRÓPRIO.
 *
 * A planilha é uma linha por conexo, mas obra e contrato são cadastros que
 * várias linhas dividem. Até a 1.1.5 a importação juntava as linhas pelo NOME
 * (título da obra, número do contrato) e ficava com os valores da primeira: a
 * obra "A Bíblia – Compacto…" vinha com seis números de capítulos em 666
 * linhas, e 596 conexos passaram a mostrar — e a CALCULAR — com o número de
 * outra linha.
 *
 * Desde a 1.1.6 a regra é outra: a grade tem de mostrar o que a planilha traz.
 * Um cadastro só é reaproveitado quando NENHUM campo discorda; qualquer
 * diferença cria outro cadastro, com o mesmo nome. Chamamos cada um desses de
 * VARIANTE.
 *
 * Célula vazia não é diferença: a linha sem o número de capítulos entra na
 * primeira variante compatível e herda o valor dela — é o que a importação
 * sempre fez com célula vazia. Quando o cadastro se desdobra, a conferência
 * avisa quais linhas estavam vazias e para qual variante foram.
 *
 * Este módulo é PURO de propósito: a gravação (`import-produtos.ts`,
 * `import-contratos.ts`) e a conferência (`import-preflight.ts`) usam a mesma
 * decisão, e a tela nunca descreve um resultado diferente do que a carga faz.
 */

/** Valores NORMALIZADOS dos campos que decidem a variante. Só os preenchidos. */
export type Campos = Record<string, string>;

export interface Variante<T = unknown> {
  campos: Campos;
  /** Cadastro que já estava no banco — não é alterado pela importação. */
  existente: boolean;
  /** Dado livre de quem chama (id, registro em construção…). */
  dado: T;
}

/**
 * A linha cabe no cadastro NOVO: onde os dois têm valor, os valores batem. O
 * que só um deles tem não conta — é o que a linha vai completar.
 */
function cabeEmNovo(v: Campos, linha: Campos): boolean {
  for (const k in linha) {
    const atual = v[k];
    if (atual !== undefined && atual !== linha[k]) return false;
  }
  return true;
}

/**
 * A linha cabe no cadastro EXISTENTE: todo valor que ela traz já está lá.
 * Mais estrito que o novo porque a importação não altera cadastro existente —
 * se a linha traz o sUse e o contrato gravado não tem, reaproveitá-lo faria a
 * grade mostrar o contrato SEM o sUse que a planilha trouxe.
 */
function cabeEmExistente(v: Campos, linha: Campos): boolean {
  for (const k in linha) if (v[k] !== linha[k]) return false;
  return true;
}

/**
 * A primeira variante em que a linha cabe — existentes primeiro, depois as
 * novas, na ordem em que nasceram. Na nova, os campos que a linha traz e a
 * variante não tinha passam a fazer parte dela.
 *
 * `undefined` = nenhuma serve: quem chama cria outra.
 *
 * A ordem importa e é a das linhas: por isso as duas etapas percorrem as
 * combinações pela primeira linha em que cada uma aparece. Combinações iguais
 * sempre caem na mesma variante — uma variante nunca perde valor, só ganha —,
 * então processar combinações distintas dá o mesmo resultado que processar
 * linha a linha.
 */
export function varianteDaLinha<T>(
  variantes: Variante<T>[],
  linha: Campos,
): Variante<T> | undefined {
  for (const v of variantes) {
    if (v.existente && cabeEmExistente(v.campos, linha)) return v;
  }
  for (const v of variantes) {
    if (!v.existente && cabeEmNovo(v.campos, linha)) {
      for (const k in linha) v.campos[k] ??= linha[k];
      return v;
    }
  }
  return undefined;
}

/** Tira os vazios e os nulos: só valor preenchido decide variante. */
export function soPreenchidos(c: Record<string, string | null | undefined>): Campos {
  const r: Campos = {};
  for (const k in c) {
    const v = c[k];
    if (v != null && v !== "") r[k] = v;
  }
  return r;
}
