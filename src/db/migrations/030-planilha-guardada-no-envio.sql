/* ============================================================================
   Migração 030 — A planilha da carga é guardada pelo SERVIDOR, no envio
   ----------------------------------------------------------------------------
   Até a 1.1.14 quem guardava a planilha para o download da Auditoria era o
   NAVEGADOR: no fim da aplicação ele reenviava o arquivo em base64, e só se
   tivesse até 25 MB. Uma carga de 35,2 MB do cliente ficou sem planilha; uma
   carga em andamento nunca tinha link; e quem fechava a aba no meio perdia o
   arquivo de qualquer tamanho.

   Agora o servidor guarda os bytes que já recebe no envio, aqui, ligados à
   carga. Quando a aplicação começa (e a linha da Auditoria nasce), o arquivo
   passa para `conexos_audit_arquivo` — o lugar de onde o download sempre leu.
   Uma carga cancelada leva o arquivo junto (ON DELETE CASCADE).

   Tabela própria, e não uma coluna em `conexos_import`: a trava e o
   andamento leem e gravam aquela linha o tempo todo, e um VARBINARY(MAX) de
   dezenas de megabytes não tem nada que estar no caminho deles.

   IDEMPOTENTE.
   ============================================================================ */

IF OBJECT_ID('dbo.conexos_import_arquivo', 'U') IS NULL
  CREATE TABLE conexos_import_arquivo (
    import_id NVARCHAR(40)   NOT NULL CONSTRAINT pk_conexos_import_arquivo PRIMARY KEY,
    conteudo  VARBINARY(MAX) NOT NULL,
    criado_em DATETIMEOFFSET NOT NULL
      CONSTRAINT df_conexos_import_arquivo_criado DEFAULT SYSDATETIMEOFFSET(),
    CONSTRAINT fk_conexos_import_arquivo FOREIGN KEY (import_id)
      REFERENCES conexos_import (id) ON DELETE CASCADE
  );
GO
