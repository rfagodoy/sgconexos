/**
 * As etapas da aplicação de uma importação, na ordem em que acontecem.
 *
 * O servidor grava o nome da etapa em `conexos_import.andamento.fase`, e o
 * cartão de importação da tela de Conexos usa esta mesma lista para desenhar
 * o que já passou, o que está rodando e o que falta. Módulo puro de propósito:
 * a tela não pode importar `import-actions` para isto sem levar o servidor
 * junto, e duas cópias dos nomes sairiam de sincronia sem ninguém ver.
 */
export const ETAPAS_APLICACAO = {
  cadastrosAuxiliares: "Cadastros auxiliares (funções, situações, índices…)",
  pessoas: "Pessoas",
  contratos: "Contratos",
  obras: "Obras (elenco, licenciamentos, reexibições)",
  criandoConexos: "Criando conexos",
  atualizandoConexos: "Atualizando conexos existentes",
  recalculando: "Recalculando as colunas calculadas",
  concluindo: "Concluindo",
} as const;

export const ORDEM_ETAPAS: readonly string[] = Object.values(ETAPAS_APLICACAO);

/**
 * A fase da LEITURA da planilha (1.1.15), gravada no mesmo `andamento` enquanto
 * a carga está LENDO. Não é etapa da aplicação e não entra em `ORDEM_ETAPAS`.
 */
export const FASE_LEITURA = "Lendo a planilha";

/**
 * Quanto da aplicação já foi, de 0 a 1.
 *
 * Cada etapa vale o mesmo pedaço. Dentro de uma etapa que conta linhas, o
 * pedaço avança com elas. É uma estimativa para a barra andar de forma
 * honesta, não uma previsão de tempo: "Criando conexos" leva bem mais que
 * "Pessoas".
 */
export function fracaoDaAplicacao(fase: string, feitas?: number, total?: number): number {
  const i = ORDEM_ETAPAS.indexOf(fase);
  if (i < 0) return 0;
  const dentro = total && total > 0 ? Math.min(1, (feitas ?? 0) / total) : 0;
  return (i + dentro) / ORDEM_ETAPAS.length;
}
