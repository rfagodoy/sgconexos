/* ============================================================================
   Migração 048 — visão padrão "Todos os itens" da grade de Conexos (1.4.19)
   ----------------------------------------------------------------------------
   A ordem das colunas que o cliente montou na homologação (QAS), na visão
   "Todos os itens": 77 colunas à mostra, 27 ocultas, ID, Obra e
   Participante fixas. Numa instalação nova (ou que ainda não tenha a visão), a
   grade já abre assim, sem ninguém configurar de novo.

   O JSON abaixo é gerado de `src/lib/conexos/layout-padrao.ts` — o mesmo
   layout que a tela usa quando não há visão nenhuma. `layout-padrao.test.ts`
   confere que os dois não se separaram.

   - Não existe visão com esse nome: cria, como padrão se ainda não houver uma.
   - Já existe (a da QAS): não mexe no layout dela; só a marca como padrão se
     nenhuma outra for.
   Uma visão padrão escolhida por um administrador nunca é trocada.

   IDEMPOTENTE.
   ============================================================================ */

DECLARE @nome NVARCHAR(200) = N'Todos os itens';
DECLARE @config NVARCHAR(MAX) = N'{"filters":{},"visibleCols":{"id":true,"orcamento":true,"produto":true,"numeroCapitulos":true,"dataInicioGravacao":true,"dataFimGravacao":true,"dataInicioExibicao":true,"dataFimExibicao":true,"origemDespesa":true,"ordem":true,"origemUnificada":true,"contratoVendaNumeroSUse":true,"territorioExibicao":true,"dataBaseAtualizacao":true,"numeroContratoSUse":true,"numeroContrato":true,"dataAssinatura":true,"participante":true,"participanteCpf":true,"participanteDataNascimento":true,"participanteEmail":true,"participanteFalecido":true,"funcao":true,"aplicacaoInicio":true,"aplicacaoTermino":true,"totalMediaAplicacaoPeriodo":true,"totalPagarReexibicao":true,"totalPagarVenda":true,"variacao":true,"valorAtualizadoReexibicao":true,"valorAtualizadoVenda":true,"dcOriginal":true,"dcPagos":true,"dcEmAberto":true,"situacao":true,"tipoSolicitacao":true,"contratada":true,"contratadaCpf":true,"contratadaCnpj":true,"contratadaCodigoSap":true,"contratadaNumeroIdentificacao":true,"observacoes":true,"contratoVendaInstrumento":true,"totalPagoElenco":true,"contratadaEmail":true,"contratante":true,"dataReexibicao":true,"contratoVendaVendaBruta":true,"moeda":true,"contratoVendaDeducoes":true,"valorLiquidoRepasse":true,"contratoVendaTaxaConversao":true,"valorBrutoReais":true,"percCalculado":true,"contratoVendaPercVenda":true,"contratoSaPercReexibicao":true,"valorPagarVendaElenco":true,"mediaUltimas12":true,"valorPagarReexibicao":true,"valorPagarReexibicaoMedia":true,"contratoSaPercReexibicaoParcial":true,"valorRetribuicaoMensal":true,"valorPagarReexibicaoParcial":true,"contratoSaIndice":true,"valorVariacaoReexibicao":true,"valorPagarVendaDirCriacao":true,"valorVariacaoVenda":true,"considerarFuncao":true,"capitulosReexibidos":true,"cf:id_data_de_solicitacao":true,"cf:doc_de_pagamento_compensacao":true,"cf:n_considerar_linha_para_novas_entradas":true,"cf:base_de_calculo_correta_para_reprise":true,"cf:correta_de_d_c_que_deve_ser_considerada_para_futuros_eventos":true,"cf:id_numero_ap":true,"contratadaOriginal":true,"participanteOriginal":true,"tipoObra":false,"contratoSaTipo":false,"interveniente":false,"contratoSaInicioVigencia":false,"contratoSaTerminoVigencia":false,"contratoSaPais":false,"contratoSaObservacoes":false,"contratadaTipoCadastro":false,"contratadaDataNascimento":false,"contratadaFalecido":false,"contratadaTelefoneCelular":false,"contratadaTelefoneFixo":false,"participanteTipoCadastro":false,"participanteCnpj":false,"participanteNumeroIdentificacao":false,"participanteCodigoSap":false,"participanteTelefoneCelular":false,"participanteTelefoneFixo":false,"dataBase":false,"tipoParticipacao":false,"papel":false,"contratoVendaTipo":false,"contratoVendaInicioVigencia":false,"contratoVendaTerminoVigencia":false,"contratoVendaPais":false,"contratoVendaPercVendaParcial":false,"contratoVendaObservacoes":false},"colOrder":{"orcamento":1,"produto":2,"numeroCapitulos":3,"dataInicioGravacao":4,"dataFimGravacao":5,"dataInicioExibicao":6,"dataFimExibicao":7,"origemDespesa":8,"ordem":9,"origemUnificada":10,"contratoVendaNumeroSUse":11,"territorioExibicao":12,"dataBaseAtualizacao":13,"numeroContratoSUse":14,"numeroContrato":15,"dataAssinatura":16,"participante":17,"participanteCpf":18,"participanteDataNascimento":19,"participanteEmail":20,"participanteFalecido":21,"funcao":22,"aplicacaoInicio":23,"aplicacaoTermino":24,"totalMediaAplicacaoPeriodo":25,"totalPagarReexibicao":26,"totalPagarVenda":27,"variacao":28,"valorAtualizadoReexibicao":29,"valorAtualizadoVenda":30,"dcOriginal":31,"dcPagos":32,"dcEmAberto":33,"situacao":34,"tipoSolicitacao":35,"contratada":36,"contratadaCpf":37,"contratadaCnpj":38,"contratadaCodigoSap":39,"contratadaNumeroIdentificacao":40,"observacoes":41,"contratoVendaInstrumento":42,"totalPagoElenco":43,"contratadaEmail":44,"contratante":45,"dataReexibicao":46,"contratoVendaVendaBruta":47,"moeda":48,"contratoVendaDeducoes":49,"valorLiquidoRepasse":50,"contratoVendaTaxaConversao":51,"valorBrutoReais":52,"percCalculado":53,"contratoVendaPercVenda":54,"contratoSaPercReexibicao":55,"valorPagarVendaElenco":56,"mediaUltimas12":57,"valorPagarReexibicao":58,"valorPagarReexibicaoMedia":59,"contratoSaPercReexibicaoParcial":60,"valorRetribuicaoMensal":61,"valorPagarReexibicaoParcial":62,"contratoSaIndice":63,"valorVariacaoReexibicao":64,"valorPagarVendaDirCriacao":65,"valorVariacaoVenda":66,"considerarFuncao":67,"capitulosReexibidos":68,"cf:id_data_de_solicitacao":69,"cf:doc_de_pagamento_compensacao":70,"cf:n_considerar_linha_para_novas_entradas":71,"cf:base_de_calculo_correta_para_reprise":72,"cf:correta_de_d_c_que_deve_ser_considerada_para_futuros_eventos":73,"cf:id_numero_ap":74,"contratadaOriginal":75,"participanteOriginal":76},"colPinned":{"id":true,"produto":true,"participante":true},"larguras":{},"totalizadores":{}}';
DECLARE @temPadrao BIT =
  CASE WHEN EXISTS (SELECT 1 FROM visoes_sistema WHERE grid_id = N'conexos' AND padrao = 1)
       THEN 1 ELSE 0 END;

IF NOT EXISTS (SELECT 1 FROM visoes_sistema WHERE grid_id = N'conexos' AND nome = @nome)
BEGIN
  INSERT INTO visoes_sistema (id, grid_id, nome, config, padrao, ordem, criado_por)
  VALUES (
    N'vs-todos-os-itens', N'conexos', @nome, @config,
    CASE WHEN @temPadrao = 1 THEN 0 ELSE 1 END,
    (SELECT ISNULL(MAX(ordem), -1) + 1 FROM visoes_sistema WHERE grid_id = N'conexos'),
    NULL
  );
END
ELSE IF @temPadrao = 0
BEGIN
  UPDATE visoes_sistema SET padrao = 1
   WHERE id = (SELECT TOP (1) id FROM visoes_sistema
                WHERE grid_id = N'conexos' AND nome = @nome ORDER BY ordem, id);
END
GO
