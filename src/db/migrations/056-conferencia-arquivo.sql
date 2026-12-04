/* ============================================================================
   Migração 056 — a planilha da conferência fica no banco (1.4.36)
   ----------------------------------------------------------------------------
   Até a 1.4.35 a planilha do SharePoint enviada para a conferência ficava num
   arquivo temporário da MÁQUINA que a recebeu (`conferencias.arquivo_tmp`,
   um caminho local). Com duas máquinas atrás do balanceador, a conferência que
   parava em COLUNAS (esperando o usuário apontar uma coluna) só podia seguir
   na máquina que tinha o arquivo: se a resposta caísse na outra, ela não
   achava o arquivo e a conferência terminava em ERRO.

   Agora os bytes ficam aqui, no mesmo modelo de `conexos_import_arquivo`
   (030): qualquer máquina retoma a conferência. A linha é apagada ao concluir,
   cancelar ou recuperar a conferência (e vai junto se a conferência for
   apagada, ON DELETE CASCADE): o banco não acumula planilhas.

   Tabela própria, e não uma coluna em `conferencias`: o andamento grava
   aquela linha o tempo todo, e um VARBINARY(MAX) de dezenas de megabytes não
   tem nada que estar no caminho dele.

   `conferencias.arquivo_tmp` deixa de ser usada; a coluna fica, para não
   mexer em instalações que voltem a uma versão anterior.

   IDEMPOTENTE.
   ============================================================================ */

IF OBJECT_ID('dbo.conferencias_arquivo', 'U') IS NULL
  CREATE TABLE conferencias_arquivo (
    conferencia_id NVARCHAR(40)   NOT NULL CONSTRAINT pk_conferencias_arquivo PRIMARY KEY,
    conteudo       VARBINARY(MAX) NOT NULL,
    nome           NVARCHAR(260)  NULL,
    criado_em      DATETIMEOFFSET NOT NULL
      CONSTRAINT df_conferencias_arquivo_criado DEFAULT SYSDATETIMEOFFSET(),
    CONSTRAINT fk_conferencias_arquivo FOREIGN KEY (conferencia_id)
      REFERENCES conferencias (id) ON DELETE CASCADE
  );
GO
