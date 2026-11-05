/* ============================================================================
   Migração 044 — o favorecido do rateio entre herdeiros (1.4.13)
   ----------------------------------------------------------------------------
   Decisão do cliente na homologação (05/11/2026): no rateio, quem morreu
   CONTINUA como Participante, e o herdeiro vai para as colunas "Contratado e/ou
   favorecido", "CPF do Contratado e/ou favorecido" e "Fornecedor SAP".

   Essas colunas vêm das PARTES DO CONTRATO e valem para todos os conexos dele.
   Gravar o herdeiro lá mudaria os conexos dos outros participantes. Por isso a
   linha do rateio ganha o favorecido dela:

     conexos.favorecido_pessoa_id ... preenchido só nas linhas do rateio. Quando
                                      preenchido, tem precedência sobre a
                                      contratada do contrato (columns-sql.ts).

   `empresa_contratada_id` não serve: a importação ainda grava nela e o cálculo
   a lê (insumos-rf007.ts).

   CONVERSÃO: os rateios gerados pelas versões 1.4.11 e 1.4.12 têm o herdeiro em
   `pessoa_id`. Passam para a regra nova quando a linha de origem ainda existe.
   Sem a origem não há como saber quem era o participante: a linha fica como está
   e o ID sai no log da atualização.

   IDEMPOTENTE: a coluna só é criada se faltar, e a conversão só pega linha sem
   favorecido.
   ============================================================================ */

SET XACT_ABORT ON;
GO

IF COL_LENGTH('dbo.conexos', 'favorecido_pessoa_id') IS NULL
  ALTER TABLE conexos ADD favorecido_pessoa_id NVARCHAR(150) NULL;
GO

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'fk_conexos_favorecido')
  ALTER TABLE conexos
    ADD CONSTRAINT fk_conexos_favorecido FOREIGN KEY (favorecido_pessoa_id) REFERENCES pessoas (id);
GO

/* Serve à contagem de "quantos conexos usam esta pessoa" e à checagem da chave
   ao excluir uma pessoa. Sem filtro: índice filtrado exigiria QUOTED_IDENTIFIER
   ligado em toda sessão que grava em `conexos`, e quase toda linha é NULL, de
   qualquer forma. */
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_conexos_favorecido' AND object_id = OBJECT_ID('dbo.conexos'))
  CREATE INDEX ix_conexos_favorecido ON conexos (favorecido_pessoa_id);
GO

/* A busca da grade (`calc_busca`) leva o nome do participante: troca o do
   herdeiro pelo da origem. Mesmo formato de `buscaExpr` (minúsculas, 450). */
UPDATE h
   SET favorecido_pessoa_id = h.pessoa_id,
       pessoa_id            = o.pessoa_id,
       calc_busca           = LEFT(REPLACE(h.calc_busca, LOWER(he.nome), LOWER(COALESCE(op.nome, ''))), 450),
       atualizado_em        = SYSDATETIMEOFFSET()
  FROM conexos h
  JOIN conexos o       ON o.id = h.complemento_de_id
  JOIN pessoas he      ON he.id = h.pessoa_id
  LEFT JOIN pessoas op ON op.id = o.pessoa_id
 WHERE h.motivo_complemento LIKE N'Rateio para herdeiro:%'
   AND h.favorecido_pessoa_id IS NULL;

PRINT CONCAT('Rateios convertidos para a regra nova: ', @@ROWCOUNT);
GO

DECLARE @id NVARCHAR(150);
DECLARE sem_origem CURSOR LOCAL FAST_FORWARD FOR
  SELECT h.id
    FROM conexos h
   WHERE h.motivo_complemento LIKE N'Rateio para herdeiro:%'
     AND h.favorecido_pessoa_id IS NULL
   ORDER BY h.id;
OPEN sem_origem;
FETCH NEXT FROM sem_origem INTO @id;
WHILE @@FETCH_STATUS = 0
BEGIN
  PRINT CONCAT('Rateio NÃO convertido, a linha de origem foi excluída: conexo ', @id);
  FETCH NEXT FROM sem_origem INTO @id;
END;
CLOSE sem_origem;
DEALLOCATE sem_origem;
GO
