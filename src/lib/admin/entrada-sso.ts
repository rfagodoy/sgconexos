/**
 * O que a entrada pela conta da empresa grava no cadastro do usuário — só
 * SERVIDOR.
 *
 * Separado de `sso-actions.ts` (1.4.37) para que a verificação de ponta a
 * ponta (`scripts/verificar-login-e2e.ts`) exerça o MESMO comando que o login
 * pelo provedor executa: o provedor de verdade não existe no ambiente de
 * teste, mas o que acontece no banco depois dele, sim.
 */
import type { Executor } from "@/lib/historico/registrar";

export interface EntradaSso {
  /** Id do cadastro em `managed_users`. */
  id: string;
  /** Perfil em vigor decidido pelo grupo do AD (ou o do cadastro). */
  perfilId: string;
  /** Nome do provedor; vazio mantém o gravado. */
  nome: string;
  /** E-mail do provedor já aceito; vazio mantém o gravado. */
  email: string;
}

/**
 * `ad_sync = 1` e o perfil, nome e e-mail que vieram do provedor.
 *
 * `must_change_password = 0` (1.4.37): quem entra pela conta da empresa
 * autenticou no provedor e não usa a senha local. O cadastro nasce com a troca
 * obrigatória (`createUserAction`), e sem zerar aqui a pessoa caía na tela
 * "Trocar senha" logo depois de entrar pelo AD — e o servidor recusava todo o
 * resto até ela inventar uma senha que nunca vai usar.
 *
 * `perfil_base_id` só é preenchido quando está NULL, com o perfil que estava
 * em vigor ANTES deste UPDATE (o SQL Server lê os valores antigos do lado
 * direito). Nunca é trocado aqui.
 */
export function gravarEntradaSso(executor: Executor, entrada: EntradaSso): Promise<number> {
  return executor.execute(
    `UPDATE managed_users
        SET ad_sync = 1,
            must_change_password = 0,
            perfil_base_id = COALESCE(perfil_base_id, profile_id),
            profile_id = @p1,
            name = CASE WHEN @p2 <> '' THEN @p2 ELSE name END,
            email = CASE WHEN @p3 <> '' THEN @p3 ELSE email END,
            updated_at = @p4
      WHERE id = @p0`,
    [entrada.id, entrada.perfilId, entrada.nome, entrada.email, new Date()],
  );
}
