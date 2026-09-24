/* ============================================================================
   Migração 016 — `conexos_import.trava_ate`: uma importação de cada vez
   ----------------------------------------------------------------------------
   Até aqui nada impedia duas pessoas de importarem ao mesmo tempo. Havia uma
   trava, mas só POR CARGA (`import-actions.ts`, o UPDATE condicional
   PRONTA → APLICANDO), que protege contra aplicar DUAS VEZES A MESMA carga —
   duas abas, ou clique mais retry de rede. Ela nada faz contra duas cargas
   DIFERENTES:

       14:30  Ana envia a planilha dela   → staging, status PRONTA
       14:31  Bruno envia a planilha dele → staging, status PRONTA
       14:33  Ana confirma   → grava 1.700 conexos
       14:35  Bruno confirma → grava por cima, sobre um resumo que ele viu
              calculado ANTES da carga da Ana: o que o diálogo dele prometeu
              como "inclusão" pode já existir, e as contagens que ele aprovou
              não descrevem mais o banco.

   Esta coluna é a trava GLOBAL. Quem a segura é a carga em andamento, e a
   regra de quem está travado é uma só:

       trava_ate IS NOT NULL AND trava_ate > SYSDATETIMEOFFSET()

   POR QUE UMA COLUNA E NÃO UMA TABELA DE TRAVA:

   A trava pertence a uma carga concreta — ela nasce com a carga, morre com
   ela e precisa dizer QUEM está importando e DESDE QUANDO para a mensagem na
   tela. `conexos_import` já tem `usuario`, `usuario_nome` e `criado_em`. Uma
   tabela à parte duplicaria isso e abriria a possibilidade de os dois
   registros discordarem.

   OS TRÊS VALORES QUE `trava_ate` ASSUME, E O QUE CADA UM SIGNIFICA:

     NULL ............ não trava. É o estado final feliz (APLICADA), o da
                       leitura que falhou (ERRO, que não tocou em dado nenhum)
                       e o de uma carga liberada pelo administrador.

     agora + 15 min .. trava RENOVÁVEL, e cobre a PAUSA HUMANA (LENDO/PRONTA).
                       A tela renova enquanto o diálogo de conferência está
                       aberto; se a aba morrer, o navegador fechar ou a máquina
                       desligar, ninguém renova e a trava cai sozinha em 15
                       minutos. Sem esse prazo, alguém que abre o diálogo e vai
                       almoçar trancaria o sistema até outra pessoa notar.

     9999-12-31 ...... trava que NÃO expira, para os estados de risco. Entra
                       quando a carga passa a APLICANDO e só sai quando a
                       aplicação termina bem (vira NULL) ou um administrador
                       libera.

   POR QUE APLICANDO TRAVA PARA SEMPRE, E NÃO POR 15 MINUTOS:

   A aplicação NÃO é transacional — as fases commitam em separado, e é por isso
   que existe o status ERRO_APLICACAO, cuja recuperação é o "Desfazer" da carga
   e não repetir a importação. Se a trava expirasse durante um APLICANDO, dois
   caminhos ruins se abririam: uma carga de 200 mil linhas leva ~27 minutos e
   perderia a trava no meio do próprio trabalho; e, num servidor que caiu, o
   APLICANDO que ficou para trás liberaria o sistema para uma carga nova gravar
   POR CIMA de dado pela metade. Prender e chamar o administrador é o
   comportamento certo nos dois casos.

   Como o prazo infinito é gravado na passagem para APLICANDO e nunca mais
   mexido, a aplicação também não precisa renovar nada enquanto roda.

   POR QUE AS CARGAS QUE JÁ EXISTEM NÃO TRAVAM NADA:

   A coluna nasce NULL, e NULL não trava. É de propósito: numa base que já
   rodou, há cargas antigas paradas em PRONTA (alguém fechou a aba sem
   cancelar) e possivelmente em ERRO_APLICACAO de meses atrás. Todas elas já
   foram resolvidas — ou ignoradas — antes desta regra existir, e não faria
   sentido a primeira coisa que o sistema faz depois da atualização ser
   trancar-se por causa delas.
   ============================================================================ */

IF NOT EXISTS (
  SELECT 1 FROM sys.columns
   WHERE object_id = OBJECT_ID('conexos_import') AND name = 'trava_ate'
)
BEGIN
  ALTER TABLE conexos_import ADD trava_ate DATETIMEOFFSET NULL;
END
GO

/* Índice filtrado: a consulta da trava roda em TODO envio de planilha e só se
   interessa pelas pouquíssimas linhas com trava viva. Sem o filtro, o índice
   carregaria também o histórico inteiro de cargas já aplicadas. Ele é ainda o
   que mantém estreito o bloqueio de faixa do `UPDLOCK, HOLDLOCK` usado na
   aquisição — sem índice, o SQL Server travaria a tabela toda a cada envio. */
IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
   WHERE object_id = OBJECT_ID('conexos_import') AND name = 'ix_conexos_import_trava'
)
BEGIN
  CREATE INDEX ix_conexos_import_trava
      ON conexos_import (trava_ate)
   WHERE trava_ate IS NOT NULL;
END
GO
