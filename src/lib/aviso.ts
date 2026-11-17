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

/** Falha que não interrompe a operação. Nunca lança. */
export function avisar(evento: string, erro?: unknown, dados?: Record<string, unknown>): void {
  void import("@/lib/log").then((m) => m.registrarAviso(evento, erro, dados)).catch(() => {});
}

/** Acontecimento normal que vale uma linha no log. Nunca lança. */
export function informar(evento: string, dados?: Record<string, unknown>): void {
  void import("@/lib/log").then((m) => m.registrar("info", evento, dados)).catch(() => {});
}
