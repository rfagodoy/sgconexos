/* ============================================================================
   Migração 032 — Registro de erros do sistema (1.2, issue #31)
   ----------------------------------------------------------------------------
   Até a 1.1.14 um erro inesperado no servidor ia só para o arquivo de log do
   serviço (`logs/sgconexos-AAAA-MM-DD.log`), na máquina do cliente. Descobrir
   o que aconteceu dependia de alguém entrar no servidor e abrir o arquivo.

   Agora cada erro inesperado de server function (e as falhas das tarefas em
   segundo plano, como a aplicação da importação) vira uma linha aqui, com quem
   estava usando e onde, e o administrador consulta em Administração › Erros.

   Erro ESPERADO não entra: recusa de permissão, sessão vencida, conflito de
   gravação e validação têm `statusCode` < 500 e são resposta normal do sistema.

   Retenção: a gravação apaga o que tem mais de 90 dias (ver `src/lib/log.ts`).

   IDEMPOTENTE.
   ============================================================================ */

IF OBJECT_ID('dbo.erros_sistema', 'U') IS NULL
BEGIN
  CREATE TABLE erros_sistema (
    id        BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT pk_erros_sistema PRIMARY KEY,
    quando    DATETIMEOFFSET NOT NULL CONSTRAINT df_erros_sistema_quando DEFAULT SYSDATETIMEOFFSET(),
    origem    NVARCHAR(200)  NOT NULL,  -- server function (arquivo › nome) ou tarefa
    mensagem  NVARCHAR(2000) NOT NULL,
    detalhe   NVARCHAR(MAX)  NULL,      -- pilha de chamadas
    usuario   NVARCHAR(200)  NULL,      -- login de quem estava usando, se havia sessão
    contexto  NVARCHAR(MAX)  NULL       -- JSON livre (id da carga, etapa…)
  );
  CREATE INDEX ix_erros_sistema_quando ON erros_sistema (quando DESC);
END
GO
