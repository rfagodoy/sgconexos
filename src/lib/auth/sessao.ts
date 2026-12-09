/**
 * Sessão do lado do SERVIDOR — quem está falando, e o que essa pessoa pode.
 *
 * Este módulo é a única resposta autoritativa para as duas perguntas. Antes dele
 * não havia resposta nenhuma: a identidade e as permissões viviam num JSON no
 * `localStorage` do navegador, e nenhum dos ~100 server functions verificava
 * coisa alguma. As permissões escondiam botões na tela; qualquer requisição
 * feita por fora da tela passava.
 *
 * ⚠️ NADA aqui aceita identidade vinda do cliente. O único dado que atravessa é
 * o token opaco do cookie, que endereça uma linha de `sessions`. Login, perfil e
 * permissões saem SEMPRE do banco, a cada requisição — trocar o perfil de
 * alguém, ou desativar a conta, passa a valer na hora.
 *
 * Ver `migrations/010-sessoes.sql` para por que a sessão é uma tabela e não um
 * cookie assinado.
 */
import {
  getCookie,
  setCookie,
  deleteCookie,
  getRequestProtocol,
  setResponseStatus,
} from "@tanstack/react-start/server";
import { createHash, randomBytes } from "node:crypto";
import { query, queryOne, execute } from "@/db/client";
import type { Permissao } from "./permission-types";
import { ehPermissaoDeGravacao, textoRecusaSomenteConsulta } from "./somente-consulta-regra";

/** Nome do cookie. Trocar isto desloga todo mundo — é o efeito esperado. */
const COOKIE = "sg_sessao";

/**
 * O mesmo nome, exportado.
 *
 * O canal de eventos (`src/lib/eventos/`) é servido FORA do roteador do
 * framework — em `src/server.ts`, antes de `handler.fetch` — porque uma
 * resposta em streaming não passa pelo caminho normal de server function. Lá não
 * existe o contexto de requisição que `getCookie` usa, então o token tem de ser
 * lido do cabeçalho cru. Exportar o nome daqui evita a string repetida em dois
 * lugares, que é como esse tipo de coisa se perde.
 */
export const COOKIE_SESSAO = COOKIE;

/** Mesma janela que o cliente usava antes (8h), agora imposta pelo servidor. */
const DURACAO_MS = 8 * 60 * 60 * 1000;

/** Quem está falando, montado a partir do banco. */
export interface Sessao {
  userId: string;
  login: string;
  nome: string;
  email: string;
  permissoes: Set<Permissao>;
  mustChangePassword: boolean;
}

/**
 * Erro com status HTTP. O middleware de `src/start.ts` repassa erros que têm
 * `statusCode` em vez de trocá-los pela página de erro genérica — sem isso, uma
 * recusa de permissão chegaria ao usuário como "erro interno".
 */
export class ErroHttp extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = "ErroHttp";
  }
}

/**
 * O que fica gravado em `sessions.token` (1.4.23): o SHA-256 do token, em
 * hexadecimal. O token em si só existe no cookie do navegador. Antes ficava
 * gravado como veio: quem lesse a tabela — num backup, por exemplo — podia
 * usar qualquer sessão aberta como se fosse a pessoa. O token tem 64 bytes
 * aleatórios, então um hash simples basta: não há o que adivinhar.
 *
 * A migração 051 converteu as sessões que estavam abertas com a mesma conta.
 */
export function hashDoToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/**
 * Cria a sessão e devolve o cookie ao navegador.
 *
 * `Secure` só entra em HTTPS: o sistema roda on-premise e pode ser servido em
 * HTTP puro na rede interna. Marcar `Secure` sempre faria o navegador engolir o
 * cookie em silêncio, e o login pararia de funcionar sem dizer por quê.
 *
 * `SameSite=Lax` é o que barra CSRF: o cookie não viaja em requisição disparada
 * por outro site. Como o cookie é a única credencial, isso é a defesa.
 */
export async function criarSessao(userId: string): Promise<void> {
  const token = randomBytes(64).toString("base64url");
  // (1.4.36) O prazo sai do relógio do banco, o mesmo que confere a expiração:
  // duas máquinas com relógios diferentes não encurtam nem alongam a sessão.
  await execute(
    `insert into sessions (token, user_id, expira_em)
     values (@p0, @p1, dateadd(millisecond, ${DURACAO_MS}, sysdatetimeoffset()))`,
    [hashDoToken(token), userId],
  );
  // Último acesso (1.4.37): toda entrada passa por aqui — senha e conta da
  // empresa. É o que diz se o cadastro já foi usado (ver `excluirUsuarioAction`).
  await execute(`update managed_users set ultimo_login_em = sysdatetimeoffset() where id = @p0`, [
    userId,
  ]);

  setCookie(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: getRequestProtocol() === "https",
    path: "/",
    maxAge: Math.floor(DURACAO_MS / 1000),
  });
}

/**
 * Quem está falando, ou `null`.
 *
 * Uma consulta só, por chave primária, trazendo junto o perfil. As condições
 * ficam TODAS no banco de propósito: sessão viva, não expirada e usuário ativo.
 * Deixar qualquer uma delas para o TypeScript abriria a porta de esquecer uma.
 */
export async function sessaoAtual(): Promise<Sessao | null> {
  return sessaoPorToken(getCookie(COOKIE));
}

/**
 * A mesma sessão, a partir de um token JÁ EXTRAÍDO do cookie.
 *
 * Existe para o canal de eventos, que roda fora do contexto de requisição do
 * framework e por isso não pode chamar `getCookie`. O corpo é este, e não uma
 * cópia, de propósito: as três condições que tornam uma sessão válida — linha
 * existente, não expirada e usuário ativo — precisam morar num lugar só. Uma
 * segunda consulta parecida é exatamente onde uma delas seria esquecida.
 */
export async function sessaoPorToken(token: string | undefined | null): Promise<Sessao | null> {
  if (!token) return null;

  const row = await queryOne<{
    userId: string;
    login: string;
    nome: string;
    email: string;
    permissoes: string | null;
    mustChangePassword: boolean;
  }>(
    `select u.id                   as userId,
            u.login                as login,
            u.name                 as nome,
            u.email                as email,
            p.permissions          as permissoes,
            u.must_change_password as mustChangePassword
       from sessions s
       join managed_users u  on u.id = s.user_id
       left join access_profiles p on p.id = u.profile_id
      where s.token = @p0
        and s.expira_em > sysdatetimeoffset()
        and u.active = 1`,
    [hashDoToken(token)],
  );
  if (!row) return null;

  let permissoes: Permissao[] = [];
  try {
    permissoes = row.permissoes ? (JSON.parse(row.permissoes) as Permissao[]) : [];
  } catch {
    // Perfil com JSON corrompido vira perfil SEM permissão, nunca com todas.
    permissoes = [];
  }

  return {
    userId: row.userId,
    login: row.login,
    nome: row.nome,
    email: row.email,
    permissoes: new Set(permissoes),
    mustChangePassword: row.mustChangePassword,
  };
}

/** Apaga a sessão desta requisição (logout). */
export async function encerrarSessao(): Promise<void> {
  const token = getCookie(COOKIE);
  if (token) await execute(`delete from sessions where token = @p0`, [hashDoToken(token)]);
  deleteCookie(COOKIE, { path: "/" });
}

/**
 * Derruba TODAS as sessões de um usuário.
 *
 * Chamado ao trocar senha, desativar ou excluir a conta. Sem isso, quem já
 * estava dentro continuaria dentro até a sessão vencer — que é exatamente a
 * limitação que fez a tabela ser preferida ao cookie assinado.
 */
export async function revogarSessoesDoUsuario(userId: string): Promise<void> {
  await execute(`delete from sessions where user_id = @p0`, [userId]);
}

/** Remove sessões vencidas. Barato: há índice em `expira_em`. */
export async function limparSessoesExpiradas(): Promise<number> {
  return await execute(`delete from sessions where expira_em <= sysdatetimeoffset()`);
}

// ─── Guardas ──────────────────────────────────────────────────────────────────
//
// Todo server function começa por uma destas. A regra é NEGAR POR PADRÃO: função
// sem guarda é considerada defeito, e `scripts/verificar-autorizacao.ts` reprova
// a build por isso.

/**
 * Recusa: marca o status HTTP e lança.
 *
 * O `throw` sozinho já barra a operação — o TanStack serializa o erro e o
 * cliente o recebe —, mas a resposta sairia com HTTP 200 e a recusa ficaria
 * invisível para proxy, log e monitoração. `setResponseStatus` é o que torna a
 * negativa legível na camada de transporte.
 */
/**
 * Exige, numa sessão já obtida, mais uma permissão (1.4.28). `exigirPermissao`
 * aceita QUALQUER uma das que recebe; esta serve para quando a operação pede
 * duas ao mesmo tempo (ex.: ler conexos E exportar).
 */
export function exigirTambem(sessao: Sessao, permissao: Permissao): void {
  if (!sessao.permissoes.has(permissao))
    recusar(403, `Sem permissão para esta operação (requer ${permissao}).`);
}

/**
 * Inclusão OU alteração pelo mesmo upsert (1.4.28): olha se o registro já
 * existe e cobra a permissão certa. Até a 1.4.27 qualquer uma das duas servia,
 * e quem só podia INCLUIR sobrescrevia um registro existente pelo id.
 *
 * `tabela` é sempre uma constante do código (ou já conferida por lista), nunca
 * texto vindo da tela.
 */
export async function exigirInclusaoOuAlteracao(
  tabela: string,
  id: string,
  incluir: Permissao,
  alterar: Permissao,
): Promise<{ sessao: Sessao; existe: boolean }> {
  const { queryOne } = await import("@/db/client");
  const linha = await queryOne<{ n: number }>(
    `SELECT COUNT(*) AS n FROM ${tabela} WHERE id = @p0`,
    [id],
  );
  const existe = Number(linha?.n ?? 0) > 0;
  const sessao = await exigirPermissao(existe ? alterar : incluir);
  return { sessao, existe };
}

function recusar(status: number, mensagem: string): never {
  setResponseStatus(status);
  throw new ErroHttp(status, mensagem);
}

/** O que ouve quem ainda não trocou a senha inicial e tenta usar o sistema. */
export const RECUSA_TROCA_DE_SENHA = "Troque a senha inicial antes de usar o sistema.";

/**
 * Exige apenas estar autenticado. Devolve a sessão para o handler usar.
 *
 * Quem ainda deve trocar a senha inicial é recusado (1.4.21). Antes só a TELA
 * mandava para a troca de senha: com a senha inicial, que é conhecida, bastava
 * chamar os server functions direto para usar o sistema sem trocá-la.
 * `aceitaTrocaDeSenhaPendente` existe para a própria troca de senha, e só para
 * ela.
 */
export async function exigirSessao(opcoes?: {
  aceitaTrocaDeSenhaPendente?: boolean;
}): Promise<Sessao> {
  const sessao = await sessaoAtual();
  if (!sessao) recusar(401, "Sessão expirada ou inexistente. Entre novamente.");
  if (sessao.mustChangePassword && !opcoes?.aceitaTrocaDeSenhaPendente)
    recusar(403, RECUSA_TROCA_DE_SENHA);
  return sessao;
}

/**
 * Exige uma permissão específica.
 *
 * A comparação é contra o que o BANCO diz agora, não contra o que o cliente
 * afirma ter. Uma permissão removida do perfil vale a partir da próxima
 * requisição.
 */
export async function exigirPermissao(...permissoes: Permissao[]): Promise<Sessao> {
  const sessao = await exigirSessao();
  const tem = permissoes.some((permissao) => sessao.permissoes.has(permissao));
  if (!tem) recusar(403, `Sem permissão para esta operação (requer ${permissoes.join(" ou ")}).`);
  // Só consulta durante a importação (1.4.7, ver `somente-consulta-regra.ts`).
  // Todas as permissões pedidas precisam ser de gravação: uma operação que
  // também aceita uma permissão de leitura não está gravando.
  if (permissoes.every(ehPermissaoDeGravacao)) {
    const trava = await importacaoEmAndamento();
    if (trava) recusar(423, textoRecusaSomenteConsulta(trava));
  }
  return sessao;
}

/**
 * Quem segura a trava de importação agora, ou `null`. A mesma condição de
 * trava viva de `conexos/import-actions.ts` (migração 016): APLICANDO e
 * ERRO_APLICACAO não expiram; a revisão vale enquanto a tela a renova.
 *
 * Não trava nada: uma gravação que passou daqui um instante antes do envio da
 * planilha termina antes de a análise ler o banco, segundos depois.
 */
async function importacaoEmAndamento(): Promise<{ porQuem: string; desde: string } | null> {
  const linha = await queryOne<{
    usuario: string | null;
    usuario_nome: string | null;
    criado_em: Date;
    status: string;
    mensagem: string | null;
  }>(
    // A mesma condição de `TRAVA_VIVA` (import-servidor.ts): a carga APLICANDO
    // segura o sistema mesmo com o prazo vencido.
    `select top (1) usuario, usuario_nome, criado_em, status, mensagem from conexos_import
      where trava_ate is not null
        and (trava_ate > sysdatetimeoffset() or status = 'APLICANDO')
      order by criado_em desc`,
  );
  if (linha) {
    // Carga sendo DESFEITA (1.4.33): quem segura o sistema é quem pediu o
    // desfazer, desde a hora do pedido — não quem importou, dias antes. Os dois
    // vêm da mensagem gravada por `tomarDesfazer`.
    const pedido =
      linha.status === "DESFAZENDO"
        ? /^Desfazer pedido por (.+) em (\d{4}-\d{2}-\d{2}T[0-9:.]+Z)$/.exec(linha.mensagem ?? "")
        : null;
    if (pedido) return { porQuem: `${pedido[1]} (desfazendo uma carga)`, desde: pedido[2] };
    return {
      porQuem: linha.usuario_nome ?? linha.usuario ?? "outro usuário",
      desde: new Date(linha.criado_em).toISOString(),
    };
  }
  // Zerar os dados da carga também deixa o sistema só para consulta (1.4.33):
  // ele apaga conexos e cadastros em blocos, e uma gravação pela tela no meio
  // disso podia esbarrar numa chave estrangeira ou recriar o que estava saindo.
  const zerando = await queryOne<{
    usuario: string;
    usuario_nome: string | null;
    iniciada_em: Date;
  }>(
    // Só a zeragem das últimas 6 horas: ela leva minutos, e uma tarefa que
    // ficou EXECUTANDO por uma falha ao registrar o fim não pode deixar o
    // sistema só para consulta até alguém reiniciar o serviço.
    `select top (1) usuario, usuario_nome, iniciada_em from tarefas_avulsas
      where status = N'EXECUTANDO' and iniciada_em > dateadd(hour, -6, sysdatetimeoffset())
      order by iniciada_em desc`,
  );
  if (!zerando) return null;
  return {
    porQuem: `${zerando.usuario_nome ?? zerando.usuario} (zerando os dados da carga)`,
    desde: new Date(zerando.iniciada_em).toISOString(),
  };
}

/**
 * Operação pública, declarada como tal.
 *
 * Existe para ser EXPLÍCITA: o verificador exige que todo server function tenha
 * uma guarda, e esta é a forma de dizer "esta aqui é aberta de propósito" em vez
 * de simplesmente esquecer de proteger. Hoje só o login usa.
 */
export function rotaPublica(): void {
  /* intencionalmente vazio */
}

/**
 * Consulta de leitura que qualquer usuário autenticado pode fazer.
 *
 * Muitas telas precisam de lookups (moedas, países, funções) para desenhar um
 * select, e exigir a permissão do CADASTRO correspondente quebraria a tela de
 * quem só consulta. A separação é: LER a lista, basta estar autenticado; MEXER
 * nela exige a permissão do cadastro.
 */
export async function exigirAutenticado(): Promise<Sessao> {
  return await exigirSessao();
}
