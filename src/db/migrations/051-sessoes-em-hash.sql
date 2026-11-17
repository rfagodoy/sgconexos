/* ============================================================================
   Migração 051 — só o hash do token de sessão fica no banco (1.4.23)
   ----------------------------------------------------------------------------
   `sessions.token` guardava o token como ele vai no cookie do navegador. Quem
   lesse a tabela — num backup, numa cópia para homologação — podia usar uma
   sessão aberta como se fosse a pessoa.

   A partir da 1.4.23 o sistema grava e procura o SHA-256 do token, em
   hexadecimal (`hashDoToken`, em src/lib/auth/sessao.ts). Esta migração converte
   as sessões que estão abertas com a mesma conta, para ninguém precisar entrar
   de novo por causa da atualização.

   O token tem 86 caracteres (64 bytes em base64url) e o hash, 64: é por esse
   tamanho que se sabe o que ainda falta converter. O token só tem letras,
   números, "-" e "_", então o VARCHAR abaixo tem os mesmos bytes que o Node vê.

   IDEMPOTENTE: uma linha já convertida tem 64 caracteres e não entra de novo.

   Se o sistema voltar para uma versão anterior depois desta migração, as
   sessões abertas deixam de valer e as pessoas entram de novo.
   ============================================================================ */

UPDATE sessions
   SET token = LOWER(CONVERT(VARCHAR(64), HASHBYTES('SHA2_256', CAST(token AS VARCHAR(88))), 2))
 WHERE LEN(token) = 86;
GO
