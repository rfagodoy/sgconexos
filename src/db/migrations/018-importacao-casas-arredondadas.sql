/* ============================================================================
   Migração 018 — `conexos_import.casas_arredondadas`: aviso de casas decimais
   ----------------------------------------------------------------------------
   A partir da 1.1.5 a planilha aceita até 8 casas decimais por número; o que
   vier além disso é arredondado para 8 na leitura (`import-streaming.ts`).
   Arredondar sem dizer seria mudar o dado do usuário em silêncio, então a
   leitura conta as células arredondadas e guarda a primeira como exemplo, e a
   conferência prévia (`import-preflight.ts`) mostra isso como AVISO antes de
   a carga ser aplicada.

   POR QUE NA CARGA, E NÃO CALCULADO NA CONFERÊNCIA:

   Depois da leitura o staging só tem o valor JÁ arredondado — o original não
   existe mais em lugar nenhum. E a conferência roda de novo no "Retomar", que
   pode ser horas depois, então a contagem precisa estar gravada.

   As duas colunas nascem NULL. Cargas anteriores a esta versão ficam NULL, e
   NULL é lido como "nenhuma célula arredondada".
   ============================================================================ */

IF NOT EXISTS (
  SELECT 1 FROM sys.columns
   WHERE object_id = OBJECT_ID('conexos_import') AND name = 'casas_arredondadas'
)
BEGIN
  ALTER TABLE conexos_import ADD casas_arredondadas INT NULL;
END
GO

IF NOT EXISTS (
  SELECT 1 FROM sys.columns
   WHERE object_id = OBJECT_ID('conexos_import') AND name = 'casas_arredondadas_exemplo'
)
BEGIN
  ALTER TABLE conexos_import ADD casas_arredondadas_exemplo NVARCHAR(400) NULL;
END
GO
