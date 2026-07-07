/* ============================================================================
   Migração 001 — Auditoria: planilha da carga
   ----------------------------------------------------------------------------
   Idempotente. Adiciona à auditoria os metadados do arquivo importado
   (tamanho + hash SHA-256) e cria a tabela que guarda o conteúdo binário da
   planilha (blob) usado em cada carga, para material de auditoria.
   Aplique em bancos JÁ existentes (instalações novas já vêm com init.sql).
   ============================================================================ */

IF COL_LENGTH('dbo.conexos_audit', 'arquivo_tamanho') IS NULL
  ALTER TABLE conexos_audit ADD arquivo_tamanho INT NULL;

IF COL_LENGTH('dbo.conexos_audit', 'arquivo_hash') IS NULL
  ALTER TABLE conexos_audit ADD arquivo_hash NVARCHAR(64) NULL;

IF OBJECT_ID('dbo.conexos_audit_arquivo', 'U') IS NULL
  CREATE TABLE conexos_audit_arquivo (
    audit_id  NVARCHAR(150)  NOT NULL CONSTRAINT pk_conexos_audit_arquivo PRIMARY KEY,
    conteudo  VARBINARY(MAX) NOT NULL,
    criado_em DATETIMEOFFSET NOT NULL CONSTRAINT df_conexos_audit_arquivo_criado DEFAULT SYSDATETIMEOFFSET(),
    CONSTRAINT fk_conexos_audit_arquivo FOREIGN KEY (audit_id) REFERENCES conexos_audit (id) ON DELETE CASCADE
  );
