/* ============================================================================
   Migração 047 — mapa da importação consultado pelo VALOR (1.4.17)
   ----------------------------------------------------------------------------
   A fase "Atualizando conexos existentes" separa a linha de atualização da
   linha que a própria carga acabou de incluir procurando o ID em
   `conexos_import_mapa` pelo VALOR (`tipo = 'conexoNovo' and valor = id`). A
   chave primária é (import_id, tipo, chave), e sem índice no valor o SQL Server
   lia, para cada linha da planilha, todas as linhas do mapa daquela carga.

   Na carga de 167.912 linhas de 10/11/2026 essa fase estourou os 300 s duas
   vezes no servidor do cliente (o mesmo erro já tinha aparecido em outubro).
   Com o índice, a procura é uma busca direta, qualquer que seja o plano.

   IDEMPOTENTE: o índice só é criado se faltar.
   ============================================================================ */

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
   WHERE object_id = OBJECT_ID('conexos_import_mapa') AND name = 'ix_conexos_import_mapa_valor'
)
BEGIN
  CREATE INDEX ix_conexos_import_mapa_valor
      ON conexos_import_mapa (import_id, tipo, valor);
END
GO
