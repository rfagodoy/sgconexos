/* ============================================================================
   Migração 058 — presença e avisos em tempo real pelo banco (1.4.36)
   ----------------------------------------------------------------------------
   Até a 1.4.35 quem está em qual célula da grade (`presenca-registro.ts`) e
   as conexões do canal de eventos (`eventos/hub.ts`) viviam na memória do
   processo. Com duas máquinas atrás do balanceador, cada uma via metade das
   pessoas — e dizia "livre" sobre a célula ocupada na outra —, e o aviso de
   permissão, de coluna ou de importação só chegava a quem estava conectado na
   mesma máquina que o publicou.

   Agora:

     • `presenca` — uma linha por pessoa com a grade aberta. `sessao_id` é a
       chave da presença: hoje o próprio id do usuário (duas abas da mesma
       pessoa são UMA presença, como sempre foram). Vivo é quem foi visto há
       menos de 30 s (`visto_em`, relógio do banco); o sinal de vida da tela,
       a cada 10 s, renova. `celula` é a célula ocupada (`["conexoId","colId"]`
       em JSON, comparada byte a byte como as chaves do `Map` de antes), única
       entre as linhas: duas máquinas não entregam a mesma célula a duas
       pessoas. `nome`, `cor`, `chegou_em` e
       `celula_desde` são o que a tela mostra (etiqueta, cor do avatar, ordem
       de chegada, "há 14 segundos").
     • `eventos` — cada aviso publicado. A máquina que publica entrega aos
       seus conectados na hora e grava aqui; a outra lê a cada 2 s
       (`ponte-banco.ts`) e entrega aos dela. `origem` é a instância que
       publicou, para ela não entregar duas vezes. `alvo`: 'todos',
       'usuarios' (`alvos` = lista JSON de ids) ou 'perfil' (`alvos` = id do
       perfil, resolvido em quem o usa por quem recebe).

   A faxina (uma máquina por vez) apaga os eventos com mais de 1 hora e as
   presenças paradas há mais de 10 minutos.

   IDEMPOTENTE.
   ============================================================================ */

IF OBJECT_ID('dbo.presenca', 'U') IS NULL
  CREATE TABLE presenca (
    sessao_id    NVARCHAR(150)  NOT NULL CONSTRAINT pk_presenca PRIMARY KEY,
    user_id      NVARCHAR(150)  NOT NULL,
    nome         NVARCHAR(450)  NOT NULL,
    onde         NVARCHAR(400)  NOT NULL,
    celula       NVARCHAR(400)  COLLATE Latin1_General_BIN2 NULL,
    celula_desde DATETIMEOFFSET NULL,
    cor          INT            NOT NULL CONSTRAINT df_presenca_cor DEFAULT 0,
    chegou_em    DATETIMEOFFSET NOT NULL
      CONSTRAINT df_presenca_chegou DEFAULT SYSDATETIMEOFFSET(),
    visto_em     DATETIMEOFFSET NOT NULL
      CONSTRAINT df_presenca_visto DEFAULT SYSDATETIMEOFFSET()
  );
GO

-- Uma célula, uma pessoa. Filtrado: quem está na grade sem célula não conta.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ux_presenca_celula'
                 AND object_id = OBJECT_ID('dbo.presenca'))
  CREATE UNIQUE INDEX ux_presenca_celula ON presenca (celula) WHERE celula IS NOT NULL;
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_presenca_visto'
                 AND object_id = OBJECT_ID('dbo.presenca'))
  CREATE INDEX ix_presenca_visto ON presenca (onde, visto_em);
GO

IF OBJECT_ID('dbo.eventos', 'U') IS NULL
  CREATE TABLE eventos (
    id        BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT pk_eventos PRIMARY KEY,
    origem    NVARCHAR(80)   NOT NULL,
    alvo      NVARCHAR(20)   NOT NULL,
    alvos     NVARCHAR(MAX)  NULL,
    evento    NVARCHAR(100)  NOT NULL,
    dados     NVARCHAR(MAX)  NULL,
    criado_em DATETIMEOFFSET NOT NULL
      CONSTRAINT df_eventos_criado DEFAULT SYSDATETIMEOFFSET()
  );
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_eventos_criado'
                 AND object_id = OBJECT_ID('dbo.eventos'))
  CREATE INDEX ix_eventos_criado ON eventos (criado_em);
GO
