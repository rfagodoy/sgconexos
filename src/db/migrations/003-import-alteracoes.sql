/* ============================================================================
   Migração 003 — Rastro das ATUALIZAÇÕES feitas por importação
   ----------------------------------------------------------------------------
   A etapa de atualização (linhas com ID de conexo preenchido) é a ÚNICA da
   importação que altera dado existente. As outras só criam, e criar errado se
   desfaz apagando o que foi criado; sobrescrever, não — sem guardar o valor
   anterior, não há como voltar.

   O rastro morava no mapa genérico `conexos_import_mapa`, que não servia:

     1. `valor` é NVARCHAR(150) — o estado anterior de um produto ou contrato
        não cabe, ficava truncado e portanto imprestável para restaurar;
     2. o mapa tem FK para `conexos_import` com ON DELETE CASCADE, e o desfazer
        termina apagando o cabeçalho da importação — o rastro sumia junto,
        exatamente na hora em que seria necessário.

   Esta tabela guarda UM REGISTRO POR CAMPO ALTERADO, com o valor anterior e o
   novo em JSON (preserva número x texto x nulo), e DE PROPÓSITO **não** tem FK
   para `conexos_import`: ela precisa sobreviver ao desfazer e à limpeza do
   staging. `import_id` fica só como escopo de consulta.

   Aplique em bancos JÁ existentes (instalações novas já vêm com init.sql).
   ============================================================================ */

IF OBJECT_ID('dbo.conexos_import_alteracoes', 'U') IS NULL
  CREATE TABLE conexos_import_alteracoes (
    id             BIGINT IDENTITY(1,1) NOT NULL
                     CONSTRAINT pk_conexos_import_alteracoes PRIMARY KEY,
    import_id      NVARCHAR(40)   NOT NULL,  -- SEM FK: sobrevive ao desfazer
    linha          INT            NOT NULL,  -- linha da planilha que causou
    entidade       NVARCHAR(30)   NOT NULL,  -- conexo | produto | contratoSa | …
    tabela         NVARCHAR(60)   NOT NULL,
    registro_id    NVARCHAR(150)  NOT NULL,
    campo          NVARCHAR(80)   NOT NULL,  -- coluna física
    -- JSON do valor ("null", "123.4", "\"texto\"") para o tipo voltar intacto.
    valor_anterior NVARCHAR(MAX)  NULL,
    valor_novo     NVARCHAR(MAX)  NULL,
    criado_em      DATETIMEOFFSET NOT NULL
                     CONSTRAINT df_conexos_import_alteracoes_criado DEFAULT SYSDATETIMEOFFSET()
  );

/* Desfazer varre por importação em ordem de gravação: o PRIMEIRO registro de
   cada (tabela, registro_id, campo) carrega o valor original. */
IF OBJECT_ID('dbo.conexos_import_alteracoes', 'U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_cia_import')
  CREATE INDEX ix_cia_import ON conexos_import_alteracoes (import_id, id);

IF OBJECT_ID('dbo.conexos_import_alteracoes', 'U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_cia_registro')
  CREATE INDEX ix_cia_registro ON conexos_import_alteracoes (tabela, registro_id, campo);
