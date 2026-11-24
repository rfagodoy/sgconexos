/* ============================================================================
   Migração 052 — permissão de leitura dos conexos (1.4.28)
   ----------------------------------------------------------------------------
   Até a 1.4.27, qualquer usuário com login lia a grade de conexos, o painel e
   a lista de cargas, mesmo com um perfil sem nenhuma permissão (auditoria de
   segurança de 24/11/2026). A 1.4.28 passa a exigir `conexos.visualizar`.

   Para ninguém perder acesso no dia da atualização, a permissão é concedida a
   TODOS os perfis que já existem. Depois, o administrador a retira de quem não
   deve ver os conexos, pela Administração.

   IDEMPOTENTE: só acrescenta onde ainda não existe.
   ============================================================================ */

UPDATE access_profiles
   SET permissions = JSON_MODIFY(permissions, 'append $', 'conexos.visualizar')
 WHERE ISJSON(permissions) = 1
   AND NOT EXISTS (
         SELECT 1 FROM OPENJSON(permissions)
          WHERE [value] = 'conexos.visualizar');
GO
