/* ============================================================================
   Migração 025 — exclusão de conexos que o Ctrl+Z desfaz
   ----------------------------------------------------------------------------
   Até a 1.1.10, excluir conexos na grade era definitivo: o DELETE apagava a
   linha e só o número ficava em `conexos_excluidos` (para não ser reaproveitado,
   migração 021). A 1.1.11 pôs a exclusão na pilha do Ctrl+Z — e desfazer exige
   ter a linha INTEIRA de volta.

   A cópia fica no SERVIDOR, não na memória da tela: o desfazer continua
   possível depois de recarregar a página, e a mesma cópia é a base de uma
   futura "Lixeira".

     • `dados` — o conexo inteiro, em JSON (`FOR JSON`), lido no mesmo comando
       que o apaga. JSON e não uma tabela-espelho de `conexos`: a coluna nova
       que uma migração futura puser em `conexos` vem junto sem ninguém lembrar
       de pô-la aqui também. A restauração monta o `OPENJSON … WITH` a partir das
       colunas que `conexos` tem NA HORA (ver `exclusao-conexos.ts`).
     • `lote` — as linhas apagadas pelo MESMO clique. É o que o Ctrl+Z restaura
       de uma vez.

   NULL nas duas para o que já estava aqui e para a regeração de conexos de um
   produto (motivo REGERACAO), que não é desfeita pelo Ctrl+Z.

   Restaurar APAGA a linha desta tabela: o número volta a ser de um conexo vivo,
   e o piso da numeração (`sequencia-ids.ts`) já o conta por estar em `conexos`.

   IDEMPOTENTE.
   ============================================================================ */

IF COL_LENGTH('dbo.conexos_excluidos', 'dados') IS NULL
  ALTER TABLE conexos_excluidos ADD dados NVARCHAR(MAX) NULL;
GO

IF COL_LENGTH('dbo.conexos_excluidos', 'lote') IS NULL
  ALTER TABLE conexos_excluidos ADD lote NVARCHAR(40) NULL;
GO

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
   WHERE name = 'ix_conexos_excluidos_lote' AND object_id = OBJECT_ID('dbo.conexos_excluidos')
)
  CREATE INDEX ix_conexos_excluidos_lote ON conexos_excluidos (lote) WHERE lote IS NOT NULL;
GO
