/**
 * "Este usuário já foi usado?" — a condição para excluir um cadastro (1.4.37).
 * Só SERVIDOR.
 *
 * Usado = entrou alguma vez OU algum registro do sistema aponta para ele. As
 * tabelas guardam o usuário de jeitos diferentes — umas pelo id, a maioria
 * pelo LOGIN —, então cada coluna é conferida pelos dois: um falso "já usado"
 * só impede a exclusão (e a inativação continua lá), o contrário apagaria o
 * cadastro de quem deixou rastro.
 *
 * Ficam de fora, de propósito:
 *   • `historico_alteracoes` sobre o PRÓPRIO cadastro (`registro_id`): a
 *     inclusão dele é obra do administrador, não uso;
 *   • `usuarios_historico_status` do próprio cadastro: idem (nascer inativo);
 *   • `erros_sistema` e `login_bloqueios.login`: guardam o login DIGITADO numa
 *     tentativa, que nem precisa existir.
 *
 * Tabela nova que guarde quem fez entra em `REFERENCIAS`; o teste
 * `exclusao-usuario.test.ts` lista as colunas conhecidas para lembrar disso.
 */
import type { Executor } from "@/lib/historico/registrar";

/** Uma coluna que aponta para um usuário, e como dizer isso na tela. */
export interface ReferenciaUsuario {
  tabela: string;
  coluna: string;
  /** Completa a frase "O usuário já …". */
  descricao: string;
}

export const REFERENCIAS: readonly ReferenciaUsuario[] = [
  { tabela: "sessions", coluna: "user_id", descricao: "tem sessão aberta" },
  { tabela: "presenca", coluna: "user_id", descricao: "está com o sistema aberto" },
  { tabela: "user_preferences", coluna: "user_id", descricao: "gravou preferências de tela" },
  {
    tabela: "historico_alteracoes",
    coluna: "usuario_id",
    descricao: "fez alterações registradas no histórico",
  },
  {
    tabela: "historico_alteracoes",
    coluna: "usuario_login",
    descricao: "fez alterações registradas no histórico",
  },
  { tabela: "conexos_audit", coluna: "usuario", descricao: "tem registros na Auditoria" },
  { tabela: "conexos_audit", coluna: "desfeito_por", descricao: "desfez alterações na Auditoria" },
  { tabela: "conexos_excluidos", coluna: "usuario", descricao: "excluiu conexos" },
  { tabela: "conexos_import", coluna: "usuario", descricao: "fez importações" },
  {
    tabela: "conexos_trocas_participante",
    coluna: "usuario",
    descricao: "trocou participantes de conexos",
  },
  { tabela: "conferencias", coluna: "usuario", descricao: "fez conferências" },
  {
    tabela: "conferencias_cargas",
    coluna: "usuario",
    descricao: "carregou arquivos de conferência",
  },
  {
    tabela: "conferencias_colunas",
    coluna: "escolhido_por",
    descricao: "escolheu colunas de conferência",
  },
  { tabela: "exportacoes", coluna: "user_id", descricao: "fez exportações" },
  { tabela: "exportacoes", coluna: "login", descricao: "fez exportações" },
  { tabela: "tarefas_avulsas", coluna: "usuario", descricao: "executou tarefas do sistema" },
  {
    tabela: "regras_troca_participante",
    coluna: "criado_por",
    descricao: "criou regras de troca de participante",
  },
  {
    tabela: "regras_troca_participante",
    coluna: "encerrada_por",
    descricao: "encerrou regras de troca de participante",
  },
  { tabela: "visoes_sistema", coluna: "criado_por", descricao: "criou visões do sistema" },
  { tabela: "visoes_sistema", coluna: "atualizado_por", descricao: "alterou visões do sistema" },
  {
    tabela: "conexos_colunas_usuario",
    coluna: "criado_por",
    descricao: "criou colunas de usuário",
  },
  {
    tabela: "conexos_colunas_usuario",
    coluna: "atualizado_por",
    descricao: "alterou colunas de usuário",
  },
  {
    tabela: "conexos_colunas_rotulo",
    coluna: "atualizado_por",
    descricao: "alterou nomes de colunas",
  },
  {
    tabela: "usuarios_historico_status",
    coluna: "feito_por_id",
    descricao: "inativou ou reativou usuários",
  },
  {
    tabela: "login_bloqueios",
    coluna: "desbloqueado_por",
    descricao: "desbloqueou usuários",
  },
];

/** A frase da recusa, com os motivos encontrados. */
export const RECUSA_USUARIO_USADO = (motivos: readonly string[]) =>
  `Este usuário já foi utilizado e não pode ser excluído: ${motivos.join("; ")}. ` +
  "Para tirar o acesso, inative o usuário — o cadastro e o histórico dele ficam.";

/**
 * Os motivos pelos quais o usuário NÃO pode ser excluído; lista vazia = nunca
 * usado. Uma consulta só: um `EXISTS` por coluna, devolvendo as que casaram.
 *
 * Os nomes de tabela e coluna são constantes deste arquivo, nunca texto da
 * tela; id e login vão como parâmetro.
 */
export async function motivosDeUsoDoUsuario(
  executor: Executor,
  id: string,
  login: string,
): Promise<string[]> {
  const [usuario] = await executor.query<{ entrou: boolean }>(
    `SELECT CAST(CASE WHEN ultimo_login_em IS NOT NULL THEN 1 ELSE 0 END AS BIT) AS entrou
       FROM managed_users WHERE id = @p0`,
    [id],
  );
  const motivos: string[] = [];
  if (usuario?.entrou) motivos.push("já entrou no sistema");

  const partes = REFERENCIAS.map(
    (ref, i) =>
      `SELECT ${i} AS n WHERE EXISTS (SELECT 1 FROM ${ref.tabela} ` +
      `WHERE [${ref.coluna}] IN (@p0, @p1))`,
  );
  const achados = await executor.query<{ n: number }>(partes.join(" UNION ALL "), [id, login]);
  for (const { n } of [...achados].sort((um, outro) => um.n - outro.n)) {
    const descricao = REFERENCIAS[n].descricao;
    if (!motivos.includes(descricao)) motivos.push(descricao);
  }
  return motivos;
}
