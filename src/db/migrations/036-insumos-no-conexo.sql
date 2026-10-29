/* ============================================================================
   Migração 036 — quatro insumos do RF007 passam a ser do CONEXO (1.3.0)
   ----------------------------------------------------------------------------
   Taxa de conversão e Deduções eram do contrato de VENDA; Total pago ao elenco,
   do PRODUTO; Capítulos reexibidos, da REEXIBIÇÃO. Um valor só para todos os
   conexos daquele cadastro — e a planilha do cliente traz um por LINHA. A
   importação ficava com o da primeira linha, ou desdobrava o cadastro em
   variantes só para guardar valores diferentes, e a Conferência com o
   SharePoint precisava de uma regra inteira (1.2.3) para corrigir um insumo
   compartilhado. Agora cada conexo tem o seu.

   Decisão do Rafael (25/10/2026): os conexos COMEÇAM VAZIOS. Os valores que
   estavam nos cadastros NÃO são copiados e as colunas antigas são APAGADAS.
   Até alguém preencher (grade ou planilha), Valor Bruto R$ e tudo o que vem
   dele dão 0 nos conexos de venda, e a Reexibição (Parcial) por capítulos dá 0
   nos de reexibição. O instalador faz backup antes de aplicar esta migração.

     conexos.taxa_conversao ........ nova
     conexos.deducoes .............. nova
     conexos.capitulos_reexibidos .. nova (DECIMAL(28,10), como as demais)
     conexos.total_pago_aplicacao_elenco  já existia (a "exceção" do conexo);
                                    o que existir ali FICA — já era do conexo.

     contratos.taxa_conversao, contratos.deducoes,
     contratos.valor_liquido_repasse, produtos.total_pago_elenco,
     reexibicoes.capitulos_reexibidos ........................... apagadas

   `contratos.valor_bruto_contrato` fica, mas só tem valor em contrato em Real
   (= venda bruta): sem a taxa não há como converter as outras moedas.

   IDEMPOTENTE.
   ============================================================================ */

IF COL_LENGTH('dbo.conexos', 'taxa_conversao') IS NULL
  ALTER TABLE conexos ADD taxa_conversao DECIMAL(28,10) NULL;
IF COL_LENGTH('dbo.conexos', 'deducoes') IS NULL
  ALTER TABLE conexos ADD deducoes DECIMAL(28,10) NULL;
IF COL_LENGTH('dbo.conexos', 'capitulos_reexibidos') IS NULL
  ALTER TABLE conexos ADD capitulos_reexibidos DECIMAL(28,10) NULL;
GO

/* Valor bruto do contrato: só em Real. Roda ANTES de apagar a taxa, mas não
   depende dela — em BRL o bruto é a própria venda bruta.
   Em `EXEC` desde a 1.4.6: a migração 040 apaga `venda_bruta` e
   `valor_bruto_contrato`, e numa base nova (init.sql já sem elas) o lote
   estático nem compilaria, mesmo com o IF falso. */
IF COL_LENGTH('dbo.contratos', 'taxa_conversao') IS NOT NULL
  EXEC(N'
  UPDATE c
     SET valor_bruto_contrato = CASE WHEN m.codigo = ''BRL'' THEN c.venda_bruta END
    FROM contratos c
    LEFT JOIN moedas m ON m.id = c.moeda_id;');
GO

/* O desfazer de uma importação antiga devolve o valor ANTERIOR coluna a
   coluna (`conexos_import_alteracoes`). Rastro de coluna apagada faria esse
   desfazer falhar com "nome de coluna inválido" — e o valor não tem mais para
   onde voltar. */
IF OBJECT_ID('dbo.conexos_import_alteracoes', 'U') IS NOT NULL
  DELETE FROM conexos_import_alteracoes
   WHERE (tabela = 'contratos'   AND campo IN ('taxa_conversao', 'deducoes', 'valor_liquido_repasse'))
      OR (tabela = 'produtos'    AND campo = 'total_pago_elenco')
      OR (tabela = 'reexibicoes' AND campo = 'capitulos_reexibidos');
GO

/* Apaga as colunas antigas. Um DEFAULT ou índice preso à coluna impediria o
   DROP; o cliente pode ter criado algum (um índice do DBA, por exemplo), então
   os que existirem saem antes. */
DECLARE @alvos TABLE (tabela sysname, coluna sysname);
INSERT INTO @alvos VALUES
  ('contratos',   'taxa_conversao'),
  ('contratos',   'deducoes'),
  ('contratos',   'valor_liquido_repasse'),
  ('produtos',    'total_pago_elenco'),
  ('reexibicoes', 'capitulos_reexibidos');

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

/* As colunas `calc_*` foram calculadas com os valores dos cadastros. Como na
   034, a migração só deixa o pedido; o servidor recalcula todos os conexos em
   segundo plano no primeiro acesso (`recalculo-pendente.ts`). */
IF OBJECT_ID('dbo.recalculos_pendentes', 'U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM recalculos_pendentes
                    WHERE motivo = N'1.3.0 - insumos no conexo')
  INSERT INTO recalculos_pendentes (motivo) VALUES (N'1.3.0 - insumos no conexo');
GO
