/**
 * Erros do SQL Server que não são defeito do sistema, e sim do banco (1.4.1).
 *
 * Na base do cliente, em 26/10/2026, o log de transações encheu (erro 9002,
 * banco no modo FULL sem backup do log). Daí em diante TODA gravação falhava,
 * e a tela mostrava o texto cru do SQL Server, em inglês, ou nem isso: a
 * Conferência não conseguiu nem gravar o próprio erro e ficou parada em
 * "55.000". O que o usuário precisa saber é que o banco recusou a gravação e
 * quem resolve: o administrador do SQL Server.
 */

/** Número do erro do SQL Server (tedious/mssql), também no `originalError`. */
function numeroDoErro(e: unknown): number | null {
  if (e == null || typeof e !== "object") return null;
  const o = e as { number?: unknown; originalError?: { info?: { number?: unknown } } };
  if (typeof o.number === "number") return o.number;
  const n = o.originalError?.info?.number;
  return typeof n === "number" ? n : null;
}

const SEM_ESPACO_LOG =
  "O banco de dados está sem espaço para gravar: o log de transações do SQL Server encheu. " +
  "Nada foi gravado. Peça ao administrador do SQL Server para fazer o backup do log ou " +
  "mudar o banco para o modo de recuperação SIMPLE (veja o manual de instalação, " +
  '"Backup do log de transações"). Depois, tente de novo.';

const SEM_ESPACO_DADOS =
  "O banco de dados está sem espaço para gravar: o arquivo de dados do SQL Server encheu " +
  "ou o disco do servidor do banco está cheio. Nada foi gravado. Peça ao administrador do " +
  "SQL Server para liberar espaço. Depois, tente de novo.";

/**
 * A explicação, em português, de um erro que é falta de espaço no banco.
 * `null` para qualquer outro erro.
 *
 *   9002  log de transações cheio
 *   1105  arquivo de dados (filegroup) cheio
 *   1101  não há como alocar página nova (disco cheio)
 */
export function explicarErroDoBanco(e: unknown): string | null {
  const n = numeroDoErro(e);
  if (n === 9002) return SEM_ESPACO_LOG;
  if (n === 1105 || n === 1101) return SEM_ESPACO_DADOS;
  // Sem o número (erro embrulhado, mensagem copiada): o texto do SQL Server.
  const msg = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  if (/transaction log for database .* is full/i.test(msg)) return SEM_ESPACO_LOG;
  if (/could not allocate (space|a new page)/i.test(msg)) return SEM_ESPACO_DADOS;
  return null;
}

/** A mensagem para a tela: a explicação, quando há, ou a do próprio erro. */
export function mensagemDoErro(e: unknown): string {
  return explicarErroDoBanco(e) ?? String((e as Error)?.message ?? e);
}
