/* ============================================================================
   Migração 057 — as exportações de Conexos ficam no banco (1.4.36)
   ----------------------------------------------------------------------------
   Até a 1.4.35 a exportação em segundo plano (1.4.27) vivia num `Map` na
   memória do processo e o arquivo pronto numa pasta temporária da MÁQUINA que
   o gerou. Com duas máquinas atrás do balanceador, a lista, o download e o
   cancelamento só funcionavam se a requisição caísse na máquina certa, e
   "uma geração por vez" valia por processo, não para o conjunto.

   Agora:

     • `exportacoes` — uma linha por pedido. `situacao`:
         NA_FILA     esperando a vez (uma geração por vez no conjunto);
         GERANDO     uma máquina gera (`dono`/`vivo_ate`, como na 055);
         CANCELANDO  a pessoa cancelou; o pulso da dona vê e para;
         PRONTA, ERRO, CANCELADA — terminadas.
       `consulta` e `colunas` guardam o pedido (JSON), para qualquer máquina
       poder gerar o que ficou na fila.
     • `exportacoes_arquivo` — o `.xlsx` pronto, em partes de 4 MB, para o
       download sair parte a parte, de qualquer máquina, sem montar o arquivo
       inteiro na memória. Vai junto quando a exportação é apagada
       (ON DELETE CASCADE).

   A faxina (a cada 5 min, uma máquina por vez) apaga as terminadas há mais de
   duas horas.

   IDEMPOTENTE.
   ============================================================================ */

IF OBJECT_ID('dbo.exportacoes', 'U') IS NULL
  CREATE TABLE exportacoes (
    id           NVARCHAR(40)   NOT NULL CONSTRAINT pk_exportacoes PRIMARY KEY,
    user_id      NVARCHAR(150)  NOT NULL,
    login        NVARCHAR(450)  NOT NULL,
    situacao     NVARCHAR(20)   NOT NULL,
    linhas       INT            NOT NULL CONSTRAINT df_exportacoes_linhas DEFAULT 0,
    total        INT            NOT NULL CONSTRAINT df_exportacoes_total DEFAULT 0,
    bytes        BIGINT         NOT NULL CONSTRAINT df_exportacoes_bytes DEFAULT 0,
    erro         NVARCHAR(1000) NOT NULL CONSTRAINT df_exportacoes_erro DEFAULT N'',
    baixada      BIT            NOT NULL CONSTRAINT df_exportacoes_baixada DEFAULT 0,
    pedida_em    DATETIMEOFFSET NOT NULL
      CONSTRAINT df_exportacoes_pedida DEFAULT SYSDATETIMEOFFSET(),
    terminada_em DATETIMEOFFSET NULL,
    consulta     NVARCHAR(MAX)  NOT NULL,
    colunas      NVARCHAR(MAX)  NOT NULL,
    dono         NVARCHAR(80)   NULL,
    vivo_ate     DATETIMEOFFSET NULL
  );
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_exportacoes_usuario'
                 AND object_id = OBJECT_ID('dbo.exportacoes'))
  CREATE INDEX ix_exportacoes_usuario ON exportacoes (user_id, pedida_em);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_exportacoes_situacao'
                 AND object_id = OBJECT_ID('dbo.exportacoes'))
  CREATE INDEX ix_exportacoes_situacao ON exportacoes (situacao, pedida_em);
GO

IF OBJECT_ID('dbo.exportacoes_arquivo', 'U') IS NULL
  CREATE TABLE exportacoes_arquivo (
    exportacao_id NVARCHAR(40)   NOT NULL,
    parte         INT            NOT NULL,
    conteudo      VARBINARY(MAX) NOT NULL,
    CONSTRAINT pk_exportacoes_arquivo PRIMARY KEY (exportacao_id, parte),
    CONSTRAINT fk_exportacoes_arquivo FOREIGN KEY (exportacao_id)
      REFERENCES exportacoes (id) ON DELETE CASCADE
  );
GO
