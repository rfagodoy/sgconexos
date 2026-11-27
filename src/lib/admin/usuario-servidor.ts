/**
 * Gravações de usuário que só o SERVIDOR faz (1.4.31).
 *
 * Fica fora de `user-actions.ts` porque aquele arquivo também é importado pela
 * tela: o compilador só tira do pacote do navegador o corpo dos server
 * functions, e uma função comum EXPORTADA de lá levaria junto o `UPDATE` da
 * senha (o mesmo motivo de `perfil-padrao.ts` e `usuario-padrao.ts`, 1.4.25).
 * `check:pacote` confere.
 */
import { revogarSessoesDoUsuario, type Sessao } from "@/lib/auth/sessao";
import {
  comHistorico,
  fotografar,
  type Executor as ExecutorHistorico,
  type OpcoesHistorico,
} from "@/lib/historico/registrar";
import { recusar } from "./entrada";
import { conferirGestaoDeUsuario, listaDePermissoes } from "./regras-administracao";

/**
 * Histórico de alterações (1.4.30): o usuário como fica gravado, mais o motivo
 * da última troca de status e o bloqueio por tentativas. Com o motivo junto, a
 * inativação aparece no histórico com o porquê, não só "ativo: sim → não".
 * `password_hash` entra mascarado como "(sigiloso)" (ver `diferencas.ts`).
 */
async function fotografiaUsuario(executor: ExecutorHistorico, id: string) {
  const usuario = await fotografar(executor, "managed_users", id);
  if (!usuario) return null;
  const [status] = await executor.query<{ motivo: string }>(
    `SELECT TOP (1) motivo FROM usuarios_historico_status
      WHERE usuario_id = @p0 ORDER BY feito_em DESC, id DESC`,
    [id],
  );
  const [bloqueio] = await executor.query<{ falhas: number; bloqueadoAte: Date | null }>(
    `SELECT falhas, bloqueado_ate AS bloqueadoAte FROM login_bloqueios WHERE login = @p0`,
    [usuario.login],
  );
  return {
    ...usuario,
    motivo_status: status?.motivo ?? null,
    falhas_login: bloqueio?.falhas ?? 0,
    bloqueado_ate: bloqueio?.bloqueadoAte ?? null,
  };
}

export function historicoUsuario(autor: Sessao | null, id: string): OpcoesHistorico {
  return { autor, cadastro: "usuarios", registroId: id, fotografia: fotografiaUsuario };
}

/**
 * Grava uma senha gerada pelo servidor para o usuário (1.4.31), chamada por
 * `sendWelcomeEmail`. A troca é obrigatória no próximo acesso, as sessões
 * abertas caem, e o histórico registra só "Senha: (sigiloso)" — nem a senha
 * nem o hash.
 */
export async function gravarSenhaGerada(
  sessao: Sessao,
  id: string,
): Promise<{ senha: string; nome: string; email: string; login: string }> {
  const { queryOne } = await import("@/db/client");
  const bcrypt = await import("bcryptjs");
  const { generatePassword } = await import("./email-actions");
  // Os DOIS perfis (1.4.33): o em vigor e o do cadastro, para o qual o
  // usuário volta quando sai do grupo do AD. "Acima do autor" é ter, em
  // qualquer dos dois, permissão que o autor não tem.
  const alvo = await queryOne<{
    name: string;
    email: string;
    login: string;
    permissoes: string | null;
    permissoesDoCadastro: string | null;
  }>(
    `SELECT u.name, u.email, u.login, p.permissions AS permissoes,
            b.permissions AS permissoesDoCadastro
       FROM managed_users u
       LEFT JOIN access_profiles p ON p.id = u.profile_id
       LEFT JOIN access_profiles b ON b.id = u.perfil_base_id
      WHERE u.id = @p0`,
    [id],
  );
  if (!alvo) recusar(404, "Usuário não encontrado.");
  // Só gera senha para quem não tem permissões além das do autor (1.4.31). Sem isto, quem
  // só tinha `acessar` gerava senha nova para o administrador completo — e,
  // com o SMTP fora do ar, a resposta trazia a senha — e entrava como ele.
  const { TODAS_PERMISSOES } = await import("@/lib/auth/permissions");
  const recusa = conferirGestaoDeUsuario({
    autor: sessao.permissoes,
    permissoesDoAlvo: [
      ...listaDePermissoes(alvo.permissoes, TODAS_PERMISSOES),
      ...listaDePermissoes(alvo.permissoesDoCadastro, TODAS_PERMISSOES),
    ],
  });
  if (recusa) recusar(403, recusa);
  if (!alvo.email?.trim())
    recusar(
      400,
      "Este usuário não tem e-mail cadastrado. Informe o e-mail e salve antes de enviar a senha.",
    );
  const senha = generatePassword();
  const hash = await bcrypt.hash(senha, 12);
  await comHistorico(historicoUsuario(sessao, id), (tx) =>
    tx.execute(
      `UPDATE managed_users
          SET password_hash = @p1, must_change_password = 1, updated_at = @p2
        WHERE id = @p0`,
      [id, hash, new Date()],
    ),
  );
  await revogarSessoesDoUsuario(id);
  return { senha, nome: alvo.name, email: alvo.email.trim(), login: alvo.login };
}
