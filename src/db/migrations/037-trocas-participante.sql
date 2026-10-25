/* ============================================================================
   Migração 037 — troca do participante de um conexo (1.3.0)
   ----------------------------------------------------------------------------
   Cessão de direitos, herança, correção: o participante de UM conexo passa a
   ser outra pessoa, sem mexer no cadastro de ninguém. O conexo sempre guardou
   a própria pessoa (`conexos.pessoa_id`), separada do item de elenco da obra
   (`elenco_items.pessoa_id`) — até aqui as duas eram sempre iguais. A troca usa
   essa separação: muda `conexos.pessoa_id` e registra aqui o porquê.

   Antes, editar a célula "Participante" RENOMEAVA a pessoa no cadastro, e a
   mudança valia para todos os conexos dela, em todas as obras.

   Decisões do Rafael (25/10/2026): só o MOTIVO (sem documento); motivos
   cessão de direitos, herança/espólio, correção e outro (com descrição); basta
   a permissão de editar conexos.

   IDEMPOTENTE.
   ============================================================================ */

/* Uma linha por conexo trocado. Nunca é editada; desfazer é outra troca. */
IF OBJECT_ID('dbo.conexos_trocas_participante', 'U') IS NULL
  CREATE TABLE conexos_trocas_participante (
    id                 BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT pk_conexos_trocas_participante PRIMARY KEY,
    conexo_id          NVARCHAR(150)  NOT NULL,
    pessoa_anterior_id NVARCHAR(150)  NULL,
    pessoa_nova_id     NVARCHAR(150)  NOT NULL,
    /* CESSAO | HERANCA | CORRECAO | OUTRO | IMPORTACAO */
    motivo             NVARCHAR(30)   NOT NULL,
    /* Obrigatória em OUTRO; em IMPORTACAO, o nome do arquivo. */
    descricao          NVARCHAR(500)  NULL,
    /* GRADE | IMPORTACAO | REGERACAO | REGRA — por onde a troca entrou. */
    canal              NVARCHAR(20)   NOT NULL,
    /* Trocas feitas juntas (seleção em lote) compartilham o lote. */
    lote               NVARCHAR(60)   NULL,
    /* A importação que fez a troca: é por ele que o desfazer da carga a apaga. */
    import_id          NVARCHAR(150)  NULL,
    usuario            NVARCHAR(150)  NOT NULL,
    usuario_nome       NVARCHAR(300)  NULL,
    criado_em          DATETIMEOFFSET NOT NULL CONSTRAINT df_conexos_trocas_criado DEFAULT SYSDATETIMEOFFSET()
  );
GO

/* Sem FK para `conexos` de propósito: o histórico sobrevive ao conexo (regerar
   apaga e recria, e a exclusão é recuperável). */
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_trocas_conexo'
                AND object_id = OBJECT_ID('dbo.conexos_trocas_participante'))
  CREATE INDEX ix_trocas_conexo ON conexos_trocas_participante (conexo_id, id);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_trocas_import'
                AND object_id = OBJECT_ID('dbo.conexos_trocas_participante'))
  CREATE INDEX ix_trocas_import ON conexos_trocas_participante (import_id) WHERE import_id IS NOT NULL;
GO

/* "Vale também para os conexos futuros": conexo NOVO da obra, com a pessoa
   original, já nasce com a pessoa nova. Encerrar a regra não desfaz trocas. */
IF OBJECT_ID('dbo.regras_troca_participante', 'U') IS NULL
  CREATE TABLE regras_troca_participante (
    id                 NVARCHAR(60)   NOT NULL CONSTRAINT pk_regras_troca_participante PRIMARY KEY,
    produto_id         NVARCHAR(150)  NOT NULL,
    pessoa_original_id NVARCHAR(150)  NOT NULL,
    pessoa_nova_id     NVARCHAR(150)  NOT NULL,
    motivo             NVARCHAR(30)   NOT NULL,
    descricao          NVARCHAR(500)  NULL,
    criado_por         NVARCHAR(150)  NOT NULL,
    criado_por_nome    NVARCHAR(300)  NULL,
    criado_em          DATETIMEOFFSET NOT NULL CONSTRAINT df_regras_troca_criado DEFAULT SYSDATETIMEOFFSET(),
    encerrada_em       DATETIMEOFFSET NULL,
    encerrada_por      NVARCHAR(150)  NULL
  );
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_regras_troca_produto'
                AND object_id = OBJECT_ID('dbo.regras_troca_participante'))
  CREATE INDEX ix_regras_troca_produto ON regras_troca_participante (produto_id, pessoa_original_id)
    WHERE encerrada_em IS NULL;
GO
