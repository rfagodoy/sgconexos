/**
 * Nonce da CSP por requisição (1.4.32, varredura de segurança de 27/11/2026).
 *
 * Até a 1.4.31 a CSP liberava qualquer script inline (`'unsafe-inline'`), porque
 * o framework injeta os dados da página e o script do tema em `<script>` inline.
 * Agora cada página sai com um nonce novo: só os scripts que o próprio servidor
 * marcou com ele rodam, e um script injetado por um dado mal escapado não roda.
 *
 * `src/server.ts` sorteia o nonce e o guarda num AsyncLocalStorage publicado em
 * `globalThis` com a chave abaixo; o roteador (`src/router.tsx`) o lê ao ser
 * criado para a requisição e o repassa aos `<script>` (opção `ssr.nonce`). Este
 * módulo não importa nada de servidor: ele também vai para a tela, onde o
 * armazém não existe e o nonce é `undefined`.
 */
export const CHAVE_NONCE = Symbol.for("sgconexos.cspNonce");

export function nonceDaRequisicao(): string | undefined {
  const armazem = (globalThis as Record<symbol, unknown>)[CHAVE_NONCE] as
    | { getStore(): string | undefined }
    | undefined;
  return armazem?.getStore();
}

/** A CSP das páginas, com o nonce da requisição. Mesmas regras de `start-server.mjs`. */
export function cspComNonce(nonce: string): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join("; ");
}
