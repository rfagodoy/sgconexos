/* ============================================================================
   Migração 050 — índices nas chaves estrangeiras de `conexos` que faltavam (1.4.21)
   ----------------------------------------------------------------------------
   A migração 009 indexou as colunas de FK de `conexos` que apontam para tabelas
   cujas linhas são apagadas. Cinco ficaram de fora, e também apontam para
   cadastros que se apagam: o desfazer de uma carga remove os países e os
   índices de reajuste que ela criou, e as telas de cadastro apagam origem de
   despesa, situação de pagamento e tipo de solicitação.

   Sem índice na coluna filha, cada linha apagada do cadastro obriga o SQL
   Server a ler `conexos` inteira para provar que ninguém aponta para ela (a
   medição está na 009: 162 vezes mais lento em 100 mil conexos).

   IDEMPOTENTE: cada índice só é criado se faltar. Instalação nova já vem pronta
   pelo init.sql.
   ============================================================================ */

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_conexos_indice_reajuste' AND object_id = OBJECT_ID('dbo.conexos'))
  CREATE INDEX ix_conexos_indice_reajuste ON conexos (indice_reajuste_id);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_conexos_origem_despesa' AND object_id = OBJECT_ID('dbo.conexos'))
  CREATE INDEX ix_conexos_origem_despesa ON conexos (origem_despesa_id);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_conexos_situacao_pagamento' AND object_id = OBJECT_ID('dbo.conexos'))
  CREATE INDEX ix_conexos_situacao_pagamento ON conexos (situacao_pagamento_id);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_conexos_territorio_exibicao' AND object_id = OBJECT_ID('dbo.conexos'))
  CREATE INDEX ix_conexos_territorio_exibicao ON conexos (territorio_exibicao_id);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_conexos_tipo_solicitacao' AND object_id = OBJECT_ID('dbo.conexos'))
  CREATE INDEX ix_conexos_tipo_solicitacao ON conexos (tipo_solicitacao_id);
GO
