/* ============================================================================
   Migração 004 — Índice de ordenação padrão da grade de Conexos
   ----------------------------------------------------------------------------
   A grade ordena por `len(id), id` quando o usuário não escolhe outra coluna:
   os ids legados são numéricos em texto ("1", "2", … "200008"), e ordenar só
   por `id` daria a ordem de string ("1", "10", "100"), que confunde.

   `len(id)` é uma FUNÇÃO sobre a coluna: nenhum índice serve, e o SQL Server
   precisa ordenar as 200 mil linhas a cada página. Materializando o `len` numa
   coluna computada PERSISTIDA, a ordenação vira uma leitura do índice, na mesma
   ordem de antes.

   O ganho real não é na primeira página (o topo do heap sai barato de qualquer
   jeito) e sim na PAGINAÇÃO PROFUNDA, combinada com o join diferido em
   `listConexosPage`: com o índice, o OFFSET acontece sobre estas duas colunas
   estreitas, sem tocar nos 20 JOINs nem nas colunas calculadas. Medido em 200
   mil conexos:

     offset  25.000   3,01s → 0,065s
     offset 100.000   9,01s → 0,076s
     offset 199.000  15,15s → 0,093s

   Aplique em bancos JÁ existentes (instalações novas já vêm com init.sql).
   ============================================================================ */

IF COL_LENGTH('dbo.conexos', 'id_ordem') IS NULL
  ALTER TABLE conexos ADD id_ordem AS LEN(id) PERSISTED;

/* O índice vai por EXEC de propósito: `id_ordem` pode ter acabado de nascer no
   ALTER acima, e o parser resolve nomes de COLUNA na compilação do lote — um
   CREATE INDEX literal aqui falharia com "Invalid column name". (Um `GO` também
   resolveria, mas `GO` é separador do cliente e o runner de migrations manda o
   arquivo inteiro num lote só.) */
IF OBJECT_ID('dbo.conexos', 'U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_conexos_ordem')
  EXEC('CREATE INDEX ix_conexos_ordem ON conexos (id_ordem, id)');
