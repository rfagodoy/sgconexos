/* ============================================================================
   Migração 005 — Colunas calculadas do RF007 MATERIALIZADAS em `conexos`
   ----------------------------------------------------------------------------
   Até aqui as 19 colunas do RF007 eram calculadas A CADA LEITURA, por uma cadeia
   de CROSS APPLY. Medido em 200 mil conexos:

     scan + os 20 JOINs + a cadeia (só COUNT)      0,10s
     + SUM de 4 colunas calculadas                13,94s   ← dashboard
     + SUM de 1 coluna calculada                   6,68s   ← totalizador da grade
     SUM das mesmas colunas, se armazenadas        0,12s

   O custo é avaliar a expressão linha a linha (~24 µs/linha): o otimizador
   inlineia os APPLY, então as "bases compartilhadas" não são compartilhadas em
   execução. Materializar em tempo temporário não ajuda (medido). A única saída é
   parar de calcular na leitura.

   ⚠️ Isto é DENORMALIZAÇÃO: o valor passa a poder ficar velho se algum caminho
   de escrita esquecer de recalcular. Duas defesas:
     · `recalcularConexos()` (src/lib/conexos/recalculo.ts) é o ÚNICO jeito de
       escrever estas colunas, e recebe o escopo do que mudou;
     · `npm run check:rf007` compara o cálculo em TypeScript com o que está
       GRAVADO, linha a linha — então drift de fórmula E valor velho reprovam.

   Colunas NOVAS, com prefixo `calc_`, de propósito: `conexos` já tem colunas
   antigas de nome parecido (total_pagar_reexibicao, dc_pagos…) que estão 100%
   NULL e cuja semântica não é a mesma do RF007. Reaproveitá-las misturaria dois
   significados no mesmo lugar.

   Aplique em bancos JÁ existentes (instalações novas já vêm com init.sql).
   Depois de aplicar, rode a carga inicial:
     npx tsx --env-file=.env scripts/recalcular-conexos.ts
   ============================================================================ */

IF COL_LENGTH('dbo.conexos', 'calc_valor_bruto') IS NULL
  ALTER TABLE conexos ADD
    calc_valor_bruto     FLOAT NULL,  -- valorBrutoReais
    calc_valor_liquido   FLOAT NULL,  -- valorLiquidoRepasse
    calc_perc_calculado  FLOAT NULL,  -- percCalculado (razão, não monetário)
    calc_venda_elenco    FLOAT NULL,  -- valorPagarVendaElenco
    calc_venda_dir       FLOAT NULL,  -- valorPagarVendaDirCriacao
    calc_reex            FLOAT NULL,  -- valorPagarReexibicao
    calc_reex_media      FLOAT NULL,  -- valorPagarReexibicaoMedia
    calc_reex_parcial    FLOAT NULL,  -- valorPagarReexibicaoParcial
    calc_total_reex      FLOAT NULL,  -- totalPagarReexibicao
    calc_total_venda     FLOAT NULL,  -- totalPagarVenda
    calc_var_reex        FLOAT NULL,  -- valorVariacaoReexibicao
    calc_var_venda       FLOAT NULL,  -- valorVariacaoVenda
    calc_atu_reex        FLOAT NULL,  -- valorAtualizadoReexibicao
    calc_atu_venda       FLOAT NULL,  -- valorAtualizadoVenda
    calc_dc_original     FLOAT NULL,  -- dcOriginal
    calc_dc_aberto       FLOAT NULL,  -- dcEmAberto
    calc_dc_pagos        FLOAT NULL;  -- dcPagos

/* Ordenar/filtrar a grade por coluna calculada agora usa índice em vez de
   calcular 200 mil expressões. Só as mais usadas — cada índice custa espaço e
   escrita no recálculo. Por EXEC: as colunas podem ter nascido no ALTER acima, e
   o parser resolve nomes de coluna na compilação do lote. */
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_conexos_calc_dc_original')
  EXEC('CREATE INDEX ix_conexos_calc_dc_original ON conexos (calc_dc_original) INCLUDE (id)');

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_conexos_calc_total_reex')
  EXEC('CREATE INDEX ix_conexos_calc_total_reex ON conexos (calc_total_reex) INCLUDE (id)');

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_conexos_calc_total_venda')
  EXEC('CREATE INDEX ix_conexos_calc_total_venda ON conexos (calc_total_venda) INCLUDE (id)');
