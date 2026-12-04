/* ============================================================================
   Migração 055 — dono e prazo de vida das tarefas longas (1.4.36)
   ----------------------------------------------------------------------------
   O PRD roda em DUAS máquinas atrás de um balanceador, com o MESMO banco. Até
   a 1.4.35 cada processo decidia se uma tarefa (aplicar, desfazer ou cancelar
   importação, conferência, carga corrigida, zerar carga) estava abandonada
   olhando a própria memória ("não está no meu Set"). Com duas máquinas, uma
   tomava por abandonada — e desfazia, ou marcava como erro — a tarefa que a
   outra ainda estava executando.

   A partir daqui a posse fica no banco, em duas colunas próprias:

     • `dono`     — a instância que executa a tarefa
                    ("<máquina>:<pid>:<6 aleatórios>", ver src/lib/instancia.ts);
     • `vivo_ate` — até quando a posse vale. A dona renova a cada minuto (o
                    pulso, src/lib/trava-com-dono.ts); vencido o prazo, pelo
                    relógio DO BANCO, a tarefa é tida como abandonada.

   Ficam separadas de `trava_ate` de propósito: `trava_ate` quer dizer "a
   importação está bloqueada" e tem a regra da trava sem fim espalhada em
   várias consultas; misturar as duas coisas mudaria o que já funciona.

   Linhas antigas ficam com `dono` nulo, lidas como "sem dono vivo".

   IDEMPOTENTE.
   ============================================================================ */

IF COL_LENGTH('dbo.conexos_import', 'dono') IS NULL
  ALTER TABLE conexos_import ADD dono NVARCHAR(80) NULL;
GO
IF COL_LENGTH('dbo.conexos_import', 'vivo_ate') IS NULL
  ALTER TABLE conexos_import ADD vivo_ate DATETIMEOFFSET NULL;
GO

IF COL_LENGTH('dbo.conferencias', 'dono') IS NULL
  ALTER TABLE conferencias ADD dono NVARCHAR(80) NULL;
GO
IF COL_LENGTH('dbo.conferencias', 'vivo_ate') IS NULL
  ALTER TABLE conferencias ADD vivo_ate DATETIMEOFFSET NULL;
GO

IF COL_LENGTH('dbo.conferencias_cargas', 'dono') IS NULL
  ALTER TABLE conferencias_cargas ADD dono NVARCHAR(80) NULL;
GO
IF COL_LENGTH('dbo.conferencias_cargas', 'vivo_ate') IS NULL
  ALTER TABLE conferencias_cargas ADD vivo_ate DATETIMEOFFSET NULL;
GO

IF COL_LENGTH('dbo.tarefas_avulsas', 'dono') IS NULL
  ALTER TABLE tarefas_avulsas ADD dono NVARCHAR(80) NULL;
GO
IF COL_LENGTH('dbo.tarefas_avulsas', 'vivo_ate') IS NULL
  ALTER TABLE tarefas_avulsas ADD vivo_ate DATETIMEOFFSET NULL;
GO
