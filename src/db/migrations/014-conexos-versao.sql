/* ============================================================================
   Migração 014 — `conexos.atualizado_em`: a versão da linha
   ----------------------------------------------------------------------------
   Até aqui, gravar uma célula era:

       update conexos set <campo> = @valor where id = @id

   Sem nenhuma condição sobre o ESTADO que quem editou tinha lido. Duas pessoas
   mexendo na mesma célula ao mesmo tempo produziam isto:

       10:00:00  Ana abre a célula e lê "R$ 100,00"
       10:00:04  Bruno abre a MESMA célula e lê "R$ 100,00"
       10:00:12  Ana grava "R$ 210,00"   → passa
       10:00:19  Bruno grava "R$ 150,00" → passa, POR CIMA

   O valor da Ana desaparece sem um aviso em lugar nenhum. Nem ela nem o Bruno
   ficam sabendo. O único vestígio é o `conexos_audit`, que guarda as duas
   edições — mas ele é registro histórico, não impede nada, e ninguém o consulta
   antes de confiar no número da tela.

   Com esta coluna a gravação passa a ser CONDICIONAL: o cliente manda junto a
   versão que leu, e o UPDATE só acontece se a linha ainda estiver nela. Zero
   linhas afetadas quer dizer "alguém chegou antes" — e aí a tela avisa e mostra
   o valor novo, em vez de apagar o trabalho do outro em silêncio.

   POR QUE `DATETIMEOFFSET` E NÃO `ROWVERSION`:

   `rowversion` seria o instrumento clássico e se atualiza sozinho. Fica de
   fora por dois motivos concretos deste projeto:

     • ele volta do driver como BUFFER de 8 bytes, e a linha da grade viaja
       como array de `string | number | boolean | null` (ver `pagina.ts`).
       Um binário ali obrigaria a converter para hex nos dois lados;
     • a importação grava em LOTE, com `MERGE`/`INSERT` de milhares de linhas.
       `rowversion` muda a cada toque, inclusive nos que não mudam valor
       nenhum, e o custo de mantê-lo não traz vantagem aqui.

   `DATETIMEOFFSET` atravessa como texto ISO, que é o que a grade já sabe levar,
   e ainda diz QUANDO a linha mudou — informação útil por si.

   🔴 A PRECISÃO É `(3)`, E ISSO NÃO É DETALHE.

   `DATETIMEOFFSET` sem argumento guarda 7 casas decimais (100 ns). O `Date` do
   JavaScript guarda 3 (milissegundo). A versão faz esta viagem:

       SQL → driver → Date → JSON (ISO com 3 casas) → tela → volta ao SQL

   e as 4 casas de baixo são cortadas no primeiro passo. A comparação
   `atualizado_em = @versao` então NUNCA casaria: toda gravação viraria conflito,
   e a tela recusaria tudo dizendo que outra pessoa editou. Com `(3)` o que o
   SQL guarda é exatamente o que o JavaScript sabe representar, e a ida e volta
   é exata.

   Milissegundo é folgado para o que a coluna faz: ela arbitra duas pessoas
   digitando, não uma corrida entre processos.

   ⚠️ ELA NÃO SE ATUALIZA SOZINHA. Não há trigger de propósito: trigger em
   tabela de 200 mil linhas que recebe importação em lote é exatamente o tipo de
   coisa que faz uma carga de 27 minutos virar uma de duas horas. Quem grava é
   quem atualiza — hoje, `updateConexoFields`.

   Consequência que vale saber: a importação e o recálculo do RF007 NÃO mexem
   nesta coluna. Isso é deliberado. A coluna existe para arbitrar edição
   MANUAL concorrente de célula, que é onde duas pessoas se encontram. Uma
   importação que passa por cima do que alguém digitou é outro problema, e tem
   outro remédio (a conferência prévia e o desfazer da Auditoria).

   O valor inicial é `criado_em`, e não "agora": a linha não foi editada nesta
   migração, e datar todas com a data do deploy faria a coluna mentir no
   primeiro dia.

   Idempotente. Instalação nova já vem pronta pelo init.sql.
   ============================================================================ */

IF COL_LENGTH('dbo.conexos', 'atualizado_em') IS NULL
BEGIN
  ALTER TABLE conexos
    ADD atualizado_em DATETIMEOFFSET(3) NULL;
END
GO

/* Em passo separado: o SQL Server só enxerga a coluna nova depois do lote. */
UPDATE conexos
   SET atualizado_em = criado_em
 WHERE atualizado_em IS NULL;
GO

/* Só agora vira NOT NULL — com a tabela já preenchida, não há linha a recusar. */
IF EXISTS (
  SELECT 1 FROM sys.columns
   WHERE object_id = OBJECT_ID('dbo.conexos')
     AND name = 'atualizado_em'
     AND is_nullable = 1
)
BEGIN
  ALTER TABLE conexos
    ALTER COLUMN atualizado_em DATETIMEOFFSET(3) NOT NULL;
END
GO

IF NOT EXISTS (
  SELECT 1 FROM sys.default_constraints WHERE name = 'df_conexos_atualizado'
)
BEGIN
  ALTER TABLE conexos
    ADD CONSTRAINT df_conexos_atualizado DEFAULT SYSDATETIMEOFFSET() FOR atualizado_em;
END
GO
