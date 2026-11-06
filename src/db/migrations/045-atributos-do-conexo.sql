/* ============================================================================
   Migração 045 — Observações, Ordem, Data base e Orçamento são do conexo (1.4.13)
   ----------------------------------------------------------------------------
   Estas quatro colunas da grade liam e gravavam no licenciamento (venda) ou na
   reexibição, que são compartilhados: na homologação (05/11/2026), editar as
   Observações de um conexo alterou os 383 conexos do mesmo licenciamento.
   Decisão do cliente: os quatro passam a ser de cada conexo.

     conexos.observacoes, ordem, orcamento_id ... já existiam, sem uso pela grade
     conexos.data_base .......................... nova. `data_base_atualizacao` é
                                                  outra coluna da grade.

   Cada conexo recebe o que a grade mostra hoje, inclusive o vazio: o que estava
   nas colunas antigas do conexo não aparecia em lugar nenhum. O licenciamento e a
   reexibição guardam os próprios valores, para a tela de Produtos.

   Nenhum valor do RF007 depende destas colunas: não há recálculo.

   IDEMPOTENTE: a cópia só roda na mesma execução em que a coluna nova é criada.
   Rodar de novo não apaga o que foi editado depois.
   ============================================================================ */

SET XACT_ABORT ON;
GO

IF COL_LENGTH('dbo.conexos', 'data_base') IS NULL
BEGIN
  BEGIN TRANSACTION;
  ALTER TABLE conexos ADD data_base NVARCHAR(100) NULL;

  /* EXEC: a coluna nova ainda não existe quando o lote é compilado. */
  EXEC(N'
    UPDATE c
       SET observacoes  = CASE c.origem WHEN ''VENDA'' THEN lic.observacoes  ELSE rx.observacoes  END,
           ordem        = CASE c.origem WHEN ''VENDA'' THEN lic.ordem        ELSE rx.ordem        END,
           data_base    = CASE c.origem WHEN ''VENDA'' THEN lic.data_base    ELSE rx.data_base    END,
           orcamento_id = CASE c.origem WHEN ''VENDA'' THEN lic.orcamento_id ELSE rx.orcamento_id END
      FROM conexos c
      LEFT JOIN licenciamentos lic ON lic.id = c.licenciamento_id
      LEFT JOIN reexibicoes rx     ON rx.id  = c.reexibicao_id;
    PRINT CONCAT(''Atributos copiados para os conexos: '', @@ROWCOUNT);
  ');
  COMMIT;
END;
GO
