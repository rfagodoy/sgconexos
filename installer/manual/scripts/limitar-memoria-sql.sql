/* ============================================================================
   Limitar a memória do SQL Server (1.1.13)
   ----------------------------------------------------------------------------
   Quando o SQL Server e o SG Conexos (Node) rodam na MESMA máquina.

   Por padrão o SQL Server usa toda a memória que conseguir ("max server
   memory" = 2147483647 MB) e só devolve sob pressão. Depois de uma carga
   grande ele fica com quase toda a RAM, e o Node e o Windows passam a usar o
   disco como memória — o sistema inteiro fica lento.

   Regra: deixe para o resto da máquina o MAIOR entre 4 GB e 25% da RAM.
     RAM 8 GB  → 4096    RAM 16 GB → 12288    RAM 32 GB → 24576
   (O serviço do SG Conexos pode usar até 8 GB numa importação muito grande;
   se a máquina tem 16 GB ou menos, prefira o valor de cima.)

   Como usar: troque o número abaixo e execute no SSMS, como administrador do
   servidor. Vale na hora, sem reiniciar. Para desfazer, rode com 2147483647.
   ============================================================================ */

DECLARE @limite_mb INT = 12288;   -- ← ajuste aqui

EXEC sp_configure 'show advanced options', 1;
RECONFIGURE;
EXEC sp_configure 'max server memory (MB)', @limite_mb;
RECONFIGURE;

SELECT name, value_in_use FROM sys.configurations WHERE name = 'max server memory (MB)';
