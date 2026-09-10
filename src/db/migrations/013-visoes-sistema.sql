/* ============================================================================
   Migração 013 — Visões do SISTEMA (nativas), além das visões de cada usuário
   ----------------------------------------------------------------------------
   Visão salva sempre foi 100% pessoal: mora em `user_preferences`, na chave
   `conexos:views:v1`, indexada pelo LOGIN de quem salvou. Quem monta um recorte
   bom da grade — quais colunas aparecem, em que filtro — não tem como oferecer
   esse recorte para o resto da equipe. Cada pessoa que entra pela primeira vez
   encara as 131 colunas e monta a sua do zero.

   É o mesmo defeito de fundo já corrigido em 011 para as COLUNAS de usuário: o
   que é do sistema estava guardado dentro de uma pessoa. Aqui a visão nativa
   ganha tabela própria, e continua valendo o que é legitimamente pessoal — as
   visões que cada um salva para si seguem em `user_preferences`, intocadas.

   `config` é o mesmo JSON que a visão pessoal já grava — `{ filters,
   visibleCols }` — de propósito: promover uma visão pessoal a nativa é copiar
   o JSON, e aplicar uma nativa passa pelo MESMO caminho de código que aplica
   uma pessoal. Sem segundo formato para manter em dia.

   `padrao = 1` marca a visão que é aplicada a quem ainda NÃO configurou colunas
   nenhuma. Não sobrescreve preferência de ninguém: assim que o usuário mexe na
   visibilidade de uma coluna, a configuração dele passa a valer e esta visão
   vira só mais uma opção no menu. No máximo uma por `grid_id` — a regra é
   aplicada no servidor (`definirVisaoPadrao` zera as demais na mesma
   transação), não por constraint, porque índice filtrado único devolveria erro
   de chave duplicada no meio da troca em vez de trocar.

   `grid_id` existe porque a grade de Conexos não é a única com visões salvas
   (ver `useTableViews`); hoje só 'conexos' é usado.

   Idempotente. A TABELA nasce junto no init.sql; o CONTEÚDO (a visão "Padrão")
   é populado aqui nos dois casos — promovendo a visão pessoal numa base que já
   rodava, ou a partir do literal congelado no fim do arquivo numa base nova.
   ============================================================================ */

IF OBJECT_ID('dbo.visoes_sistema', 'U') IS NULL
BEGIN
  CREATE TABLE visoes_sistema (
    id             NVARCHAR(40)   NOT NULL CONSTRAINT pk_visoes_sistema PRIMARY KEY,
    grid_id        NVARCHAR(100)  NOT NULL,
    nome           NVARCHAR(200)  NOT NULL,
    /* JSON `{ filters, visibleCols }` — mesmo formato da visão pessoal. */
    config         NVARCHAR(MAX)  NOT NULL,
    /* Aplicada a quem ainda não configurou colunas. Máx. 1 por grid_id. */
    padrao         BIT            NOT NULL CONSTRAINT df_visoes_sistema_padrao DEFAULT 0,
    ordem          INT            NOT NULL CONSTRAINT df_visoes_sistema_ordem DEFAULT 0,
    criado_em      DATETIMEOFFSET NOT NULL CONSTRAINT df_visoes_sistema_criado DEFAULT SYSDATETIMEOFFSET(),
    criado_por     NVARCHAR(200)  NULL,
    atualizado_em  DATETIMEOFFSET NULL,
    atualizado_por NVARCHAR(200)  NULL
  );
END
GO

/* Duas visões nativas com o mesmo nome na mesma grade seriam indistinguíveis
   no menu. O nome é a identidade visível — é ele que fica único. */
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'uq_visoes_sistema_grid_nome' AND object_id = OBJECT_ID('dbo.visoes_sistema'))
  CREATE UNIQUE INDEX uq_visoes_sistema_grid_nome ON visoes_sistema (grid_id, nome);
GO

/* ─── Promoção da visão "Padrão" que já existe ────────────────────────────────
   Esta base (e a do cliente, quando a visão for montada lá) já tem a visão
   "Padrão" salva na preferência de alguém. Ela é promovida aqui para não
   precisar ser remontada à mão coluna por coluna.

   Roda uma vez só (`IF NOT EXISTS`) e não apaga a visão pessoal de origem: a
   pessoa continua com a dela, e o sistema passa a ter a sua. Se houver mais de
   um usuário com uma visão "Padrão", vence a de menor `user_id` — desempate
   EXPLÍCITO, porque "a primeira que vier" sem ORDER BY é não-determinístico.

   `OPENJSON` exige SQL Server 2016+, que já é o piso do projeto. */

IF NOT EXISTS (SELECT 1 FROM visoes_sistema WHERE grid_id = 'conexos')
BEGIN
  WITH candidatas AS (
    SELECT
      j.nome,
      j.filters,
      j.visibleCols,
      ROW_NUMBER() OVER (ORDER BY up.user_id) AS rn
    FROM user_preferences up
    CROSS APPLY OPENJSON(up.value) WITH (
      nome        NVARCHAR(200) '$.nome',
      filters     NVARCHAR(MAX) '$.filters'     AS JSON,
      visibleCols NVARCHAR(MAX) '$.visibleCols' AS JSON
    ) j
    WHERE up.[key] = 'conexos:views:v1'
      AND ISJSON(up.value) = 1
      AND j.nome = N'Padrão'
      AND j.visibleCols IS NOT NULL
  )
  INSERT INTO visoes_sistema (id, grid_id, nome, config, padrao, ordem, criado_por)
  SELECT
    'vs-padrao-conexos',
    'conexos',
    nome,
    (SELECT
       JSON_QUERY(ISNULL(filters, '{}')) AS filters,
       JSON_QUERY(visibleCols)           AS visibleCols
     FOR JSON PATH, WITHOUT_ARRAY_WRAPPER),
    1,
    0,
    'migração 013'
  FROM candidatas
  WHERE rn = 1;
END
GO

/* ─── Base NOVA: a visão nativa vem congelada aqui ────────────────────────────
   O bloco acima só tem o que promover numa base que JÁ vinha sendo usada. Numa
   instalação nova não existe visão pessoal nenhuma, e a tabela ficaria vazia —
   o cliente abriria a grade com as 104 colunas, que é exatamente o problema que
   a visão nativa existe para resolver.

   É o mesmo motivo pelo qual `seed-config.sql` existe: instalação nova subia com
   os Cadastros vazios porque o seed só rodava em desenvolvimento.

   O literal abaixo é a visão "Padrão" montada em desenvolvimento. Ela é ponto de
   PARTIDA, não regra: o cliente ajusta na grade e republica pela Administração
   (aba Visões), e este INSERT nunca mais roda — a migration é registrada em
   `schema_migrations` e o `IF NOT EXISTS` protege de qualquer forma.

   Chaves que não correspondem a coluna existente são simplesmente ignoradas na
   hora de montar a grade, então o literal envelhecer não quebra nada. */

IF NOT EXISTS (SELECT 1 FROM visoes_sistema WHERE grid_id = 'conexos')
BEGIN
  INSERT INTO visoes_sistema (id, grid_id, nome, config, padrao, ordem, criado_por)
  VALUES (
    'vs-padrao-conexos',
    'conexos',
    N'Padrão',
    N'{"filters":{},"visibleCols":{"aplicacaoInicio":true,"aplicacaoTermino":true,"capitulosRe'
  + N'exibidos":true,"cliente":true,"considerarFuncao":true,"contratada":true,"contratante":tr'
  + N'ue,"contratoInicioVigencia":true,"contratoObservacoes":true,"contratoSaDataAssinatura":t'
  + N'rue,"contratoSaIndice":true,"contratoSaInicioVigencia":false,"contratoSaMoeda":false,"co'
  + N'ntratoSaObservacoes":false,"contratoSaPais":false,"contratoSaPercReexibicao":true,"contr'
  + N'atoSaPercReexibicaoParcial":true,"contratoSaTerminoVigencia":false,"contratoSaTipo":fals'
  + N'e,"contratoTerminoVigencia":true,"contratoVendaDataAssinatura":true,"contratoVendaDeduco'
  + N'es":true,"contratoVendaIndice":true,"contratoVendaInicioVigencia":false,"contratoVendaIn'
  + N'strumento":true,"contratoVendaMoeda":true,"contratoVendaNumero":true,"contratoVendaNumer'
  + N'oSUse":true,"contratoVendaObservacoes":false,"contratoVendaPais":false,"contratoVendaPer'
  + N'cSobreVenda":true,"contratoVendaPercVenda":true,"contratoVendaPercVendaParcial":false,"c'
  + N'ontratoVendaTaxaConversao":true,"contratoVendaTerminoVigencia":false,"contratoVendaTipo"'
  + N':false,"contratoVendaValorBruto":true,"contratoVendaValorLiquido":true,"contratoVendaVen'
  + N'daBruta":true,"dataAssinatura":true,"dataBase":true,"dataBaseAtualizacao":false,"dataFim'
  + N'Exibicao":true,"dataFimGravacao":true,"dataInicioExibicao":true,"dataInicioGravacao":tru'
  + N'e,"dataReexibicao":true,"dcEmAberto":true,"dcOriginal":true,"dcPagos":true,"descritivoOr'
  + N'camento":true,"empresaContratada":false,"empresaContratadaCnpj":true,"empresaContratadaC'
  + N'odigoSap":true,"empresaContratadaCpf":true,"empresaContratadaDataNascimento":false,"empr'
  + N'esaContratadaEmail":false,"empresaContratadaFalecido":false,"empresaContratadaNumeroIden'
  + N'tificacao":false,"empresaContratadaTelefoneCelular":false,"empresaContratadaTelefoneFixo'
  + N'":false,"empresaContratadaTipoCadastro":false,"formaParticipacao":true,"funcao":true,"in'
  + N'diceReajuste":true,"interveniente":false,"licenciamentoDataBase":true,"licenciamentoObse'
  + N'rvacoes":true,"licenciamentoOrcamento":true,"licenciamentoOrdem":true,"mediaUltimas12":t'
  + N'rue,"moeda":true,"numeroCapitulos":true,"numeroContrato":true,"numeroContratoSUse":true,'
  + N'"orcamento":true,"ordem":true,"origemDespesa":true,"origemLabel":true,"origemUnificada":'
  + N'true,"paisOrigem":true,"papel":false,"participante":true,"participanteCnpj":false,"parti'
  + N'cipanteCodigoSap":false,"participanteCpf":true,"participanteDataNascimento":true,"partic'
  + N'ipanteEmail":true,"participanteFalecido":true,"participanteNumeroIdentificacao":false,"p'
  + N'articipanteTelefoneCelular":false,"participanteTelefoneFixo":false,"participanteTipoCada'
  + N'stro":false,"percCalculado":true,"percSobreReexibicao":true,"percSobreReexibicaoParcial"'
  + N':true,"pessoaCodigoSap":true,"pessoaDataNascimento":true,"pessoaDocumento":true,"pessoaE'
  + N'mail":true,"pessoaTelefone":true,"pessoaTipoCadastro":true,"produto":true,"reexibicaoCan'
  + N'al":true,"reexibicaoDataBase":true,"reexibicaoHorario":true,"reexibicaoObservacoes":true'
  + N',"reexibicaoOrcamento":true,"reexibicaoOrdem":true,"situacao":true,"territorioExibicao":'
  + N'true,"tipoObra":true,"tipoParticipacao":false,"tipoSolicitacao":true,"totalMediaAplicaca'
  + N'oPeriodo":true,"totalPagarReexibicao":true,"totalPagarVenda":true,"totalPagoElenco":true'
  + N',"valorAtualizadoReexibicao":true,"valorAtualizadoVenda":true,"valorBrutoReais":false,"v'
  + N'alorLiquidoRepasse":false,"valorPagarReexibicao":true,"valorPagarReexibicaoMedia":true,"'
  + N'valorPagarReexibicaoParcial":true,"valorPagarVendaDirCriacao":true,"valorPagarVendaElenc'
  + N'o":true,"valorRetribuicaoMensal":true,"valorVariacaoReexibicao":true,"valorVariacaoVenda'
  + N'":true,"variacao":true}}',
    1,
    0,
    'migração 013'
  );
END
GO
