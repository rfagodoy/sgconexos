/**
 * As cargas que ESTE processo está aplicando agora (1.4.2; módulo próprio desde
 * a 1.4.5).
 *
 * Vivia como `const` em `import-actions.ts`, e o build do TanStack Start gera
 * DUAS cópias daquele arquivo: a das server functions (`createServerRpc`, onde
 * o botão Aplicar registra a carga) e a do SSR (`createSsrRpc`, que é a que a
 * varredura de `import-recuperacao` importa). Cada cópia tinha o seu Set, e o
 * da varredura estava sempre vazio: em até um minuto toda carga APLICANDO era
 * tomada por órfã e desfeita — a "importação interrompida" de 29/10/2026, que
 * a 1.4.4 não resolveu. `tsx` carrega o arquivo uma vez só, por isso os testes
 * passavam.
 *
 * O Set fica em `globalThis`: assim ele é um só neste processo, por mais
 * cópias que o empacotador faça deste módulo.
 *
 * Desde a 1.4.36 ele é só um ATALHO local ("esta carga é minha, nem pergunto
 * ao banco"). Quem decide se uma carga APLICANDO está abandonada é o banco —
 * `dono` e `vivo_ate`, ver `reconhecerInterrompida` —, porque com duas
 * máquinas no mesmo banco a carga que não está neste Set pode ser a que a
 * outra máquina está aplicando agora.
 */
const CHAVE = Symbol.for("sgconexos.aplicacoesEmCurso");

type ComRegistro = typeof globalThis & { [CHAVE]?: Set<string> };

export const aplicacoesEmCurso: Set<string> = ((globalThis as ComRegistro)[CHAVE] ??=
  new Set<string>());
