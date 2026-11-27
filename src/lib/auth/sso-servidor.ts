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
  enableNonRepudiationChecks,
  type Configuration,
} from "openid-client";
import {
  getCookie,
  setCookie,
  deleteCookie,
  getRequestProtocol,
} from "@tanstack/react-start/server";
import { queryOne } from "@/db/client";
import { recusar } from "@/lib/admin/entrada";
import { avisar } from "@/lib/aviso";
import {
  SSO_PADRAO,
  destinoInterno,
  urlDescoberta,
  redirectUri,
  type SsoConfig,
} from "./sso-config";
import { causaDaFalha, falhaDeCertificado } from "./sso-falhas";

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
 * As chaves públicas (JWKS) ficam dentro da `Configuration`, que também nasce
 * a cada login: são buscadas de novo, pelo mesmo motivo.
 *
 * ─── ASSINATURA DO ID_TOKEN (1.4.33, revisão de 27/11/2026, S5) ─────────────
 *
 * `enableNonRepudiationChecks` liga a conferência da assinatura do id_token
 * contra as chaves públicas do provedor. Sem ela a biblioteca (openid-client
 * 6) NÃO confere a assinatura: o padrão OpenID Connect aceita confiar no TLS
 * quando o token vem direto do endereço de token, e é isso que ela faz por
 * padrão. Até a 1.4.32 um comentário daqui dizia o contrário. Com a
 * conferência ligada, um token alterado ou assinado por outra chave é
 * recusado. Ela NÃO substitui a validação do certificado: as chaves públicas
 * chegam pelo mesmo canal, então desligar essa validação para "resolver" um
 * erro de TLS continua entregando o login a quem estiver no meio do caminho
 * (ver o guia de instalação, Anexo D). Custa uma busca das chaves públicas por
 * login.
 */
async function configurar(cfg: SsoConfig): Promise<Configuration> {
  return discovery(
    new URL(urlDescoberta(cfg)),
    cfg.clientId.trim(),
    undefined,
    ClientSecretPost(cfg.clientSecret),
    { execute: [enableNonRepudiationChecks] },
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
    // A causa junto (1.4.33): a falha de rede do Node chega como "fetch
    // failed", e o motivo — servidor não encontrado, certificado — fica em
    // `cause`. Aqui o texto cru pode aparecer: quem testa é o administrador,
    // já dentro do sistema.
    const msg = causaDaFalha(erro) || (erro instanceof Error ? erro.message : String(erro));
    // ADFS com certificado de autoridade interna (S7): o Node não usa as
    // autoridades do Windows, e a saída certa não é óbvia.
    const certificado = falhaDeCertificado(erro)
      ? "O certificado do provedor foi assinado por uma autoridade que o sistema não " +
        "conhece (comum no ADFS com certificado interno). Faça o sistema confiar nela: " +
        "guia de instalação, Anexo D.3. Não desligue a validação de certificados.\n\n"
      : "";
    return {
      ok: false,
      mensagem: "Não foi possível falar com o provedor.",
      detalhe:
        `${msg}\n\n${certificado}` +
        `Confira: o endereço de descoberta (${urlDescoberta(cfg)}/.well-known/openid-configuration) ` +
        `abre no navegador do servidor? O Client ID e o segredo estão corretos e não expiraram? ` +
        `O servidor alcança a internet (Entra) ou o ADFS pela rede?`,
    };
  }
}

// ─── Recusas esperadas (1.4.33, S3) ───────────────────────────────────────────
//
// Login desligado, tentativa expirada, cookie adulterado: é resposta normal a
// quem chamou, não defeito. Saem como recusa 4xx (`recusar`), que
// `sso-actions.ts` repassa sem gravar nada em Administração › Erros. Antes eram
// `Error` comum, e cada chamada anônima virava uma linha lá.

const RECUSA_DESLIGADO = "O login pela conta da empresa não está habilitado.";
const RECUSA_EXPIROU =
  "A tentativa de login expirou ou foi aberta em outra janela. Volte à tela de entrada e tente de novo.";
const RECUSA_INVALIDA =
  "A tentativa de login ficou inválida. Volte à tela de entrada e tente de novo.";

/** O cookie do fluxo, só se tiver exatamente o que `iniciar` gravou. */
function lerEstadoDoFluxo(cru: string): EstadoFluxo | null {
  try {
    const lido: unknown = JSON.parse(cru);
    if (lido == null || typeof lido !== "object") return null;
    const { state, nonce, verifier, destino } = lido as Record<string, unknown>;
    if (typeof state !== "string" || typeof nonce !== "string" || typeof verifier !== "string")
      return null;
    if (!state || !nonce || !verifier) return null;
    // Revalidado na volta (S4): o cookie não é entrada confiável.
    return { state, nonce, verifier, destino: destinoInterno(destino) };
  } catch {
    return null;
  }
}

// ─── Passo 1: mandar o usuário ao provedor ────────────────────────────────────

export async function iniciar(destinoPedido: string): Promise<string> {
  const cfg = await lerSsoConfig();
  if (!cfg.habilitado) recusar(403, RECUSA_DESLIGADO);
  // Só caminho deste site (ver `destinoInterno`). Conferido aqui e de novo na
  // volta, para valer por qualquer caminho que chegue a este módulo.
  const destino = destinoInterno(destinoPedido);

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
  if (!cfg.habilitado) recusar(403, RECUSA_DESLIGADO);

  const cru = getCookie(COOKIE_FLUXO);
  if (!cru) recusar(400, RECUSA_EXPIROU);
  deleteCookie(COOKIE_FLUXO, { path: "/" });

  const estado = lerEstadoDoFluxo(cru);
  if (!estado) recusar(400, RECUSA_INVALIDA);

  let retorno: URL;
  try {
    retorno = new URL(urlAtual);
  } catch {
    recusar(400, RECUSA_INVALIDA);
  }

  const conf = await configurar(cfg);

  // A biblioteca confere `state`, `nonce`, o emissor, a audiência e a validade
  // do id_token — e a ASSINATURA dele, porque `configurar` liga
  // `enableNonRepudiationChecks` (1.4.33; sem isso ela não confere). Falha aqui
  // é falha de autenticação, não detalhe técnico — por isso o erro sobe.
  const tokens = await authorizationCodeGrant(conf, retorno, {
    pkceCodeVerifier: estado.verifier,
    expectedState: estado.state,
    expectedNonce: estado.nonce,
  });

  const claims = tokens.claims();
  if (!claims) recusar(403, "O provedor não devolveu a identidade de quem entrou.");

  const claimsCru = claims as Record<string, unknown>;
  const texto = (valor: unknown) => (typeof valor === "string" ? valor : "");

  // Entra ID: o token tem de vir do tenant configurado (1.4.28). O emissor já é
  // conferido pela biblioteca, mas com um tenant genérico ("common",
  // "organizations") o `tid` é a única garantia de que a conta é da empresa.
  if (
    cfg.tipo === "entra" &&
    texto(claimsCru.tid).toLowerCase() !== cfg.tenantId.trim().toLowerCase()
  ) {
    // Recusa com a frase (não é defeito, 1.4.33), mas fica no arquivo de log:
    // conta de outro diretório batendo aqui interessa a quem administra.
    avisar("sso: conta de outro diretório recusada", null, {
      tid: texto(claimsCru.tid).slice(0, 80),
    });
    recusar(403, "A conta não pertence ao diretório configurado no sistema.");
  }

  // `preferred_username` é o que o Entra manda; `upn` é o costume do ADFS. No
  // Entra, sem cair para `email` (1.4.28): em contas convidadas é um atributo
  // editável, e o Entra sempre manda `preferred_username`. No ADFS o e-mail vem
  // do AD da empresa e continua valendo, como antes.
  const login =
    texto(claimsCru.preferred_username) ||
    texto(claimsCru.upn) ||
    (cfg.tipo === "adfs" ? texto(claimsCru.email) : "") ||
    texto(claimsCru.sub);
  if (!login) recusar(403, "O provedor não informou o nome de usuário.");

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
    // Já revalidado em `lerEstadoDoFluxo` (S4): só caminho deste site.
    destino: estado.destino,
  };
}
