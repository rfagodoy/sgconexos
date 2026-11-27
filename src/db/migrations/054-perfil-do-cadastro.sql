/* ============================================================================
   Migração 054 — perfil do cadastro separado do perfil em vigor (1.4.33)
   ----------------------------------------------------------------------------
   Revisão de 27/11/2026 (S1): no login pela conta da empresa, o perfil do
   grupo do AD era GRAVADO em `managed_users.profile_id`, por cima do perfil
   que o administrador tinha escolhido na tela de Usuários. Quando a TI tirava
   a pessoa do grupo, nenhum mapeamento casava, valia "o perfil do cadastro" —
   que àquela altura já era o do grupo. Quem saía do grupo de administradores
   continuava administrador.

   A partir daqui o usuário tem DOIS perfis:

     • `profile_id`      — o perfil EM VIGOR. Nada mais no sistema muda: sessão,
                           permissões e guardas continuam lendo esta coluna.
     • `perfil_base_id`  — o perfil DO CADASTRO, escolhido na tela de Usuários.
                           O login pela conta da empresa nunca o altera: é para
                           ele que o usuário volta quando nenhum grupo casa.

   Os usuários que já existem ficam com o perfil do cadastro igual ao perfil
   em vigor: é o único valor conhecido. Para quem já tinha recebido um perfil
   pelo grupo antes desta versão, o administrador confere o perfil do cadastro
   na tela de Usuários (ela mostra os dois quando diferem).

   A coluna aceita NULL de propósito: quem ainda insere usuário sem ela
   (roteiros de teste, o utilitário de redefinir a senha do admin) continua
   funcionando, e o sistema lê NULL como "igual ao perfil em vigor".

   IDEMPOTENTE.
   ============================================================================ */

IF COL_LENGTH('dbo.managed_users', 'perfil_base_id') IS NULL
  ALTER TABLE managed_users ADD perfil_base_id NVARCHAR(150) NULL;
GO

UPDATE managed_users
   SET perfil_base_id = profile_id
 WHERE perfil_base_id IS NULL;
GO

-- Mesma garantia de `fk_managed_users_profile`: o perfil do cadastro existe.
-- A exclusão de perfil confere os dois usos antes (ver `deleteProfileAction`).
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'fk_managed_users_perfil_base')
  ALTER TABLE managed_users
    ADD CONSTRAINT fk_managed_users_perfil_base
    FOREIGN KEY (perfil_base_id) REFERENCES access_profiles (id);
GO
