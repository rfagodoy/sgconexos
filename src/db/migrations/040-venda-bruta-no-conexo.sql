/* ============================================================================
   Migração 040 — a Venda Bruta passa a ser do CONEXO (1.4.6)
   ----------------------------------------------------------------------------
   Era do contrato de VENDA: um valor só para todos os conexos daquela venda, e
   conexo sem contrato de venda (uma reexibição) não tinha onde guardá-la. A
   tela descartava o valor digitado sem aviso e a importação o descartava com o
   aviso "dados do contrato de venda sem Instrumento" — na conferência de
   29/10/2026, Reis 194094 e 194095 ficaram com Valor Bruto e Líquido zerados
   contra o SharePoint, que guarda a Venda Bruta por linha. Agora cada conexo
   tem a sua, como a Taxa de conversão e as Deduções desde a 1.3.0 (036).

   Decisão do Rafael (29/10/2026): diferente da 036, os valores atuais são
   COPIADOS — cada conexo recebe a Venda Bruta do contrato de venda que hoje
   alimenta o seu cálculo (o mesmo join da grade: conexo → licenciamento →
   contrato). Nenhum cálculo muda, por isso não há recálculo.

     conexos.venda_bruta ............ nova, copiada do contrato de venda
     contratos.venda_bruta,
     contratos.valor_bruto_contrato . apagadas (o "valor bruto do contrato"
                                      era a própria venda bruta, só em Real)

   IDEMPOTENTE.
   ============================================================================ */

IF COL_LENGTH('dbo.conexos', 'venda_bruta') IS NULL
  ALTER TABLE conexos ADD venda_bruta DECIMAL(28,10) NULL;
GO

/* Copia ANTES de apagar. Dinâmico: depois da primeira execução a coluna do
   contrato não existe mais e o lote nem compilaria. */
IF COL_LENGTH('dbo.contratos', 'venda_bruta') IS NOT NULL
  EXEC sp_executesql N'
    UPDATE c
       SET venda_bruta = cv.venda_bruta
      FROM conexos c
      JOIN licenciamentos lic ON lic.id = c.licenciamento_id
      JOIN contratos cv ON cv.id = lic.contrato_id
     WHERE cv.venda_bruta IS NOT NULL
       AND c.venda_bruta IS NULL;';
GO

/* O desfazer de uma importação antiga devolve o valor ANTERIOR coluna a
   coluna (`conexos_import_alteracoes`). Rastro de coluna apagada faria esse
   desfazer falhar com "nome de coluna inválido" (o mesmo cuidado da 036). */
IF OBJECT_ID('dbo.conexos_import_alteracoes', 'U') IS NOT NULL
  DELETE FROM conexos_import_alteracoes
   WHERE tabela = 'contratos' AND campo IN ('venda_bruta', 'valor_bruto_contrato');
GO

/* Apaga as colunas antigas, soltando antes DEFAULT, índice e estatística que o
   cliente possa ter criado (o mesmo roteiro da 036). */
DECLARE @alvos TABLE (tabela sysname, coluna sysname);
INSERT INTO @alvos VALUES
  ('contratos', 'venda_bruta'),
  ('contratos', 'valor_bruto_contrato');

DECLARE @sql NVARCHAR(MAX) = N'';

SELECT @sql += N'ALTER TABLE ' + QUOTENAME(a.tabela) + N' DROP CONSTRAINT ' + QUOTENAME(dc.name) + N';'
  FROM @alvos a
  JOIN sys.columns col ON col.object_id = OBJECT_ID(N'dbo.' + a.tabela) AND col.name = a.coluna
  JOIN sys.default_constraints dc ON dc.parent_object_id = col.object_id AND dc.parent_column_id = col.column_id;

SELECT @sql += N'DROP INDEX ' + QUOTENAME(i.name) + N' ON ' + QUOTENAME(a.tabela) + N';'
  FROM @alvos a
  JOIN sys.columns col ON col.object_id = OBJECT_ID(N'dbo.' + a.tabela) AND col.name = a.coluna
  JOIN sys.index_columns ic ON ic.object_id = col.object_id AND ic.column_id = col.column_id
  JOIN sys.indexes i ON i.object_id = ic.object_id AND i.index_id = ic.index_id
 WHERE i.is_primary_key = 0
 GROUP BY i.name, a.tabela;

SELECT @sql += N'DROP STATISTICS ' + QUOTENAME(a.tabela) + N'.' + QUOTENAME(s.name) + N';'
  FROM @alvos a
  JOIN sys.columns col ON col.object_id = OBJECT_ID(N'dbo.' + a.tabela) AND col.name = a.coluna
  JOIN sys.stats_columns sc ON sc.object_id = col.object_id AND sc.column_id = col.column_id
  JOIN sys.stats s ON s.object_id = sc.object_id AND s.stats_id = sc.stats_id
 WHERE s.user_created = 1;

SELECT @sql += N'ALTER TABLE ' + QUOTENAME(a.tabela) + N' DROP COLUMN ' + QUOTENAME(a.coluna) + N';'
  FROM @alvos a
 WHERE COL_LENGTH(N'dbo.' + a.tabela, a.coluna) IS NOT NULL;

IF @sql <> N'' EXEC sp_executesql @sql;
GO
