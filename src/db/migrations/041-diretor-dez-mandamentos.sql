/* ============================================================================
   Migração 041 — recálculo pela exceção de Diretor/Diretora de "Os Dez
   Mandamentos - Filme"
   ----------------------------------------------------------------------------
   1.4.7 (29/10/2026): na planilha do cliente, Diretor e Diretora desta obra
   recebem a venda com o Perc. Calculado, como "Base elenco". O sistema pagava
   o percentual cheio, como qualquer direção (conexo 47295: R$ 166.082,75 no
   sistema contra R$ 28.826,77 na planilha). A regra mora no código
   (`DIRETOR_BASE_ELENCO`, calculados.ts e columns-sql.ts).

   Como na 022: a migração só deixa o pedido, e o servidor recalcula todos os
   conexos em segundo plano no primeiro acesso (`recalculo-pendente.ts`).

   IDEMPOTENTE.
   ============================================================================ */

IF OBJECT_ID('dbo.recalculos_pendentes', 'U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM recalculos_pendentes
                    WHERE motivo = N'1.4.7 - diretor de Os Dez Mandamentos - Filme')
  INSERT INTO recalculos_pendentes (motivo) VALUES (N'1.4.7 - diretor de Os Dez Mandamentos - Filme');
GO
