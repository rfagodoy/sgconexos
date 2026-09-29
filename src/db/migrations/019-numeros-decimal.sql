/* ============================================================================
   Migração 019 — números FLOAT viram DECIMAL(28,10)
   ----------------------------------------------------------------------------
   Todas as colunas numéricas de `conexos`, `contratos` e `produtos` eram FLOAT
   — ponto flutuante binário, ~15 dígitos significativos no total. Com 10 casas
   decimais sobravam só 5 dígitos antes da vírgula: 1.234.567,1234567891 voltava
   do banco com a última casa trocada.

   DECIMAL(28,10) guarda 18 dígitos antes da vírgula e 10 depois, EXATOS.

   O QUE NÃO MUDA — o cálculo do RF007:

   As fórmulas (`columns-sql.ts`, `recalculo.ts`) continuam fazendo a conta em
   FLOAT, e só o RESULTADO é gravado em DECIMAL. Não é descuido: aritmética em
   DECIMAL no SQL Server corta a escala do resultado quando a precisão estoura
   — DECIMAL(28,10) × DECIMAL(28,10) sai com 6 casas (medido: 2,5 × 3,3333333333
   = 8,333333). Fazer a conta em DECIMAL deixaria percentuais com MENOS casas
   do que hoje. O RF007 veio do Excel, que também calcula em ponto flutuante, e
   `check:rf007` segue comparando as duas implementações linha a linha.

   COMO OS VALORES QUE JÁ EXISTEM SÃO CONVERTIDOS:

   O SQL Server converte FLOAT → DECIMAL pelo valor BINÁRIO exato, e ele
   aparece: 15.472.867,42 é guardado em FLOAT como 15472867,41999999992549…,
   e a conversão pura dava 15.472.867,4199999999 (medido na base de dev). Por
   isso cada coluna, logo depois de convertida, é arredondada a 15 dígitos
   SIGNIFICATIVOS — o que o FLOAT de fato guardava e o que o Excel mostra.
   15.472.867,42 volta a ser 15.472.867,42; 0,30000000000000004 vira 0,3.
   O maior valor aceito é 999.999.999.999.999.999,9999999999.

   CUSTO: cada ALTER COLUMN reescreve a coluna na tabela inteira. São 44 em
   `conexos`; numa base de 200 mil conexos, conte alguns minutos. Rode com o
   sistema parado, como toda atualização.

   IDEMPOTENTE: só troca a coluna que AINDA for FLOAT, e só derruba e recria os
   três índices sobre `calc_*` quando há coluna para trocar.
   ============================================================================ */

SET XACT_ABORT ON;
GO

IF EXISTS (
  SELECT 1
    FROM sys.columns c
    JOIN sys.tables t ON t.object_id = c.object_id
   WHERE t.name IN ('conexos', 'contratos', 'produtos')
     AND TYPE_NAME(c.user_type_id) = 'float'
)
BEGIN
  /* Os índices sobre as colunas calculadas impedem o ALTER COLUMN. Saem aqui
     e voltam idênticos no fim (mesma definição da migração 005). */
  IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_conexos_calc_dc_original')
    DROP INDEX ix_conexos_calc_dc_original ON conexos;
  IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_conexos_calc_total_reex')
    DROP INDEX ix_conexos_calc_total_reex ON conexos;
  IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_conexos_calc_total_venda')
    DROP INDEX ix_conexos_calc_total_venda ON conexos;

  DECLARE @sql NVARCHAR(MAX), @arredonda NVARCHAR(MAX);
  DECLARE colunas CURSOR LOCAL FAST_FORWARD FOR
    SELECT N'ALTER TABLE ' + QUOTENAME(t.name) + N' ALTER COLUMN ' + QUOTENAME(c.name)
         + N' DECIMAL(28,10) ' + CASE WHEN c.is_nullable = 1 THEN N'NULL' ELSE N'NOT NULL' END,
           -- 15 dígitos significativos: casas = 15 − dígitos antes da vírgula.
           -- Só toca o valor que tem casas além disso (o resto já está certo).
           N'UPDATE ' + QUOTENAME(t.name) + N' SET ' + QUOTENAME(c.name) + N' = ROUND('
         + QUOTENAME(c.name) + N', 14 - CAST(FLOOR(LOG10(ABS(' + QUOTENAME(c.name)
         + N'))) AS INT)) WHERE ' + QUOTENAME(c.name) + N' <> 0 AND 14 - CAST(FLOOR(LOG10(ABS('
         + QUOTENAME(c.name) + N'))) AS INT) < 10'
      FROM sys.columns c
      JOIN sys.tables t ON t.object_id = c.object_id
     WHERE t.name IN ('conexos', 'contratos', 'produtos')
       AND TYPE_NAME(c.user_type_id) = 'float'
     ORDER BY t.name, c.column_id;
  OPEN colunas;
  FETCH NEXT FROM colunas INTO @sql, @arredonda;
  WHILE @@FETCH_STATUS = 0
  BEGIN
    EXEC sp_executesql @sql;
    EXEC sp_executesql @arredonda;
    FETCH NEXT FROM colunas INTO @sql, @arredonda;
  END
  CLOSE colunas;
  DEALLOCATE colunas;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_conexos_calc_dc_original')
  EXEC('CREATE INDEX ix_conexos_calc_dc_original ON conexos (calc_dc_original) INCLUDE (id)');
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_conexos_calc_total_reex')
  EXEC('CREATE INDEX ix_conexos_calc_total_reex ON conexos (calc_total_reex) INCLUDE (id)');
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_conexos_calc_total_venda')
  EXEC('CREATE INDEX ix_conexos_calc_total_venda ON conexos (calc_total_venda) INCLUDE (id)');
GO
