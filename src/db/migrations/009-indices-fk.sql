/* ============================================================================
   Migração 009 — Índices nas colunas de chave estrangeira
   ----------------------------------------------------------------------------
   O schema declara 34 foreign keys e 21 delas não tinham índice de apoio na
   coluna FILHA. Isso não é detalhe de afinação: apagar uma linha do PAI obriga o
   SQL Server a provar que nenhum filho aponta para ela, e sem índice essa prova
   é uma varredura da tabela filha INTEIRA — por linha apagada.

   Medido numa base de 100.008 conexos, apagando 1.000 `elenco_items`
   (cada um exige provar que nenhum conexo o referencia, via `fk_conexos_elenco`):

       sem índice em conexos.elenco_item_id ....... 111,90 s
       com índice ..................................  0,69 s     162×

   A consequência prática apareceu no desfazer de uma importação: remover os
   25.000 `elenco_items` de uma carga levaria ~47 min e estourava o timeout de
   300 s do driver, deixando a base meio desfeita — conexos apagados, produtos e
   cadastros para trás. Ver `import-desfazer.ts`.

   ⚠️ ESCOPO. Índice não é de graça: cada um é escrita a mais em toda inserção, e
   `conexos` recebe carga em massa. Por isso aqui NÃO se indexa toda coluna de FK
   do banco — só as que apontam para tabelas cujas linhas são efetivamente
   apagadas, e nas tabelas GRANDES, onde a varredura é cara:

     • conexos (100k+)      — o filho que torna todo DELETE de pai caro
     • elenco_items (100k+) — idem, para contratos, funções e pessoas
     • licenciamentos, reexibicoes, contrato_partes — dezenas de milhares

   Ficaram DE FORA de propósito: `managed_users.profile_id` (dezenas de linhas,
   varredura irrelevante) e `contratos.pais_origem_id` / `indice_reajuste_id`
   (milhares de linhas, e lookups de país/índice praticamente não são apagados).

   Idempotente. Instalação nova já vem pronta pelo init.sql.
   ============================================================================ */

/* ─── conexos ─────────────────────────────────────────────────────────────── */

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_conexos_elenco_item' AND object_id = OBJECT_ID('dbo.conexos'))
  CREATE INDEX ix_conexos_elenco_item ON conexos (elenco_item_id);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_conexos_licenciamento' AND object_id = OBJECT_ID('dbo.conexos'))
  CREATE INDEX ix_conexos_licenciamento ON conexos (licenciamento_id);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_conexos_reexibicao' AND object_id = OBJECT_ID('dbo.conexos'))
  CREATE INDEX ix_conexos_reexibicao ON conexos (reexibicao_id);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_conexos_empresa_contratada' AND object_id = OBJECT_ID('dbo.conexos'))
  CREATE INDEX ix_conexos_empresa_contratada ON conexos (empresa_contratada_id);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_conexos_funcao' AND object_id = OBJECT_ID('dbo.conexos'))
  CREATE INDEX ix_conexos_funcao ON conexos (funcao_id);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_conexos_orcamento' AND object_id = OBJECT_ID('dbo.conexos'))
  CREATE INDEX ix_conexos_orcamento ON conexos (orcamento_id);
GO

/* ─── elenco_items ────────────────────────────────────────────────────────── */

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_elenco_contrato' AND object_id = OBJECT_ID('dbo.elenco_items'))
  CREATE INDEX ix_elenco_contrato ON elenco_items (contrato_id);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_elenco_pessoa' AND object_id = OBJECT_ID('dbo.elenco_items'))
  CREATE INDEX ix_elenco_pessoa ON elenco_items (pessoa_id);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_elenco_funcao' AND object_id = OBJECT_ID('dbo.elenco_items'))
  CREATE INDEX ix_elenco_funcao ON elenco_items (funcao_id);
GO

/* ─── licenciamentos / reexibicoes / contrato_partes ──────────────────────── */

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_lic_contrato' AND object_id = OBJECT_ID('dbo.licenciamentos'))
  CREATE INDEX ix_lic_contrato ON licenciamentos (contrato_id);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_lic_orcamento' AND object_id = OBJECT_ID('dbo.licenciamentos'))
  CREATE INDEX ix_lic_orcamento ON licenciamentos (orcamento_id);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_reex_orcamento' AND object_id = OBJECT_ID('dbo.reexibicoes'))
  CREATE INDEX ix_reex_orcamento ON reexibicoes (orcamento_id);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_contrato_partes_pessoa' AND object_id = OBJECT_ID('dbo.contrato_partes'))
  CREATE INDEX ix_contrato_partes_pessoa ON contrato_partes (pessoa_id);
GO
