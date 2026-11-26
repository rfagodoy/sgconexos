/**
 * Configuração do login único (SSO) com Entra ID ou ADFS.
 *
 * Tipos puros, sem dependência de servidor — o mesmo arquivo é importado pela
 * tela de Configurações e pelo código que fala com o provedor.
 *
 * ─── POR QUE OIDC, E NÃO SAML ───────────────────────────────────────────────
 *
 * Entra ID e ADFS 2016+ falam OIDC, então uma implementação atende os dois: só
 * muda a URL de descoberta. E OIDC valida um JWT contra chaves públicas
 * publicadas pelo provedor, enquanto SAML exige verificar assinatura XML-DSig —
 * cuja implementação em JavaScript tem histórico ruim de bypass de assinatura, o
 * tipo de erro que não dá exceção, dá acesso indevido.
 *
 * ADFS 2012 R2 ou anterior só fala SAML e NÃO é atendido por este módulo.
 */

export type TipoProvedorSso = "entra" | "adfs";

export interface MapeamentoGrupo {
  /**
   * O que o provedor manda no claim de grupos.
   *
   * ⚠️ No Entra ID o claim `groups` traz GUID, não nome, a menos que o registro
   * do aplicativo esteja configurado para emitir `sAMAccountName` (o que só vale
   * para grupos sincronizados de um AD local). Por isso este campo é texto
   * livre: recebe o que o provedor mandar, GUID ou nome.
   */
  grupo: string;
  /** `access_profiles.id`. */
  perfilId: string;
}

export interface SsoConfig {
  /**
   * Liga o SSO. Desligado, o sistema autentica pelo cadastro local de sempre,
   * e nada abaixo é lido.
   */
  habilitado: boolean;
  tipo: TipoProvedorSso;
  /** Entra ID: o Directory (tenant) ID. Ignorado no ADFS. */
  tenantId: string;
  /** ADFS: host do serviço, ex.: `adfs.empresa.com.br`. Ignorado no Entra. */
  adfsHost: string;
  clientId: string;
  /**
   * ⚠️ Nunca sai do servidor. `getSsoConfig` devolve string vazia aqui e a tela
   * mostra apenas se existe ou não — ver `SsoConfigPublica`.
   */
  clientSecret: string;
  /**
   * Endereço público do sistema, sem barra no fim (ex.:
   * `https://conexos.empresa.com.br`). O redirect URI é este valor mais
   * `/auth/sso/callback`, e precisa estar registrado igual no provedor.
   */
  urlBase: string;
  /** Nome do claim que traz os grupos. `groups` no Entra; varia no ADFS. */
  claimGrupos: string;
  mapeamentos: MapeamentoGrupo[];
  /** Texto do botão na tela de login. */
  rotuloBotao: string;
}

export const SSO_PADRAO: SsoConfig = {
  habilitado: false,
  tipo: "entra",
  tenantId: "",
  adfsHost: "",
  clientId: "",
  clientSecret: "",
  urlBase: "",
  claimGrupos: "groups",
  mapeamentos: [],
  rotuloBotao: "Entrar com a conta da empresa",
};

/** O que a tela recebe: igual à config, menos o segredo. */
export type SsoConfigPublica = Omit<SsoConfig, "clientSecret"> & {
  /** Há segredo gravado? A tela mostra "•••• gravado" em vez do valor. */
  temSegredo: boolean;
};

/**
 * Login que NUNCA passa pelo provedor.
 *
 * Com o SSO ligado, todo mundo entra pelo AD — menos esta conta. É a saída
 * quando o provedor cai, o segredo expira ou a configuração fica errada: sem
 * ela, um erro de digitação no Client ID tranca todo mundo para fora do sistema,
 * e a recuperação passaria por editar o banco à mão.
 */
export const LOGIN_EMERGENCIA = "admin";

/** URL de descoberta do provedor (`.well-known/openid-configuration`). */
export function urlDescoberta(cfg: Pick<SsoConfig, "tipo" | "tenantId" | "adfsHost">): string {
  if (cfg.tipo === "entra") {
    return `https://login.microsoftonline.com/${cfg.tenantId.trim()}/v2.0`;
  }
  return `https://${cfg.adfsHost.trim().replace(/\/+$/, "")}/adfs`;
}

/** Endereço para onde o provedor devolve o usuário. */
export function redirectUri(urlBase: string): string {
  return `${urlBase.trim().replace(/\/+$/, "")}/auth/sso/callback`;
}

/**
 * Problemas que impedem ligar o SSO. Vazio = pode ligar.
 *
 * Roda no cliente (para avisar enquanto se digita) e no servidor (que não
 * confia no cliente), por isso vive aqui.
 */
export function validarSso(cfg: SsoConfig, temSegredo: boolean): string[] {
  const erros: string[] = [];
  if (!cfg.habilitado) return erros;

  if (cfg.tipo === "entra" && !cfg.tenantId.trim())
    erros.push("Informe o Directory (tenant) ID do Entra ID.");
  // O ID do diretório, não "common"/"organizations" (1.4.28): com um genérico,
  // contas de qualquer empresa passariam pela tela da Microsoft.
  else if (
    cfg.tipo === "entra" &&
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cfg.tenantId.trim())
  )
    erros.push("O Directory (tenant) ID deve ser o GUID do diretório da empresa.");
  if (cfg.tipo === "adfs" && !cfg.adfsHost.trim())
    erros.push("Informe o endereço do servidor ADFS.");
  if (!cfg.clientId.trim()) erros.push("Informe o Client ID (ID do aplicativo).");
  if (!temSegredo) erros.push("Informe o Client Secret (segredo do cliente).");
  if (!cfg.urlBase.trim()) erros.push("Informe o endereço público do sistema.");
  else if (!/^https?:\/\//i.test(cfg.urlBase.trim()))
    erros.push("O endereço público deve começar com https://");
  if (!cfg.claimGrupos.trim()) erros.push("Informe o nome do claim de grupos.");

  return erros;
}

/**
 * Aviso que não impede ligar, mas o cliente precisa ver.
 *
 * O provedor recusa registrar um redirect em `http://` fora de localhost, então
 * o SSO simplesmente não vai funcionar em produção sem certificado — e o erro
 * apareceria só na hora do primeiro login, do lado do provedor, com uma
 * mensagem que não menciona isto.
 */
export function avisoHttps(urlBase: string): string | null {
  const url = urlBase.trim();
  if (!url) return null;
  if (/^https:\/\//i.test(url)) return null;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(url)) return null;
  return (
    "Este endereço não é HTTPS. O Entra ID e o ADFS recusam registrar um " +
    "endereço de retorno em http:// fora de localhost, então o login pelo " +
    "provedor não vai funcionar até o certificado estar no ar."
  );
}
