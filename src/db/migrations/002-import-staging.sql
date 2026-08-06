/* ============================================================================
   Migração 002 — Área de staging da importação de conexos
   ----------------------------------------------------------------------------
   Idempotente. Cria as tabelas que recebem a planilha JÁ LIDA, linha a linha,
   direto no banco — em vez de montar o arquivo inteiro na memória do navegador.

   Motivação (medido em 2026-08-04): o parse com o modelo de objetos do ExcelJS
   consome 25–29 KB por linha, então 200k linhas pedem ~5,9 GB e derrubam a aba
   (teto de ~4 GB). Lendo em streaming e gravando aqui, o pico fica em ~183 MB
   independentemente do volume.

   As linhas ficam em `celulas` como JSON (só as células preenchidas), com as
   colunas usadas no casamento PROMOVIDAS para colunas próprias e indexadas.
   Assim o schema não precisa mudar quando a exportação ganha ou perde colunas.

   Aplique em bancos JÁ existentes (instalações novas já vêm com init.sql).
   ============================================================================ */

IF OBJECT_ID('dbo.conexos_import', 'U') IS NULL
  CREATE TABLE conexos_import (
    id              NVARCHAR(40)   NOT NULL CONSTRAINT pk_conexos_import PRIMARY KEY,
    arquivo_nome    NVARCHAR(400)  NULL,
    arquivo_tamanho INT            NULL,
    arquivo_hash    NVARCHAR(64)   NULL,
    total_linhas    INT            NOT NULL CONSTRAINT df_conexos_import_total DEFAULT 0,
    -- LENDO → PRONTA → APLICADA | CANCELADA | ERRO
    status          NVARCHAR(20)   NOT NULL CONSTRAINT df_conexos_import_status DEFAULT 'LENDO',
    mensagem        NVARCHAR(400)  NULL,
    usuario         NVARCHAR(150)  NULL,
    usuario_nome    NVARCHAR(200)  NULL,
    criado_em       DATETIMEOFFSET NOT NULL CONSTRAINT df_conexos_import_criado DEFAULT SYSDATETIMEOFFSET()
  );

IF OBJECT_ID('dbo.conexos_import_linhas', 'U') IS NULL
  CREATE TABLE conexos_import_linhas (
    import_id          NVARCHAR(40)  NOT NULL,
    linha              INT           NOT NULL,  -- índice 1-based no xlsx
    -- Vazio = inclusão; preenchido = atualização do conexo com esse id.
    conexo_id          NVARCHAR(150) NULL,
    -- Colunas promovidas: é por elas que o casamento em SQL acontece.
    produto            NVARCHAR(400) NULL,
    participante       NVARCHAR(400) NULL,
    origem_despesa     NVARCHAR(200) NULL,
    funcao             NVARCHAR(200) NULL,
    empresa_contratada NVARCHAR(400) NULL,
    -- Chaves de deduplicação de pessoa (documento quando há tipo, senão nome).
    participante_chave NVARCHAR(400) NULL,
    empresa_chave      NVARCHAR(400) NULL,
    -- Demais células, como JSON { idTecnico: valor } (apenas as preenchidas).
    celulas            NVARCHAR(MAX) NOT NULL,
    CONSTRAINT pk_conexos_import_linhas PRIMARY KEY (import_id, linha),
    CONSTRAINT fk_conexos_import_linhas FOREIGN KEY (import_id)
      REFERENCES conexos_import (id) ON DELETE CASCADE
  );

IF OBJECT_ID('dbo.conexos_import_pendencias', 'U') IS NULL
  CREATE TABLE conexos_import_pendencias (
    id        INT IDENTITY(1,1) NOT NULL CONSTRAINT pk_conexos_import_pendencias PRIMARY KEY,
    import_id NVARCHAR(40)  NOT NULL,
    linha     INT           NOT NULL,
    coluna    INT           NULL,
    campo     NVARCHAR(80)  NULL,
    mensagem  NVARCHAR(400) NOT NULL,
    CONSTRAINT fk_conexos_import_pendencias FOREIGN KEY (import_id)
      REFERENCES conexos_import (id) ON DELETE CASCADE
  );

/* Índices do casamento em SQL (produto/pessoa/conexo por importação). */
IF OBJECT_ID('dbo.conexos_import_linhas', 'U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_cil_produto')
  CREATE INDEX ix_cil_produto ON conexos_import_linhas (import_id, produto);

IF OBJECT_ID('dbo.conexos_import_linhas', 'U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_cil_participante')
  CREATE INDEX ix_cil_participante ON conexos_import_linhas (import_id, participante_chave);

IF OBJECT_ID('dbo.conexos_import_linhas', 'U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_cil_empresa')
  CREATE INDEX ix_cil_empresa ON conexos_import_linhas (import_id, empresa_chave);

IF OBJECT_ID('dbo.conexos_import_linhas', 'U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_cil_conexo')
  CREATE INDEX ix_cil_conexo ON conexos_import_linhas (import_id, conexo_id);

IF OBJECT_ID('dbo.conexos_import_pendencias', 'U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_cip_import')
  CREATE INDEX ix_cip_import ON conexos_import_pendencias (import_id, linha);
