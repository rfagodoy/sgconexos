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
  camposDoProvedorAlterados,
  destinoInterno,
  recusaCamposDoProvedor,
  validarSso,
  type SsoConfig,
  type SsoConfigPublica,
  urlDescoberta,
} from "@/lib/auth/sso-config";
import type { Executor } from "@/lib/historico/registrar";
import type { Sessao } from "@/lib/auth/sessao";
import { recusar, validar } from "./entrada";
import {
  LIMITES_TEXTO,
  aceitaEmailDoProvedor,
  conferirAtribuicaoDePerfil,
  conferirMudancaDeUsuario,
  listaDePermissoes,
  perfilPeloSso,
  temTodasAsPermissoes,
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

/**
 * Só quem tem TODAS as permissões troca a identidade do provedor (1.4.33,
 * revisão de 27/11/2026, S2).
 *
 * Bastava `administracao.configuracoes`: quem só tinha essa permissão apontava
 * o login para um provedor dele (tipo ADFS, host e credenciais próprios),
 * autenticava lá com o login de um administrador completo e entrava como ele.
 * Compara com o que está gravado: salvar SEM mexer nesses campos (trocar o
 * texto do botão, por exemplo) continua valendo para o administrador menor.
 *
 * Vale também para o "Testar provedor": com os campos trocados, o teste faria
 * o servidor buscar a descoberta no host que o autor escolhesse.
 */
async function exigirPoderSobreOProvedor(
  sessao: Sessao,
  atual: SsoConfig,
  novo: Parameters<typeof camposDoProvedorAlterados>[1],
  /** Os mapeamentos pedidos; omitido no "Testar provedor", que não os usa. */
  mapeamentos?: ReadonlyArray<Mapeamento>,
): Promise<void> {
  const alterados = camposDoProvedorAlterados(atual, novo);
  // Os mapeamentos de grupo também (revisão da 1.4.33): eles decidem o perfil
  // de cada um a cada entrada. Quem só tinha `configuracoes` punha no topo da
  // lista "o grupo em que todos estão → Consulta", e no login seguinte os
  // administradores completos caíam para Consulta.
  const mapeamentosMudaram =
    mapeamentos !== undefined &&
    chaveDosMapeamentos(mapeamentos) !== chaveDosMapeamentos(atual.mapeamentos);
  if (!alterados.length && !mapeamentosMudaram) return;
  const { TODAS_PERMISSOES } = await import("@/lib/auth/permissions");
  if (temTodasAsPermissoes(sessao.permissoes, TODAS_PERMISSOES)) return;
  if (alterados.length) recusar(403, recusaCamposDoProvedor(alterados));
  recusar(
    403,
    "Você não pode alterar os mapeamentos de grupo: eles decidem o perfil de cada pessoa a " +
      "cada entrada, e só um administrador com todas as permissões do sistema pode mudá-los.",
  );
}

export const saveSsoConfig = createServerFn({ method: "POST" })
  .validator(validar(ssoSchema, ROTULOS_SSO))
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const sessao = await exigirPermissao("administracao.configuracoes");
    const { comHistorico } = await import("@/lib/historico/registrar");
    const { lerSsoConfig } = await import("@/lib/auth/sso-servidor");

    const atual = await lerSsoConfig();
    await exigirPoderSobreOProvedor(sessao, atual, data, data.mapeamentos);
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
    const { proteger, faltaChaveParaGuardar } = await import("@/lib/segredos");
    // Sem chave no servidor, segredo novo não é gravado em texto puro (1.4.34).
    const semChave = faltaChaveParaGuardar(data.clientSecret);
    if (semChave) recusar(400, semChave);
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
    const sessao = await exigirPermissao("administracao.configuracoes");
    const { lerSsoConfig, testarProvedor } = await import("@/lib/auth/sso-servidor");
    const atual = await lerSsoConfig();
    // Testar um provedor DIFERENTE do gravado também é só para quem tem todas
    // as permissões (1.4.33): ver `exigirPoderSobreOProvedor`. Ligar/desligar
    // não muda o que o teste faz, então não conta aqui.
    await exigirPoderSobreOProvedor(sessao, atual, { ...data, habilitado: atual.habilitado });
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
 * As falhas do login pelo provedor, do jeito que quem ainda não entrou pode
 * ver (1.4.33, revisão de 27/11/2026, S3 e S8 — ver `sso-falhas.ts`).
 *
 *   • recusa esperada (login desligado, tentativa expirada ou inválida): já
 *     chega como recusa 4xx de `sso-servidor.ts` e passa direto, sem registro;
 *   • o provedor recusou: 403 com o CÓDIGO dele e uma frase fixa, sem registro.
 *     "AADSTS7000215" é como o administrador descobre que colou o ID do segredo
 *     no lugar do valor, e a tela de entrada é o único lugar onde ele vê isso
 *     antes de conseguir entrar (1.4.23). O texto livre do provedor não vai;
 *   • o resto (rede, descoberta, token que não confere): vai para
 *     Administração › Erros com teto por janela de tempo, e a tela recebe uma
 *     frase fixa com a referência. O texto cru — que traz o nome do servidor
 *     interno — fica só no registro.
 *
 * Até a 1.4.32 toda falha gravava uma linha e devolvia o texto cru: qualquer
 * um, sem login, enchia a tabela de erros, mesmo com o SSO desligado.
 *
 * O status do inesperado é 403, não 5xx, de propósito: com 5xx o registro
 * central (`src/start.ts`) gravaria a falha de novo, sem teto, e trocaria a
 * frase.
 */
async function comFalhaDoSsoTratada<T>(origem: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (erro) {
    if (erro != null && typeof erro === "object" && "statusCode" in erro) throw erro;
    const {
      recusaDoProvedor,
      retornoInvalido,
      causaDaFalha,
      cotaDeRegistroSso,
      cotaDeLogSso,
      fraseDaFalhaInesperada,
    } = await import("@/lib/auth/sso-falhas");
    const doProvedor = recusaDoProvedor(erro);
    if (doProvedor) recusar(403, doProvedor);
    // Endereço de retorno que não confere com a tentativa (sem código, `state`
    // errado): é o que chega de um link forjado ou repetido, e quem o monta é
    // quem chama. Recusa esperada, sem registro (revisão da 1.4.33): contada
    // como inesperada, dez chamadas anônimas esgotavam a cota e as falhas de
    // verdade deixavam de ser registradas.
    if (retornoInvalido(erro))
      recusar(400, "A tentativa de login ficou inválida. Volte à tela de entrada e tente de novo.");
    const cota = cotaDeRegistroSso.pedir();
    if (!cota) {
      // Fora da cota de Administração › Erros, a falha ainda vai para o arquivo
      // de log (com teto próprio): nenhuma some sem deixar rastro.
      if (cotaDeLogSso.pedir())
        avisar("sso: falha sem registro em Administração › Erros (cota da janela)", erro, {
          causa: causaDaFalha(erro),
        });
      recusar(403, fraseDaFalhaInesperada(null));
    }
    const { registrarErro, novaReferencia } = await import("@/lib/log");
    const referencia = novaReferencia();
    await registrarErro(origem, erro, {
      contexto: {
        referencia,
        causa: causaDaFalha(erro),
        ...(cota.omitidasAntes ? { falhasSemRegistroAntes: cota.omitidasAntes } : {}),
      },
    });
    recusar(403, fraseDaFalhaInesperada(referencia));
  }
}

export const iniciarLoginSso = createServerFn({ method: "POST" })
  .validator(z.object({ destino: z.string().optional() }))
  .handler(async ({ data }): Promise<{ url: string }> => {
    rotaPublica();
    const { iniciar } = await import("@/lib/auth/sso-servidor");
    // Só caminho DESTE site: aceitar destino absoluto viraria um redirecionador
    // aberto, útil para phishing com o domínio do cliente. A regra é uma só,
    // na ida e na volta (1.4.33): ver `destinoInterno`.
    const destino = destinoInterno(data.destino);
    return {
      url: await comFalhaDoSsoTratada("Login pela conta da empresa", () => iniciar(destino)),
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
 * 3. O perfil EM VIGOR sai do GRUPO quando algum mapeamento casar; senão, é
 *    o perfil DO CADASTRO. Assim o cliente pode governar pelo AD sem perder o
 *    ajuste caso a caso.
 *
 * ─── DOIS PERFIS (1.4.33, revisão de 27/11/2026, S1) ────────────────────────
 *
 * Até a 1.4.32 o perfil do grupo era gravado em `profile_id`, a única coluna:
 * o "perfil do cadastro" da regra 3 passava a ser o do grupo. Maria entrava
 * pelo grupo dos administradores, a TI a tirava do grupo, e no login seguinte
 * nenhum mapeamento casava — e ela continuava administradora.
 *
 * Agora o login recalcula `profile_id` (em vigor) a cada entrada e NUNCA mexe
 * em `perfil_base_id` (do cadastro, escolhido na tela de Usuários): quem sai
 * do grupo volta para o perfil do cadastro. A única gravação em
 * `perfil_base_id` aqui é preencher um NULL com o perfil que estava em vigor
 * (usuário inserido sem a coluna): sem isso, o primeiro login pelo grupo
 * apagaria o único registro do perfil do cadastro.
 */
export const concluirLoginSso = createServerFn({ method: "POST" })
  .validator(z.object({ url: z.string() }))
  .handler(async ({ data }): Promise<{ destino: string }> => {
    rotaPublica();
    const { concluir, lerSsoConfig } = await import("@/lib/auth/sso-servidor");
    const { queryOne } = await import("@/db/client");
    const { comHistorico } = await import("@/lib/historico/registrar");

    const { identidade, destino } = await comFalhaDoSsoTratada("Login pela conta da empresa", () =>
      concluir(data.url),
    );
    const cfg = await lerSsoConfig();

    const login = identidade.login.toLowerCase();
    const usuario = await queryOne<{
      id: string;
      active: boolean;
      profileId: string;
      perfilBaseId: string | null;
      email: string | null;
    }>(
      `SELECT id, active, profile_id AS profileId, perfil_base_id AS perfilBaseId, email
         FROM managed_users WHERE login = @p0`,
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
    // a prioridade, e é por isso que a tela deixa reordenar. Sem nenhum, vale
    // o perfil DO CADASTRO (1.4.33) — não o que estava em vigor, que pode ser
    // o de um grupo do qual a pessoa já saiu.
    const perfilDoCadastro = usuario.perfilBaseId ?? usuario.profileId;
    const { perfilId: perfilCalculado } = perfilPeloSso({
      grupos: identidade.grupos,
      mapeamentos: cfg.mapeamentos,
      perfilDoCadastro,
    });

    // Nome e e-mail vêm do provedor, mas só o que cabe no cadastro (1.4.33).
    const nome = identidade.nome.trim().slice(0, LIMITES_TEXTO.nomeUsuario);
    const emailDoProvedor = identidade.email.trim();
    const emailMudou = emailDoProvedor.toLowerCase() !== (usuario.email ?? "").trim().toLowerCase();

    // O perfil que o grupo do AD decide muda o perfil em vigor do usuário:
    // entra no histórico (1.4.30) como feito pelo sistema, origem "sso" — a
    // volta ao perfil do cadastro, de quem saiu do grupo, também. Entrar sem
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
        // é o sistema, não o próprio usuário. Vale igual para a volta ao
        // perfil do cadastro (1.4.33): o último administrador que sai do grupo
        // continua administrador, com o aviso, até existir outro.
        let perfilFinal = perfilCalculado;
        let perfilPedido = perfilCalculado;
        if (perfilCalculado !== usuario.profileId) {
          const { lerEstadoAdministracao } = await import("./guarda-admin");
          const estado = await lerEstadoAdministracao(executor);
          // Mapeamento que aponta para um perfil que não existe mais (gravado
          // antes de a exclusão de perfil conferir os mapeamentos): vale o
          // perfil do cadastro, e o aviso fica no registro — antes o UPDATE
          // batia na chave estrangeira e o login falhava.
          if (!estado.perfis.has(perfilCalculado)) {
            avisar("sso: mapeamento de grupo aponta para um perfil que não existe", null, {
              login: identidade.login,
              perfilCalculado,
            });
            perfilPedido = estado.perfis.has(perfilDoCadastro)
              ? perfilDoCadastro
              : usuario.profileId;
          }
          perfilFinal = perfilPedido;
          const recusa =
            perfilPedido === usuario.profileId
              ? null
              : conferirMudancaDeUsuario({
                  usuarios: estado.usuarios,
                  perfilEhAdmin: estado.perfilEhAdmin,
                  autorId: "",
                  alvo: { id: usuario.id, ativo: true, perfilId: perfilPedido },
                });
          if (recusa) {
            avisar("sso: perfil em vigor mantido para não tirar o último administrador", null, {
              login: identidade.login,
              perfilCalculado: perfilPedido,
            });
            perfilFinal = usuario.profileId;
          }
        }
        // E-mail único (1.4.33, S6). O e-mail do provedor era gravado sem a
        // regra da tela de Usuários (1.4.31): se já fosse o de outro usuário,
        // ficavam dois cadastros com o mesmo e-mail, e o login por e-mail
        // passava a escolher o mais antigo. Nesse caso fica o e-mail gravado,
        // com aviso no log — e a pessoa entra do mesmo jeito. Só consulta
        // quando o e-mail mudou, que é raro.
        let email = "";
        if (emailMudou && emailDoProvedor) {
          const [outro] = await executor.query<{ id: string }>(
            `SELECT TOP (1) id FROM managed_users
              WHERE id <> @p0 AND email <> ''
                AND LOWER(LTRIM(RTRIM(email))) = LOWER(@p1)`,
            [usuario.id, emailDoProvedor],
          );
          if (aceitaEmailDoProvedor(emailDoProvedor, !!outro)) email = emailDoProvedor;
          else
            avisar("sso: e-mail do provedor não gravado (já é de outro usuário)", null, {
              login: identidade.login,
            });
        }
        // `perfil_base_id` só é preenchido quando está NULL, com o perfil que
        // estava em vigor ANTES deste UPDATE (o SQL Server lê os valores
        // antigos do lado direito). Nunca é trocado aqui.
        return executor.execute(
          `UPDATE managed_users
              SET ad_sync = 1,
                  perfil_base_id = COALESCE(perfil_base_id, profile_id),
                  profile_id = @p1,
                  name = CASE WHEN @p2 <> '' THEN @p2 ELSE name END,
                  email = CASE WHEN @p3 <> '' THEN @p3 ELSE email END,
                  updated_at = @p4
            WHERE id = @p0`,
          [usuario.id, perfilFinal, nome, email, new Date()],
        );
      },
    );

    await criarSessao(usuario.id);
    // Só caminho deste site (S4): `concluir` já revalidou o que veio do
    // cookie; conferido de novo no ponto em que sai para o navegador.
    return { destino: destinoInterno(destino) };
  });
