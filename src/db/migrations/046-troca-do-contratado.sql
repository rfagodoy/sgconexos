/* ============================================================================
   Migração 046 — troca do Contratado e/ou favorecido no conexo (1.4.13)
   ----------------------------------------------------------------------------
   Decisão do cliente na homologação (05/11/2026): a coluna "Contratado e/ou
   favorecido" funciona como a coluna Participante na cessão de direitos. A troca
   vale só para o conexo (`conexos.favorecido_pessoa_id`, migração 044), com
   motivo, histórico e regra de conexos futuros.

   O histórico e as regras do Participante (migração 037) servem aos dois: ganham
   a coluna `alvo`, e o que já existe é do Participante.

   IDEMPOTENTE: cada coluna só é criada se faltar.
   ============================================================================ */

SET XACT_ABORT ON;
GO

IF COL_LENGTH('dbo.conexos_trocas_participante', 'alvo') IS NULL
  ALTER TABLE conexos_trocas_participante
    ADD alvo NVARCHAR(20) NOT NULL
      CONSTRAINT df_conexos_trocas_alvo DEFAULT 'PARTICIPANTE';
GO

IF COL_LENGTH('dbo.regras_troca_participante', 'alvo') IS NULL
  ALTER TABLE regras_troca_participante
    ADD alvo NVARCHAR(20) NOT NULL
      CONSTRAINT df_regras_troca_alvo DEFAULT 'PARTICIPANTE';
GO
