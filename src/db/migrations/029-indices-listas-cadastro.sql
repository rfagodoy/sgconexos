/* ============================================================================
   Migração 029 — Índices das listas de cadastro paginadas (1.1.13)
   ----------------------------------------------------------------------------
   Pessoas, Produtos e Contratos passaram a paginar, ordenar e filtrar no
   SERVIDOR (até a 1.1.12 a tela baixava a tabela inteira). A página pedida é
   `order by <coluna> offset … fetch next …`: sem índice na coluna, cada página
   ordena a tabela toda. Nome, título e número do contrato já tinham índice;
   estes cobrem as outras colunas por que a lista ordena ou filtra com
   frequência.

   A busca global (`like '%termo%'`) não usa índice nenhum — e não precisa:
   medido em 0,6 s com 20 mil pessoas.

   IDEMPOTENTE.
   ============================================================================ */

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'pessoas_codigo_sap_idx' AND object_id = OBJECT_ID('pessoas'))
  CREATE INDEX pessoas_codigo_sap_idx ON pessoas (codigo_sap);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'pessoas_email_idx' AND object_id = OBJECT_ID('pessoas'))
  CREATE INDEX pessoas_email_idx ON pessoas (email);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'contratos_data_assinatura_idx' AND object_id = OBJECT_ID('contratos'))
  CREATE INDEX contratos_data_assinatura_idx ON contratos (data_assinatura);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'contratos_status_idx' AND object_id = OBJECT_ID('contratos'))
  CREATE INDEX contratos_status_idx ON contratos (status);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'produtos_status_idx' AND object_id = OBJECT_ID('produtos'))
  CREATE INDEX produtos_status_idx ON produtos (status);
GO
