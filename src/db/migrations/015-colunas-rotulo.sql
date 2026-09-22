/* ============================================================================
   Migração 015 — O rótulo das colunas NATIVAS passa a ser de todos
   ----------------------------------------------------------------------------
   Renomear uma coluna nativa no gerenciador ("Produto" → "Obra") gravava o novo
   rótulo em `user_preferences`, chave `conexos:columns-config:v1`, dentro de
   `overrides[<id>].label` — ou seja, só para quem renomeou. Os demais seguiam
   vendo o nome antigo, e a mesma coluna tinha dois nomes conforme quem olhava.

   O rótulo é o NOME da coluna para a equipe (vai para o cabeçalho da grade e da
   planilha exportada), não gosto pessoal. Mesmo raciocínio da migração 011 para
   as colunas de usuário, cuja definição inteira já é compartilhada.

   O que continua sendo de cada pessoa, na preferência: visibilidade, ordem,
   largura e fixação.

   ─── Migração dos rótulos que já existem ─────────────────────────────────────
   Cada coluna pode ter sido renomeada por mais de uma pessoa, com nomes
   diferentes. Vence o rótulo da preferência gravada por ÚLTIMO (`updated_at`),
   com o `user_id` desempatando — regra explícita e determinística, pelo mesmo
   motivo da 011. Os `label` antigos ficam na preferência, inertes: o sistema
   deixa de lê-los.

   Idempotente. Instalação nova já vem pronta pelo init.sql.
   ============================================================================ */

IF OBJECT_ID('dbo.conexos_colunas_rotulo', 'U') IS NULL
BEGIN
  CREATE TABLE conexos_colunas_rotulo (
    /* Id técnico da coluna nativa (`produto`, `contratoSaIndice`, …). Nunca muda:
       é por ele que fórmulas, filtros e exportação encontram a coluna. */
    coluna_id      NVARCHAR(150)  NOT NULL CONSTRAINT pk_conexos_colunas_rotulo PRIMARY KEY,
    rotulo         NVARCHAR(450)  NOT NULL,
    atualizado_em  DATETIMEOFFSET NOT NULL CONSTRAINT df_colunas_rotulo_atualizado DEFAULT SYSDATETIMEOFFSET(),
    atualizado_por NVARCHAR(200)  NULL
  );
END
GO

IF NOT EXISTS (SELECT 1 FROM conexos_colunas_rotulo)
BEGIN
  WITH extraidos AS (
    SELECT
      o.[key]                     AS coluna_id,
      LTRIM(RTRIM(JSON_VALUE(o.value, '$.label'))) AS rotulo,
      up.user_id,
      up.updated_at,
      ROW_NUMBER() OVER (
        PARTITION BY o.[key]
        ORDER BY up.updated_at DESC, up.user_id
      ) AS rn
    FROM user_preferences up
    CROSS APPLY OPENJSON(up.value, '$.overrides') o
    WHERE up.[key] = 'conexos:columns-config:v1'
      AND ISJSON(up.value) = 1
      AND o.type = 5  -- objeto
      /* Colunas de usuário (`cf:`) têm rótulo na própria definição (011). */
      AND o.[key] NOT LIKE 'cf:%'
      AND NULLIF(LTRIM(RTRIM(JSON_VALUE(o.value, '$.label'))), '') IS NOT NULL
  )
  INSERT INTO conexos_colunas_rotulo (coluna_id, rotulo, atualizado_em, atualizado_por)
  SELECT coluna_id, rotulo, updated_at, user_id
  FROM extraidos
  WHERE rn = 1;
END
GO
