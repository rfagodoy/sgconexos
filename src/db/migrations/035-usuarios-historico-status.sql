/* ============================================================================
   Migração 035 — Histórico de inativação e reativação de usuários (1.2.2)
   ----------------------------------------------------------------------------
   Inativar e reativar um usuário passou a exigir um MOTIVO, e cada troca fica
   registrada aqui: o mesmo usuário pode ser inativado e reativado várias vezes,
   e a coluna `managed_users.active` só guarda o estado de agora.

   Na mesma versão, a exclusão de usuários saiu do sistema: o usuário é
   inativado, nunca apagado, e o histórico dele permanece.

   `acao`: 'inativacao' ou 'reativacao'.
   `feito_por_*`: quem fez, copiado no momento (o nome não muda se o cadastro
   de quem fez mudar depois).

   ON DELETE CASCADE só existe para os testes, que apagam os próprios usuários
   direto no banco; o sistema não apaga usuário.

   IDEMPOTENTE.
   ============================================================================ */

IF OBJECT_ID('dbo.usuarios_historico_status', 'U') IS NULL
  CREATE TABLE usuarios_historico_status (
    id             BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT pk_usuarios_historico_status PRIMARY KEY,
    usuario_id     NVARCHAR(150)  NOT NULL,
    acao           VARCHAR(12)    NOT NULL
                     CONSTRAINT ck_usuarios_historico_status_acao CHECK (acao IN ('inativacao', 'reativacao')),
    motivo         NVARCHAR(1000) NOT NULL,
    feito_por_id   NVARCHAR(150)  NULL,
    feito_por_nome NVARCHAR(450)  NOT NULL,
    feito_em       DATETIMEOFFSET NOT NULL
                     CONSTRAINT df_usuarios_historico_status_em DEFAULT SYSDATETIMEOFFSET(),
    CONSTRAINT fk_usuarios_historico_status_usuario FOREIGN KEY (usuario_id)
      REFERENCES managed_users (id) ON DELETE CASCADE
  );
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_usuarios_historico_status_usuario'
               AND object_id = OBJECT_ID('dbo.usuarios_historico_status'))
  CREATE INDEX ix_usuarios_historico_status_usuario
    ON usuarios_historico_status (usuario_id, feito_em DESC);
GO
