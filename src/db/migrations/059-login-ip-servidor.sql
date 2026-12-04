/* ============================================================================
   Migração 059 — limite de login por IP no banco e servidor nos erros (1.4.36)
   ----------------------------------------------------------------------------
   Com duas máquinas atrás do balanceador:

     • `tentativas_login_ip` — falhas de login por endereço (20 em 15 min,
       a mesma regra de sempre), antes um `Map` na memória de cada processo.
       `desde` é o início da janela, pelo relógio do banco.
     • `erros_sistema.servidor` — qual máquina registrou o erro, para
       Administração › Erros dizer onde aconteceu. Nulo nas linhas antigas.

   IDEMPOTENTE.
   ============================================================================ */

IF OBJECT_ID('dbo.tentativas_login_ip', 'U') IS NULL
  CREATE TABLE tentativas_login_ip (
    ip     NVARCHAR(64)   NOT NULL CONSTRAINT pk_tentativas_login_ip PRIMARY KEY,
    falhas INT            NOT NULL,
    desde  DATETIMEOFFSET NOT NULL
  );
GO

IF COL_LENGTH('dbo.erros_sistema', 'servidor') IS NULL
  ALTER TABLE erros_sistema ADD servidor NVARCHAR(80) NULL;
GO
