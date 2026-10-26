/* ============================================================================
   Migração 039 — Carga corrigida pela Conferência (1.4.0)
   ----------------------------------------------------------------------------
   A Conferência de uma carga gera uma cópia da planilha dessa carga (a
   guardada na Auditoria) com as correções que o usuário escolheu: as células
   corrigidas vêm coloridas e comentadas, e as abas "Correções" e "Legenda"
   listam o que mudou e o que ficou pendente. Antes de liberar o arquivo, o
   servidor testa a importação dele, sem gravar nada.

     conferencias_cargas  uma por geração: quem, quando, as escolhas, o
                          andamento, o resultado do teste e o próprio arquivo
                          (para baixar de novo)

   Apagada junto com a conferência. IDEMPOTENTE.
   ============================================================================ */

IF OBJECT_ID('dbo.conferencias_cargas', 'U') IS NULL
  CREATE TABLE conferencias_cargas (
    id              NVARCHAR(40)   NOT NULL CONSTRAINT pk_conferencias_cargas PRIMARY KEY,
    conferencia_id  NVARCHAR(40)   NOT NULL,
    criado_em       DATETIMEOFFSET NOT NULL CONSTRAINT df_conferencias_cargas_criado DEFAULT SYSDATETIMEOFFSET(),
    concluida_em    DATETIMEOFFSET NULL,
    usuario         NVARCHAR(150)  NOT NULL,
    usuario_nome    NVARCHAR(200)  NULL,
    /* GERANDO → PRONTA | ERRO */
    status          NVARCHAR(20)   NOT NULL CONSTRAINT df_conferencias_cargas_status DEFAULT 'GERANDO',
    mensagem        NVARCHAR(1000) NULL,
    /* JSON: { fase, feitas?, total? } */
    andamento       NVARCHAR(MAX)  NULL,
    /* JSON: as correções escolhidas na tela ({ chave, valor? }[]). */
    escolhas        NVARCHAR(MAX)  NULL,
    /* JSON: contagens, o teste de importação e as pendências. */
    resultado       NVARCHAR(MAX)  NULL,
    arquivo_nome    NVARCHAR(400)  NULL,
    conteudo        VARBINARY(MAX) NULL,
    CONSTRAINT fk_conferencias_cargas FOREIGN KEY (conferencia_id)
      REFERENCES conferencias (id) ON DELETE CASCADE
  );
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_conferencias_cargas_conferencia')
  CREATE INDEX ix_conferencias_cargas_conferencia ON conferencias_cargas (conferencia_id, criado_em DESC);
GO
