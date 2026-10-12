/* ============================================================================
   Migração 026 — Todo registro da Auditoria diz quem fez
   ----------------------------------------------------------------------------
   Até a 1.1.11 o registro de cópia, estorno, rateio, exclusão e do Ctrl+Z /
   Ctrl+Y da grade era montado no NAVEGADOR, e o servidor gravava o que vinha
   — sem o usuário. A importação também gravava o usuário que o navegador
   mandava. A partir da 1.1.12 o servidor carimba o usuário da SESSÃO em todo
   registro (`auditToRow` em `actions.ts`, `aplicarImportacao`), e esta
   migração faz o banco recusar um registro sem usuário: se um caminho novo
   esquecer o carimbo, vira erro na hora, em vez de registro pela metade.

   O nome de quem fez os registros antigos não tem como ser recuperado. Eles
   recebem um texto fixo, que a tela mostra como está.

   O "Desfazer" de uma importação também passa a guardar QUEM desfez
   (`desfeito_por`), não só quando.

   IDEMPOTENTE.
   ============================================================================ */

IF COL_LENGTH('conexos_audit', 'desfeito_por') IS NULL
  ALTER TABLE conexos_audit ADD desfeito_por NVARCHAR(150) NULL;
GO
IF COL_LENGTH('conexos_audit', 'desfeito_por_nome') IS NULL
  ALTER TABLE conexos_audit ADD desfeito_por_nome NVARCHAR(450) NULL;
GO

UPDATE conexos_audit
   SET usuario = N'(sem registro)',
       usuario_nome = N'Antes da 1.1.12 (sem registro)'
 WHERE usuario IS NULL OR LTRIM(RTRIM(usuario)) = N'';
UPDATE conexos_audit
   SET usuario_nome = usuario
 WHERE usuario_nome IS NULL OR LTRIM(RTRIM(usuario_nome)) = N'';
UPDATE conexos_audit
   SET desfeito_por = N'(sem registro)',
       desfeito_por_nome = N'Antes da 1.1.12 (sem registro)'
 WHERE desfeito_em IS NOT NULL AND desfeito_por IS NULL;
GO

IF EXISTS (SELECT 1 FROM sys.columns
            WHERE object_id = OBJECT_ID('conexos_audit') AND name = 'usuario' AND is_nullable = 1)
  ALTER TABLE conexos_audit ALTER COLUMN usuario NVARCHAR(150) NOT NULL;
GO
IF EXISTS (SELECT 1 FROM sys.columns
            WHERE object_id = OBJECT_ID('conexos_audit') AND name = 'usuario_nome' AND is_nullable = 1)
  ALTER TABLE conexos_audit ALTER COLUMN usuario_nome NVARCHAR(450) NOT NULL;
GO

-- Texto vazio também não vale: NOT NULL sozinho deixaria passar ''.
IF OBJECT_ID('ck_conexos_audit_usuario') IS NULL
  ALTER TABLE conexos_audit ADD CONSTRAINT ck_conexos_audit_usuario
    CHECK (LEN(LTRIM(RTRIM(usuario))) > 0 AND LEN(LTRIM(RTRIM(usuario_nome))) > 0);
GO
-- Desfeito sem dizer por quem também não.
IF OBJECT_ID('ck_conexos_audit_desfeito_por') IS NULL
  ALTER TABLE conexos_audit ADD CONSTRAINT ck_conexos_audit_desfeito_por
    CHECK (desfeito_em IS NULL OR (desfeito_por IS NOT NULL AND desfeito_por_nome IS NOT NULL));
GO
