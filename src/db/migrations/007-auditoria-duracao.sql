/* ============================================================================
   Migração 007 — Duração da importação no log de auditoria
   ----------------------------------------------------------------------------
   A auditoria registrava o QUE entrou (quantidade, arquivo, hash), mas não
   QUANTO TEMPO levou. Com cargas de 200 mil linhas isso é informação
   operacional relevante: é o que permite comparar execuções e perceber quando
   uma importação começou a degradar.

   ⚠️ O que a duração mede, e por quê:

   A importação tem DUAS fases de servidor, separadas por uma decisão do
   usuário:

     1. upload + leitura da planilha para o staging   (enviarPlanilhaImportacao)
     2. [o usuário revisa o diálogo e confirma]       ← tempo ocioso
     3. aplicação no banco                            (aplicarImportacao)

   `conexos_audit.duracao_ms` guarda a soma de (1) e (3), NUNCA (2). Medir do
   upload até o fim seria mais simples, mas incluiria o tempo que o usuário
   passou olhando a tela — o número deixaria de dizer qualquer coisa sobre o
   sistema. Por isso a fase de leitura guarda seu próprio tempo em
   `conexos_import.leitura_ms`, e a aplicação soma o dela no fim.

   Registros anteriores a esta migração ficam com NULL e a tela mostra "—":
   duração de carga passada não é recuperável, e inventar zero seria pior.

   Aplique em bancos JÁ existentes (instalações novas já vêm com init.sql).
   ============================================================================ */

IF COL_LENGTH('dbo.conexos_audit', 'duracao_ms') IS NULL
  ALTER TABLE conexos_audit ADD duracao_ms INT NULL;

IF COL_LENGTH('dbo.conexos_import', 'leitura_ms') IS NULL
  ALTER TABLE conexos_import ADD leitura_ms INT NULL;
