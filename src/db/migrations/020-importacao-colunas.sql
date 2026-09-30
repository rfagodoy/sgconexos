/* ============================================================================
   Migração 020 — `conexos_import.colunas`: layout da planilha enviada
   ----------------------------------------------------------------------------
   A partir da 1.1.6 a conferência da importação exporta uma planilha só com
   as linhas que têm inconsistência, para o usuário avaliar e corrigir. Ela
   precisa ser IDÊNTICA à que ele enviou — mesmas colunas, mesma ordem, mesmos
   cabeçalhos —, para poder ser corrigida e importada de novo.

   O staging guarda as células por id técnico (JSON), sem a ordem nem o rótulo
   das colunas. Esta coluna guarda os dois, lidos das linhas 1 e 2 do arquivo:
   JSON `[{ "id": "produto", "rotulo": "Obra" }, …]`.

   Nasce NULL. Carga anterior a esta versão fica NULL, e a exportação cai no
   layout padrão, montado a partir das células presentes.
   ============================================================================ */

IF NOT EXISTS (
  SELECT 1 FROM sys.columns
   WHERE object_id = OBJECT_ID('conexos_import') AND name = 'colunas'
)
BEGIN
  ALTER TABLE conexos_import ADD colunas NVARCHAR(MAX) NULL;
END
GO
