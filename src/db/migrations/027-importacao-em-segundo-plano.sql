/* ============================================================================
   Migração 027 — Importação aplicada em segundo plano, e staging limpo
   ----------------------------------------------------------------------------
   1. `andamento` e `resultado` em `conexos_import` (1.1.13).

      Até a 1.1.12 a aplicação rodava DENTRO da requisição do botão
      "Importar": 150 mil linhas são ~20 min com a tela parada, e uma carga
      de atualização desse tamanho (~2 h) passava do `proxy_read_timeout` de
      1 h do nginx — a gravação seguia, mas a tela recebia 504. Agora o botão
      só dispara; a aplicação grava aqui em que fase está (`andamento`) e, no
      fim, o que fez (`resultado`, JSON), e a tela acompanha por consulta.

   2. Limpeza do staging de cargas que já terminaram.

      `conexos_import_linhas` guarda a planilha inteira (as células em JSON)
      e nunca era apagado: ~15 MB a cada 10 mil linhas, carga após carga.
      Depois de aplicada, a carga não precisa mais dele — o Desfazer usa só
      `conexos_import_mapa` e `conexos_import_alteracoes`, e a linha de
      `conexos_import` continua. Daqui em diante a aplicação apaga o staging
      ao terminar bem; esta migração apaga o que ficou para trás:
        - cargas APLICADAS;
        - cargas com erro de LEITURA (ERRO), que não podem ser aplicadas;
        - leituras (LENDO) abandonadas há mais de um dia.
      PRONTA, APLICANDO e ERRO_APLICACAO ficam: a primeira ainda pode ser
      conferida e aplicada, e as duas últimas são caso de investigação.

      Apaga em blocos para não inchar o log de transações numa base grande.

   IDEMPOTENTE.
   ============================================================================ */

IF COL_LENGTH('conexos_import', 'andamento') IS NULL
  ALTER TABLE conexos_import ADD andamento NVARCHAR(400) NULL;
GO
IF COL_LENGTH('conexos_import', 'resultado') IS NULL
  ALTER TABLE conexos_import ADD resultado NVARCHAR(MAX) NULL;
GO

DECLARE @n INT = 1;
WHILE @n > 0
BEGIN
  DELETE TOP (20000) l
    FROM conexos_import_linhas l
    JOIN conexos_import i ON i.id = l.import_id
   WHERE i.status IN ('APLICADA', 'ERRO')
      OR (i.status = 'LENDO' AND i.criado_em < DATEADD(DAY, -1, SYSDATETIMEOFFSET()));
  SET @n = @@ROWCOUNT;
END
GO
