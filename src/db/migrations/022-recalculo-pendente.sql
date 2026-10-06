/* ============================================================================
   Migração 022 — `recalculos_pendentes`: recálculo das colunas calculadas
   depois de uma mudança de FÓRMULA
   ----------------------------------------------------------------------------
   As 17 colunas `calc_*` (migração 005) guardam o resultado do RF007. Quando a
   fórmula muda, o valor gravado fica velho até alguém recalcular, e a migração
   não consegue recalcular sozinha: a fórmula vive no código
   (`src/lib/conexos/columns-sql.ts`), não no banco.

   Por isso a migração só DEIXA O PEDIDO nesta tabela. O servidor, ao subir,
   encontra o pedido, recalcula todos os conexos e apaga a linha
   (`src/lib/conexos/recalculo-pendente.ts`). Enquanto o recálculo roda, a tela
   funciona normalmente e mostra os valores antigos dos conexos que ainda não
   foram recalculados.

   1.1.8 (06/10/2026): as colunas calculadas deixaram de arredondar cada etapa
   a 2 casas e passaram a guardar o valor cheio, como a planilha do cliente. Os
   valores gravados até a 1.1.7 estão arredondados e precisam ser refeitos.
   ============================================================================ */

IF OBJECT_ID('dbo.recalculos_pendentes', 'U') IS NULL
BEGIN
  CREATE TABLE recalculos_pendentes (
    motivo     NVARCHAR(200)  NOT NULL CONSTRAINT pk_recalculos_pendentes PRIMARY KEY,
    pedido_em  DATETIMEOFFSET NOT NULL
      CONSTRAINT df_recalculos_pendentes_pedido DEFAULT SYSDATETIMEOFFSET()
  );
END
GO

IF NOT EXISTS (SELECT 1 FROM recalculos_pendentes WHERE motivo = N'1.1.8 - colunas calculadas com valor cheio')
  INSERT INTO recalculos_pendentes (motivo) VALUES (N'1.1.8 - colunas calculadas com valor cheio');
GO
