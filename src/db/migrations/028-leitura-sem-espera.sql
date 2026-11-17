-- SEM-TRANSACAO: o ALTER DATABASE abaixo nao e aceito dentro de uma transacao (ver db-setup.mjs).
/* ============================================================================
   Migração 028 — Leitura não espera gravação (READ_COMMITTED_SNAPSHOT)
   ----------------------------------------------------------------------------
   Depois de uma importação o sistema recalcula as colunas `calc_*` dos
   conexos em lotes de 20 mil linhas. Acima de ~5 mil o SQL Server troca os
   bloqueios de linha por um de TABELA, e toda leitura de `conexos` — Início,
   grade, totais — ficava parada esperando o lote terminar (1.1.12: "o sistema
   ficou lento em todas as telas" depois de uma carga de 80 mil).

   Com READ_COMMITTED_SNAPSHOT a leitura recebe a última versão CONFIRMADA da
   linha em vez de esperar quem está gravando. É o padrão do Azure SQL.
   Gravação continua bloqueando gravação: a trava de importação
   (`updlock, holdlock`, migração 016) e a gravação condicional (migração 014)
   não mudam. O custo é o versionamento das linhas alteradas no tempdb.

   ⚠️ Precisa do banco sem outras conexões ativas: `WITH ROLLBACK IMMEDIATE`
   derruba as que existirem. Na atualização pelo instalador o serviço já está
   parado. Em desenvolvimento, pare o servidor antes do `npm run db:migrate`.

   IDEMPOTENTE.
   ============================================================================ */

IF EXISTS (SELECT 1 FROM sys.databases WHERE name = DB_NAME() AND is_read_committed_snapshot_on = 0)
  ALTER DATABASE CURRENT SET READ_COMMITTED_SNAPSHOT ON WITH ROLLBACK IMMEDIATE;
GO
