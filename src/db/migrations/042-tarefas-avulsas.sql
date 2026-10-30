/* ============================================================================
   Migração 042 — `tarefas_avulsas`: ações de manutenção que rodam UMA vez
   ----------------------------------------------------------------------------
   1.4.7 (29/10/2026): o cliente precisa zerar os dados da carga (conexos,
   contratos, produtos e pessoas) para refazer a carga sem as pessoas que as
   cargas caídas da 1.4.3/1.4.4 deixaram. Isso NÃO pode ser migração: rodaria a
   cada instalação. É um botão em Administração › Importação
   (`src/lib/admin/zerar-carga.ts`), e esta tabela é o registro de que ele já
   foi usado — feito uma vez, o botão some, e nenhuma atualização o repete.

   Uma linha por tarefa (`chave`). Enquanto o status é EXECUTANDO, a
   importação fica travada. `processo` identifica o processo do servidor que a
   executa: se ele morrer no meio, o próximo processo marca a tarefa como
   FALHOU e o botão volta, para continuar de onde parou.

   IDEMPOTENTE.
   ============================================================================ */

IF OBJECT_ID('dbo.tarefas_avulsas', 'U') IS NULL
BEGIN
  CREATE TABLE tarefas_avulsas (
    chave         NVARCHAR(100)  NOT NULL CONSTRAINT pk_tarefas_avulsas PRIMARY KEY,
    status        NVARCHAR(20)   NOT NULL
      CONSTRAINT ck_tarefas_avulsas_status CHECK (status IN (N'EXECUTANDO', N'CONCLUIDA', N'FALHOU')),
    processo      NVARCHAR(40)   NULL,
    usuario       NVARCHAR(200)  NOT NULL,
    usuario_nome  NVARCHAR(200)  NULL,
    iniciada_em   DATETIMEOFFSET NOT NULL
      CONSTRAINT df_tarefas_avulsas_iniciada DEFAULT SYSDATETIMEOFFSET(),
    concluida_em  DATETIMEOFFSET NULL,
    arquivo_backup NVARCHAR(1000) NULL,
    resultado     NVARCHAR(MAX)  NULL,
    erro          NVARCHAR(2000) NULL
  );
END
GO
