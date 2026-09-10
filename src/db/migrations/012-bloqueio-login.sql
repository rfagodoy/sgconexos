/* ============================================================================
   Migração 012 — Bloqueio por tentativas sai da MEMÓRIA e vai para o banco
   ----------------------------------------------------------------------------
   O contador de tentativas de login vivia num `Map` de módulo, dentro do
   processo do servidor (`user-actions.ts`). Funcionava, mas com três defeitos
   que só aparecem em produção:

     • Reiniciar o sistema — deploy, reboot da máquina, queda do serviço —
       zerava TODOS os bloqueios em silêncio. Quem estava sendo barrado voltava
       a ter as 5 tentativas na hora seguinte.
     • O administrador não tinha como SABER quem estava bloqueado: o estado não
       existia em lugar nenhum consultável.
     • Não havia como desbloquear ninguém antes do prazo. A única saída era
       esperar 15 minutos ou reiniciar o sistema inteiro.

   Aqui o estado passa a ser uma linha por login. Com isso o bloqueio sobrevive
   a reinício, aparece na tela de Usuários e pode ser levantado à mão.

   POR QUE A CHAVE É O LOGIN, e não `managed_users.id`:

   O contador precisa registrar falha TAMBÉM para login que não existe. Se só
   contasse para conta real, o tempo e o comportamento da resposta denunciariam
   quais logins são válidos — que é exatamente o oráculo que o `HASH_DUMMY` do
   `loginAction` existe para fechar. Como a linha nasce antes de sabermos se a
   conta existe, a chave é o texto digitado, normalizado em minúsculas.

   Consequência: um atacante pode fazer nascer linha à vontade. Por isso existe
   `ix_login_bloqueios_limpeza` e a faxina de carona no login (mesma estratégia
   já usada em `limparSessoesExpiradas`) — linhas fora da janela e sem bloqueio
   vigente são descartadas.

   `desbloqueado_em`/`desbloqueado_por` ficam gravados depois do desbloqueio
   manual para que a ação tenha rastro; não são lidos pela regra de bloqueio.

   Idempotente. Instalação nova já vem pronta pelo init.sql.
   ============================================================================ */

IF OBJECT_ID('dbo.login_bloqueios', 'U') IS NULL
BEGIN
  CREATE TABLE login_bloqueios (
    /* O login digitado, em minúsculas. Pode não corresponder a conta nenhuma. */
    login            NVARCHAR(450)  NOT NULL CONSTRAINT pk_login_bloqueios PRIMARY KEY,
    falhas           INT            NOT NULL CONSTRAINT df_login_bloqueios_falhas DEFAULT 0,
    /* Início da janela corrente. Falha fora da janela recomeça a contagem. */
    primeira_em      DATETIMEOFFSET NOT NULL CONSTRAINT df_login_bloqueios_primeira DEFAULT SYSDATETIMEOFFSET(),
    ultima_em        DATETIMEOFFSET NOT NULL CONSTRAINT df_login_bloqueios_ultima DEFAULT SYSDATETIMEOFFSET(),
    /* NULL = não bloqueado. Passado = bloqueio já venceu. */
    bloqueado_ate    DATETIMEOFFSET NULL,
    desbloqueado_em  DATETIMEOFFSET NULL,
    desbloqueado_por NVARCHAR(200)  NULL
  );
END
GO

/* Faxina das linhas que não seguram mais nada, sem varrer a tabela. */
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_login_bloqueios_limpeza' AND object_id = OBJECT_ID('dbo.login_bloqueios'))
  CREATE INDEX ix_login_bloqueios_limpeza ON login_bloqueios (ultima_em) INCLUDE (bloqueado_ate);
GO
