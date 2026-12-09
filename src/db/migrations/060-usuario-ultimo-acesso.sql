/* ============================================================================
   Migração 060 — último acesso do usuário (1.4.37)
   ----------------------------------------------------------------------------
   `managed_users.ultimo_login_em` — quando a pessoa entrou pela última vez,
   por senha ou pela conta da empresa. Gravado ao criar a sessão. É o que diz
   se um cadastro "nunca foi usado" e, portanto, pode ser excluído
   (Administração › Usuários, 1.4.37).

   As sessões vencidas são apagadas, então o banco não guarda quem JÁ entrou.
   Para os cadastros que existem antes desta migração, o preenchimento é
   conservador: conta como já usado quem tem qualquer sinal de uso — sessão,
   entrada pela conta da empresa (`ad_sync`), senha inicial já trocada
   (`must_change_password = 0`), preferência gravada ou alteração feita no
   histórico. Errar para "já usado" só impede uma exclusão; o contrário
   apagaria o cadastro de quem usa o sistema.

   IDEMPOTENTE.
   ============================================================================ */

IF COL_LENGTH('dbo.managed_users', 'ultimo_login_em') IS NULL
  ALTER TABLE managed_users ADD ultimo_login_em DATETIMEOFFSET NULL;
GO

UPDATE u
   SET ultimo_login_em = u.updated_at
  FROM managed_users u
 WHERE u.ultimo_login_em IS NULL
   AND (   u.ad_sync = 1
        OR u.must_change_password = 0
        OR EXISTS (SELECT 1 FROM sessions s WHERE s.user_id = u.id)
        OR EXISTS (SELECT 1 FROM user_preferences p WHERE p.user_id = u.login)
        OR EXISTS (SELECT 1 FROM historico_alteracoes h WHERE h.usuario_id = u.id));
GO
