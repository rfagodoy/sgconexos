/**
 * Avisos e informações para o log do servidor, sem importar `log.ts` de cara
 * (1.4.22).
 *
 * `log.ts` fala com o banco, e os arquivos de server functions (`*-actions.ts`)
 * também são lidos pelo navegador: um `import` estático de `log.ts` neles
 * arrastaria o módulo do banco para a tela. Aqui o módulo só é carregado na
 * hora de registrar, que é sempre no servidor.
 *
 * Substitui os `console.error("[algo]", e)` soltos: o arquivo de log passa a
 * ter nível, evento e contexto também para essas falhas menores.
 */

/**
 * No pacote da TELA estas funções não fazem nada (1.4.25): `import.meta.env.SSR`
 * é trocado por `false` na compilação do navegador, o `if` abaixo vira código
 * morto e o módulo de log — que tem SQL — não é empacotado para a tela. Fora
 * do Vite (scripts com `tsx`) `import.meta.env` não existe, e vale o caminho
 * do servidor. A condição fica escrita por extenso em cada função: é a forma
 * que o empacotador consegue resolver.
 */

/** Falha que não interrompe a operação. Nunca lança. */
export function avisar(evento: string, erro?: unknown, dados?: Record<string, unknown>): void {
  if (!import.meta.env || import.meta.env.SSR) {
    void import("@/lib/log")
      .then((modulo) => modulo.registrarAviso(evento, erro, dados))
      .catch(() => {});
  }
}

/** Acontecimento normal que vale uma linha no log. Nunca lança. */
export function informar(evento: string, dados?: Record<string, unknown>): void {
  if (!import.meta.env || import.meta.env.SSR) {
    void import("@/lib/log")
      .then((modulo) => modulo.registrar("info", evento, dados))
      .catch(() => {});
  }
}
