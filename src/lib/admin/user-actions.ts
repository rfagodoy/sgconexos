import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { BloqueioUsuario, HistoricoStatusUsuario, ManagedUser } from "./types";
import type { Permissao } from "@/lib/auth/permission-types";
import type { ADUser } from "@/lib/auth";
import {
  criarSessao,
  encerrarSessao,
  exigirPermissao,
  exigirSessao,
  limparSessoesExpiradas,
  revogarSessoesDoUsuario,
  rotaPublica,
  sessaoAtual,
  type Sessao,
} from "@/lib/auth/sessao";
import {
  bloqueioEmMinutos,
  bloqueiosDosLogins,
  limparBloqueiosExpirados,
  limparFalhasLogin,
  registrarFalhaLogin,
} from "@/lib/auth/bloqueio-login";
import { avisar } from "@/lib/aviso";
import { comHistorico, type Executor as ExecutorHistorico } from "@/lib/historico/registrar";
import { recusar, validar } from "./entrada";
import { historicoUsuario } from "./usuario-servidor";
import {
  LIMITES_TEXTO,
  SENHA_MAX,
  RECUSA_LOGIN_CARACTERES,
  SENHA_MIN,
  conferirAtribuicaoDePerfil,
  conferirGestaoDeUsuario,
  conferirMudancaDeUsuario,
  listaDePermissoes,
  loginTemCaracteresPermitidos,
  RECUSA_PROPRIO_PERFIL_DO_CADASTRO,
  permissoesQueFaltam,
} from "./regras-administracao";

// ─── Bootstrap ────────────────────────────────────────────────────────────────

type DbUser = {
  id: string;
  name: string;
  email: string;
  login: string;
  profileId: string;
  perfilBaseId: string;
  active: boolean;
  adSync: boolean;
  mustChangePassword: boolean;
  createdAt: Date;
  updatedAt: Date;
};

/** Sem linha em `login_bloqueios` significa "nunca errou a senha". */
const SEM_BLOQUEIO: BloqueioUsuario = { bloqueado: false, minutosRestantes: null, falhas: 0 };

function toUser(linha: DbUser, bloqueio: BloqueioUsuario = SEM_BLOQUEIO): ManagedUser {
  return {
    id: linha.id,
    name: linha.name,
    email: linha.email,
    login: linha.login,
    profileId: linha.profileId,
    perfilBaseId: linha.perfilBaseId,
    active: linha.active,
    adSync: linha.adSync,
    mustChangePassword: linha.mustChangePassword,
    createdAt: linha.createdAt.toISOString(),
    updatedAt: linha.updatedAt.toISOString(),
    bloqueio,
  };
}

// Projeção padrão de usuário (colunas físicas → camelCase de domínio).
//
// Dois perfis (1.4.33, migração 054): `profile_id` é o perfil EM VIGOR e
// `perfil_base_id` o DO CADASTRO, o que esta tela escolhe. NULL (usuário
// inserido sem a coluna) lê-se como "igual ao em vigor".
const USER_COLUMNS = `
  id, name, email, login,
  profile_id AS profileId,
  COALESCE(perfil_base_id, profile_id) AS perfilBaseId,
  active, ad_sync AS adSync,
  must_change_password AS mustChangePassword,
  created_at AS createdAt, updated_at AS updatedAt`;

// ─── Auth ─────────────────────────────────────────────────────────────────────

// Hash bcrypt descartável (senha aleatória, custo 12). Comparar contra ele
// quando o login NÃO existe iguala o tempo de resposta ao do caminho "login
// existe, senha errada" — fecha o oráculo de timing que denunciaria quais
// logins são válidos.
const HASH_DUMMY = "$2b$12$nh0Arc4FWPqNU2bokaSAx.H/NognAkDjKavu3C9wzkY3HSwaHgtli";

// O contador de tentativas vivia aqui, num `Map` de módulo. Reiniciar o sistema
// zerava todos os bloqueios em silêncio, ninguém conseguia SABER quem estava
// bloqueado, e não havia como levantar um bloqueio antes dos 15 minutos. Agora
// é uma linha por login, no banco — ver `@/lib/auth/bloqueio-login`.

export const loginAction = createServerFn({ method: "POST" })
  .validator(z.object({ username: z.string(), password: z.string() }))
  .handler(async ({ data }): Promise<ADUser> => {
    const { ensureDefaultAdmin } = await import("./usuario-padrao");
    // Pública por definição: é a porta. Declarada, não esquecida — ver
    // `rotaPublica` e `scripts/verificar-autorizacao.ts`.
    rotaPublica();
    const { queryOne } = await import("@/db/client");
    const bcrypt = await import("bcryptjs");

    // Pode ser o login OU o e-mail — a tela aceita os dois. O nome da variável
    // segue `login` porque é ele que identifica a conta em todo o resto do
    // fluxo (bloqueio por tentativas, conta de emergência do SSO).
    const login = data.username.trim().toLowerCase();
    /*
     * O bloqueio é chaveado pelo TEXTO DIGITADO, não pela conta.
     *
     * Antes de consultar o banco não se sabe de quem é a credencial — e
     * descobrir isso primeiro criaria o oráculo que este código evita em toda
     * parte. A consequência aceita: quem conhece o login E o e-mail da mesma
     * pessoa tem duas cotas de tentativa em vez de uma. Em compensação, um
     * login bem-sucedido zera as duas (ver `limparFalhasLogin` abaixo).
     */
    const { ipDoCliente, esperaDoIp, registrarFalhaDoIp } =
      await import("@/lib/auth/limite-por-ip");
    const ip = ipDoCliente();
    const esperaIp = await esperaDoIp(ip);
    if (esperaIp !== null) {
      recusar(
        429,
        `Muitas tentativas de acesso deste computador. Tente novamente em ${esperaIp} min.`,
      );
    }
    const bloqueio = await bloqueioEmMinutos(login);
    if (bloqueio !== null) {
      recusar(
        429,
        `Muitas tentativas de acesso. Tente novamente em ${bloqueio} min ou contate o administrador.`,
      );
    }

    await ensureDefaultAdmin();

    const user = await queryOne<{
      id: string;
      name: string;
      email: string;
      login: string;
      passwordHash: string;
      profileId: string;
      active: boolean;
      mustChangePassword: boolean;
    }>(
      /*
       * Encontra a conta pelo LOGIN ou pelo E-MAIL — a tela oferece os dois.
       *
       * Duas armadilhas tratadas no próprio SQL:
       *
       *   • `email <> ''` — o usuário `admin` nasce sem e-mail, e sem esta
       *     guarda alguém digitando uma string vazia casaria com ele.
       *   • `ORDER BY` — nada impede dois cadastros com o mesmo e-mail (não há
       *     índice único nessa coluna). Sem ordem explícita, qual conta
       *     responde dependeria do plano de execução e podia mudar entre
       *     execuções. Aqui o casamento por LOGIN sempre vence o por e-mail, e
       *     o desempate seguinte é o mais antigo.
       *
       * A comparação é case-insensitive porque o collation do banco é CI —
       * o mesmo motivo pelo qual `login` já funcionava sem `LOWER()`.
       */
      `SELECT TOP (1)
              id, name, email, login,
              password_hash AS passwordHash,
              profile_id AS profileId, active,
              must_change_password AS mustChangePassword
         FROM managed_users
        WHERE login = @p0
           OR (email = @p0 AND email <> '')
        ORDER BY CASE WHEN login = @p0 THEN 0 ELSE 1 END, created_at`,
      [login],
    );

    // Compara SEMPRE (mesmo sem usuário, contra o hash descartável) e devolve a
    // MESMA mensagem para "login não existe" e "senha errada": sem isso, a
    // resposta e o tempo denunciariam quais logins são válidos.
    const senhaConfere = await bcrypt.compare(data.password, user?.passwordHash ?? HASH_DUMMY);
    if (!user || !senhaConfere) {
      await registrarFalhaDoIp(ip);
      await registrarFalhaLogin(login);
      recusar(403, "Usuário ou senha inválidos.");
    }
    if (!user.active) recusar(403, "Usuário inativo. Contate o administrador.");

    // ─── SSO LIGADO: senha local só vale para a conta de emergência ─────────
    //
    // A conferência vem DEPOIS do bcrypt de propósito. Recusar antes faria o
    // tempo de resposta denunciar quais logins são de emergência e quais não —
    // o mesmo oráculo que o `HASH_DUMMY` fecha para "o login existe?".
    //
    // Também vem depois de `active`: uma conta desativada deve dizer que está
    // desativada, não que "deve entrar pelo provedor".
    {
      const { lerSsoConfig } = await import("@/lib/auth/sso-servidor");
      const { LOGIN_EMERGENCIA } = await import("@/lib/auth/sso-config");
      const sso = await lerSsoConfig();
      // ⚠️ Compara com `user.login`, NÃO com o que foi digitado: desde que a
      // tela aceita e-mail, o texto digitado pode ser o e-mail do próprio
      // admin — e comparar com ele trancaria para fora justamente a conta que
      // existe para destrancar o sistema.
      if (sso.habilitado && user.login !== LOGIN_EMERGENCIA) {
        recusar(
          403,
          "Este sistema entra pela conta da empresa. Use o botão de login da " +
            "empresa na tela de entrada.",
        );
      }
    }

    // Limpa as duas chaves possíveis: quem errou três vezes com o login e
    // acertou pelo e-mail deixaria a contagem do login viva, e o próximo erro
    // ali bloquearia com uma cota que já deveria ter sido zerada.
    await limparFalhasLogin(login);
    if (user.login !== login) await limparFalhasLogin(user.login);

    const profile = await queryOne<{ permissions: string | null }>(
      `SELECT permissions FROM access_profiles WHERE id = @p0`,
      [user.profileId],
    );
    const permissions = (
      profile?.permissions ? JSON.parse(profile.permissions) : []
    ) as Permissao[];

    // A partir daqui existe sessão no SERVIDOR. O que o cliente recebe abaixo é
    // só para desenhar a tela; a autorização não depende mais disso.
    await criarSessao(user.id);

    // Faxina das sessões vencidas, de carona no login: é o único evento que
    // acontece na frequência certa (algumas por dia) e o DELETE é coberto por
    // índice. Um job à parte seria mais uma peça para o cliente operar.
    void limparSessoesExpiradas().catch(() => {
      /* faxina não pode derrubar o login */
    });
    void limparBloqueiosExpirados().catch(() => {
      /* idem: tentativa de login inexistente cria linha, e ela precisa sair */
    });

    return {
      username: user.login,
      displayName: user.name,
      email: user.email,
      groups: [],
      permissions,
      mustChangePassword: user.mustChangePassword,
    };
  });

/**
 * Quem sou eu, segundo o servidor.
 *
 * É por aqui que a tela reidrata depois de um F5, em vez de reler o JSON que ela
 * mesma tinha escrito no `localStorage`. Devolve `null` quando não há sessão —
 * não é erro, é a resposta.
 */
export const meAction = createServerFn({ method: "GET" }).handler(
  async (): Promise<ADUser | null> => {
    rotaPublica();
    const sessao = await sessaoAtual();
    if (!sessao) return null;
    return {
      username: sessao.login,
      displayName: sessao.nome,
      email: sessao.email,
      groups: [],
      permissions: [...sessao.permissoes],
      mustChangePassword: sessao.mustChangePassword,
    };
  },
);

export const logoutAction = createServerFn({ method: "POST" }).handler(async () => {
  rotaPublica();
  await encerrarSessao();
  return { ok: true };
});

// ─── CRUD ─────────────────────────────────────────────────────────────────────

export const listUsers = createServerFn({ method: "GET" }).handler(
  async (): Promise<ManagedUser[]> => {
    await exigirPermissao("administracao.acessar");
    const { query } = await import("@/db/client");
    const rows = await query<DbUser>(
      `SELECT ${USER_COLUMNS}
         FROM managed_users
        ORDER BY created_at`,
    );

    // O bloqueio vem numa consulta à parte, e não por JOIN, porque a tabela é
    // indexada por LOGIN DIGITADO — inclusive de conta que não existe (ver
    // `bloqueio-login.ts`). Um JOIN esconderia o fato de que as duas tabelas não
    // têm relação formal, e a projeção de usuário é reaproveitada em toda parte.
    const bloqueios = new Map(
      (await bloqueiosDosLogins(rows.map((linha) => linha.login))).map((bloqueio) => [
        bloqueio.login,
        bloqueio,
      ]),
    );

    return rows.map((linha) => {
      const bloqueio = bloqueios.get(linha.login);
      return toUser(
        linha,
        bloqueio
          ? {
              bloqueado: bloqueio.minutosRestantes !== null,
              minutosRestantes: bloqueio.minutosRestantes,
              falhas: bloqueio.falhas,
            }
          : SEM_BLOQUEIO,
      );
    });
  },
);

/**
 * Levanta o bloqueio por tentativas de um usuário, na hora.
 *
 * Existe porque o bloqueio automático não tinha saída manual: quem errava a
 * senha cinco vezes ficava 15 minutos fora, e o administrador só podia mandar
 * esperar. Numa operação em que a pessoa precisa entrar AGORA, isso vira
 * chamado.
 *
 * O alvo sai do id do usuário, não do login digitado pelo cliente: assim não dá
 * para usar esta ação para varrer quais logins existem.
 */
export const unlockUserAction = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("administracao.acessar");
    const { queryOne } = await import("@/db/client");
    const alvo = await queryOne<{ login: string; profileId: string; perfilBaseId: string }>(
      `SELECT login, profile_id AS profileId,
              COALESCE(perfil_base_id, profile_id) AS perfilBaseId
         FROM managed_users WHERE id = @p0`,
      [data.id],
    );
    if (!alvo) recusar(404, "Usuário não encontrado.");
    // Desbloquear também é gerir o usuário (revisão da 1.4.31).
    await exigirGestaoDoUsuario(sessao, [alvo.profileId, alvo.perfilBaseId]);
    // Mesmo UPDATE de `desbloquearLogin`, mas pelo executor da transação
    // (1.4.30): o desbloqueio e o seu histórico (falhas e bloqueio zerados)
    // gravam juntos. Sem bloqueio gravado, nada muda e nada vai ao histórico.
    await comHistorico(historicoUsuario(sessao, data.id), (executor) =>
      executor.execute(
        `UPDATE login_bloqueios
            SET falhas = 0,
                primeira_em = SYSDATETIMEOFFSET(),
                ultima_em = SYSDATETIMEOFFSET(),
                bloqueado_ate = NULL,
                desbloqueado_em = SYSDATETIMEOFFSET(),
                desbloqueado_por = @p1
          WHERE login = @p0`,
        [alvo.login, sessao.login],
      ),
    );
    return { ok: true };
  });

// ─── Inativar e reativar, com motivo (1.2.2) ─────────────────────────────────
//
// Trocar o status do usuário exige um MOTIVO, e cada troca vira uma linha em
// `usuarios_historico_status` (migração 035): o mesmo usuário pode ser
// inativado e reativado várias vezes. A exigência vale AQUI, no servidor, e não
// só no formulário: é o servidor que decide o que é gravado.

/** Motivo da troca de status: opcional no esquema, exigido quando o status muda. */
const motivoStatusSchema = z.string().max(1000).optional();

function exigirMotivo(motivo: string | undefined, ativo: boolean): string {
  const texto = (motivo ?? "").trim();
  if (!texto)
    recusar(400, ativo ? "Informe o motivo da reativação." : "Informe o motivo da inativação.");
  return texto;
}

type Executor = { execute: (text: string, params?: readonly unknown[]) => Promise<number> };

async function registrarTrocaDeStatus(
  tx: Executor,
  usuarioId: string,
  ativo: boolean,
  motivo: string,
  quem: { userId: string; nome: string; login: string },
) {
  await tx.execute(
    `INSERT INTO usuarios_historico_status (usuario_id, acao, motivo, feito_por_id, feito_por_nome)
     VALUES (@p0, @p1, @p2, @p3, @p4)`,
    [usuarioId, ativo ? "reativacao" : "inativacao", motivo, quem.userId, quem.nome || quem.login],
  );
}

/** As inativações e reativações do usuário, da mais recente para a mais antiga. */
export const listarHistoricoStatusUsuario = createServerFn({ method: "GET" })
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data }): Promise<HistoricoStatusUsuario[]> => {
    await exigirPermissao("administracao.acessar");
    const { query } = await import("@/db/client");
    const rows = await query<{
      id: string;
      acao: "inativacao" | "reativacao";
      motivo: string;
      feitoPorNome: string;
      feitoEm: Date;
    }>(
      `SELECT CAST(id AS VARCHAR(20)) AS id, acao, motivo,
              feito_por_nome AS feitoPorNome, feito_em AS feitoEm
         FROM usuarios_historico_status
        WHERE usuario_id = @p0
        ORDER BY feito_em DESC, id DESC`,
      [data.id],
    );
    return rows.map((linha) => ({ ...linha, feitoEm: new Date(linha.feitoEm).toISOString() }));
  });

/**
 * Login (1.4.28). As preferências são gravadas com o id `<login>:<chave>`, e a
 * configuração de SSO e SMTP vive em `system:sso` / `system:smtp` na mesma
 * tabela: um usuário de login `system` leria e trocaria essa configuração, e um
 * login com ":" alcançaria preferências de outro. Só esses dois casos são
 * recusados, para não barrar logins que já existem no cliente.
 */
const loginSchema = z
  .string()
  .trim()
  .min(1)
  .max(150)
  .refine((login) => !login.includes(":"), 'O login não pode conter ":".')
  .refine((login) => login.toLowerCase() !== "system", "Este login é reservado pelo sistema.")
  .transform((login) => login.toLowerCase());

/**
 * Login NOVO (1.4.31): só letras sem acento, números e . _ - @ — o teste de
 * invasão gravou login com espaço e com HTML. Na inclusão vale sempre; na
 * alteração, só quando o login muda (ver `updateUserAction`), para os logins
 * que já existem continuarem editáveis. O login em si (`loginAction`, SSO) não
 * confere caracteres: quem já entra continua entrando.
 */
const loginNovoSchema = loginSchema.refine(loginTemCaracteresPermitidos, RECUSA_LOGIN_CARACTERES);

/**
 * Nome e e-mail (1.4.31): `trim` ANTES do mínimo — " " passava como nome — e
 * teto do tamanho da coluna (NVARCHAR(450)), que antes estourava no banco com
 * erro genérico.
 */
const nomeSchema = z
  .string()
  .trim()
  .min(1, "Nome é obrigatório.")
  .max(LIMITES_TEXTO.nomeUsuario, `No máximo ${LIMITES_TEXTO.nomeUsuario} caracteres.`);
const emailSchema = z
  .string()
  .trim()
  .max(LIMITES_TEXTO.email, `No máximo ${LIMITES_TEXTO.email} caracteres.`)
  .pipe(z.email("E-mail inválido."));
const perfilIdSchema = z.string().min(1, "Selecione um perfil de acesso.").max(150);

const ROTULOS_USUARIO = {
  name: "Nome",
  email: "E-mail",
  login: "Login",
  profileId: "Perfil",
  newPassword: "Nova senha",
  motivoStatus: "Motivo",
};

/**
 * Sem `password` e sem `adSync` (1.4.31):
 *
 *   • a senha inicial é gerada pelo SERVIDOR, em `sendWelcomeEmail`, que a
 *     grava e envia ao e-mail cadastrado. Antes a tela gerava a senha e a
 *     mandava aqui — e quem chamasse direto escolhia a senha que quisesse
 *     (inclusive "1"). Aqui o usuário nasce com uma senha aleatória que
 *     ninguém conhece, até o e-mail de boas-vindas trocá-la;
 *   • `ad_sync` é marcado pelo login via SSO (`concluirLoginSso`), não pela
 *     tela, que sempre mandava `false`.
 *
 * Campos a mais no pedido são descartados pelo Zod — uma tela antiga que
 * ainda mande `password` não quebra, só não tem efeito.
 */
const createUserSchema = z.object({
  name: nomeSchema,
  email: emailSchema,
  login: loginNovoSchema,
  profileId: perfilIdSchema,
  active: z.boolean(),
  /** Obrigatório quando o usuário já nasce inativo. */
  motivoStatus: motivoStatusSchema,
});

/** O perfil escolhido existe? Sem isto a FK recusava com erro genérico. */
async function exigirPerfilExistente(perfilId: string): Promise<void> {
  const { queryOne } = await import("@/db/client");
  const perfil = await queryOne<{ id: string }>(`SELECT id FROM access_profiles WHERE id = @p0`, [
    perfilId,
  ]);
  if (!perfil) recusar(400, "Dados inválidos. Perfil: perfil de acesso não encontrado.");
}

/**
 * Login e e-mail únicos (1.4.31). O login já tinha índice único, mas na
 * ALTERAÇÃO o conflito estourava no banco com erro genérico. O e-mail não tem
 * índice, e o login pelo e-mail escolhe a conta mais antiga quando há dois
 * iguais (ver `loginAction`) — o segundo cadastro nunca conseguia entrar pelo
 * e-mail. Quem chama só confere o que MUDA: bases com e-mails repetidos de
 * antes continuam editáveis.
 */
async function exigirLoginLivre(login: string, excetoId: string | null): Promise<void> {
  const { queryOne } = await import("@/db/client");
  const emUso = await queryOne<{ id: string }>(
    `SELECT TOP (1) id FROM managed_users WHERE login = @p0 AND (@p1 IS NULL OR id <> @p1)`,
    [login, excetoId],
  );
  if (emUso) recusar(409, `Login "${login}" já está em uso.`);
}

async function exigirEmailLivre(email: string, excetoId: string | null): Promise<void> {
  const { queryOne } = await import("@/db/client");
  const emUso = await queryOne<{ id: string }>(
    `SELECT TOP (1) id FROM managed_users
      WHERE LOWER(LTRIM(RTRIM(email))) = LOWER(@p0) AND email <> ''
        AND (@p1 IS NULL OR id <> @p1)`,
    [email, excetoId],
  );
  if (emUso) recusar(409, `O e-mail "${email}" já está cadastrado para outro usuário.`);
}

/**
 * "Não gere usuário mais poderoso" ANTES de qualquer outra conferência
 * (revisão da 1.4.31): sem isto, o 409 de "login/e-mail já em uso" respondia
 * antes do 403 e deixava um administrador menor descobrir, pelo cadastro de um
 * usuário acima dele, quais logins e e-mails existem. A conferência definitiva
 * continua dentro da transação (`exigirRegrasDoUsuario`), com as linhas
 * travadas; esta é a primeira barreira, sem trava.
 *
 * Recebe os DOIS perfis do usuário (1.4.33): o em vigor e o do cadastro. Um
 * administrador completo que o grupo do AD pôs, por ora, num perfil menor
 * continua "acima" de quem não tem as permissões do perfil do cadastro dele —
 * é para esse perfil que ele volta. Sem isto, o administrador menor rebaixava
 * o cadastro de quem está acima dele.
 */
async function exigirGestaoDoUsuario(
  sessao: Sessao,
  perfisDoAlvo: ReadonlyArray<string>,
): Promise<void> {
  const { queryOne } = await import("@/db/client");
  const { TODAS_PERMISSOES } = await import("@/lib/auth/permissions");
  const permissoesDoAlvo: string[] = [];
  for (const perfilId of new Set(perfisDoAlvo)) {
    const perfil = await queryOne<{ permissions: string | null }>(
      `SELECT permissions FROM access_profiles WHERE id = @p0`,
      [perfilId],
    );
    permissoesDoAlvo.push(...listaDePermissoes(perfil?.permissions ?? null, TODAS_PERMISSOES));
  }
  const recusa = conferirGestaoDeUsuario({ autor: sessao.permissoes, permissoesDoAlvo });
  if (recusa) recusar(403, recusa);
}

/**
 * As regras da Administração para UM usuário, lidas na transação com as linhas
 * travadas (ver `guarda-admin.ts`):
 *
 *   • só concede o que tem (1.4.31, 403): quem altera um usuário que tem
 *     permissões além das suas é recusado (`conferirGestaoDeUsuario`), e o
 *     perfil posto num usuário — na inclusão ou na troca, inclusive no próprio —
 *     tem de caber nas permissões do autor (`conferirAtribuicaoDePerfil`);
 *   • ninguém se inativa nem tira o próprio acesso, e o último administrador
 *     ativo não perde o acesso (409, `conferirMudancaDeUsuario`).
 *
 * `anterior` nulo é inclusão. As permissões do autor saem da sessão, que
 * as relê do banco a cada requisição.
 *
 * Dois perfis (1.4.33): o perfil escolhido na tela (`alvo.perfilId`) vai para
 * o perfil do cadastro E para o perfil em vigor. Então:
 *
 *   • "usuário acima do autor" olha os dois perfis anteriores (em vigor e do
 *     cadastro) — ver `exigirGestaoDoUsuario`;
 *   • "só concede o que tem" vale sempre que o perfil escolhido difere de
 *     QUALQUER dos dois anteriores. Salvar um usuário que estava num perfil
 *     menor pelo grupo do AD devolve a ele o perfil do cadastro: se esse perfil
 *     tem permissão que o autor não tem, o autor estaria concedendo-a;
 *   • as guardas do último administrador e do próprio acesso seguem pelo
 *     perfil que passa a valer, que é o escolhido.
 */
async function exigirRegrasDoUsuario(
  tx: ExecutorHistorico,
  sessao: Sessao,
  /**
   * `perfilId` é o perfil EM VIGOR depois da gravação (o que as guardas do
   * último administrador contam); `perfilDoCadastro`, o escolhido na tela.
   */
  alvo: { id: string; ativo: boolean; perfilId: string; perfilDoCadastro: string },
  anterior: { perfilId: string; perfilBaseId: string } | null,
): Promise<void> {
  const { lerEstadoAdministracao } = await import("./guarda-admin");
  const estado = await lerEstadoAdministracao(tx);
  const permissoesDe = (perfilId: string) => estado.perfis.get(perfilId)?.permissoes ?? [];
  if (anterior !== null) {
    const recusa = conferirGestaoDeUsuario({
      autor: sessao.permissoes,
      permissoesDoAlvo: [
        ...permissoesDe(anterior.perfilId),
        ...permissoesDe(anterior.perfilBaseId),
      ],
    });
    if (recusa) recusar(403, recusa);
  }
  // Só quando o perfil do cadastro MUDA (ou na inclusão): salvar o usuário
  // sem trocar o perfil não concede nada.
  if (anterior === null || alvo.perfilDoCadastro !== anterior.perfilBaseId) {
    const recusa = conferirAtribuicaoDePerfil({
      autor: sessao.permissoes,
      permissoesDoPerfil: permissoesDe(alvo.perfilDoCadastro),
    });
    if (recusa) recusar(403, recusa);
    // O PRÓPRIO perfil do cadastro só pode virar um que caiba no que ele já é
    // (revisão da 1.4.33). As permissões da sessão vêm do perfil em vigor:
    // quem era administrador só pelo grupo do AD trocava o próprio perfil do
    // cadastro para Administrador e continuava administrador depois de sair do
    // grupo — exatamente o que os dois perfis existem para impedir.
    if (anterior !== null && alvo.id === sessao.userId) {
      const faltam = permissoesQueFaltam(
        new Set(permissoesDe(anterior.perfilBaseId)),
        permissoesDe(alvo.perfilDoCadastro),
      );
      if (faltam.length) recusar(403, RECUSA_PROPRIO_PERFIL_DO_CADASTRO);
    }
  }
  const recusa = conferirMudancaDeUsuario({
    usuarios: estado.usuarios,
    perfilEhAdmin: estado.perfilEhAdmin,
    autorId: sessao.userId,
    alvo,
  });
  if (recusa) recusar(409, recusa);
}

export const createUserAction = createServerFn({ method: "POST" })
  .validator(validar(createUserSchema, ROTULOS_USUARIO))
  .handler(async ({ data }): Promise<ManagedUser> => {
    const sessao = await exigirPermissao("administracao.acessar");
    const bcrypt = await import("bcryptjs");
    const { nanoid } = await import("nanoid");
    const { randomBytes } = await import("node:crypto");
    // Nascer inativo também é uma inativação, e entra no histórico com o motivo.
    const motivo = data.active ? null : exigirMotivo(data.motivoStatus, false);

    await exigirPerfilExistente(data.profileId);
    await exigirLoginLivre(data.login, null);
    await exigirEmailLivre(data.email, null);

    // Senha que ninguém conhece (1.4.31): a que vale é a do e-mail de
    // boas-vindas, gerada pelo servidor em seguida (`sendWelcomeEmail`).
    const hash = await bcrypt.hash(randomBytes(32).toString("base64url"), 12);
    const now = new Date();
    const id = nanoid();
    // Inclusão, motivo e histórico de alterações (1.4.30) na mesma transação.
    await comHistorico(historicoUsuario(sessao, id), async (tx) => {
      // Só dá um perfil que cabe nas permissões do autor (1.4.31).
      await exigirRegrasDoUsuario(
        tx,
        sessao,
        { id, ativo: data.active, perfilId: data.profileId, perfilDoCadastro: data.profileId },
        null,
      );
      // O perfil escolhido é o do cadastro e o em vigor (1.4.33); o login
      // pela conta da empresa recalcula o em vigor pelo grupo do AD.
      await tx.execute(
        `INSERT INTO managed_users
           (id, name, email, login, password_hash, profile_id, perfil_base_id, active, ad_sync, must_change_password, created_at, updated_at)
         VALUES (@p0, @p1, @p2, @p3, @p4, @p5, @p5, @p6, @p7, @p8, @p9, @p10)`,
        [
          id,
          data.name,
          data.email,
          data.login,
          hash,
          data.profileId,
          data.active,
          false,
          true,
          now,
          now,
        ],
      );
      if (motivo) await registrarTrocaDeStatus(tx, id, false, motivo, sessao);
    });
    return toUser({
      id,
      name: data.name,
      email: data.email,
      login: data.login,
      profileId: data.profileId,
      perfilBaseId: data.profileId,
      active: data.active,
      adSync: false,
      mustChangePassword: true,
      createdAt: now,
      updatedAt: now,
    });
  });

const updateUserSchema = z.object({
  id: z.string().min(1).max(150),
  name: nomeSchema,
  email: emailSchema,
  // Continua editável (decisão de 26/11/2026), com as mesmas regras da inclusão.
  login: loginSchema,
  profileId: perfilIdSchema,
  active: z.boolean(),
  /**
   * Mesma faixa de `changePasswordAction` (1.4.31). Antes valia qualquer
   * texto — "1" inclusive —, e a tela pedia só 4 caracteres.
   */
  newPassword: z
    .string()
    .min(SENHA_MIN, `Mínimo de ${SENHA_MIN} caracteres.`)
    .max(SENHA_MAX, `No máximo ${SENHA_MAX} caracteres.`)
    .optional(),
  /** Obrigatório quando `active` muda: o motivo da inativação ou da reativação. */
  motivoStatus: motivoStatusSchema,
});

export const updateUserAction = createServerFn({ method: "POST" })
  .validator(validar(updateUserSchema, ROTULOS_USUARIO))
  .handler(async ({ data }): Promise<ManagedUser> => {
    const sessao = await exigirPermissao("administracao.acessar");
    const { query, queryOne } = await import("@/db/client");
    const bcrypt = await import("bcryptjs");

    // `data.profileId` é o perfil escolhido na tela, isto é, o DO CADASTRO
    // (1.4.33). Lê os dois que o usuário tem hoje.
    const atual = await queryOne<{
      active: boolean;
      profileId: string;
      perfilBaseId: string;
      login: string;
      email: string;
    }>(
      `SELECT active, profile_id AS profileId,
              COALESCE(perfil_base_id, profile_id) AS perfilBaseId, login, email
         FROM managed_users WHERE id = @p0`,
      [data.id],
    );
    if (!atual) recusar(404, "Usuário não encontrado.");
    await exigirGestaoDoUsuario(sessao, [atual.profileId, atual.perfilBaseId]);
    const trocouStatus = !!atual.active !== data.active;
    const motivo = trocouStatus ? exigirMotivo(data.motivoStatus, data.active) : null;

    if (data.profileId !== atual.perfilBaseId) await exigirPerfilExistente(data.profileId);
    // O perfil EM VIGOR só muda quando o perfil do cadastro muda. Quem está com
    // o perfil do grupo do AD e teve só o e-mail ou o nome corrigido continua
    // com ele: sem isto, qualquer edição devolvia a pessoa ao perfil do
    // cadastro até a próxima entrada, e o administrador cujo acesso vem do
    // grupo não conseguia salvar o próprio cadastro.
    const perfilEmVigor = data.profileId !== atual.perfilBaseId ? data.profileId : atual.profileId;
    const trocouLogin = data.login !== atual.login.toLowerCase();
    if (trocouLogin) {
      // Os caracteres só valem para o login que MUDA (1.4.31): um login antigo
      // com espaço continua editável enquanto não for trocado.
      if (!loginTemCaracteresPermitidos(data.login))
        recusar(400, `Dados inválidos. Login: ${RECUSA_LOGIN_CARACTERES}`);
      await exigirLoginLivre(data.login, data.id);
    }
    if (data.email.toLowerCase() !== (atual.email ?? "").trim().toLowerCase())
      await exigirEmailLivre(data.email, data.id);

    // Colunas mutáveis sempre atualizadas; a senha entra só quando informada.
    // `ad_sync` saiu (1.4.31): quem o marca é o login via SSO, e a tela, que
    // sempre mandava `false`, desmarcava a cada edição.
    //
    // O perfil escolhido vai para o perfil do cadastro. Quando ele MUDA, vai
    // também para o perfil em vigor (1.4.33, decisão de 27/11/2026): a troca
    // vale na hora, e a próxima entrada pela conta da empresa recalcula o
    // perfil em vigor pelo grupo do AD. Ver `perfilEmVigor`, acima.
    const cols = [
      "name = @p1",
      "email = @p2",
      "login = @p3",
      "perfil_base_id = @p4",
      "active = @p5",
      "updated_at = @p6",
    ];
    const params: unknown[] = [
      data.id,
      data.name,
      data.email,
      data.login,
      data.profileId,
      data.active,
      new Date(),
    ];
    // ⚠️ Senha nova posta pelo ADMINISTRADOR obriga a troca no próximo acesso —
    // sempre, não só na primeira vez.
    //
    // Antes só `createUserAction` gravava `must_change_password = 1`. Aqui a
    // coluna não era tocada, então a partir da SEGUNDA senha gerada ela
    // continuava valendo `0` — herdado da troca que o usuário já tinha feito — e
    // o sistema deixava entrar direto com a senha que o administrador escolheu e
    // mandou por e-mail. Ou seja: exatamente a senha que mais gente conhece era
    // a única que o sistema não pedia para trocar.
    //
    // Vale para o campo de senha manual. "Gerar nova senha e reenviar" passou a
    // ser `sendWelcomeEmail` (1.4.31), que faz o mesmo no servidor.
    if (data.newPassword) {
      cols.push("password_hash = @p7", "must_change_password = 1");
      params.push(await bcrypt.hash(data.newPassword, 12));
    }
    // `profile_id` só entra quando o perfil do cadastro mudou (revisão da
    // 1.4.33): regravá-lo sempre, com o valor lido antes da transação, desfazia
    // o perfil que um login pela conta da empresa tivesse acabado de calcular.
    if (data.profileId !== atual.perfilBaseId) {
      params.push(perfilEmVigor);
      cols.push(`profile_id = @p${params.length - 1}`);
    }

    // O UPDATE e o histórico vão juntos: status trocado sem o motivo gravado
    // seria exatamente o que a exigência existe para impedir. O histórico de
    // alterações (1.4.30) vai na mesma transação, com o motivo junto.
    await comHistorico(historicoUsuario(sessao, data.id), async (tx) => {
      // Só concede o que tem; ninguém se inativa nem tira o próprio acesso; o
      // último administrador ativo não perde o acesso (1.4.31). Na transação,
      // com as linhas travadas: ver `guarda-admin.ts`.
      await exigirRegrasDoUsuario(
        tx,
        sessao,
        {
          id: data.id,
          ativo: data.active,
          perfilId: perfilEmVigor,
          perfilDoCadastro: data.profileId,
        },
        { perfilId: atual.profileId, perfilBaseId: atual.perfilBaseId },
      );
      await tx.execute(`UPDATE managed_users SET ${cols.join(", ")} WHERE id = @p0`, params);
      if (trocouLogin) {
        // Na transação, antes do UPDATE: uma carga que comece agora espera
        // ou é vista aqui (1.4.38).
        await exigirSemCargaPendente(tx, atual.login);
        await levarParaONovoLogin(tx, atual.login, data.login);
      }
      if (motivo) await registrarTrocaDeStatus(tx, data.id, data.active, motivo, sessao);
    });

    // Desativar a conta, trocar o perfil ou a senha tem de valer AGORA. Sem
    // isto, quem já estava logado seguiria com a autorização antiga até a sessão
    // vencer — que é justamente o que a tabela de sessões existe para evitar.
    //
    // Login trocado (1.4.37) também encerra a sessão — menos a do próprio
    // autor, que continua trabalhando: a pessoa entra de novo já com o login
    // novo, e não fica uma tela aberta mostrando o antigo.
    if (!data.active || data.newPassword || (trocouLogin && data.id !== sessao.userId))
      await revogarSessoesDoUsuario(data.id);

    // Trocar alguém de PERFIL muda as permissões sem derrubar a sessão — e é por
    // isso que precisa do aviso. Os outros dois casos acima já revogam a sessão,
    // então o usuário cai no login pelo interceptor de 401 e não há tela velha
    // para consertar. Mesmo raciocínio de `updateProfileAction`: o aviso é
    // acessório, não pode derrubar a gravação.
    if (data.active && !data.newPassword) {
      try {
        const { publicarParaUsuarios, EVENTO_PERMISSOES } = await import("@/lib/eventos/hub");
        publicarParaUsuarios([data.id], EVENTO_PERMISSOES);
      } catch (erro) {
        avisar("eventos.aviso_nao_publicado", erro, { aviso: "permissões" });
      }
    }

    const rows = await query<DbUser>(
      `SELECT ${USER_COLUMNS}
         FROM managed_users
        WHERE id = @p0`,
      [data.id],
    );
    return toUser(rows[0]);
  });

/**
 * O que a pessoa POSSUI acompanha o login novo.
 *
 *   • preferências (1.4.37): `user_preferences` é gravada pelo LOGIN
 *     (`user_id` = login, `id` = "login:chave"; ver `preferences/actions.ts`).
 *     Sem isto, trocar o login deixava para trás as colunas, larguras e visões
 *     que a pessoa montou. Antes de mover, apaga o que tenha sobrado com o
 *     login novo: ele está livre (`exigirLoginLivre`), então qualquer linha ali
 *     é de um cadastro que já não existe;
 *   • visões do sistema que ela criou (1.4.38): `visoes_sistema.criado_por` é
 *     o login, e é ele que diz quem pode alterá-las (`podeMexer`, em
 *     `visoes-actions.ts`) e o nome de quem criou na tela. Sem isto, quem não
 *     é administrador perdia a própria visão.
 *
 * O que fica com o login ANTIGO é rastro, e não muda: Auditoria, cargas já
 * aplicadas, conferências, histórico, `visoes_sistema.atualizado_por` —
 * guardam quem fez com o login daquela época.
 */
async function levarParaONovoLogin(
  tx: ExecutorHistorico,
  loginAntigo: string,
  loginNovo: string,
): Promise<void> {
  await tx.execute(`DELETE FROM user_preferences WHERE user_id = @p0`, [loginNovo]);
  await tx.execute(
    `UPDATE user_preferences
        SET user_id = @p1, id = @p1 + N':' + [key]
      WHERE user_id = @p0`,
    [loginAntigo, loginNovo],
  );
  await tx.execute(`UPDATE visoes_sistema SET criado_por = @p1 WHERE criado_por = @p0`, [
    loginAntigo,
    loginNovo,
  ]);
}

/**
 * Login não muda com carga pendente (1.4.38).
 *
 * `conexos_import.usuario` é o login de quem enviou a planilha, e só essa
 * pessoa aplica, retoma, renova ou cancela a carga (`import-actions.ts`,
 * `import-cancelar.ts`, `import-servidor.ts`). Trocar o login no meio deixava
 * a carga sem dono: "Esta carga foi enviada por outro usuário". Em vez de
 * mudar o dono da carga — que também é o autor gravado na Auditoria quando
 * ela for aplicada —, a troca espera a carga terminar.
 *
 * Pendente = qualquer situação que não seja APLICADA: lendo, pronta para
 * aplicar, com erro de leitura, aplicando, com erro na aplicação, sendo
 * cancelada ou desfeita. Cancelada e desfeita somem da tabela.
 */
async function exigirSemCargaPendente(tx: ExecutorHistorico, login: string): Promise<void> {
  const [carga] = await tx.query<{ arquivo: string | null; status: string }>(
    `SELECT TOP (1) arquivo_nome AS arquivo, status
       FROM conexos_import WITH (UPDLOCK, HOLDLOCK)
      WHERE usuario = @p0 AND status <> 'APLICADA'
      ORDER BY criado_em DESC`,
    [login],
  );
  if (carga)
    recusar(
      409,
      `O login não pode ser alterado agora: "${login}" tem uma importação em andamento` +
        (carga.arquivo ? ` (${carga.arquivo})` : "") +
        ". Peça para a pessoa aplicar ou cancelar a carga na tela de Conexos e tente de novo.",
    );
}

/**
 * Exclui um usuário que NUNCA foi usado (1.4.37).
 *
 * Desde a 1.2.2 o usuário não era excluído, só inativado com motivo: o
 * cadastro e o rastro dele ficam. Continua assim para quem já usou o sistema.
 * A exclusão volta só para o cadastro feito por engano — login digitado
 * errado, pessoa que não chegou a entrar —, que não tem rastro nenhum a
 * preservar e ficava para sempre na lista.
 *
 * "Nunca usado" é conferido no servidor, na transação e com a linha travada
 * (ver `motivosDeUsoDoUsuario`): nunca entrou (`ultimo_login_em`, migração
 * 060) e nenhum registro do sistema aponta para ele. Qualquer um deles recusa,
 * com o motivo, e indica a inativação.
 *
 * A exclusão entra no histórico de alterações (1.4.30) como "exclusão", com a
 * fotografia do cadastro, na mesma transação.
 */
export const excluirUsuarioAction = createServerFn({ method: "POST" })
  .validator(validar(z.object({ id: z.string().min(1).max(150) })))
  .handler(async ({ data }): Promise<{ excluido: true }> => {
    const sessao = await exigirPermissao("administracao.acessar");
    const { queryOne } = await import("@/db/client");
    const { LOGIN_EMERGENCIA } = await import("@/lib/auth/sso-config");
    const { motivosDeUsoDoUsuario, RECUSA_USUARIO_USADO } = await import("./exclusao-usuario");

    const atual = await queryOne<{ login: string; profileId: string; perfilBaseId: string }>(
      `SELECT login, profile_id AS profileId,
              COALESCE(perfil_base_id, profile_id) AS perfilBaseId
         FROM managed_users WHERE id = @p0`,
      [data.id],
    );
    if (!atual) recusar(404, "Usuário não encontrado.");
    if (data.id === sessao.userId) recusar(409, "Você não pode excluir o próprio usuário.");
    if (atual.login === LOGIN_EMERGENCIA)
      recusar(409, `O usuário "${LOGIN_EMERGENCIA}" é a entrada de emergência e não é excluído.`);
    // Mesma barreira da alteração: ninguém mexe em quem está acima dele.
    await exigirGestaoDoUsuario(sessao, [atual.profileId, atual.perfilBaseId]);

    await comHistorico(historicoUsuario(sessao, data.id), async (tx) => {
      // As guardas de sempre, como se fosse uma inativação: o último
      // administrador ativo não some.
      await exigirRegrasDoUsuario(
        tx,
        sessao,
        {
          id: data.id,
          ativo: false,
          perfilId: atual.profileId,
          perfilDoCadastro: atual.perfilBaseId,
        },
        { perfilId: atual.profileId, perfilBaseId: atual.perfilBaseId },
      );
      // `comHistorico` já fotografou a linha com UPDLOCK: uma entrada que
      // chegue agora espera esta transação, e a conferência abaixo é a final.
      const motivos = await motivosDeUsoDoUsuario(tx, data.id, atual.login);
      if (motivos.length) recusar(409, RECUSA_USUARIO_USADO(motivos));
      // `sessions` e `usuarios_historico_status` saem pela FK (CASCADE).
      await tx.execute(`DELETE FROM managed_users WHERE id = @p0`, [data.id]);
    });
    return { excluido: true };
  });

/**
 * Troca a senha do PRÓPRIO usuário da sessão.
 *
 * ⚠️ Antes recebia o `login` como parâmetro e não verificava chamador nenhum: um
 * POST anônimo trocava a senha de qualquer conta, `admin` inclusive, e o passo
 * seguinte era entrar pela tela normalmente. O alvo agora sai da SESSÃO, e o
 * parâmetro deixou de existir — não há como apontar para outra pessoa.
 *
 * Para redefinir a senha de OUTRO usuário existe `resetPasswordAction`, que pede
 * permissão de administração.
 */
export const changePasswordAction = createServerFn({ method: "POST" })
  .validator(
    z.object({
      newPassword: z.string().min(8).max(200),
      /**
       * Exigida fora da troca obrigatória (1.4.28). Sem ela, quem pegasse uma
       * sessão aberta (máquina desbloqueada) trocava a senha, derrubava as
       * sessões do dono e ficava com a conta. Na troca obrigatória a sessão
       * acabou de ser aberta com a senha que está sendo trocada.
       */
      currentPassword: z.string().max(200).optional(),
    }),
  )
  .handler(async ({ data }) => {
    // A única operação aberta a quem ainda deve trocar a senha inicial (1.4.21).
    const sessao = await exigirSessao({ aceitaTrocaDeSenhaPendente: true });
    const { queryOne } = await import("@/db/client");
    const bcrypt = await import("bcryptjs");
    const atual = await queryOne<{ password_hash: string | null }>(
      `SELECT password_hash FROM managed_users WHERE id = @p0`,
      [sessao.userId],
    );
    const hashAtual = atual?.password_hash ?? "";
    if (!sessao.mustChangePassword) {
      const confere =
        !!data.currentPassword &&
        !!hashAtual &&
        (await bcrypt.compare(data.currentPassword, hashAtual));
      if (!confere) recusar(403, "Senha atual incorreta.");
    }
    // A senha nova não pode ser a mesma (1.4.28): a troca obrigatória existe para
    // tirar a senha inicial de uso, e repeti-la anulava o propósito.
    if (hashAtual && (await bcrypt.compare(data.newPassword, hashAtual)))
      recusar(400, "A nova senha precisa ser diferente da atual.");
    const hash = await bcrypt.hash(data.newPassword, 12);
    // A troca entra no histórico (1.4.30) só como "Senha: (sigiloso)": nem a
    // senha nem o hash vão para lá (ver `diferencas.ts`).
    await comHistorico(historicoUsuario(sessao, sessao.userId), (executor) =>
      executor.execute(
        `UPDATE managed_users
            SET password_hash = @p1, must_change_password = @p2, updated_at = @p3
          WHERE id = @p0`,
        [sessao.userId, hash, false, new Date()],
      ),
    );
    // Trocar a senha invalida TODAS as sessões do usuário (o caso típico é "trocei
    // por suspeita de acesso indevido") e recria a atual — quem trocou continua
    // logado com um cookie novo; qualquer sessão paralela cai.
    await revogarSessoesDoUsuario(sessao.userId);
    await criarSessao(sessao.userId);
    return { ok: true };
  });
