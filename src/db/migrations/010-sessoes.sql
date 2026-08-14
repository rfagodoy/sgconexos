/* ============================================================================
   Migração 010 — Sessão do lado do SERVIDOR
   ----------------------------------------------------------------------------
   Até aqui não existia sessão. O login validava a senha, devolvia as permissões
   do perfil, e o CLIENTE guardava tudo num JSON em `localStorage`
   (`conexos.auth.user`), inclusive um `expiresAt` que ele mesmo calculava. Não
   havia cookie, token, nem nada que o servidor pudesse conferir — e por isso
   nenhum dos server functions verificava quem chamava. As permissões escondiam
   botões; não protegiam dado nenhum.

   Aqui nasce a única fonte da verdade sobre "quem está falando": uma linha nesta
   tabela, endereçada por um token opaco que viaja em cookie HttpOnly. O cliente
   não consegue ler nem forjar.

   POR QUE TABELA, e não cookie assinado (HMAC):

     • Revogação funciona. Desativar ou excluir um usuário derruba a sessão na
       hora — hoje `active` só é olhado no momento do login, e quem já estava
       dentro continuava dentro. Com cookie assinado só restaria esperar expirar.
     • Não introduz segredo novo para a infra do cliente operar. Um
       `SESSION_SECRET` fraco ou vazio no .env recriaria o problema inteiro, em
       silêncio.
     • O custo é uma leitura indexada por requisição, irrelevante perto do que
       este sistema já consulta.

   O token tem 64 bytes de `crypto.randomBytes` em base64url (86 caracteres).
   NVARCHAR(88) dá folga sem desperdício.

   `ON DELETE CASCADE`: excluir o usuário leva as sessões dele junto — é o
   comportamento certo e evita sessão órfã apontando para conta que não existe.

   Idempotente. Instalação nova já vem pronta pelo init.sql.
   ============================================================================ */

IF OBJECT_ID('dbo.sessions', 'U') IS NULL
BEGIN
  CREATE TABLE sessions (
    token     NVARCHAR(88)   NOT NULL CONSTRAINT pk_sessions PRIMARY KEY,
    user_id   NVARCHAR(150)  NOT NULL,
    criado_em DATETIMEOFFSET NOT NULL CONSTRAINT df_sessions_criado DEFAULT SYSDATETIMEOFFSET(),
    expira_em DATETIMEOFFSET NOT NULL,
    CONSTRAINT fk_sessions_user FOREIGN KEY (user_id)
      REFERENCES managed_users (id) ON DELETE CASCADE
  );
END
GO

/* Revogar todas as sessões de um usuário (troca de senha, desativação). */
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_sessions_user' AND object_id = OBJECT_ID('dbo.sessions'))
  CREATE INDEX ix_sessions_user ON sessions (user_id);
GO

/* Faxina das expiradas sem varrer a tabela. */
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_sessions_expira' AND object_id = OBJECT_ID('dbo.sessions'))
  CREATE INDEX ix_sessions_expira ON sessions (expira_em);
GO
