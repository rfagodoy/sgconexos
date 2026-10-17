/* ============================================================================
   Migração 033 — Alerta x erro no registro do sistema (1.2.2)
   ----------------------------------------------------------------------------
   Até a 1.2.1 tudo em `erros_sistema` era erro. O primeiro backup diário no
   cliente (17/10/2026) mostrou que falta um meio-termo: o backup foi GRAVADO,
   mas a conferência (RESTORE VERIFYONLY) foi recusada porque o login do
   sistema é só db_owner do banco, e conferir exige permissão de criar bancos.
   Isso não é falha (os dados estão protegidos), mas o administrador precisa
   saber. Vira ALERTA; ERRO fica para o que de fato não aconteceu.

   `nivel`: 'erro' (o padrão, o que já existia) ou 'alerta'.

   O registro daquela noite é reclassificado aqui, para não ficar como erro.

   IDEMPOTENTE.
   ============================================================================ */

IF COL_LENGTH('dbo.erros_sistema', 'nivel') IS NULL
  ALTER TABLE erros_sistema
    ADD nivel VARCHAR(10) NOT NULL
      CONSTRAINT df_erros_sistema_nivel DEFAULT 'erro'
      CONSTRAINT ck_erros_sistema_nivel CHECK (nivel IN ('erro', 'alerta'));
GO

-- A tela agrupa as ocorrências iguais (nível + origem + mensagem) do período.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_erros_sistema_grupo'
               AND object_id = OBJECT_ID('dbo.erros_sistema'))
  CREATE INDEX ix_erros_sistema_grupo ON erros_sistema (nivel, origem, quando DESC);
GO

UPDATE erros_sistema
   SET nivel = 'alerta'
 WHERE origem = N'Backup diário'
   AND nivel = 'erro'
   AND mensagem LIKE N'%CREATE DATABASE permission denied%'
   AND mensagem LIKE N'%VERIFY DATABASE%';
GO
