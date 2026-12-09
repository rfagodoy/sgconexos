/* ============================================================================
   SGConexos — DDL (Microsoft SQL Server 2016+)
   ----------------------------------------------------------------------------
   Substitui as migrations do Drizzle. Modelo traduzido de src/db/schema.ts:
     - text            → NVARCHAR (ids/codigos NVARCHAR(150); rótulos NVARCHAR(450);
                         texto livre/JSON/XML → NVARCHAR(MAX))
     - jsonb           → NVARCHAR(MAX) (JSON serializado em app; query via JSON_VALUE)
     - text[]          → NVARCHAR(MAX) (JSON serializado; SQL Server não tem array)
     - doublePrecision → DECIMAL(28,10) (era FLOAT até a migração 019)
     - boolean         → BIT
     - timestamptz     → DATETIMEOFFSET (default SYSDATETIMEOFFSET())
   Ids gerados pela aplicação (nanoid). FKs e índices preservam os nomes do Drizzle.
   Ordem de criação respeita as dependências de FK.
   ============================================================================ */

SET XACT_ABORT ON;
BEGIN TRANSACTION;

/* ─── SEQUENCE de ids de conexos ─────────────────────────────────────────────
   Os ids de `conexos` são inteiros sequenciais (em texto), reservados pelo
   servidor (`reservarIds` em `conexos-servidor.ts`). Substitui o `conexos_id_seq` do Postgres. */
CREATE SEQUENCE conexos_id_seq AS BIGINT START WITH 1 INCREMENT BY 1 NO CACHE;

/* ─── LOOKUPS (sem FKs) ──────────────────────────────────────────────────── */

CREATE TABLE tipos_solicitacao (
  id            NVARCHAR(150)  NOT NULL CONSTRAINT pk_tipos_solicitacao PRIMARY KEY,
  codigo        NVARCHAR(150)  NOT NULL,
  nome          NVARCHAR(450)  NOT NULL,
  status        NVARCHAR(150)  NOT NULL CONSTRAINT df_tipos_solicitacao_status DEFAULT 'ATIVO',
  extra         NVARCHAR(MAX)  NULL,
  criado_em     DATETIMEOFFSET NOT NULL CONSTRAINT df_tipos_solicitacao_criado    DEFAULT SYSDATETIMEOFFSET(),
  atualizado_em DATETIMEOFFSET NOT NULL CONSTRAINT df_tipos_solicitacao_atualiz   DEFAULT SYSDATETIMEOFFSET()
);

CREATE TABLE situacoes_pagamento (
  id            NVARCHAR(150)  NOT NULL CONSTRAINT pk_situacoes_pagamento PRIMARY KEY,
  codigo        NVARCHAR(150)  NOT NULL,
  nome          NVARCHAR(450)  NOT NULL,
  status        NVARCHAR(150)  NOT NULL CONSTRAINT df_situacoes_pagamento_status DEFAULT 'ATIVO',
  extra         NVARCHAR(MAX)  NULL,
  criado_em     DATETIMEOFFSET NOT NULL CONSTRAINT df_situacoes_pagamento_criado  DEFAULT SYSDATETIMEOFFSET(),
  atualizado_em DATETIMEOFFSET NOT NULL CONSTRAINT df_situacoes_pagamento_atualiz DEFAULT SYSDATETIMEOFFSET()
);

CREATE TABLE origem_despesa (
  id            NVARCHAR(150)  NOT NULL CONSTRAINT pk_origem_despesa PRIMARY KEY,
  codigo        NVARCHAR(150)  NOT NULL,
  nome          NVARCHAR(450)  NOT NULL,
  status        NVARCHAR(150)  NOT NULL CONSTRAINT df_origem_despesa_status DEFAULT 'ATIVO',
  extra         NVARCHAR(MAX)  NULL,
  criado_em     DATETIMEOFFSET NOT NULL CONSTRAINT df_origem_despesa_criado  DEFAULT SYSDATETIMEOFFSET(),
  atualizado_em DATETIMEOFFSET NOT NULL CONSTRAINT df_origem_despesa_atualiz DEFAULT SYSDATETIMEOFFSET()
);

CREATE TABLE tipos_obra (
  id            NVARCHAR(150)  NOT NULL CONSTRAINT pk_tipos_obra PRIMARY KEY,
  codigo        NVARCHAR(150)  NOT NULL,
  nome          NVARCHAR(450)  NOT NULL,
  status        NVARCHAR(150)  NOT NULL CONSTRAINT df_tipos_obra_status DEFAULT 'ATIVO',
  extra         NVARCHAR(MAX)  NULL,
  criado_em     DATETIMEOFFSET NOT NULL CONSTRAINT df_tipos_obra_criado  DEFAULT SYSDATETIMEOFFSET(),
  atualizado_em DATETIMEOFFSET NOT NULL CONSTRAINT df_tipos_obra_atualiz DEFAULT SYSDATETIMEOFFSET()
);

-- extra.considerar: 'ELENCO_ARTISTICO' | 'DIRECAO_CRIACAO' | 'DIRECAO_CRIACAO_BASE_ELENCO'
CREATE TABLE funcoes (
  id            NVARCHAR(150)  NOT NULL CONSTRAINT pk_funcoes PRIMARY KEY,
  codigo        NVARCHAR(150)  NOT NULL,
  nome          NVARCHAR(450)  NOT NULL,
  status        NVARCHAR(150)  NOT NULL CONSTRAINT df_funcoes_status DEFAULT 'ATIVO',
  extra         NVARCHAR(MAX)  NULL,
  criado_em     DATETIMEOFFSET NOT NULL CONSTRAINT df_funcoes_criado  DEFAULT SYSDATETIMEOFFSET(),
  atualizado_em DATETIMEOFFSET NOT NULL CONSTRAINT df_funcoes_atualiz DEFAULT SYSDATETIMEOFFSET()
);

CREATE TABLE paises (
  id            NVARCHAR(150)  NOT NULL CONSTRAINT pk_paises PRIMARY KEY,
  codigo        NVARCHAR(150)  NOT NULL,
  nome          NVARCHAR(450)  NOT NULL,
  status        NVARCHAR(150)  NOT NULL CONSTRAINT df_paises_status DEFAULT 'ATIVO',
  extra         NVARCHAR(MAX)  NULL,
  criado_em     DATETIMEOFFSET NOT NULL CONSTRAINT df_paises_criado  DEFAULT SYSDATETIMEOFFSET(),
  atualizado_em DATETIMEOFFSET NOT NULL CONSTRAINT df_paises_atualiz DEFAULT SYSDATETIMEOFFSET()
);

CREATE TABLE moedas (
  id            NVARCHAR(150)  NOT NULL CONSTRAINT pk_moedas PRIMARY KEY,
  codigo        NVARCHAR(150)  NOT NULL,
  nome          NVARCHAR(450)  NOT NULL,
  status        NVARCHAR(150)  NOT NULL CONSTRAINT df_moedas_status DEFAULT 'ATIVO',
  extra         NVARCHAR(MAX)  NULL,
  criado_em     DATETIMEOFFSET NOT NULL CONSTRAINT df_moedas_criado  DEFAULT SYSDATETIMEOFFSET(),
  atualizado_em DATETIMEOFFSET NOT NULL CONSTRAINT df_moedas_atualiz DEFAULT SYSDATETIMEOFFSET()
);

CREATE TABLE indices_reajuste (
  id            NVARCHAR(150)  NOT NULL CONSTRAINT pk_indices_reajuste PRIMARY KEY,
  codigo        NVARCHAR(150)  NOT NULL,
  nome          NVARCHAR(450)  NOT NULL,
  status        NVARCHAR(150)  NOT NULL CONSTRAINT df_indices_reajuste_status DEFAULT 'ATIVO',
  extra         NVARCHAR(MAX)  NULL,
  criado_em     DATETIMEOFFSET NOT NULL CONSTRAINT df_indices_reajuste_criado  DEFAULT SYSDATETIMEOFFSET(),
  atualizado_em DATETIMEOFFSET NOT NULL CONSTRAINT df_indices_reajuste_atualiz DEFAULT SYSDATETIMEOFFSET()
);

CREATE TABLE orcamento (
  id            NVARCHAR(150)  NOT NULL CONSTRAINT pk_orcamento PRIMARY KEY,
  codigo        NVARCHAR(150)  NOT NULL,
  nome          NVARCHAR(450)  NOT NULL,
  status        NVARCHAR(150)  NOT NULL CONSTRAINT df_orcamento_status DEFAULT 'ATIVO',
  extra         NVARCHAR(MAX)  NULL,
  criado_em     DATETIMEOFFSET NOT NULL CONSTRAINT df_orcamento_criado  DEFAULT SYSDATETIMEOFFSET(),
  atualizado_em DATETIMEOFFSET NOT NULL CONSTRAINT df_orcamento_atualiz DEFAULT SYSDATETIMEOFFSET()
);

/* ─── PESSOAS ────────────────────────────────────────────────────────────── */

CREATE TABLE pessoas (
  id                    NVARCHAR(150)  NOT NULL CONSTRAINT pk_pessoas PRIMARY KEY,
  tipo_cadastro         NVARCHAR(150)  NOT NULL,
  nome                  NVARCHAR(450)  NOT NULL,
  numero_identificacao  NVARCHAR(450)  NULL,
  cnpj                  NVARCHAR(100)  NULL,
  cpf                   NVARCHAR(100)  NULL,
  data_nascimento       NVARCHAR(100)  NULL,
  participante_falecido NVARCHAR(100)  NULL,
  codigo_sap            NVARCHAR(150)  NOT NULL,
  email                 NVARCHAR(450)  NOT NULL,
  telefones_celular     NVARCHAR(MAX)  NOT NULL CONSTRAINT df_pessoas_tel_cel  DEFAULT '[]',  -- JSON
  telefones_fixo        NVARCHAR(MAX)  NOT NULL CONSTRAINT df_pessoas_tel_fixo DEFAULT '[]',  -- JSON
  status                NVARCHAR(150)  NOT NULL CONSTRAINT df_pessoas_status   DEFAULT 'ATIVO',
  criado_em             DATETIMEOFFSET NOT NULL CONSTRAINT df_pessoas_criado   DEFAULT SYSDATETIMEOFFSET(),
  atualizado_em         DATETIMEOFFSET NOT NULL CONSTRAINT df_pessoas_atualiz  DEFAULT SYSDATETIMEOFFSET()
);
CREATE INDEX pessoas_nome_idx ON pessoas (nome);

/* ─── CONTRATOS ──────────────────────────────────────────────────────────── */

CREATE TABLE contratos (
  id                                  NVARCHAR(150)  NOT NULL CONSTRAINT pk_contratos PRIMARY KEY,
  tipo_contrato                       NVARCHAR(150)  NOT NULL,
  numero_contrato                     NVARCHAR(450)  NOT NULL,
  instrumento_licenciamento           NVARCHAR(450)  NULL,
  numero_contrato_suse_licenciamento  NVARCHAR(450)  NULL,
  numero_contrato_suse                NVARCHAR(450)  NULL,
  inicio_vigencia                     NVARCHAR(100)  NOT NULL,
  termino_vigencia                    NVARCHAR(100)  NOT NULL,
  data_assinatura                     NVARCHAR(100)  NOT NULL,
  observacoes                         NVARCHAR(MAX)  NULL,
  status                              NVARCHAR(150)  NOT NULL CONSTRAINT df_contratos_status DEFAULT 'ATIVO',
  indice_reajuste_id                  NVARCHAR(150)  NULL,
  moeda_id                            NVARCHAR(150)  NOT NULL,
  pais_origem_id                      NVARCHAR(150)  NULL,
  -- Venda bruta (e o valor bruto do contrato, que era ela em Real) são do
  -- CONEXO desde a 1.4.6 (migração 040); Taxa de conversão e Deduções, desde a
  -- 1.3.0 (036).
  percentual_sobre_venda             DECIMAL(28,10) NULL,
  percentual_sobre_venda_parcial      DECIMAL(28,10) NULL,
  percentual_sobre_reexibicao         DECIMAL(28,10) NULL,
  percentual_sobre_reexibicao_parcial DECIMAL(28,10) NULL,
  criado_em                           DATETIMEOFFSET NOT NULL CONSTRAINT df_contratos_criado  DEFAULT SYSDATETIMEOFFSET(),
  atualizado_em                       DATETIMEOFFSET NOT NULL CONSTRAINT df_contratos_atualiz DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT fk_contratos_indice FOREIGN KEY (indice_reajuste_id) REFERENCES indices_reajuste (id),
  CONSTRAINT fk_contratos_moeda  FOREIGN KEY (moeda_id)           REFERENCES moedas (id),
  CONSTRAINT fk_contratos_pais   FOREIGN KEY (pais_origem_id)     REFERENCES paises (id)
);
CREATE INDEX contratos_numero_idx ON contratos (numero_contrato);
CREATE INDEX contratos_moeda_idx  ON contratos (moeda_id);

CREATE TABLE contrato_partes (
  id          NVARCHAR(150) NOT NULL CONSTRAINT pk_contrato_partes PRIMARY KEY,
  contrato_id NVARCHAR(150) NOT NULL,
  pessoa_id   NVARCHAR(150) NOT NULL,
  papel       NVARCHAR(150) NOT NULL,
  CONSTRAINT fk_contrato_partes_contrato FOREIGN KEY (contrato_id) REFERENCES contratos (id) ON DELETE CASCADE,
  CONSTRAINT fk_contrato_partes_pessoa   FOREIGN KEY (pessoa_id)   REFERENCES pessoas (id)
);
CREATE INDEX contrato_partes_contrato_idx ON contrato_partes (contrato_id);
-- Acelera as subqueries de "parte por papel" (contratante/contratada/interveniente)
-- da grade de Conexos, que filtram por contrato_id + papel e leem pessoa_id.
CREATE INDEX ix_cp_contrato_papel ON contrato_partes (contrato_id, papel) INCLUDE (pessoa_id, id);
CREATE INDEX ix_contrato_partes_pessoa ON contrato_partes (pessoa_id);

/* ─── PRODUTOS ───────────────────────────────────────────────────────────── */

CREATE TABLE produtos (
  id                   NVARCHAR(150)  NOT NULL CONSTRAINT pk_produtos PRIMARY KEY,
  tipo_obra_id         NVARCHAR(150)  NULL,  -- opcional: import pode criar produto sem tipo de obra
  titulo               NVARCHAR(450)  NOT NULL,
  numero_capitulos     DECIMAL(28,10) NOT NULL,
  data_inicio_gravacao NVARCHAR(100)  NOT NULL,
  data_fim_gravacao    NVARCHAR(100)  NOT NULL,
  data_inicio_exibicao NVARCHAR(100)  NOT NULL,
  data_fim_exibicao    NVARCHAR(100)  NOT NULL,
  status              NVARCHAR(150)  NOT NULL CONSTRAINT df_produtos_status DEFAULT 'RASCUNHO',
  criado_em            DATETIMEOFFSET NOT NULL CONSTRAINT df_produtos_criado  DEFAULT SYSDATETIMEOFFSET(),
  atualizado_em        DATETIMEOFFSET NOT NULL CONSTRAINT df_produtos_atualiz DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT fk_produtos_tipo_obra FOREIGN KEY (tipo_obra_id) REFERENCES tipos_obra (id)
);
CREATE INDEX produtos_titulo_idx    ON produtos (titulo);
CREATE INDEX produtos_tipo_obra_idx ON produtos (tipo_obra_id);

CREATE TABLE elenco_items (
  id          NVARCHAR(150) NOT NULL CONSTRAINT pk_elenco_items PRIMARY KEY,
  produto_id  NVARCHAR(150) NOT NULL,
  contrato_id NVARCHAR(150) NOT NULL,
  pessoa_id   NVARCHAR(150) NOT NULL,
  funcao_id   NVARCHAR(150) NOT NULL,
  papel       NVARCHAR(150) NOT NULL,
  fotos       NVARCHAR(MAX) NOT NULL CONSTRAINT df_elenco_items_fotos DEFAULT '[]',  -- JSON
  CONSTRAINT fk_elenco_produto  FOREIGN KEY (produto_id)  REFERENCES produtos (id) ON DELETE CASCADE,
  CONSTRAINT fk_elenco_contrato FOREIGN KEY (contrato_id) REFERENCES contratos (id),
  CONSTRAINT fk_elenco_pessoa   FOREIGN KEY (pessoa_id)   REFERENCES pessoas (id),
  CONSTRAINT fk_elenco_funcao   FOREIGN KEY (funcao_id)   REFERENCES funcoes (id)
);
CREATE INDEX elenco_items_produto_idx ON elenco_items (produto_id);
-- Apoio às FKs (ver migrations/009-indices-fk.sql).
CREATE INDEX ix_elenco_contrato ON elenco_items (contrato_id);
CREATE INDEX ix_elenco_pessoa   ON elenco_items (pessoa_id);
CREATE INDEX ix_elenco_funcao   ON elenco_items (funcao_id);

CREATE TABLE licenciamentos (
  id           NVARCHAR(150) NOT NULL CONSTRAINT pk_licenciamentos PRIMARY KEY,
  produto_id   NVARCHAR(150) NOT NULL,
  contrato_id  NVARCHAR(150) NULL,
  orcamento_id NVARCHAR(150) NULL,
  ordem        NVARCHAR(150) NULL,
  data_base    NVARCHAR(100) NULL,
  observacoes  NVARCHAR(MAX) NULL,
  CONSTRAINT fk_lic_produto   FOREIGN KEY (produto_id)   REFERENCES produtos (id) ON DELETE CASCADE,
  CONSTRAINT fk_lic_contrato  FOREIGN KEY (contrato_id)  REFERENCES contratos (id),
  CONSTRAINT fk_lic_orcamento FOREIGN KEY (orcamento_id) REFERENCES orcamento (id)
);
CREATE INDEX licenciamentos_produto_idx ON licenciamentos (produto_id);
CREATE INDEX ix_lic_contrato  ON licenciamentos (contrato_id);
CREATE INDEX ix_lic_orcamento ON licenciamentos (orcamento_id);

CREATE TABLE reexibicoes (
  id                   NVARCHAR(150) NOT NULL CONSTRAINT pk_reexibicoes PRIMARY KEY,
  produto_id           NVARCHAR(150) NOT NULL,
  data                 NVARCHAR(100) NOT NULL,
  orcamento_id         NVARCHAR(150) NULL,
  ordem                NVARCHAR(150) NULL,
  data_base            NVARCHAR(100) NULL,
  canal               NVARCHAR(450) NULL,
  horario              NVARCHAR(100) NULL,
  observacoes          NVARCHAR(MAX) NULL,
  CONSTRAINT fk_reex_produto   FOREIGN KEY (produto_id)   REFERENCES produtos (id) ON DELETE CASCADE,
  CONSTRAINT fk_reex_orcamento FOREIGN KEY (orcamento_id) REFERENCES orcamento (id)
);
CREATE INDEX reexibicoes_produto_idx ON reexibicoes (produto_id);
CREATE INDEX ix_reex_orcamento ON reexibicoes (orcamento_id);

/* ─── CONEXOS ────────────────────────────────────────────────────────────── */

CREATE TABLE conexos (
  id                    NVARCHAR(150)  NOT NULL CONSTRAINT pk_conexos PRIMARY KEY,
  produto_id            NVARCHAR(150)  NOT NULL,
  contrato_id           NVARCHAR(150)  NULL,
  elenco_item_id        NVARCHAR(150)  NULL,
  pessoa_id             NVARCHAR(150)  NULL,
  funcao_id             NVARCHAR(150)  NULL,
  papel                 NVARCHAR(150)  NULL,
  origem                NVARCHAR(150)  NOT NULL,
  licenciamento_id      NVARCHAR(150)  NULL,
  reexibicao_id         NVARCHAR(150)  NULL,
  criado_em             DATETIMEOFFSET NOT NULL CONSTRAINT df_conexos_criado DEFAULT SYSDATETIMEOFFSET(),
  -- Versão da linha, para a gravação condicional de célula (migração 014).
  -- NÃO se atualiza sozinha: quem grava é quem atualiza. Sem trigger de
  -- propósito — a importação toca 200 mil linhas em lote.
  atualizado_em         DATETIMEOFFSET(3) NOT NULL CONSTRAINT df_conexos_atualizado DEFAULT SYSDATETIMEOFFSET(),
  bloqueado             BIT            NULL CONSTRAINT df_conexos_bloqueado DEFAULT 0,
  complemento_de_id     NVARCHAR(150)  NULL,  -- self-ref sem FK (referência circular)
  motivo_complemento    NVARCHAR(MAX)  NULL,
  data_inicio_gravacao  NVARCHAR(100)  NULL,
  orcamento_id          NVARCHAR(150)  NULL,
  origem_despesa_id     NVARCHAR(150)  NULL,
  tipo_solicitacao_id   NVARCHAR(150)  NULL,
  situacao_pagamento_id NVARCHAR(150)  NULL,
  indice_reajuste_id    NVARCHAR(150)  NULL,
  empresa_contratada_id NVARCHAR(150)  NULL,
  favorecido_pessoa_id  NVARCHAR(150)  NULL,  -- rateio entre herdeiros (1.4.13), migração 044
  data_base             NVARCHAR(100)  NULL,  -- do conexo desde a 1.4.13, migração 045
  cnpj_cpf              NVARCHAR(100)  NULL,
  numero_ap             NVARCHAR(150)  NULL,
  data_solicitacao      NVARCHAR(100)  NULL,
  data_base_atualizacao NVARCHAR(100)  NULL,
  territorio_exibicao_id NVARCHAR(150) NULL,
  observacoes           NVARCHAR(MAX)  NULL,
  forma_participacao    NVARCHAR(450)  NULL,
  ordem                 NVARCHAR(150)  NULL,
  base_calculo_tipo     NVARCHAR(150)  NULL,
  base_calculo                              DECIMAL(28,10) NULL,
  media_criacao_direcao                     DECIMAL(28,10) NULL,
  perc_sobre_venda                          DECIMAL(28,10) NULL,
  perc_sobre_reexibicao                     DECIMAL(28,10) NULL,
  perc_sobre_reexibicao_parcial             DECIMAL(28,10) NULL,
  perc_calculado                            DECIMAL(28,10) NULL,
  media_ultimas_12                          DECIMAL(28,10) NULL,
  valor_retribuicao_mensal                  DECIMAL(28,10) NULL,
  total_pago_aplicacao                      DECIMAL(28,10) NULL,
  -- "Total pago ao elenco" do conexo (era do produto até a 1.2.4).
  total_pago_aplicacao_elenco               DECIMAL(28,10) NULL,
  -- Insumos do RF007 que eram do contrato de venda / da reexibição até a 1.2.4.
  -- A venda bruta era do contrato de venda até a 1.4.5 (migração 040).
  venda_bruta                               DECIMAL(28,10) NULL,
  taxa_conversao                            DECIMAL(34,16) NULL,  -- 16 casas (migração 043)
  deducoes                                  DECIMAL(28,10) NULL,
  capitulos_reexibidos                      DECIMAL(28,10) NULL,
  total_media_aplicacao_periodo             DECIMAL(28,10) NULL,
  aplicacao_inicio                          NVARCHAR(100) NULL,
  aplicacao_termino                         NVARCHAR(100) NULL,
  total_pagar_reexibicao                    DECIMAL(28,10) NULL,
  total_pagar_venda                         DECIMAL(28,10) NULL,
  valor_pagar_reexibicao_dir_criacao        DECIMAL(28,10) NULL,
  valor_pagar_reexibicao_elenco             DECIMAL(28,10) NULL,
  valor_pagar_venda_dir_criacao             DECIMAL(28,10) NULL,
  valor_pagar_venda_elenco                  DECIMAL(28,10) NULL,
  valor_pago                                DECIMAL(28,10) NULL,
  valor_atualizado_reexibicao               DECIMAL(28,10) NULL,
  valor_atualizado_reexibicao_mes_corrente  DECIMAL(28,10) NULL,
  valor_atualizado_venda                    DECIMAL(28,10) NULL,
  valor_variacao_reexibicao                 DECIMAL(28,10) NULL,
  valor_variacao_venda                      DECIMAL(28,10) NULL,
  variacao                                  DECIMAL(28,10) NULL,
  dc_bruto                                  DECIMAL(28,10) NULL,
  dc_aberto_ate                             NVARCHAR(100) NULL,
  dc_aberto                                 DECIMAL(28,10) NULL,
  dc_pagos                                  DECIMAL(28,10) NULL,
  custom_fields         NVARCHAR(MAX)  NULL CONSTRAINT df_conexos_custom DEFAULT '{}',  -- JSON
  /* Ordenação padrão da grade: os ids legados são numéricos em texto, então a
     ordem é (comprimento, id) — sem isso "10" viria antes de "2". `LEN(id)` é
     função sobre a coluna e nenhum índice serviria; PERSISTED vira leitura de
     índice, e é o que permite o OFFSET da paginação profunda acontecer só sobre
     estas duas colunas. Ver migrations/004-conexos-ordem.sql. */
  id_ordem              AS LEN(id) PERSISTED,
  /* RF007 MATERIALIZADO. As 19 colunas calculadas eram avaliadas a cada leitura;
     somar UMA delas sobre 200 mil conexos custava 6,68s, porque o otimizador
     inlineia a cadeia de CROSS APPLY e cada linha reavalia a árvore inteira.
     Gravadas, as mesmas somas custam 0,12s.
     ⚠️ Só `src/lib/conexos/recalculo.ts` escreve aqui, e quem altera INSUMO tem
     de chamá-lo. `npm run check:rf007` compara estas colunas com o cálculo em
     TypeScript — valor velho reprova. Ver migrations/005. */
  calc_valor_bruto      DECIMAL(28,10) NULL,  -- valorBrutoReais
  calc_valor_liquido    DECIMAL(28,10) NULL,  -- valorLiquidoRepasse
  calc_perc_calculado   DECIMAL(28,10) NULL,  -- percCalculado (razão, não monetário)
  calc_venda_elenco     DECIMAL(28,10) NULL,  -- valorPagarVendaElenco
  calc_venda_dir        DECIMAL(28,10) NULL,  -- valorPagarVendaDirCriacao
  calc_reex             DECIMAL(28,10) NULL,  -- valorPagarReexibicao
  calc_reex_media       DECIMAL(28,10) NULL,  -- valorPagarReexibicaoMedia
  calc_reex_parcial     DECIMAL(28,10) NULL,  -- valorPagarReexibicaoParcial
  calc_total_reex       DECIMAL(28,10) NULL,  -- totalPagarReexibicao
  calc_total_venda      DECIMAL(28,10) NULL,  -- totalPagarVenda
  calc_var_reex         DECIMAL(28,10) NULL,  -- valorVariacaoReexibicao
  calc_var_venda        DECIMAL(28,10) NULL,  -- valorVariacaoVenda
  calc_atu_reex         DECIMAL(28,10) NULL,  -- valorAtualizadoReexibicao
  calc_atu_venda        DECIMAL(28,10) NULL,  -- valorAtualizadoVenda
  calc_dc_original      DECIMAL(28,10) NULL,  -- dcOriginal
  calc_dc_aberto        DECIMAL(28,10) NULL,  -- dcEmAberto
  calc_dc_pagos         DECIMAL(28,10) NULL,  -- dcPagos
  CONSTRAINT fk_conexos_produto       FOREIGN KEY (produto_id)            REFERENCES produtos (id),
  CONSTRAINT fk_conexos_contrato      FOREIGN KEY (contrato_id)           REFERENCES contratos (id),
  CONSTRAINT fk_conexos_elenco        FOREIGN KEY (elenco_item_id)        REFERENCES elenco_items (id),
  CONSTRAINT fk_conexos_pessoa        FOREIGN KEY (pessoa_id)             REFERENCES pessoas (id),
  CONSTRAINT fk_conexos_funcao        FOREIGN KEY (funcao_id)             REFERENCES funcoes (id),
  CONSTRAINT fk_conexos_licenciamento FOREIGN KEY (licenciamento_id)      REFERENCES licenciamentos (id),
  CONSTRAINT fk_conexos_reexibicao    FOREIGN KEY (reexibicao_id)         REFERENCES reexibicoes (id),
  CONSTRAINT fk_conexos_orcamento     FOREIGN KEY (orcamento_id)          REFERENCES orcamento (id),
  CONSTRAINT fk_conexos_origem_desp   FOREIGN KEY (origem_despesa_id)     REFERENCES origem_despesa (id),
  CONSTRAINT fk_conexos_tipo_sol      FOREIGN KEY (tipo_solicitacao_id)   REFERENCES tipos_solicitacao (id),
  CONSTRAINT fk_conexos_situacao      FOREIGN KEY (situacao_pagamento_id) REFERENCES situacoes_pagamento (id),
  CONSTRAINT fk_conexos_indice        FOREIGN KEY (indice_reajuste_id)    REFERENCES indices_reajuste (id),
  CONSTRAINT fk_conexos_empresa       FOREIGN KEY (empresa_contratada_id) REFERENCES pessoas (id),
  CONSTRAINT fk_conexos_favorecido    FOREIGN KEY (favorecido_pessoa_id)  REFERENCES pessoas (id),
  CONSTRAINT fk_conexos_territorio    FOREIGN KEY (territorio_exibicao_id) REFERENCES paises (id)
);
CREATE INDEX conexos_produto_origem_reex_idx ON conexos (produto_id, origem, reexibicao_id);
CREATE INDEX conexos_produto_idx             ON conexos (produto_id);
CREATE INDEX conexos_pessoa_idx              ON conexos (pessoa_id);
CREATE INDEX conexos_contrato_idx            ON conexos (contrato_id);

CREATE INDEX ix_conexos_ordem            ON conexos (id_ordem, id);
-- Ordenar/filtrar a grade pelas calculadas mais usadas sem varrer 200 mil linhas.
CREATE INDEX ix_conexos_calc_dc_original ON conexos (calc_dc_original) INCLUDE (id);
CREATE INDEX ix_conexos_calc_total_reex  ON conexos (calc_total_reex)  INCLUDE (id);
CREATE INDEX ix_conexos_calc_total_venda ON conexos (calc_total_venda) INCLUDE (id);

/* Apoio às FKs que apontam para tabelas cujas linhas são apagadas. Sem eles,
   apagar UM `elenco_items` obriga a varrer `conexos` inteira para provar que
   ninguém o referencia — 1.000 exclusões custaram 111,90s contra 0,69s com
   índice (162x), e era o que estourava o timeout do desfazer de uma carga.
   Ver migrations/009-indices-fk.sql. */
CREATE INDEX ix_conexos_elenco_item        ON conexos (elenco_item_id);
CREATE INDEX ix_conexos_licenciamento      ON conexos (licenciamento_id);
CREATE INDEX ix_conexos_reexibicao         ON conexos (reexibicao_id);
CREATE INDEX ix_conexos_empresa_contratada ON conexos (empresa_contratada_id);
CREATE INDEX ix_conexos_favorecido ON conexos (favorecido_pessoa_id);
CREATE INDEX ix_conexos_funcao             ON conexos (funcao_id);
CREATE INDEX ix_conexos_orcamento          ON conexos (orcamento_id);
/* As cinco que a 009 deixou de fora (migrations/050-indices-fk-conexos.sql). */
CREATE INDEX ix_conexos_indice_reajuste ON conexos (indice_reajuste_id);
CREATE INDEX ix_conexos_origem_despesa ON conexos (origem_despesa_id);
CREATE INDEX ix_conexos_situacao_pagamento ON conexos (situacao_pagamento_id);
CREATE INDEX ix_conexos_territorio_exibicao ON conexos (territorio_exibicao_id);
CREATE INDEX ix_conexos_tipo_solicitacao ON conexos (tipo_solicitacao_id);

/* IDs de conexos EXCLUÍDOS — o número não volta a ser usado. A numeração da
   importação conta estes como ocupados (src/lib/conexos/sequencia-ids.ts).
   Ver migrations/021-conexos-excluidos.sql. */
CREATE TABLE conexos_excluidos (
  id           NVARCHAR(150)  NOT NULL,
  id_numerico  BIGINT         NULL,
  excluido_em  DATETIMEOFFSET NOT NULL CONSTRAINT df_conexos_excluidos_em DEFAULT SYSDATETIMEOFFSET(),
  usuario      NVARCHAR(200)  NULL,
  motivo       NVARCHAR(30)   NOT NULL,
  -- O conexo inteiro em JSON e o clique que o apagou: é o que o Ctrl+Z
  -- restaura (migração 025, 1.1.11).
  dados        NVARCHAR(MAX)  NULL,
  lote         NVARCHAR(40)   NULL
);
CREATE INDEX ix_conexos_excluidos_id ON conexos_excluidos (id);
CREATE INDEX ix_conexos_excluidos_num ON conexos_excluidos (id_numerico);
CREATE INDEX ix_conexos_excluidos_lote ON conexos_excluidos (lote) WHERE lote IS NOT NULL;

/* Pedidos de recálculo das colunas `calc_*` deixados por migração quando a
   fórmula do RF007 muda; o servidor atende e apaga
   (src/lib/conexos/recalculo-pendente.ts). Ver migrations/022-recalculo-pendente.sql. */
CREATE TABLE recalculos_pendentes (
  motivo     NVARCHAR(200)  NOT NULL CONSTRAINT pk_recalculos_pendentes PRIMARY KEY,
  pedido_em  DATETIMEOFFSET NOT NULL CONSTRAINT df_recalculos_pendentes_pedido DEFAULT SYSDATETIMEOFFSET()
);

/* ─── AUDITORIA ──────────────────────────────────────────────────────────── */

CREATE TABLE conexos_audit (
  id           NVARCHAR(150)  NOT NULL CONSTRAINT pk_conexos_audit PRIMARY KEY,
  produto_id   NVARCHAR(150)  NOT NULL,
  origem       NVARCHAR(150)  NOT NULL,
  quantidade   INT            NOT NULL,
  detalhes     NVARCHAR(MAX)  NULL,
  criado_em    DATETIMEOFFSET NOT NULL CONSTRAINT df_conexos_audit_criado DEFAULT SYSDATETIMEOFFSET(),
  /* Quem fez: carimbado pelo SERVIDOR, da sessão, e obrigatório (migração
     026). Os registros anteriores à 1.1.12 têm um texto fixo no lugar. */
  usuario      NVARCHAR(150)  NOT NULL,
  usuario_nome NVARCHAR(450)  NOT NULL,
  tipo            NVARCHAR(150)  NULL,
  arquivo_nome    NVARCHAR(450)  NULL,
  arquivo_tamanho INT            NULL,   -- bytes da planilha da carga
  arquivo_hash    NVARCHAR(64)   NULL,   -- SHA-256 (hex) do arquivo importado
  erros           INT            NULL,
  avisos          INT            NULL,
  /* Tempo da importação: leitura da planilha + aplicação no banco, SEM o tempo
     em que o usuário ficou revisando o diálogo de confirmação. Ver
     migrations/007-auditoria-duracao.sql. */
  duracao_ms      INT            NULL,
  /* Carga que originou o log — é o que o botão "Desfazer" da tela de Auditoria
     usa para achar o rastro. SEM foreign key de propósito: o desfazer apaga o
     cabeçalho da importação no fim, e uma FK levaria o log junto, apagando a
     evidência de que a carga existiu. Ver migrations/008-auditoria-desfazer.sql. */
  import_id       NVARCHAR(40)   NULL,
  /* Quando a carga foi revertida. O log NÃO é apagado no desfazer: um log que
     se apaga deixa de ser log, e é este carimbo que barra um segundo desfazer. */
  desfeito_em     DATETIMEOFFSET NULL,
  /* Quem desfez (migração 026). */
  desfeito_por      NVARCHAR(150) NULL,
  desfeito_por_nome NVARCHAR(450) NULL,
  CONSTRAINT ck_conexos_audit_usuario
    CHECK (LEN(LTRIM(RTRIM(usuario))) > 0 AND LEN(LTRIM(RTRIM(usuario_nome))) > 0),
  CONSTRAINT ck_conexos_audit_desfeito_por
    CHECK (desfeito_em IS NULL OR (desfeito_por IS NOT NULL AND desfeito_por_nome IS NOT NULL))
);
CREATE INDEX conexos_audit_criado_em_idx ON conexos_audit (criado_em);
CREATE INDEX conexos_audit_produto_idx   ON conexos_audit (produto_id);
CREATE INDEX ix_conexos_audit_import     ON conexos_audit (import_id);

/* Conteúdo binário da planilha usada em cada carga (material de auditoria).
   Blob em tabela SEPARADA para a listagem da auditoria continuar leve — só é
   lido no download. 1 arquivo por log de importação; cai junto com o log. */
CREATE TABLE conexos_audit_arquivo (
  audit_id  NVARCHAR(150)  NOT NULL CONSTRAINT pk_conexos_audit_arquivo PRIMARY KEY,
  conteudo  VARBINARY(MAX) NOT NULL,
  criado_em DATETIMEOFFSET NOT NULL CONSTRAINT df_conexos_audit_arquivo_criado DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT fk_conexos_audit_arquivo FOREIGN KEY (audit_id) REFERENCES conexos_audit (id) ON DELETE CASCADE
);

/* A tabela `processos` (BPMN) foi removida daqui: era a única das 28 sem nenhuma
   referência em código, com zero linhas, e a dependência `bpmn-js` que a
   acompanhava também nunca foi importada. Instalação nova não a cria mais.
   Bancos que já existem seguem com ela — não há migration derrubando tabela, que
   é irreversível e não ganharia nada. */

/* ─── ADMINISTRAÇÃO ──────────────────────────────────────────────────────── */

CREATE TABLE access_profiles (
  id          NVARCHAR(150)  NOT NULL CONSTRAINT pk_access_profiles PRIMARY KEY,
  name        NVARCHAR(450)  NOT NULL,
  description NVARCHAR(MAX)  NOT NULL CONSTRAINT df_access_profiles_desc DEFAULT '',
  permissions NVARCHAR(MAX)  NOT NULL CONSTRAINT df_access_profiles_perm DEFAULT '[]',  -- JSON
  is_system   BIT            NOT NULL CONSTRAINT df_access_profiles_sys  DEFAULT 0,
  created_at  DATETIMEOFFSET NOT NULL CONSTRAINT df_access_profiles_created DEFAULT SYSDATETIMEOFFSET(),
  updated_at  DATETIMEOFFSET NOT NULL CONSTRAINT df_access_profiles_updated DEFAULT SYSDATETIMEOFFSET()
);

CREATE TABLE managed_users (
  id                   NVARCHAR(150)  NOT NULL CONSTRAINT pk_managed_users PRIMARY KEY,
  name                 NVARCHAR(450)  NOT NULL,
  email                NVARCHAR(450)  NOT NULL,
  login                NVARCHAR(450)  NOT NULL CONSTRAINT uq_managed_users_login UNIQUE,
  password_hash        NVARCHAR(450)  NOT NULL,
  /* Dois perfis (1.4.33, migrations/054-perfil-do-cadastro.sql): `profile_id` é
     o perfil EM VIGOR, lido pela sessão e pelas guardas; `perfil_base_id` é o
     perfil DO CADASTRO, escolhido na tela de Usuários, para o qual o usuário
     volta quando nenhum grupo do AD casa no login pela conta da empresa.
     NULL = igual ao perfil em vigor. */
  profile_id           NVARCHAR(150)  NOT NULL,
  perfil_base_id       NVARCHAR(150)  NULL,
  active               BIT            NOT NULL CONSTRAINT df_managed_users_active  DEFAULT 1,
  ad_sync              BIT            NOT NULL CONSTRAINT df_managed_users_adsync  DEFAULT 0,
  must_change_password BIT            NOT NULL CONSTRAINT df_managed_users_mustpwd DEFAULT 0,
  /* Última entrada, por senha ou pela conta da empresa (1.4.37, migrations/
     060-usuario-ultimo-acesso.sql). NULL = nunca entrou: só assim o cadastro
     pode ser excluído. */
  ultimo_login_em      DATETIMEOFFSET NULL,
  created_at           DATETIMEOFFSET NOT NULL CONSTRAINT df_managed_users_created DEFAULT SYSDATETIMEOFFSET(),
  updated_at           DATETIMEOFFSET NOT NULL CONSTRAINT df_managed_users_updated DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT fk_managed_users_profile FOREIGN KEY (profile_id) REFERENCES access_profiles (id),
  CONSTRAINT fk_managed_users_perfil_base FOREIGN KEY (perfil_base_id) REFERENCES access_profiles (id)
);

/* ─── COLUNAS DE USUÁRIO ─────────────────────────────────────────────────── */
/* A DEFINIÇÃO das colunas criadas no gerenciador — nome técnico, tipo, opções —
   é schema COMPARTILHADO, porque o dado que elas descrevem (conexos.custom_fields)
   é global. Vivia em `user_preferences`, o que deixava o significado do dado com
   uma pessoa só. O que continua sendo de cada usuário (visibilidade, ordem,
   largura) segue na preferência, igual às colunas nativas.
   Ver migrations/011-colunas-usuario.sql. */

CREATE TABLE conexos_colunas_usuario (
  id             NVARCHAR(150)  NOT NULL CONSTRAINT pk_conexos_colunas_usuario PRIMARY KEY,
  /* Vira caminho JSON literal em `json_modify($.nome)` na importação, e é a
     chave dentro de `conexos.custom_fields`. Validado por ^[a-z0-9_]+$. */
  nome_tecnico   NVARCHAR(150)  NOT NULL CONSTRAINT uq_colunas_usuario_nome UNIQUE,
  rotulo         NVARCHAR(450)  NOT NULL,
  tipo           NVARCHAR(30)   NOT NULL,
  tamanho_max    INT            NULL,
  entidade       NVARCHAR(40)   NOT NULL CONSTRAINT df_colunas_usuario_ent DEFAULT 'MANUTENCAO_CONEXOS',
  opcoes         NVARCHAR(MAX)  NULL,  -- JSON array, quando tipo = 'lista'
  criado_em      DATETIMEOFFSET NOT NULL CONSTRAINT df_colunas_usuario_criado DEFAULT SYSDATETIMEOFFSET(),
  criado_por     NVARCHAR(200)  NULL,
  atualizado_em  DATETIMEOFFSET NULL,
  atualizado_por NVARCHAR(200)  NULL
);

/* Rótulo das colunas NATIVAS renomeadas no gerenciador. É o nome da coluna
   para a equipe inteira — ficava na preferência de quem renomeou, e cada pessoa
   via a coluna com um nome. Ver migrations/015-colunas-rotulo.sql. */

CREATE TABLE conexos_colunas_rotulo (
  coluna_id      NVARCHAR(150)  NOT NULL CONSTRAINT pk_conexos_colunas_rotulo PRIMARY KEY,
  rotulo         NVARCHAR(450)  NOT NULL,
  atualizado_em  DATETIMEOFFSET NOT NULL CONSTRAINT df_colunas_rotulo_atualizado DEFAULT SYSDATETIMEOFFSET(),
  atualizado_por NVARCHAR(200)  NULL
);

/* ─── SESSÃO ─────────────────────────────────────────────────────────────── */
/* Quem está falando. É a ÚNICA fonte de identidade aceita pelo servidor: cada
   server function resolve a sessão por aqui e confere a permissão contra o
   perfil, a cada requisição. O cliente só carrega o token, num cookie HttpOnly
   que ele não consegue ler nem forjar.
   Tabela (e não cookie assinado) porque revogação precisa funcionar: desativar
   ou excluir um usuário derruba a sessão na hora. Ver migrations/010-sessoes.sql. */

CREATE TABLE sessions (
  token     NVARCHAR(88)   NOT NULL CONSTRAINT pk_sessions PRIMARY KEY,  -- SHA-256 do token, em hex (migrations/051)
  user_id   NVARCHAR(150)  NOT NULL,
  criado_em DATETIMEOFFSET NOT NULL CONSTRAINT df_sessions_criado DEFAULT SYSDATETIMEOFFSET(),
  expira_em DATETIMEOFFSET NOT NULL,
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id)
    REFERENCES managed_users (id) ON DELETE CASCADE
);
CREATE INDEX ix_sessions_user   ON sessions (user_id);
CREATE INDEX ix_sessions_expira ON sessions (expira_em);

/* ─── BLOQUEIO DE LOGIN ──────────────────────────────────────────────────── */
/* Contagem de tentativas falhas por login. Ficava num `Map` na memória do
   processo: reiniciar o sistema zerava todos os bloqueios em silêncio, o
   administrador não tinha como saber quem estava barrado, e não havia como
   levantar um bloqueio antes do prazo.
   ⚠️ A chave é o LOGIN DIGITADO — inclusive de conta que não existe. Contar só
   para conta real faria a resposta denunciar quais logins são válidos.
   Ver migrations/012-bloqueio-login.sql. */

CREATE TABLE login_bloqueios (
  login            NVARCHAR(450)  NOT NULL CONSTRAINT pk_login_bloqueios PRIMARY KEY,
  falhas           INT            NOT NULL CONSTRAINT df_login_bloqueios_falhas DEFAULT 0,
  primeira_em      DATETIMEOFFSET NOT NULL CONSTRAINT df_login_bloqueios_primeira DEFAULT SYSDATETIMEOFFSET(),
  ultima_em        DATETIMEOFFSET NOT NULL CONSTRAINT df_login_bloqueios_ultima DEFAULT SYSDATETIMEOFFSET(),
  bloqueado_ate    DATETIMEOFFSET NULL,  -- NULL = liberado
  desbloqueado_em  DATETIMEOFFSET NULL,
  desbloqueado_por NVARCHAR(200)  NULL
);
CREATE INDEX ix_login_bloqueios_limpeza ON login_bloqueios (ultima_em) INCLUDE (bloqueado_ate);

/* ─── PREFERÊNCIAS DO USUÁRIO ────────────────────────────────────────────── */

CREATE TABLE user_preferences (
  id         NVARCHAR(400)  NOT NULL CONSTRAINT pk_user_preferences PRIMARY KEY,  -- "{userId}:{key}"
  user_id    NVARCHAR(150)  NOT NULL,
  [key]      NVARCHAR(300)  NOT NULL,
  value      NVARCHAR(MAX)  NOT NULL,  -- JSON
  updated_at DATETIMEOFFSET NOT NULL CONSTRAINT df_user_preferences_updated DEFAULT SYSDATETIMEOFFSET()
);
CREATE UNIQUE INDEX user_pref_user_key_idx ON user_preferences (user_id, [key]);

/* ─── VISÕES NATIVAS DO SISTEMA ──────────────────────────────────────────── */
/* Visão salva sempre foi pessoal (user_preferences, chave `conexos:views:v1`):
   quem montava um bom recorte da grade não tinha como oferecê-lo à equipe, e
   cada pessoa nova encarava as 131 colunas e montava a sua do zero. Aqui a
   visão do SISTEMA ganha tabela própria; as pessoais seguem na preferência.
   `config` é o MESMO JSON `{ filters, visibleCols }` da visão pessoal, de
   propósito: promover é copiar, e aplicar passa pelo mesmo caminho de código.
   `padrao = 1` é aplicada a quem ainda não configurou colunas — no máximo uma
   por grid_id, regra imposta no servidor.
   Ver migrations/013-visoes-sistema.sql. */

CREATE TABLE visoes_sistema (
  id             NVARCHAR(40)   NOT NULL CONSTRAINT pk_visoes_sistema PRIMARY KEY,
  grid_id        NVARCHAR(100)  NOT NULL,
  nome           NVARCHAR(200)  NOT NULL,
  config         NVARCHAR(MAX)  NOT NULL,  -- JSON { filters, visibleCols }
  padrao         BIT            NOT NULL CONSTRAINT df_visoes_sistema_padrao DEFAULT 0,
  ordem          INT            NOT NULL CONSTRAINT df_visoes_sistema_ordem DEFAULT 0,
  criado_em      DATETIMEOFFSET NOT NULL CONSTRAINT df_visoes_sistema_criado DEFAULT SYSDATETIMEOFFSET(),
  criado_por     NVARCHAR(200)  NULL,
  atualizado_em  DATETIMEOFFSET NULL,
  atualizado_por NVARCHAR(200)  NULL
);
CREATE UNIQUE INDEX uq_visoes_sistema_grid_nome ON visoes_sistema (grid_id, nome);

/* ─── STAGING DA IMPORTAÇÃO ──────────────────────────────────────────────── */
/* A planilha é lida em STREAMING no servidor e gravada aqui linha a linha, em
   vez de ser montada inteira na memória do navegador (que estourava em ~150k
   linhas). As colunas usadas no casamento são promovidas e indexadas; o resto
   da linha fica em `celulas` como JSON, para o schema não depender de quais
   colunas a exportação inclui. Ver migrations/002-import-staging.sql. */

CREATE TABLE conexos_import (
  id              NVARCHAR(40)   NOT NULL CONSTRAINT pk_conexos_import PRIMARY KEY,
  arquivo_nome    NVARCHAR(400)  NULL,
  arquivo_tamanho INT            NULL,
  arquivo_hash    NVARCHAR(64)   NULL,
  total_linhas    INT            NOT NULL CONSTRAINT df_conexos_import_total DEFAULT 0,
  status          NVARCHAR(20)   NOT NULL CONSTRAINT df_conexos_import_status DEFAULT 'LENDO',
  mensagem        NVARCHAR(400)  NULL,
  usuario         NVARCHAR(150)  NULL,
  usuario_nome    NVARCHAR(200)  NULL,
  /* Quanto levou a leitura da planilha para o staging. A aplicação soma este
     valor ao próprio tempo para compor `conexos_audit.duracao_ms`. */
  leitura_ms      INT            NULL,
  criado_em       DATETIMEOFFSET NOT NULL CONSTRAINT df_conexos_import_criado DEFAULT SYSDATETIMEOFFSET(),
  /* Trava GLOBAL de importação: só uma carga por vez no sistema inteiro.
     NULL = não trava; uma data futura = trava até lá (renovada pela tela
     durante a conferência); 9999-12-31 = trava que não expira, usada de
     APLICANDO em diante, porque a aplicação não é transacional e uma queda no
     meio não pode liberar o sistema para gravar por cima. Ver migração 016. */
  trava_ate       DATETIMEOFFSET NULL,
  /* Células com mais de 8 casas decimais, arredondadas na leitura, e a
     primeira delas como exemplo. Viram aviso na conferência. Ver migração 018. */
  casas_arredondadas         INT           NULL,
  casas_arredondadas_exemplo NVARCHAR(400) NULL,
  /* Colunas da planilha enviada, na ordem, com o rótulo de cada uma: JSON
     [{ id, rotulo }]. A planilha de inconsistências sai com este layout. Ver
     migração 020. */
  colunas                    NVARCHAR(MAX) NULL
);

CREATE INDEX ix_conexos_import_trava ON conexos_import (trava_ate) WHERE trava_ate IS NOT NULL;

CREATE TABLE conexos_import_linhas (
  import_id          NVARCHAR(40)  NOT NULL,
  linha              INT           NOT NULL,
  conexo_id          NVARCHAR(150) NULL,
  produto            NVARCHAR(400) NULL,
  participante       NVARCHAR(400) NULL,
  origem_despesa     NVARCHAR(200) NULL,
  funcao             NVARCHAR(200) NULL,
  empresa_contratada NVARCHAR(400) NULL,
  participante_chave NVARCHAR(400) NULL,
  empresa_chave      NVARCHAR(400) NULL,
  celulas            NVARCHAR(MAX) NOT NULL,
  -- Ids RESOLVIDOS: a resolução (casar ou criar produto/pessoa/contrato/função)
  -- é procedural e depende da ordem das linhas, então roda uma vez, em lotes,
  -- com apenas os mapas pequenos em memória. Gravados aqui, a inserção dos
  -- conexos vira um INSERT ... SELECT desta tabela — nenhuma das centenas de
  -- milhares de linhas passa pela memória do servidor.
  r_produto_id       NVARCHAR(150) NULL,
  r_pessoa_id        NVARCHAR(150) NULL,
  r_empresa_id       NVARCHAR(150) NULL,
  r_contrato_sa_id   NVARCHAR(150) NULL,
  r_funcao_id        NVARCHAR(150) NULL,
  r_elenco_item_id   NVARCHAR(150) NULL,
  r_licenciamento_id NVARCHAR(150) NULL,
  r_reexibicao_id    NVARCHAR(150) NULL,
  r_conexo_id        NVARCHAR(150) NULL,
  r_campos           NVARCHAR(MAX) NULL,
  r_origem           NVARCHAR(20)  NULL,
  CONSTRAINT pk_conexos_import_linhas PRIMARY KEY (import_id, linha),
  CONSTRAINT fk_conexos_import_linhas FOREIGN KEY (import_id)
    REFERENCES conexos_import (id) ON DELETE CASCADE
);
CREATE INDEX ix_cil_produto      ON conexos_import_linhas (import_id, produto);
CREATE INDEX ix_cil_participante ON conexos_import_linhas (import_id, participante_chave);
CREATE INDEX ix_cil_empresa      ON conexos_import_linhas (import_id, empresa_chave);
CREATE INDEX ix_cil_conexo       ON conexos_import_linhas (import_id, conexo_id);

/* Mapa chave→id da resolução (pessoa por chave de dedup, produto por título…).
   Fica no banco para os ids voltarem às linhas com um único UPDATE ... FROM. */
CREATE TABLE conexos_import_mapa (
  import_id NVARCHAR(40)  NOT NULL,
  tipo      NVARCHAR(30)  NOT NULL,
  chave     NVARCHAR(350) NOT NULL,
  valor     NVARCHAR(150) NOT NULL,
  CONSTRAINT pk_conexos_import_mapa PRIMARY KEY (import_id, tipo, chave),
  CONSTRAINT fk_conexos_import_mapa FOREIGN KEY (import_id)
    REFERENCES conexos_import (id) ON DELETE CASCADE
);
-- Busca pelo valor ("o conexo X foi criado por esta carga?"). Migração 047.
CREATE INDEX ix_conexos_import_mapa_valor ON conexos_import_mapa (import_id, tipo, valor);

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
CREATE INDEX ix_cip_import ON conexos_import_pendencias (import_id, linha);

/* Rastro das ATUALIZAÇÕES (linhas com ID de conexo preenchido) — a única etapa
   que altera dado existente. Um registro por CAMPO alterado, com o valor
   anterior e o novo em JSON (preserva número x texto x nulo).

   DE PROPÓSITO sem FK para `conexos_import`: o desfazer apaga o cabeçalho da
   importação, e o rastro precisa sobreviver a isso — é justamente o que permite
   restaurar. `import_id` é só escopo de consulta.
   Ver migrations/003-import-alteracoes.sql. */
CREATE TABLE conexos_import_alteracoes (
  id             BIGINT IDENTITY(1,1) NOT NULL
                   CONSTRAINT pk_conexos_import_alteracoes PRIMARY KEY,
  import_id      NVARCHAR(40)   NOT NULL,
  linha          INT            NOT NULL,
  entidade       NVARCHAR(30)   NOT NULL,  -- conexo | produto | contratoSa | …
  tabela         NVARCHAR(60)   NOT NULL,
  registro_id    NVARCHAR(150)  NOT NULL,
  campo          NVARCHAR(80)   NOT NULL,  -- coluna física
  valor_anterior NVARCHAR(MAX)  NULL,      -- JSON
  valor_novo     NVARCHAR(MAX)  NULL,      -- JSON
  criado_em      DATETIMEOFFSET NOT NULL
                   CONSTRAINT df_conexos_import_alteracoes_criado DEFAULT SYSDATETIMEOFFSET()
);
-- Desfazer varre por importação em ordem de gravação: o PRIMEIRO registro de
-- cada (tabela, registro_id, campo) carrega o valor original.
CREATE INDEX ix_cia_import   ON conexos_import_alteracoes (import_id, id);
CREATE INDEX ix_cia_registro ON conexos_import_alteracoes (tabela, registro_id, campo);


/* Registro de erros inesperados do servidor (e alertas), consultado em
   Administração › Erros. Ver migrations/032-erros-sistema.sql e 033. */
CREATE TABLE erros_sistema (
  id        BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT pk_erros_sistema PRIMARY KEY,
  quando    DATETIMEOFFSET NOT NULL CONSTRAINT df_erros_sistema_quando DEFAULT SYSDATETIMEOFFSET(),
  origem    NVARCHAR(200)  NOT NULL,
  mensagem  NVARCHAR(2000) NOT NULL,
  detalhe   NVARCHAR(MAX)  NULL,
  usuario   NVARCHAR(200)  NULL,
  contexto  NVARCHAR(MAX)  NULL,
  -- 'alerta': aconteceu, mas com ressalva (ex.: backup gravado e não conferido). Migração 033.
  nivel     VARCHAR(10)    NOT NULL CONSTRAINT df_erros_sistema_nivel DEFAULT 'erro'
            CONSTRAINT ck_erros_sistema_nivel CHECK (nivel IN ('erro', 'alerta'))
);
CREATE INDEX ix_erros_sistema_quando ON erros_sistema (quando DESC);
CREATE INDEX ix_erros_sistema_grupo ON erros_sistema (nivel, origem, quando DESC);


/* Histórico de inativação e reativação de usuários, cada uma com o motivo.
   Usuário não é excluído: é inativado. Ver migrations/035. */
CREATE TABLE usuarios_historico_status (
  id             BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT pk_usuarios_historico_status PRIMARY KEY,
  usuario_id     NVARCHAR(150)  NOT NULL,
  acao           VARCHAR(12)    NOT NULL
                   CONSTRAINT ck_usuarios_historico_status_acao CHECK (acao IN ('inativacao', 'reativacao')),
  motivo         NVARCHAR(1000) NOT NULL,
  feito_por_id   NVARCHAR(150)  NULL,
  feito_por_nome NVARCHAR(450)  NOT NULL,
  feito_em       DATETIMEOFFSET NOT NULL
                   CONSTRAINT df_usuarios_historico_status_em DEFAULT SYSDATETIMEOFFSET(),
  CONSTRAINT fk_usuarios_historico_status_usuario FOREIGN KEY (usuario_id)
    REFERENCES managed_users (id) ON DELETE CASCADE
);
CREATE INDEX ix_usuarios_historico_status_usuario
  ON usuarios_historico_status (usuario_id, feito_em DESC);


/* Troca do participante de UM conexo (cessão, herança, correção), sem mexer no
   cadastro. Uma linha por conexo trocado; nunca editada. Ver migrations/037. */
CREATE TABLE conexos_trocas_participante (
  id                 BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT pk_conexos_trocas_participante PRIMARY KEY,
  conexo_id          NVARCHAR(150)  NOT NULL,
  pessoa_anterior_id NVARCHAR(150)  NULL,
  pessoa_nova_id     NVARCHAR(150)  NOT NULL,
  motivo             NVARCHAR(30)   NOT NULL,  -- CESSAO | HERANCA | CORRECAO | OUTRO | IMPORTACAO
  descricao          NVARCHAR(500)  NULL,
  canal              NVARCHAR(20)   NOT NULL,  -- GRADE | IMPORTACAO | REGERACAO | REGRA
  lote               NVARCHAR(60)   NULL,
  import_id          NVARCHAR(150)  NULL,
  usuario            NVARCHAR(150)  NOT NULL,
  usuario_nome       NVARCHAR(300)  NULL,
  criado_em          DATETIMEOFFSET NOT NULL CONSTRAINT df_conexos_trocas_criado DEFAULT SYSDATETIMEOFFSET(),
  alvo               NVARCHAR(20)   NOT NULL CONSTRAINT df_conexos_trocas_alvo DEFAULT 'PARTICIPANTE'
);
CREATE INDEX ix_trocas_conexo ON conexos_trocas_participante (conexo_id, id);
CREATE INDEX ix_trocas_import ON conexos_trocas_participante (import_id) WHERE import_id IS NOT NULL;

/* "Vale também para os conexos futuros" de uma troca. Ver migrations/037. */
CREATE TABLE regras_troca_participante (
  id                 NVARCHAR(60)   NOT NULL CONSTRAINT pk_regras_troca_participante PRIMARY KEY,
  produto_id         NVARCHAR(150)  NOT NULL,
  pessoa_original_id NVARCHAR(150)  NOT NULL,
  pessoa_nova_id     NVARCHAR(150)  NOT NULL,
  motivo             NVARCHAR(30)   NOT NULL,
  descricao          NVARCHAR(500)  NULL,
  criado_por         NVARCHAR(150)  NOT NULL,
  criado_por_nome    NVARCHAR(300)  NULL,
  criado_em          DATETIMEOFFSET NOT NULL CONSTRAINT df_regras_troca_criado DEFAULT SYSDATETIMEOFFSET(),
  encerrada_em       DATETIMEOFFSET NULL,
  encerrada_por      NVARCHAR(150)  NULL,
  alvo               NVARCHAR(20)   NOT NULL CONSTRAINT df_regras_troca_alvo DEFAULT 'PARTICIPANTE'
);
CREATE INDEX ix_regras_troca_produto ON regras_troca_participante (produto_id, pessoa_original_id)
  WHERE encerrada_em IS NULL;

COMMIT TRANSACTION;
