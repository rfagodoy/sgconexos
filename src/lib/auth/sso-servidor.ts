/**
 * Conversa com o provedor OIDC (Entra ID ou ADFS 2016+).
 *
 * ⚠️ SÓ SERVIDOR. O `clientSecret` é lido aqui e nunca sai desta camada.
 *
 * O fluxo é o Authorization Code com PKCE, em dois passos separados por um
 * redirect ao provedor:
 *
 *   1. `iniciar()`   monta a URL de autorização e guarda state/nonce/verifier
 *                    num cookie HttpOnly de vida curta.
 *   2. `concluir()`  recebe o código de volta, troca por tokens, valida o
 *                    id_token e diz QUEM é a pessoa.
 *
 * Quem cria a sessão do sistema é o chamador (`sso-actions`), não este módulo:
 * aqui só se descobre a identidade; decidir se ela pode entrar é outra
 * responsabilidade.
 */
import {
  discovery,
  buildAuthorizationUrl,
  authorizationCodeGrant,
  randomState,
  randomNonce,
  randomPKCECodeVerifier,
  calculatePKCECodeChallenge,
  ClientSecretPost,
  type Configuration,
} from "openid-client";
import {
  getCookie,
  setCookie,
  deleteCookie,
  getRequestProtocol,
} from "@tanstack/react-start/server";
import { queryOne } from "@/db/client";
import { SSO_PADRAO, urlDescoberta, redirectUri, type SsoConfig } from "./sso-config";

const SYSTEM_ID = "system";
const SSO_KEY = "sso";

/**
 * Cookie com o que precisa sobreviver ao redirect até o provedor e voltar.
 *
 * `sameSite: "lax"` é obrigatório aqui: o provedor devolve o usuário por uma
 * navegação de topo vinda de OUTRO site, e `strict` não mandaria o cookie —
 * o callback receberia o código sem ter contra o que conferir o `state`, que é
 * exatamente a proteção que ele existe para dar.
 *
 * Dez minutos: é uma ida e volta a uma tela de login, não uma sessão.
 */
const COOKIE_FLUXO = "sg_sso_fluxo";
const FLUXO_MS = 10 * 60_000;

interface EstadoFluxo {
  state: string;
  nonce: string;
  verifier: string;
  /** Para onde mandar depois de entrar. */
  destino: string;
}

/** Identidade devolvida pelo provedor, já validada. */
export interface IdentidadeSso {
  /** `preferred_username` ou `upn` — é por ele que casamos com o cadastro. */
  login: string;
  nome: string;
  email: string;
  grupos: string[];
}

// ─── Configuração ─────────────────────────────────────────────────────────────

/** Config gravada, COM o segredo. Uso interno. */
export async function lerSsoConfig(): Promise<SsoConfig> {
  const row = await queryOne<{ value: string }>(
    `SELECT value FROM user_preferences WHERE user_id = @p0 AND [key] = @p1`,
    [SYSTEM_ID, SSO_KEY],
  );
  if (!row) return { ...SSO_PADRAO };
  const cfg = { ...SSO_PADRAO, ...(JSON.parse(row.value) as Partial<SsoConfig>) };
  // O segredo fica cifrado no banco (1.4.23, ver `segredos.ts`).
  const { revelar, avisarSegredoIlegivel } = await import("@/lib/segredos");
  cfg.clientSecret = revelar(cfg.clientSecret, (motivo) =>
    avisarSegredoIlegivel("o segredo do login pela conta da empresa", motivo),
  );
  return cfg;
}

/**
 * Descoberta do provedor.
 *
 * Sem cache de propósito: é uma chamada por login, e um cache guardaria chaves
 * de assinatura antigas depois de uma rotação no provedor — o sintoma seria
 * "ninguém consegue entrar" numa terça-feira sem ninguém ter mexido em nada.
 * A própria biblioteca já cuida do cache do JWKS dentro da `Configuration`.
 */
async function configurar(cfg: SsoConfig): Promise<Configuration> {
  return discovery(
    new URL(urlDescoberta(cfg)),
    cfg.clientId.trim(),
    undefined,
    ClientSecretPost(cfg.clientSecret),
  );
}

/**
 * Confere se o provedor responde e se o que foi digitado bate.
 *
 * Usado pelo botão "Testar" da tela de Configurações — errar tenant, host ou
 * segredo é o problema mais comum, e descobrir isso na hora do primeiro login
 * de um usuário real é caro.
 */
export async function testarProvedor(
  cfg: SsoConfig,
): Promise<{ ok: boolean; mensagem: string; detalhe?: string }> {
  try {
    const conf = await configurar(cfg);
    const meta = conf.serverMetadata();
    return {
      ok: true,
      mensagem: "Provedor respondeu e as credenciais foram aceitas.",
      detalhe:
        `Emissor: ${meta.issuer}\n` +
        `Autorização: ${meta.authorization_endpoint ?? "—"}\n` +
        `Token: ${meta.token_endpoint ?? "—"}\n\n` +
        `Registre este endereço de retorno no provedor:\n${redirectUri(cfg.urlBase)}`,
    };
  } catch (erro) {
    const msg = erro instanceof Error ? erro.message : String(erro);
    return {
      ok: false,
      mensagem: "Não foi possível falar com o provedor.",
      detalhe:
        `${msg}\n\n` +
        `Confira: o endereço de descoberta (${urlDescoberta(cfg)}/.well-known/openid-configuration) ` +
        `abre no navegador do servidor? O Client ID e o segredo estão corretos e não expiraram? ` +
        `O servidor alcança a internet (Entra) ou o ADFS pela rede?`,
    };
  }
}

// ─── Passo 1: mandar o usuário ao provedor ────────────────────────────────────

export async function iniciar(destino: string): Promise<string> {
  const cfg = await lerSsoConfig();
  if (!cfg.habilitado) throw new Error("O login pelo provedor não está habilitado.");

  const conf = await configurar(cfg);

  const state = randomState();
  const nonce = randomNonce();
  const verifier = randomPKCECodeVerifier();
  const challenge = await calculatePKCECodeChallenge(verifier);

  const estado: EstadoFluxo = { state, nonce, verifier, destino };
  setCookie(COOKIE_FLUXO, JSON.stringify(estado), {
    httpOnly: true,
    sameSite: "lax",
    secure: getRequestProtocol() === "https",
    path: "/",
    maxAge: Math.floor(FLUXO_MS / 1000),
  });

  const url = buildAuthorizationUrl(conf, {
    redirect_uri: redirectUri(cfg.urlBase),
    scope: "openid profile email",
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });

  return url.href;
}

// ─── Passo 2: receber de volta ────────────────────────────────────────────────

export async function concluir(urlAtual: string): Promise<{
  identidade: IdentidadeSso;
  destino: string;
}> {
  const cfg = await lerSsoConfig();
  if (!cfg.habilitado) throw new Error("O login pelo provedor não está habilitado.");

  const cru = getCookie(COOKIE_FLUXO);
  if (!cru) {
    throw new Error(
      "A tentativa de login expirou ou foi aberta em outra janela. Volte à tela de entrada e tente de novo.",
    );
  }
  deleteCookie(COOKIE_FLUXO, { path: "/" });

  let estado: EstadoFluxo;
  try {
    estado = JSON.parse(cru) as EstadoFluxo;
  } catch {
    throw new Error("A tentativa de login ficou inválida. Tente de novo.");
  }

  const conf = await configurar(cfg);

  // A biblioteca confere `state`, `nonce`, a assinatura do id_token, o emissor,
  // a audiência e a validade. Falha aqui é falha de autenticação, não detalhe
  // técnico — por isso o erro sobe.
  const tokens = await authorizationCodeGrant(conf, new URL(urlAtual), {
    pkceCodeVerifier: estado.verifier,
    expectedState: estado.state,
    expectedNonce: estado.nonce,
  });

  const claims = tokens.claims();
  if (!claims) throw new Error("O provedor não devolveu um id_token válido.");

  const claimsCru = claims as Record<string, unknown>;
  const texto = (valor: unknown) => (typeof valor === "string" ? valor : "");

  // Entra ID: o token tem de vir do tenant configurado (1.4.28). O emissor já é
  // conferido pela biblioteca, mas com um tenant genérico ("common",
  // "organizations") o `tid` é a única garantia de que a conta é da empresa.
  if (
    cfg.tipo === "entra" &&
    texto(claimsCru.tid).toLowerCase() !== cfg.tenantId.trim().toLowerCase()
  )
    throw new Error("A conta não pertence ao diretório configurado no sistema.");

  // `preferred_username` é o que o Entra manda; `upn` é o costume do ADFS. No
  // Entra, sem cair para `email` (1.4.28): em contas convidadas é um atributo
  // editável, e o Entra sempre manda `preferred_username`. No ADFS o e-mail vem
  // do AD da empresa e continua valendo, como antes.
  const login =
    texto(claimsCru.preferred_username) ||
    texto(claimsCru.upn) ||
    (cfg.tipo === "adfs" ? texto(claimsCru.email) : "") ||
    texto(claimsCru.sub);
  if (!login) throw new Error("O provedor não informou o nome de usuário.");

  const cru2 = claimsCru[cfg.claimGrupos.trim()];
  const grupos = Array.isArray(cru2)
    ? cru2.filter((grupo): grupo is string => typeof grupo === "string")
    : typeof cru2 === "string"
      ? [cru2]
      : [];

  return {
    identidade: {
      login: login.trim(),
      nome: texto(claimsCru.name) || login,
      email: texto(claimsCru.email) || texto(claimsCru.preferred_username) || "",
      grupos,
    },
    destino: estado.destino || "/",
  };
}
