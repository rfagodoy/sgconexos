/**
 * Bloqueio de login por excesso de tentativas — estado NO BANCO.
 *
 * Antes era um `Map` de módulo dentro do processo do servidor. Reiniciar o
 * sistema zerava todos os bloqueios em silêncio, o administrador não tinha como
 * saber quem estava barrado, e não existia como levantar um bloqueio antes do
 * prazo. Ver `migrations/012-bloqueio-login.sql`.
 *
 * ⚠️ A chave é o LOGIN DIGITADO, não o id do usuário — inclusive quando a conta
 * não existe. Contar só para conta real faria a resposta denunciar quais logins
 * são válidos, que é o mesmo oráculo que o `HASH_DUMMY` do `loginAction` fecha
 * do lado da senha.
 */
import { query, queryOne, execute } from "@/db/client";

/** Falhas dentro da janela que disparam o bloqueio. */
export const TENTATIVAS_MAX = 5;
/** Janela de contagem: falhas mais velhas que isto recomeçam a contagem. */
export const JANELA_MS = 15 * 60_000;
/** Duração do bloqueio depois de estourar `TENTATIVAS_MAX`. */
export const BLOQUEIO_MS = 15 * 60_000;

export interface BloqueioLogin {
  login: string;
  falhas: number;
  primeiraEm: Date;
  ultimaEm: Date;
  /** `null` quando não há bloqueio vigente. */
  bloqueadoAte: Date | null;
  /** Minutos que faltam, arredondados para cima. `null` se liberado. */
  minutosRestantes: number | null;
}

type LinhaBloqueio = {
  login: string;
  falhas: number;
  primeiraEm: Date;
  ultimaEm: Date;
  bloqueadoAte: Date | null;
};

const COLUNAS = `login,
                 falhas,
                 primeira_em   AS primeiraEm,
                 ultima_em     AS ultimaEm,
                 bloqueado_ate AS bloqueadoAte`;

function minutosRestantes(bloqueadoAte: Date | null): number | null {
  if (!bloqueadoAte) return null;
  const ms = new Date(bloqueadoAte).getTime() - Date.now();
  // Mínimo de 1: faltando 20 segundos, "0 min" leria como "já liberou".
  return ms > 0 ? Math.max(1, Math.ceil(ms / 60_000)) : null;
}

function paraBloqueio(linha: LinhaBloqueio): BloqueioLogin {
  return {
    login: linha.login,
    falhas: linha.falhas,
    primeiraEm: new Date(linha.primeiraEm),
    ultimaEm: new Date(linha.ultimaEm),
    bloqueadoAte: linha.bloqueadoAte ? new Date(linha.bloqueadoAte) : null,
    minutosRestantes: minutosRestantes(linha.bloqueadoAte),
  };
}

/** Minutos restantes de bloqueio para este login, ou `null` se liberado. */
export async function bloqueioEmMinutos(login: string): Promise<number | null> {
  const linha = await queryOne<{ bloqueadoAte: Date | null }>(
    `SELECT bloqueado_ate AS bloqueadoAte FROM login_bloqueios WHERE login = @p0`,
    [login],
  );
  return minutosRestantes(linha?.bloqueadoAte ?? null);
}

/**
 * Registra uma tentativa falha e, ao estourar a cota, grava o bloqueio.
 *
 * Vai em UM comando para não depender de ler-decidir-escrever: dois pedidos de
 * login errados chegando juntos leriam o mesmo `falhas` e a segunda escrita
 * perderia a primeira, deixando o contador atrás do real. Aqui a linha nasce ou
 * é atualizada de uma vez, e o `CASE` decide o bloqueio a partir do valor já
 * incrementado.
 */
export async function registrarFalhaLogin(login: string): Promise<void> {
  await execute(
    `MERGE login_bloqueios WITH (HOLDLOCK) AS alvo
     USING (SELECT @p0 AS login) AS origem
        ON alvo.login = origem.login
     WHEN MATCHED THEN UPDATE SET
       /* Fora da janela a contagem recomeça do 1. */
       falhas = CASE
                  WHEN DATEDIFF(SECOND, alvo.primeira_em, SYSDATETIMEOFFSET()) > @p1
                    THEN 1
                  ELSE alvo.falhas + 1
                END,
       primeira_em = CASE
                       WHEN DATEDIFF(SECOND, alvo.primeira_em, SYSDATETIMEOFFSET()) > @p1
                         THEN SYSDATETIMEOFFSET()
                       ELSE alvo.primeira_em
                     END,
       ultima_em = SYSDATETIMEOFFSET(),
       bloqueado_ate = CASE
                         WHEN DATEDIFF(SECOND, alvo.primeira_em, SYSDATETIMEOFFSET()) <= @p1
                          AND alvo.falhas + 1 >= @p2
                           THEN DATEADD(SECOND, @p3, SYSDATETIMEOFFSET())
                         ELSE NULL
                       END,
       /* O rastro do desbloqueio anterior sai quando uma nova contagem começa:
          ele descreve o bloqueio que foi levantado, não este. */
       desbloqueado_em  = NULL,
       desbloqueado_por = NULL
     WHEN NOT MATCHED THEN
       INSERT (login, falhas, primeira_em, ultima_em, bloqueado_ate)
       VALUES (@p0, 1, SYSDATETIMEOFFSET(), SYSDATETIMEOFFSET(), NULL);`,
    [login, Math.floor(JANELA_MS / 1000), TENTATIVAS_MAX, Math.floor(BLOQUEIO_MS / 1000)],
  );
}

/** Login bem-sucedido: a contagem deixa de existir. */
export async function limparFalhasLogin(login: string): Promise<void> {
  await execute(`DELETE FROM login_bloqueios WHERE login = @p0`, [login]);
}

/**
 * Levanta o bloqueio à mão, independente do prazo restante.
 *
 * Apaga a contagem inteira (e não só o `bloqueado_ate`): deixar as 5 falhas de
 * pé faria o próximo erro de digitação bloquear de novo na hora, e "desbloqueei
 * e bloqueou sozinho outra vez" é indistinguível de defeito para quem opera.
 *
 * A linha é reescrita zerada em vez de removida para o desbloqueio deixar
 * rastro consultável; a faxina a remove quando a janela vencer.
 */
export async function desbloquearLogin(login: string, por: string): Promise<boolean> {
  const afetadas = await execute(
    `UPDATE login_bloqueios
        SET falhas = 0,
            primeira_em = SYSDATETIMEOFFSET(),
            ultima_em = SYSDATETIMEOFFSET(),
            bloqueado_ate = NULL,
            desbloqueado_em = SYSDATETIMEOFFSET(),
            desbloqueado_por = @p1
      WHERE login = @p0`,
    [login, por],
  );
  return afetadas > 0;
}

/** Estado de bloqueio dos logins informados (só os que têm linha). */
export async function bloqueiosDosLogins(logins: string[]): Promise<BloqueioLogin[]> {
  if (logins.length === 0) return [];
  const placeholders = logins.map((_, i) => `@p${i}`).join(", ");
  const rows = await query<LinhaBloqueio>(
    `SELECT ${COLUNAS} FROM login_bloqueios WHERE login IN (${placeholders})`,
    logins,
  );
  return rows.map(paraBloqueio);
}

/**
 * Faxina das linhas que não seguram mais nada: sem bloqueio vigente e com a
 * janela de contagem vencida. Vai de carona no login, como
 * `limparSessoesExpiradas` — é o único evento com a frequência certa, e o
 * DELETE é coberto por `ix_login_bloqueios_limpeza`.
 *
 * Sem isto, tentar logins inexistentes faz a tabela crescer sem teto: a linha
 * nasce antes de sabermos se a conta existe, de propósito (ver o cabeçalho).
 */
export async function limparBloqueiosExpirados(): Promise<void> {
  await execute(
    `DELETE FROM login_bloqueios
      WHERE (bloqueado_ate IS NULL OR bloqueado_ate < SYSDATETIMEOFFSET())
        AND ultima_em < DATEADD(SECOND, -@p0, SYSDATETIMEOFFSET())`,
    [Math.floor(JANELA_MS / 1000)],
  );
}
