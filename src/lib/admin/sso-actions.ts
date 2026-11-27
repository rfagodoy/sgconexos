/**
 * Login único (SSO) — configuração e fluxo de entrada.
 *
 * Ver `@/lib/auth/sso-config` para o desenho e `@/lib/auth/sso-servidor` para a
 * conversa com o provedor.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { exigirPermissao, rotaPublica, criarSessao } from "@/lib/auth/sessao";
import {
  SSO_PADRAO,
  LOGIN_EMERGENCIA,
  validarSso,
  type SsoConfig,
  type SsoConfigPublica,
  urlDescoberta,
} from "@/lib/auth/sso-config";
import type { Executor } from "@/lib/historico/registrar";
import { recusar, validar } from "./entrada";
import {
  conferirAtribuicaoDePerfil,
  conferirMudancaDeUsuario,
  listaDePermissoes,
} from "./regras-administracao";
import { avisar } from "@/lib/aviso";

const SYSTEM_ID = "system";
const SSO_KEY = "sso";

/**
 * Histórico de alterações (1.4.30): a config de SSO como o histórico a vê. O
 * `clientSecret` cifrado muda a cada gravação (IV aleatório), então no lugar
 * dele vai um resumo SHA-256 do valor claro — o nome do campo casa com o
 * padrão de sigilo, e `diferencas.ts` grava só "(sigiloso)" quando ele muda.
 */
async function fotografiaSso(executor: Executor) {
  const [linha] = await executor.query<{ value: string }>(
    `SELECT value FROM user_preferences WITH (UPDLOCK, HOLDLOCK) WHERE id = @p0`,
    [`${SYSTEM_ID}:${SSO_KEY}`],
  );
  if (!linha) return null;
  const { clientSecret, ...resto } = JSON.parse(linha.value) as SsoConfig;
  const { revelar } = await import("@/lib/segredos");
  const { createHash } = await import("node:crypto");
  const claro = revelar(clientSecret);
  return {
    ...resto,
    clientSecret: claro ? createHash("sha256").update(claro).digest("hex") : null,
  };
}

/**
 * Tetos e formato (1.4.31). Antes qualquer texto de qualquer tamanho passava,
 * inclusive mapeamento com grupo vazio e para um perfil que não existe —
 * quem entrasse por aquele grupo ficava com um `profile_id` sem perfil, isto
 * é, sem permissão nenhuma e sem que a tela explicasse por quê. A existência
 * do perfil é conferida em `saveSsoConfig`, que fala com o banco.
 */
const mapeamentoSchema = z.object({
  grupo: z
    .string()
    .trim()
    .min(1, "Informe o grupo (nome ou GUID).")
    .max(256, "No máximo 256 caracteres."),
  perfilId: z.string().min(1, "Escolha o perfil.").max(150),
});

const texto = (max: number) => z.string().trim().max(max, `No máximo ${max} caracteres.`);

const ssoSchema = z.object({
  habilitado: z.boolean(),
  tipo: z.enum(["entra", "adfs"]),
  tenantId: texto(100),
  adfsHost: texto(255),
  clientId: texto(200),
  /** Vazio = manter o segredo que já está gravado. */
  clientSecret: z.string().max(2000, "No máximo 2000 caracteres."),
  urlBase: texto(500),
  claimGrupos: texto(200),
  mapeamentos: z.array(mapeamentoSchema).max(200, "No máximo 200 mapeamentos."),
  rotuloBotao: texto(100),
});

const ROTULOS_SSO = {
  tenantId: "Tenant ID",
  adfsHost: "Servidor ADFS",
  clientId: "Client ID",
  clientSecret: "Client Secret",
  urlBase: "Endereço público",
  claimGrupos: "Claim de grupos",
  mapeamentos: "Mapeamentos",
  rotuloBotao: "Texto do botão",
};

/** Cada perfil dos mapeamentos existe? Recusa 400 com o grupo que aponta errado. */
type Mapeamento = { grupo: string; perfilId: string };

/** A lista de mapeamentos como texto comparável: grupo sem caixa, na ordem. */
const chaveDosMapeamentos = (lista: ReadonlyArray<Mapeamento>) =>
  JSON.stringify(
    lista.map((mapeamento) => [mapeamento.grupo.trim().toLowerCase(), mapeamento.perfilId]),
  );

/**
 * Os perfis dos mapeamentos existem e — só concede o que tem (revisão da
 * 1.4.31) — cabem nas permissões do autor. Sem isto, quem só tinha
 * `configuracoes` mapeava um grupo do AD em que já está para o perfil de
 * sistema e, no próximo login pelo SSO, virava administrador completo.
 *
 * Mapeamento para um perfil acima do autor só pode ficar como está: se a lista
 * já tem um (posto por um administrador completo), o autor menor não mexe na
 * lista — nem na ordem, que decide qual perfil vence para quem está em dois
 * grupos — mas continua salvando o resto da configuração.
 */
async function exigirPerfisDosMapeamentos(
  mapeamentos: Mapeamento[],
  atuais: ReadonlyArray<Mapeamento>,
  autor: ReadonlySet<string>,
) {
  if (!mapeamentos.length && !atuais.length) return;
  const { query } = await import("@/db/client");
  const { TODAS_PERMISSOES } = await import("@/lib/auth/permissions");
  const perfis = new Map(
    (
      await query<{ id: string; permissions: string | null }>(
        `SELECT id, permissions FROM access_profiles`,
      )
    ).map((perfil) => [perfil.id, listaDePermissoes(perfil.permissions, TODAS_PERMISSOES)]),
  );
  const errado = mapeamentos.find((mapeamento) => !perfis.has(mapeamento.perfilId));
  if (errado)
    recusar(
      400,
      `Dados inválidos. Mapeamentos: o grupo "${errado.grupo}" aponta para um perfil que não existe.`,
    );
  if (chaveDosMapeamentos(mapeamentos) === chaveDosMapeamentos(atuais)) return;
  for (const mapeamento of [...atuais, ...mapeamentos]) {
    const recusa = conferirAtribuicaoDePerfil({
      autor,
      permissoesDoPerfil: perfis.get(mapeamento.perfilId) ?? [],
    });
    if (recusa)
      recusar(
        403,
        `Os mapeamentos de grupo envolvem o grupo "${mapeamento.grupo}", cujo perfil tem ` +
          "permissões que você não tem. Só um administrador com essas permissões pode " +
          "alterar os mapeamentos.",
      );
  }
}

// ─── Configuração ─────────────────────────────────────────────────────────────

/**
 * Config para a tela — SEM o segredo.
 *
 * Devolver o `clientSecret` mandaria uma credencial do provedor para o
 * navegador a cada abertura da tela, onde qualquer extensão a lê. A tela só
 * precisa saber se existe um segredo gravado.
 */
export const getSsoConfig = createServerFn({ method: "GET" }).handler(
  async (): Promise<SsoConfigPublica> => {
    await exigirPermissao("administracao.configuracoes");
    const { lerSsoConfig } = await import("@/lib/auth/sso-servidor");
    const cfg = await lerSsoConfig();
    const { clientSecret, ...resto } = cfg;
    return { ...resto, temSegredo: clientSecret.length > 0 };
  },
);

/**
 * O segredo guardado, quando o provedor continua o mesmo (1.4.28). Ele vai no
 * pedido de token ao provedor: se o administrador trocasse o tenant, o host do
 * ADFS ou o client ID sem redigitar o segredo, ele seria enviado a um provedor
 * qualquer. Mudou o destino → o segredo precisa ser digitado de novo.
 */
function segredoGuardadoPara(
  atual: Pick<SsoConfig, "tipo" | "tenantId" | "adfsHost" | "clientId" | "clientSecret">,
  novo: Pick<SsoConfig, "tipo" | "tenantId" | "adfsHost" | "clientId">,
): string {
  if (!atual.clientSecret) return "";
  if (
    urlDescoberta(atual) !== urlDescoberta(novo) ||
    atual.clientId.trim() !== novo.clientId.trim()
  )
    recusar(
      400,
      "O provedor (tipo, tenant, host do ADFS ou client ID) mudou: digite o segredo de novo.",
    );
  return atual.clientSecret;
}

export const saveSsoConfig = createServerFn({ method: "POST" })
  .validator(validar(ssoSchema, ROTULOS_SSO))
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const sessao = await exigirPermissao("administracao.configuracoes");
    const { comHistorico } = await import("@/lib/historico/registrar");
    const { lerSsoConfig } = await import("@/lib/auth/sso-servidor");

    const atual = await lerSsoConfig();
    await exigirPerfisDosMapeamentos(data.mapeamentos, atual.mapeamentos, sessao.permissoes);
    // Segredo em branco = não mexer no que está gravado. A tela nunca recebe o
    // valor atual, então enviá-lo de volta vazio é o caso NORMAL de quem só
    // mudou outro campo — tratar isso como "apagar o segredo" quebraria o SSO
    // a cada edição de rótulo.
    const clientSecret = data.clientSecret.trim() || segredoGuardadoPara(atual, data);

    const cfg: SsoConfig = { ...SSO_PADRAO, ...data, clientSecret };

    // O servidor valida de novo: a tela avisa enquanto se digita, mas quem
    // decide é aqui.
    const erros = validarSso(cfg, clientSecret.length > 0);
    if (erros.length) recusar(400, erros.join(" "));

    const id = `${SYSTEM_ID}:${SSO_KEY}`;
    // O segredo vai cifrado para o banco (1.4.23, ver `segredos.ts`).
    const { proteger } = await import("@/lib/segredos");
    const gravavel: SsoConfig = { ...cfg, clientSecret: proteger(cfg.clientSecret) };
    await comHistorico(
      {
        autor: sessao,
        cadastro: "configuracoes",
        registroId: SSO_KEY,
        fotografia: fotografiaSso,
        descricao: () => "Login único (SSO)",
      },
      (executor) =>
        executor.execute(
          `UPDATE user_preferences SET value = @p1, updated_at = @p2 WHERE id = @p0;
           IF @@ROWCOUNT = 0
             INSERT INTO user_preferences (id, user_id, [key], value, updated_at)
             VALUES (@p0, @p3, @p4, @p1, @p2);`,
          [id, JSON.stringify(gravavel), new Date(), SYSTEM_ID, SSO_KEY],
        ),
    );
    return { ok: true };
  });

export const testarSso = createServerFn({ method: "POST" })
  .validator(validar(ssoSchema, ROTULOS_SSO))
  .handler(async ({ data }) => {
    await exigirPermissao("administracao.configuracoes");
    const { lerSsoConfig, testarProvedor } = await import("@/lib/auth/sso-servidor");
    const atual = await lerSsoConfig();
    const cfg: SsoConfig = {
      ...SSO_PADRAO,
      ...data,
      clientSecret: data.clientSecret.trim() || segredoGuardadoPara(atual, data),
    };
    return testarProvedor(cfg);
  });

// ─── O que a tela de LOGIN precisa saber ──────────────────────────────────────

/**
 * Estado do SSO para a tela de entrada, antes de qualquer autenticação.
 *
 * Pública de propósito: é lida por quem ainda não entrou. Devolve só o que
 * decide o desenho da tela — nada de tenant, client id ou endpoints.
 */
export const estadoSsoPublico = createServerFn({ method: "GET" }).handler(async () => {
  rotaPublica();
  const { lerSsoConfig } = await import("@/lib/auth/sso-servidor");
  const cfg = await lerSsoConfig();
  return {
    habilitado: cfg.habilitado,
    rotuloBotao: cfg.rotuloBotao || SSO_PADRAO.rotuloBotao,
    loginEmergencia: LOGIN_EMERGENCIA,
  };
});

/**
 * A falha do login pelo provedor chega à tela COM o texto dela (1.4.23).
 *
 * Os demais erros inesperados viram uma frase genérica (ver `ERRO_GENERICO`),
 * mas aqui o texto é o diagnóstico: "AADSTS7000215" é como o administrador
 * descobre que colou o ID do segredo no lugar do valor, e a tela de entrada é
 * o único lugar onde ele vê isso antes de conseguir entrar no sistema. O erro
 * continua indo para Administração › Erros.
 */
async function comMensagemDoProvedor<T>(origem: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (erro) {
    if (erro != null && typeof erro === "object" && "statusCode" in erro) throw erro;
    const { registrarErro } = await import("@/lib/log");
    await registrarErro(origem, erro);
    recusar(403, erro instanceof Error ? erro.message : String(erro));
  }
}

export const iniciarLoginSso = createServerFn({ method: "POST" })
  .validator(z.object({ destino: z.string().optional() }))
  .handler(async ({ data }): Promise<{ url: string }> => {
    rotaPublica();
    const { iniciar } = await import("@/lib/auth/sso-servidor");
    // Só caminho interno: aceitar destino absoluto viraria um redirecionador
    // aberto, útil para phishing com o domínio do cliente.
    // Caminho DESTE site (1.4.28): "//outro.com" e "/\outro.com" começam com
    // "/" mas o navegador os lê como outro endereço.
    const destino = data.destino && /^\/(?![/\\])/.test(data.destino) ? data.destino : "/";
    return {
      url: await comMensagemDoProvedor("Login pela conta da empresa", () => iniciar(destino)),
    };
  });

/**
 * Conclui o login: valida o retorno do provedor e decide se a pessoa entra.
 *
 * ─── AS TRÊS REGRAS, NESTA ORDEM ────────────────────────────────────────────
 *
 * 1. O login precisa EXISTIR em `managed_users`. Autenticar no provedor prova
 *    quem a pessoa é, não que ela deva usar este sistema — o cliente escolheu
 *    que ninguém é criado automaticamente.
 * 2. A conta precisa estar ativa.
 * 3. O perfil sai do GRUPO quando algum mapeamento casar; senão, fica o que
 *    está no cadastro. Assim o cliente pode governar pelo AD sem perder o
 *    ajuste caso a caso.
 */
export const concluirLoginSso = createServerFn({ method: "POST" })
  .validator(z.object({ url: z.string() }))
  .handler(async ({ data }): Promise<{ destino: string }> => {
    rotaPublica();
    const { concluir, lerSsoConfig } = await import("@/lib/auth/sso-servidor");
    const { queryOne } = await import("@/db/client");
    const { comHistorico } = await import("@/lib/historico/registrar");

    const { identidade, destino } = await comMensagemDoProvedor("Login pela conta da empresa", () =>
      concluir(data.url),
    );
    const cfg = await lerSsoConfig();

    const login = identidade.login.toLowerCase();
    const usuario = await queryOne<{ id: string; active: boolean; profileId: string }>(
      `SELECT id, active, profile_id AS profileId FROM managed_users WHERE login = @p0`,
      [login],
    );

    if (!usuario) {
      recusar(
        403,
        `A conta "${identidade.login}" foi autenticada pelo provedor, mas não está ` +
          `cadastrada neste sistema. Peça ao administrador para cadastrá-la em ` +
          `Administração › Usuários.`,
      );
    }
    if (!usuario.active) {
      recusar(403, `A conta "${identidade.login}" está inativa neste sistema.`);
    }

    // Grupo → perfil. O primeiro mapeamento que casar vence; a ordem da lista é
    // a prioridade, e é por isso que a tela deixa reordenar.
    const emMinusculas = identidade.grupos.map((grupo) => grupo.toLowerCase());
    const casou = cfg.mapeamentos.find((mapeamento) =>
      emMinusculas.includes(mapeamento.grupo.trim().toLowerCase()),
    );

    const perfilDoGrupo = casou?.perfilId ?? usuario.profileId;

    // O perfil que o grupo do AD decide muda o cadastro do usuário: entra no
    // histórico (1.4.30) como feito pelo sistema, origem "sso". Entrar sem
    // mudar nada não gera linha (só `updated_at` muda, e ele é ignorado).
    await comHistorico(
      {
        autor: null,
        cadastro: "usuarios",
        registroId: usuario.id,
        tabela: "managed_users",
        origem: "sso",
      },
      async (executor) => {
        // Guarda do último administrador (1.4.31), a mesma da tela de
        // usuários e com a mesma leitura travada: um mapeamento de grupo
        // trocado (ou o AD mudando quem está no grupo) não pode tirar o
        // último administrador ativo. Nesse caso o usuário entra com o perfil
        // que já tinha e o aviso fica no registro. Sem `autorId` — quem muda
        // é o sistema, não o próprio usuário.
        let perfilFinal = perfilDoGrupo;
        if (perfilDoGrupo !== usuario.profileId) {
          const { lerEstadoAdministracao } = await import("./guarda-admin");
          const estado = await lerEstadoAdministracao(executor);
          const recusa = conferirMudancaDeUsuario({
            usuarios: estado.usuarios,
            perfilEhAdmin: estado.perfilEhAdmin,
            autorId: "",
            alvo: { id: usuario.id, ativo: true, perfilId: perfilDoGrupo },
          });
          if (recusa) {
            avisar("sso: perfil do grupo mantido para não tirar o último administrador", null, {
              login: identidade.login,
              perfilDoGrupo,
            });
            perfilFinal = usuario.profileId;
          }
        }
        return executor.execute(
          `UPDATE managed_users
              SET ad_sync = 1,
                  profile_id = @p1,
                  name = CASE WHEN @p2 <> '' THEN @p2 ELSE name END,
                  email = CASE WHEN @p3 <> '' THEN @p3 ELSE email END,
                  updated_at = @p4
            WHERE id = @p0`,
          [usuario.id, perfilFinal, identidade.nome, identidade.email, new Date()],
        );
      },
    );

    await criarSessao(usuario.id);
    return { destino };
  });
