/*
  SGConexos - banco e LOGIN DEDICADO do sistema (1.4.28). Para o DBA.

  O sistema NAO deve rodar com o "sa" nem com outro login sysadmin: uma falha
  nele daria controle do SQL Server inteiro. Ele precisa de um login proprio,
  com db_owner SO no banco dele. db_owner, e nao so leitura e gravacao, porque:
    - a carga de planilhas usa o bulk insert do SQL Server sem disparar
      gatilhos nem checar restricoes, o que pede ALTER na tabela;
    - "zerar a carga" e a rotina de backup diario fazem BACKUP DATABASE;
    - a atualizacao de versao (db-setup.mjs) cria e altera tabelas com este
      mesmo login.

  Como usar (SSMS ou sqlcmd, com um login sysadmin):
    1. Troque o nome do banco, se nao for "sgconexos" (tres lugares, marcados).
    2. Troque <senha forte> por uma senha longa e aleatoria (20+ caracteres).
       Evite aspas, ponto e virgula e o caractere #: a senha vai para o .env.
    3. Execute. Pode rodar de novo: o que ja existe e reaproveitado.
    4. No .env do sistema:
         SQLSERVER_USER=sgconexos_app
         SQLSERVER_PASSWORD=<a mesma senha>
         SQLSERVER_CRIAR_BANCO=false

  NAO salve este arquivo com a senha preenchida, nem o envie por e-mail.
*/
SET NOCOUNT ON;

-- 1. Banco (so cria se ainda nao existir).
IF DB_ID(N'sgconexos') IS NULL               -- <<< nome do banco
  CREATE DATABASE [sgconexos];               -- <<< nome do banco
GO

-- 2. Login SQL, com a politica de senha do Windows e sem expirar (e a conta
--    de um servico: expirar derrubaria o sistema sem aviso).
IF SUSER_ID(N'sgconexos_app') IS NULL
  CREATE LOGIN [sgconexos_app] WITH PASSWORD = N'<senha forte>',
    DEFAULT_DATABASE = [master], CHECK_POLICY = ON, CHECK_EXPIRATION = OFF;
ELSE
  ALTER LOGIN [sgconexos_app] WITH PASSWORD = N'<senha forte>',
    CHECK_POLICY = ON, CHECK_EXPIRATION = OFF;
GO

-- 3. Usuario no banco, ligado ao login, com db_owner SO neste banco.
USE [sgconexos];                              -- <<< nome do banco
GO
IF USER_ID(N'sgconexos_app') IS NULL
  CREATE USER [sgconexos_app] FOR LOGIN [sgconexos_app];
ELSE
  ALTER USER [sgconexos_app] WITH LOGIN = [sgconexos_app];  -- usuario orfao (banco restaurado)
ALTER ROLE db_owner ADD MEMBER [sgconexos_app];
GO

-- 4. Conferencia: deve mostrar db_owner = 1 e sysadmin = 0.
SELECT
  IS_ROLEMEMBER(N'db_owner', N'sgconexos_app')       AS db_owner,
  IS_SRVROLEMEMBER(N'sysadmin', N'sgconexos_app')    AS sysadmin;
GO

/*
  Opcional: com o papel dbcreator o backup diario tambem rele cada arquivo
  (RESTORE VERIFYONLY) para confirmar que ele pode ser restaurado. Sem ele, o
  backup e feito e protegido pelo CHECKSUM da gravacao, e o sistema registra
  um alerta em Administracao > Erros. O dbcreator vale para o servidor todo
  (cria e altera qualquer banco): decisao do DBA.

  ALTER SERVER ROLE dbcreator ADD MEMBER [sgconexos_app];
*/
