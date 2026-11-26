/* ============================================================================
   Migração 053 — histórico de alterações dos cadastros (1.4.30)
   ----------------------------------------------------------------------------
   No teste do analista do cliente (26/11/2026), uma moeda foi renomeada por
   chamada direta ao servidor, com um usuário que podia fazê-lo, e o sistema
   não tinha como dizer QUEM fez a troca: os cadastros só guardavam a data da
   última alteração.

   A partir daqui, toda inclusão, alteração e exclusão nos cadastros (tabelas
   auxiliares, pessoas, contratos, produtos, usuários, perfis e configurações)
   grava uma linha com quem, quando e os campos antes e depois. Guardado para
   sempre: nenhuma rotina apaga.

   A tabela só aceita INSERT: o gatilho abaixo recusa UPDATE e DELETE, para
   que nem um defeito do sistema nem uma chamada direta reescrevam o passado.

   Consultar exige a permissão nova `administracao.historico`, concedida aqui
   só ao perfil Administrador (`system-admin`). Os outros perfis o
   administrador libera pela Administração, se quiser.

   IDEMPOTENTE.
   ============================================================================ */

IF OBJECT_ID('dbo.historico_alteracoes', 'U') IS NULL
  CREATE TABLE historico_alteracoes (
    id                 BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT pk_historico_alteracoes PRIMARY KEY,
    quando             DATETIMEOFFSET NOT NULL
                         CONSTRAINT df_historico_alteracoes_quando DEFAULT SYSDATETIMEOFFSET(),
    usuario_id         NVARCHAR(150)  NULL,
    usuario_login      NVARCHAR(200)  NULL,
    usuario_nome       NVARCHAR(450)  NULL,
    -- Chave estável do cadastro (ex.: 'moedas', 'pessoas'); o rótulo é da tela.
    cadastro           NVARCHAR(60)   NOT NULL,
    registro_id        NVARCHAR(150)  NOT NULL,
    -- Como o registro se chamava (nome, código): lido sem abrir o cadastro,
    -- e preservado depois de uma exclusão.
    registro_descricao NVARCHAR(500)  NULL,
    acao               VARCHAR(10)    NOT NULL
                         CONSTRAINT ck_historico_alteracoes_acao
                         CHECK (acao IN ('inclusao', 'alteracao', 'exclusao')),
    -- De onde veio quando não é a tela do cadastro (ex.: 'importacao', 'grade').
    origem             NVARCHAR(60)   NULL,
    -- JSON: [{ "campo": "nome", "antes": "Euro", "depois": "Euro123" }, ...]
    -- Senhas e segredos nunca entram: aparecem só como "(sigiloso)".
    campos             NVARCHAR(MAX)  NOT NULL
  );
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_historico_alteracoes_quando')
  CREATE INDEX ix_historico_alteracoes_quando ON historico_alteracoes (quando DESC);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_historico_alteracoes_registro')
  CREATE INDEX ix_historico_alteracoes_registro
    ON historico_alteracoes (cadastro, registro_id, quando DESC);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_historico_alteracoes_usuario')
  CREATE INDEX ix_historico_alteracoes_usuario ON historico_alteracoes (usuario_login, quando DESC);
GO

CREATE OR ALTER TRIGGER tr_historico_alteracoes_somente_inclusao
  ON historico_alteracoes
  AFTER UPDATE, DELETE
AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (SELECT 1 FROM deleted)
    THROW 51053, N'O histórico de alterações não pode ser alterado nem apagado.', 1;
END;
GO

UPDATE access_profiles
   SET permissions = JSON_MODIFY(permissions, 'append $', 'administracao.historico')
 WHERE id = 'system-admin'
   AND ISJSON(permissions) = 1
   AND NOT EXISTS (
         SELECT 1 FROM OPENJSON(permissions)
          WHERE [value] = 'administracao.historico');
GO
