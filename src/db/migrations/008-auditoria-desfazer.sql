/* ============================================================================
   Migração 008 — Desfazer uma importação pela tela de Auditoria
   ----------------------------------------------------------------------------
   O desfazer já existia por completo (`desfazerAtualizacoes` + os mapas
   `conexoNovo`/`pessoaNova`/`contratoNovo`/`produtoNovo`), mas só pela linha de
   comando, porque faltavam duas coisas no log de auditoria:

   1. `import_id` — o log guardava nome, tamanho e hash do arquivo, e nada disso
      identifica a CARGA. Sem o vínculo não há como saber qual rastro desfazer a
      partir de uma linha da tela. Casar por hash seria ambíguo: a mesma
      planilha importada duas vezes produz duas cargas com o mesmo hash.

   2. `desfeito_em` — um log que se apaga ao ser desfeito deixa de ser log. A
      linha CONTINUA na tela, marcada, e é isso que impede um segundo desfazer
      sobre o mesmo rastro.

   Registros anteriores ficam com `import_id` NULL e o botão desabilitado — não
   há rastro para eles, e inventar vínculo por aproximação seria pior que a
   ausência do botão.

   ⚠️ O rastro vive em `conexos_import*`. Limpar o staging (a tela de
   manutenção faz isso) torna a carga NÃO desfazível, mesmo com o log intacto.
   A tela precisa refletir isso, e não só a presença do `import_id`.

   Aplique em bancos JÁ existentes (instalações novas já vêm com init.sql).
   ============================================================================ */

IF COL_LENGTH('dbo.conexos_audit', 'import_id') IS NULL
  ALTER TABLE conexos_audit ADD import_id NVARCHAR(40) NULL;
GO

/* SEM foreign key para `conexos_import`, de propósito: o próprio desfazer apaga
   o cabeçalho da importação no fim, e uma FK levaria o log junto — apagando
   exatamente a evidência de que a carga existiu e foi revertida. */

IF COL_LENGTH('dbo.conexos_audit', 'desfeito_em') IS NULL
  ALTER TABLE conexos_audit ADD desfeito_em DATETIMEOFFSET NULL;
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_conexos_audit_import')
  CREATE INDEX ix_conexos_audit_import ON conexos_audit (import_id);
GO
