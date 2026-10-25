/* ============================================================================
   Migração 038 — a busca global passa a achar as colunas de USUÁRIO (1.3.0)
   ----------------------------------------------------------------------------
   O texto pesquisável (`conexos.calc_busca`, migração 006) só tinha colunas
   nativas. Desde a 1.3.0 ele leva também os valores das colunas de usuário de
   texto e de lista (`buscaExpr()` em src/lib/conexos/columns-sql.ts).

   Como na 034 e na 036, a migração só deixa o pedido: o servidor refaz todos
   os conexos em segundo plano no primeiro acesso (`recalculo-pendente.ts`).
   IDEMPOTENTE.
   ============================================================================ */

IF OBJECT_ID('dbo.recalculos_pendentes', 'U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM recalculos_pendentes
                    WHERE motivo = N'1.3.0 - busca nas colunas de usuario')
  INSERT INTO recalculos_pendentes (motivo) VALUES (N'1.3.0 - busca nas colunas de usuario');
GO
