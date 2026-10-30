/* ============================================================================
   Migração 043 — a Taxa de Conversão passa a guardar 16 casas (1.4.9)
   ----------------------------------------------------------------------------
   O SharePoint guarda a taxa com até 14 casas (4,17961224375275 no conexo
   109584) e o sistema guardava 10 (DECIMAL(28,10), migração 019). Cada conexo
   em moeda estrangeira saía até R$ 0,0004 diferente no Valor Bruto em R$ e no
   Líquido — na carga de 21/10/2026, 52.202 conexos e R$ 0,89 a mais na soma da
   Conferência. Decisão do Rafael (30/10/2026): guardar a taxa com 16 casas.

     conexos.taxa_conversao ... DECIMAL(28,10) → DECIMAL(34,16)

   34 = os mesmos 18 dígitos antes da vírgula + 16 casas. 16 cobre os 15
   dígitos do Excel numa taxa abaixo de 0,1.

   Os valores que já existem NÃO mudam: as 10 casas gravadas continuam as mesmas
   (o tipo só ganha casas). As que faltam só voltam com uma carga de atualização
   da Taxa de Conversão (com o ID do conexo), que grava a taxa do SharePoint e
   recalcula o Valor Bruto e o que vem dele.

   IDEMPOTENTE: só troca a coluna enquanto ela tiver menos de 16 casas.
   ============================================================================ */

SET XACT_ABORT ON;
GO

IF EXISTS (
  SELECT 1
    FROM sys.columns
   WHERE object_id = OBJECT_ID('dbo.conexos')
     AND name = 'taxa_conversao'
     AND scale < 16
)
BEGIN
  /* Estatística criada à mão sobre a coluna impede o ALTER COLUMN (as
     automáticas, não). Sai aqui; o SQL Server recria a automática sozinho. */
  DECLARE @sql NVARCHAR(MAX) = N'';
  SELECT @sql += N'DROP STATISTICS conexos.' + QUOTENAME(s.name) + N';'
    FROM sys.stats s
    JOIN sys.stats_columns sc ON sc.object_id = s.object_id AND sc.stats_id = s.stats_id
    JOIN sys.columns c ON c.object_id = sc.object_id AND c.column_id = sc.column_id
   WHERE s.object_id = OBJECT_ID('dbo.conexos')
     AND c.name = 'taxa_conversao'
     AND s.user_created = 1;
  IF @sql <> N'' EXEC sp_executesql @sql;

  ALTER TABLE conexos ALTER COLUMN taxa_conversao DECIMAL(34,16) NULL;
END
GO
