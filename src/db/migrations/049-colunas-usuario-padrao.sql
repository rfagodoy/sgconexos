/* ============================================================================
   Migração 049 — colunas de usuário da homologação (1.4.19)
   ----------------------------------------------------------------------------
   As 6 colunas de usuário que a visão padrão "Todos os itens" (migração 048)
   usa, com a mesma definição da homologação (QAS): nome técnico, rótulo, tipo
   e tamanho. Todas de "Manutenção de Conexos". A lista vem de
   `COLUNAS_USUARIO_PADRAO` em src/lib/conexos/layout-padrao.ts.

   Só cria a que FALTA (pelo nome técnico). Uma que já exista — criada à mão,
   ou a própria QAS — fica como está: rótulo e tamanho podem ter sido mudados
   lá de propósito, e o tipo não pode mudar com dado gravado.

   Se a base já tem valores numa coluna de TEXTO que está sendo criada agora
   (de uma carga anterior), a busca global precisa refazer: a migração deixa o
   pedido, e o servidor refaz em segundo plano no primeiro acesso, como na 038.

   IDEMPOTENTE.
   ============================================================================ */

DECLARE @colunas TABLE (
  nome_tecnico NVARCHAR(150) NOT NULL,
  rotulo       NVARCHAR(450) NOT NULL,
  tipo         NVARCHAR(30)  NOT NULL,
  tamanho_max  INT           NULL
);
INSERT INTO @colunas (nome_tecnico, rotulo, tipo, tamanho_max) VALUES
  (N'id_data_de_solicitacao', N'Data de Solicitação', N'data', NULL),
  (N'doc_de_pagamento_compensacao', N'Doc de pagamento/Compensação', N'texto', 20),
  (N'n_considerar_linha_para_novas_entradas', N'Ñ Considerar linha para novas entradas', N'texto', 255),
  (N'base_de_calculo_correta_para_reprise', N'Base de cálculo correta para reprise', N'texto', 255),
  (N'correta_de_d_c_que_deve_ser_considerada_para_futuros_eventos', N'% correta de D.C. que deve ser considerada para futuros eventos', N'texto', 255),
  (N'id_numero_ap', N'ID_:Número AP', N'numero', 255);

DECLARE @criadas TABLE (nome_tecnico NVARCHAR(150) NOT NULL, tipo NVARCHAR(30) NOT NULL);

INSERT INTO conexos_colunas_usuario
  (id, nome_tecnico, rotulo, tipo, tamanho_max, entidade, opcoes, criado_em, criado_por)
OUTPUT inserted.nome_tecnico, inserted.tipo INTO @criadas
SELECT N'cu-' + c.nome_tecnico, c.nome_tecnico, c.rotulo, c.tipo, c.tamanho_max,
       N'MANUTENCAO_CONEXOS', NULL, SYSDATETIMEOFFSET(), N'Migração 049 (1.4.19)'
  FROM @colunas c
 WHERE NOT EXISTS (SELECT 1 FROM conexos_colunas_usuario u WHERE u.nome_tecnico = c.nome_tecnico);

IF OBJECT_ID('dbo.recalculos_pendentes', 'U') IS NOT NULL
   AND EXISTS (
     SELECT 1 FROM @criadas k
      WHERE k.tipo = N'texto'
        AND EXISTS (SELECT 1 FROM conexos x
                     WHERE JSON_VALUE(x.custom_fields, N'$."' + k.nome_tecnico + N'"') IS NOT NULL)
   )
   AND NOT EXISTS (SELECT 1 FROM recalculos_pendentes
                    WHERE motivo = N'1.4.19 - colunas de usuario da homologacao')
  INSERT INTO recalculos_pendentes (motivo) VALUES (N'1.4.19 - colunas de usuario da homologacao');
GO
