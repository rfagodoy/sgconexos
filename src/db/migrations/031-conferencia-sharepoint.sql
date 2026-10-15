/* ============================================================================
   Migração 031 — Conferência com o SharePoint (1.1.15)
   ----------------------------------------------------------------------------
   O usuário sobe a planilha do SharePoint; o sistema casa os conexos pelo ID,
   compara as 19 calculadas e explica o motivo de cada diferença (o insumo que,
   trocado pelo valor do SharePoint, fecha a conta). Até aqui isso era feito à
   mão, fora do sistema (análises de 09/10 e 12/10/2026).

   A planilha do SharePoint NÃO é guardada (decisão de 15/10): fica só o nome, o
   tamanho, o hash e o RESULTADO. Durante a conferência as linhas lidas ficam em
   `conferencias_sp`, apagadas ao terminar.

     conferencias          uma por conferência: quem, quando, arquivo, alcance
                           (base inteira ou uma carga), status, andamento e o
                           resumo dos totais por coluna (JSON)
     conferencias_sp       as linhas lidas do SharePoint enquanto a conferência
                           roda (área temporária)
     conferencias_motivos  um registro por motivo: nome, onde corrigir, linhas,
                           efeito por coluna e um exemplo (JSON)
     conferencias_linhas   só os conexos diferentes: valores de cada lado e o
                           motivo (JSON)
     conferencias_colunas  a coluna do SharePoint escolhida pelo usuário quando
                           o sistema não reconheceu um cabeçalho — vale para as
                           próximas conferências, de todo mundo

   E a permissão `conexos.conferir_sharepoint`, concedida só ao perfil
   Administrador (decisão de 15/10); os outros perfis recebem pela
   Administração.

   IDEMPOTENTE.
   ============================================================================ */

IF OBJECT_ID('dbo.conferencias', 'U') IS NULL
  CREATE TABLE conferencias (
    id              NVARCHAR(40)   NOT NULL CONSTRAINT pk_conferencias PRIMARY KEY,
    criado_em       DATETIMEOFFSET NOT NULL CONSTRAINT df_conferencias_criado DEFAULT SYSDATETIMEOFFSET(),
    concluida_em    DATETIMEOFFSET NULL,
    usuario         NVARCHAR(150)  NOT NULL,
    usuario_nome    NVARCHAR(200)  NULL,
    arquivo_nome    NVARCHAR(400)  NULL,
    arquivo_tamanho BIGINT         NULL,
    arquivo_hash    NVARCHAR(64)   NULL,
    /* 'BASE' = os conexos do sistema; 'CARGA' = os de uma importação. */
    alcance         NVARCHAR(10)   NOT NULL CONSTRAINT df_conferencias_alcance DEFAULT 'BASE',
    import_id       NVARCHAR(40)   NULL,
    /* LENDO → (COLUNAS) → COMPARANDO → PRONTA | ERRO */
    status          NVARCHAR(20)   NOT NULL CONSTRAINT df_conferencias_status DEFAULT 'LENDO',
    mensagem        NVARCHAR(1000) NULL,
    /* JSON: { fase, feitas?, total? } */
    andamento       NVARCHAR(MAX)  NULL,
    /* JSON: as colunas reconhecidas, as que faltam e as origens do recorte. */
    colunas         NVARCHAR(MAX)  NULL,
    /* JSON: totais por coluna, contagens e a comparação com a anterior. */
    resumo          NVARCHAR(MAX)  NULL,
    /* Caminho do arquivo temporário enquanto a conferência roda. */
    arquivo_tmp     NVARCHAR(400)  NULL
  );
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_conferencias_criado')
  CREATE INDEX ix_conferencias_criado ON conferencias (criado_em DESC);
GO

IF OBJECT_ID('dbo.conferencias_sp', 'U') IS NULL
  CREATE TABLE conferencias_sp (
    conferencia_id NVARCHAR(40)  NOT NULL,
    ordem          INT           NOT NULL,
    conexo_id      NVARCHAR(150) NOT NULL,
    valores        NVARCHAR(MAX) NOT NULL,
    CONSTRAINT pk_conferencias_sp PRIMARY KEY (conferencia_id, ordem),
    CONSTRAINT fk_conferencias_sp FOREIGN KEY (conferencia_id)
      REFERENCES conferencias (id) ON DELETE CASCADE
  );
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_conferencias_sp_conexo')
  CREATE INDEX ix_conferencias_sp_conexo ON conferencias_sp (conferencia_id, conexo_id);
GO

IF OBJECT_ID('dbo.conferencias_motivos', 'U') IS NULL
  CREATE TABLE conferencias_motivos (
    conferencia_id NVARCHAR(40)  NOT NULL,
    chave          NVARCHAR(200) NOT NULL,
    ordem          INT           NOT NULL,
    linhas         INT           NOT NULL,
    dados          NVARCHAR(MAX) NOT NULL,
    CONSTRAINT pk_conferencias_motivos PRIMARY KEY (conferencia_id, chave),
    CONSTRAINT fk_conferencias_motivos FOREIGN KEY (conferencia_id)
      REFERENCES conferencias (id) ON DELETE CASCADE
  );
GO

IF OBJECT_ID('dbo.conferencias_linhas', 'U') IS NULL
  CREATE TABLE conferencias_linhas (
    conferencia_id NVARCHAR(40)  NOT NULL,
    conexo_id      NVARCHAR(150) NOT NULL,
    motivo         NVARCHAR(200) NOT NULL,
    dados          NVARCHAR(MAX) NOT NULL,
    CONSTRAINT pk_conferencias_linhas PRIMARY KEY (conferencia_id, conexo_id),
    CONSTRAINT fk_conferencias_linhas FOREIGN KEY (conferencia_id)
      REFERENCES conferencias (id) ON DELETE CASCADE
  );
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_conferencias_linhas_motivo')
  CREATE INDEX ix_conferencias_linhas_motivo ON conferencias_linhas (conferencia_id, motivo);
GO

IF OBJECT_ID('dbo.conferencias_colunas', 'U') IS NULL
  CREATE TABLE conferencias_colunas (
    campo          NVARCHAR(80)   NOT NULL CONSTRAINT pk_conferencias_colunas PRIMARY KEY,
    cabecalho      NVARCHAR(400)  NOT NULL,
    escolhido_por  NVARCHAR(150)  NULL,
    escolhido_em   DATETIMEOFFSET NOT NULL CONSTRAINT df_conferencias_colunas_em DEFAULT SYSDATETIMEOFFSET()
  );
GO

/* A permissão nova, só no Administrador. */
UPDATE access_profiles
   SET permissions = JSON_MODIFY(permissions, 'append $', 'conexos.conferir_sharepoint')
 WHERE ISJSON(permissions) = 1
   AND id = 'system-admin'
   AND NOT EXISTS (
         SELECT 1 FROM OPENJSON(permissions)
          WHERE [value] = 'conexos.conferir_sharepoint');
GO
