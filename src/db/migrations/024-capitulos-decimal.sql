/* ============================================================================
   Migração 024 — Número de capítulos aceita casas decimais
   ----------------------------------------------------------------------------
   `produtos.numero_capitulos` era INT. A Reexibição Parcial – Obra divide o
   Total/Média pelo número de capítulos, e o cliente usa capítulos FRACIONADOS
   (ex.: 2,2863 para um filme medido em capítulos equivalentes). O INT
   arredondava para 2 e o valor a pagar saía diferente da planilha dele
   (diagnóstico de 09/10/2026: 39 linhas de "José do Egito – O Filme").

   Passa a DECIMAL(28,10), como os demais números do cadastro (migração 019).
   Os valores que já existem são inteiros e convertem sem mudar — por isso não
   há recálculo: as colunas `calc_*` continuam certas. As obras que vieram
   arredondadas de uma carga anterior só se corrigem reimportando as linhas
   (ou digitando o valor na grade/cadastro).

   IDEMPOTENTE: só troca a coluna se ela ainda for INT.
   ============================================================================ */

IF EXISTS (
  SELECT 1
    FROM sys.columns c
    JOIN sys.tables t ON t.object_id = c.object_id
   WHERE t.name = 'produtos'
     AND c.name = 'numero_capitulos'
     AND TYPE_NAME(c.user_type_id) = 'int'
)
  ALTER TABLE produtos ALTER COLUMN numero_capitulos DECIMAL(28,10) NOT NULL;
GO
