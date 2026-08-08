/* ============================================================================
   Migração 006 — Coluna de BUSCA materializada em `conexos`
   ----------------------------------------------------------------------------
   A busca textual da grade testava `lower(coluna) like '%termo%'` em OITO
   colunas ligadas por OR — e várias delas vêm de JOIN (produto, participante,
   contrato, função, tipo de obra) ou de subconsulta correlacionada (origem da
   despesa). Medido em 200 mil conexos:

     busca textual — contagem      19,28s
     busca textual — página 1      14,37s
     filtro por situação (enum)     0,26s

   O custo NÃO é de uma coluna cara. Isoladas, elas somam ~4,3s (origemDespesa
   0,96s; as outras sete 3,30s). É a COMBINAÇÃO: o OR de oito expressões sobre
   tabelas juntadas impede qualquer índice e faz o plano degradar muito além da
   soma das partes.

   Materializando o texto pesquisável numa coluna da própria `conexos`, a busca
   vira um LIKE sobre uma coluna estreita da tabela base: sem JOIN, sem OR e sem
   subconsulta.

   ⚠️ Vale o mesmo aviso das colunas `calc_*`: só `recalcularConexos()`
   (src/lib/conexos/recalculo.ts) escreve aqui, e agora o NOME da pessoa, do
   produto, do contrato, da função, do tipo de obra e da origem da despesa
   passam a ser insumo — renomear qualquer um deles exige recalcular.

   `scripts/verificar-busca.ts` confere que a busca nova devolve exatamente as
   mesmas linhas que o OR de oito colunas.

   Aplique em bancos JÁ existentes (instalações novas já vêm com init.sql).
   Depois de aplicar:
     npx tsx --env-file=.env scripts/recalcular-conexos.ts
   ============================================================================ */

IF COL_LENGTH('dbo.conexos', 'calc_busca') IS NULL
  ALTER TABLE conexos ADD calc_busca NVARCHAR(450) NULL;

/* Índice de COBERTURA: sem ele o LIKE varre o índice clusterizado, que carrega
   todas as ~60 colunas do conexo (270 MB). Com a chave em `id` (estreita) e
   `calc_busca` incluída, a varredura lê só as duas. `calc_busca` não pode ser
   CHAVE — NVARCHAR(450) são 900 bytes, o teto exato de chave de índice, e não
   sobraria espaço para `id`. Por EXEC: a coluna pode ter nascido no ALTER acima
   e o parser resolve nomes de coluna na compilação do lote. */
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_conexos_busca')
  EXEC('CREATE INDEX ix_conexos_busca ON conexos (id) INCLUDE (calc_busca)');
