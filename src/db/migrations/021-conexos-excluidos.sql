/* ============================================================================
   Migração 021 — numeração dos conexos: `conexos_excluidos` e sequence sem cache
   ----------------------------------------------------------------------------
   A REGRA (Rafael, 03/10/2026):

     • o ID de um conexo EXCLUÍDO nunca volta a ser usado;
     • o ID de um conexo cuja importação foi DESFEITA volta a ser usado — desfazer
       não é excluir, é como se a carga não tivesse acontecido;
     • a próxima inclusão (importação sem ID) continua do último ID da tela + 1.

   Até a 1.1.6 a numeração vinha só da SEQUENCE, que nunca recua: todo número
   que ela entregava ficava gasto, mesmo que o conexo nunca chegasse a existir
   (carga desfeita, carga que falhou no meio) — e a importação seguinte pulava
   esses números. Agora a importação ALINHA a sequence com o piso real antes de
   numerar (ver `src/lib/conexos/sequencia-ids.ts`), e o piso precisa saber quais
   números pertenceram a conexos excluídos. É o que esta tabela guarda.

   Quem grava aqui: a exclusão de conexos na tela e a regeração de conexos de um
   produto (que apaga os antigos e cria outros). O DESFAZER da importação NÃO
   grava — é justamente o caso que deve reaproveitar.

   ⚠️ O que esta migração NÃO sabe: os conexos excluídos ANTES dela. Não havia
   registro, e o buraco entre o maior ID e a sequence mistura exclusão, carga
   desfeita e salto de cache, sem como separar. Um conexo excluído antes desta
   versão, se era o último da lista, pode ter o número reaproveitado uma vez.

   NO CACHE: com cache (o padrão), o SQL Server guarda números em memória e, ao
   reiniciar sem desligar limpo (queda, atualização do Windows, `docker stop`),
   perde os não usados — a numeração saltava até ~50 sem ninguém ter feito nada.
   O custo é uma escrita a cada reserva, e a reserva é uma por carga.
   ============================================================================ */

IF OBJECT_ID('dbo.conexos_excluidos', 'U') IS NULL
BEGIN
  CREATE TABLE conexos_excluidos (
    id           NVARCHAR(150)  NOT NULL,
    -- O id como número, para o MAX() do piso. NULL para id não numérico de
    -- carga antiga, que não disputa com a sequence.
    id_numerico  BIGINT         NULL,
    excluido_em  DATETIMEOFFSET NOT NULL
                 CONSTRAINT df_conexos_excluidos_em DEFAULT SYSDATETIMEOFFSET(),
    usuario      NVARCHAR(200)  NULL,
    -- EXCLUSAO (tela) ou REGERACAO (gerar conexos de um produto de novo).
    motivo       NVARCHAR(30)   NOT NULL
  );
  CREATE INDEX ix_conexos_excluidos_id ON conexos_excluidos (id);
  CREATE INDEX ix_conexos_excluidos_num ON conexos_excluidos (id_numerico);
END
GO

ALTER SEQUENCE conexos_id_seq NO CACHE;
GO
