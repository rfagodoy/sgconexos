/**
 * As server functions abertas a quem ainda não entrou (1.4.31): as que
 * declaram `rotaPublica()`, como `arquivo#nome` (o `serverFnMeta` do TanStack).
 *
 * Todas as outras exigem uma sessão ANTES de o `.validator()` ler a entrada —
 * ver `exigirSessaoAntesDaEntrada` em `src/start.ts`. A lista é conferida
 * contra o código por `funcoes-publicas.test.ts`: uma função pública nova que
 * não entrar aqui fica recusada para quem não entrou (falha fechada), e o
 * teste avisa. Sem dependências: `src/start.ts` também vai para o navegador.
 */
export const FUNCOES_PUBLICAS: ReadonlySet<string> = new Set([
  "src/lib/admin/user-actions.ts#loginAction",
  "src/lib/admin/user-actions.ts#meAction",
  "src/lib/admin/user-actions.ts#logoutAction",
  "src/lib/admin/sso-actions.ts#estadoSsoPublico",
  "src/lib/admin/sso-actions.ts#iniciarLoginSso",
  "src/lib/admin/sso-actions.ts#concluirLoginSso",
]);
