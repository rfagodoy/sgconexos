/* ============================================================================
   Migração 023 — contrato de venda: Valor bruto e Valor líquido com valor CHEIO
   ----------------------------------------------------------------------------
   Até a 1.1.7, `calcValorBruto`/`calcValorLiquido` (src/lib/contratos/types.ts)
   arredondavam a 2 casas o que gravavam em `valor_bruto_contrato` e
   `valor_liquido_repasse`. A partir da 1.1.8 gravam o valor cheio, como as
   colunas calculadas dos conexos (decisão de 06/10/2026). Esta migração refaz o
   que já estava gravado.

   A conta é a mesma do código, em FLOAT como o JavaScript:
     bruto   = venda_bruta × (moeda BRL ? 1 : taxa_conversao)
     líquido = bruto − deduções

   ⚠️ Só reescreve o valor quando o GRAVADO é exatamente o arredondamento a 2
   casas dessa conta — ou seja, quando foi o próprio sistema que o produziu.
   Qualquer outro valor (moeda reconhecida de outro jeito na importação, dado
   antigo, valor ajustado) fica como está.
   ============================================================================ */

;WITH conta AS (
  SELECT c.id,
         c.valor_bruto_contrato AS gravado,
         CAST(ISNULL(CAST(c.venda_bruta AS FLOAT), 0) *
              CASE WHEN m.codigo = 'BRL' THEN 1 ELSE ISNULL(CAST(c.taxa_conversao AS FLOAT), 0) END
              AS DECIMAL(28,10)) AS cheio
    FROM contratos c
    LEFT JOIN moedas m ON m.id = c.moeda_id
   WHERE c.valor_bruto_contrato IS NOT NULL
)
UPDATE c
   SET valor_bruto_contrato = conta.cheio
  FROM contratos c
  JOIN conta ON conta.id = c.id
 WHERE conta.cheio <> conta.gravado
   AND ROUND(conta.cheio, 2) = conta.gravado;
GO

;WITH conta AS (
  SELECT c.id,
         c.valor_liquido_repasse AS gravado,
         CAST(CAST(c.valor_bruto_contrato AS FLOAT) - ISNULL(CAST(c.deducoes AS FLOAT), 0)
              AS DECIMAL(28,10)) AS cheio
    FROM contratos c
   WHERE c.valor_liquido_repasse IS NOT NULL
     AND c.valor_bruto_contrato IS NOT NULL
)
UPDATE c
   SET valor_liquido_repasse = conta.cheio
  FROM contratos c
  JOIN conta ON conta.id = c.id
 WHERE conta.cheio <> conta.gravado
   AND ROUND(conta.cheio, 2) = conta.gravado;
GO
