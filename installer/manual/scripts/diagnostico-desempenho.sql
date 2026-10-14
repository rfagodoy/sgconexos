/* ============================================================================
   Diagnóstico de desempenho do SG Conexos (1.1.13) — SÓ LEITURA
   ----------------------------------------------------------------------------
   Para quando "o sistema ficou lento". Não altera nada no banco.

   Como usar:
     1. Abra no SQL Server Management Studio, conectado ao servidor do sistema.
     2. Troque o nome do banco na linha USE, se não for "sgconexos".
     3. Execute tudo (F5) e salve as abas de resultado (botão direito → "Salvar
        resultados como…"), ou copie e envie para o suporte.
   Rode de preferência NO MOMENTO em que a lentidão acontece: as consultas 6 e
   7 mostram o que está esperando agora.
   ============================================================================ */

USE sgconexos;
SET NOCOUNT ON;

-- 1. Edição e memória do SQL Server. Express tem teto de 10 GB por banco e
--    ~1,4 GB de cache; "max server memory" no padrão (2147483647) deixa o SQL
--    tomar quase toda a RAM da máquina — e o Node, na mesma máquina, sofre.
SELECT @@VERSION AS versao,
       SERVERPROPERTY('Edition') AS edicao,
       (SELECT value_in_use FROM sys.configurations WHERE name = 'max server memory (MB)') AS max_server_memory_mb,
       (SELECT physical_memory_kb / 1024 FROM sys.dm_os_sys_info) AS ram_da_maquina_mb,
       (SELECT available_physical_memory_kb / 1024 FROM sys.dm_os_sys_memory) AS ram_livre_mb,
       (SELECT is_read_committed_snapshot_on FROM sys.databases WHERE name = DB_NAME()) AS leitura_sem_espera;

-- 2. Quantas linhas e quanto espaço por tabela (as 20 maiores).
SELECT TOP 20 t.name AS tabela,
       SUM(CASE WHEN p.index_id IN (0, 1) THEN p.rows ELSE 0 END) AS linhas,
       CAST(SUM(a.total_pages) * 8 / 1024.0 AS DECIMAL(12, 1)) AS espaco_mb
  FROM sys.tables t
  JOIN sys.partitions p ON p.object_id = t.object_id
  JOIN sys.allocation_units a ON a.container_id = p.partition_id
 GROUP BY t.name
 ORDER BY SUM(a.total_pages) DESC;

-- 3. Cargas de importação e o staging que cada uma ainda guarda.
SELECT i.id, i.status, i.arquivo_nome, i.total_linhas, i.criado_em,
       (SELECT COUNT(*) FROM conexos_import_linhas l WHERE l.import_id = i.id) AS linhas_no_staging
  FROM conexos_import i
 ORDER BY i.criado_em DESC;

-- 4. As 20 consultas que mais tempo gastaram desde que o SQL Server subiu.
SELECT TOP 20
       qs.execution_count AS execucoes,
       CAST(qs.total_elapsed_time / 1000.0 / 1000 AS DECIMAL(12, 1)) AS tempo_total_s,
       CAST(qs.total_elapsed_time / 1000.0 / NULLIF(qs.execution_count, 0) AS DECIMAL(12, 0)) AS media_ms,
       CAST(qs.max_elapsed_time / 1000.0 AS DECIMAL(12, 0)) AS pior_ms,
       qs.total_logical_reads / NULLIF(qs.execution_count, 0) AS leituras_media,
       SUBSTRING(st.text, qs.statement_start_offset / 2 + 1,
         (CASE qs.statement_end_offset WHEN -1 THEN DATALENGTH(st.text) ELSE qs.statement_end_offset END
          - qs.statement_start_offset) / 2 + 1) AS consulta
  FROM sys.dm_exec_query_stats qs
 CROSS APPLY sys.dm_exec_sql_text(qs.sql_handle) st
 WHERE st.dbid = DB_ID() OR st.dbid IS NULL
 ORDER BY qs.total_elapsed_time DESC;

-- 5. As 20 consultas com o PIOR tempo de uma execução só.
SELECT TOP 20
       CAST(qs.max_elapsed_time / 1000.0 AS DECIMAL(12, 0)) AS pior_ms,
       qs.execution_count AS execucoes,
       SUBSTRING(st.text, qs.statement_start_offset / 2 + 1,
         (CASE qs.statement_end_offset WHEN -1 THEN DATALENGTH(st.text) ELSE qs.statement_end_offset END
          - qs.statement_start_offset) / 2 + 1) AS consulta
  FROM sys.dm_exec_query_stats qs
 CROSS APPLY sys.dm_exec_sql_text(qs.sql_handle) st
 WHERE st.dbid = DB_ID() OR st.dbid IS NULL
 ORDER BY qs.max_elapsed_time DESC;

-- 6. O que está rodando AGORA, e quem está esperando por quem.
SELECT r.session_id AS sessao, r.status, r.wait_type AS esperando,
       r.wait_time AS esperando_ms, r.blocking_session_id AS bloqueada_por,
       r.total_elapsed_time AS rodando_ms,
       SUBSTRING(st.text, r.statement_start_offset / 2 + 1,
         (CASE r.statement_end_offset WHEN -1 THEN DATALENGTH(st.text) ELSE r.statement_end_offset END
          - r.statement_start_offset) / 2 + 1) AS consulta
  FROM sys.dm_exec_requests r
 CROSS APPLY sys.dm_exec_sql_text(r.sql_handle) st
 WHERE r.session_id <> @@SPID AND r.database_id = DB_ID();

-- 7. Onde o SQL Server passa o tempo esperando (desde que subiu).
--    LCK_M_* = bloqueio; PAGEIOLATCH_* = disco; RESOURCE_SEMAPHORE = memória.
SELECT TOP 15 wait_type AS espera,
       CAST(wait_time_ms / 1000.0 AS DECIMAL(14, 1)) AS total_s,
       waiting_tasks_count AS vezes
  FROM sys.dm_os_wait_stats
 WHERE wait_type NOT LIKE 'SLEEP%' AND wait_type NOT LIKE '%QUEUE%'
   AND wait_type NOT IN ('BROKER_TASK_STOP', 'CHECKPOINT_QUEUE', 'DIRTY_PAGE_POLL',
       'HADR_FILESTREAM_IOMGR_IOCOMPLETION', 'SQLTRACE_INCREMENTAL_FLUSH_SLEEP',
       'XE_TIMER_EVENT', 'XE_DISPATCHER_WAIT', 'WAITFOR', 'BROKER_EVENTHANDLER',
       'BROKER_RECEIVE_WAITFOR', 'CLR_AUTO_EVENT', 'CLR_MANUAL_EVENT',
       'SP_SERVER_DIAGNOSTICS_SLEEP', 'FT_IFTS_SCHEDULER_IDLE_WAIT')
 ORDER BY wait_time_ms DESC;
