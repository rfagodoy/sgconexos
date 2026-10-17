/* ============================================================================
   Migração 034 — recálculo das colunas calculadas depois do conserto da
   edição de contrato pela grade (1.2.2)
   ----------------------------------------------------------------------------
   Até a 1.2.1, editar na grade de Conexos um campo do contrato que entra no
   cálculo (Taxa de conversão, Venda bruta, Deduções, percentuais, Instrumento)
   gravava o campo sem recalcular os conexos: as colunas `calc_*` deles ficaram
   com o valor da época anterior à edição. A 1.2.2 passou a recalcular, mas o
   que já foi editado continua errado até um recálculo.

   Como na 022: a migração só deixa o pedido, e o servidor recalcula todos os
   conexos em segundo plano no primeiro acesso (`recalculo-pendente.ts`).

   IDEMPOTENTE.
   ============================================================================ */

IF OBJECT_ID('dbo.recalculos_pendentes', 'U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM recalculos_pendentes
                    WHERE motivo = N'1.2.2 - edicao de contrato pela grade')
  INSERT INTO recalculos_pendentes (motivo) VALUES (N'1.2.2 - edicao de contrato pela grade');
GO
