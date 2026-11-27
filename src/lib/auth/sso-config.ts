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

/**
 * Os campos que dizem QUEM é o provedor e se ele vale (1.4.33, revisão de
 * 27/11/2026, S2).
 *
 * Quem troca qualquer um deles pode apontar o login para um provedor que ele
 * mesmo controla e entrar como qualquer usuário, o administrador completo
 * inclusive. Por isso só quem tem TODAS as permissões os altera (ver
 * `temTodasAsPermissoes`); o resto da configuração (texto do botão,
 * mapeamentos, que têm a regra deles) continua com `administracao.configuracoes`.
 *
 * `urlBase` entra porque é o endereço de retorno: com outro, o código de
 * autorização vai para outro lugar. `claimGrupos` entra porque escolhe de qual
 * informação do token sai o grupo — e, pelo mapeamento, o perfil.
 */
export const CAMPOS_DO_PROVEDOR = [
  "habilitado",
  "tipo",
  "tenantId",
  "adfsHost",
  "clientId",
  "clientSecret",
  "urlBase",
  "claimGrupos",
] as const;

export type CampoDoProvedor = (typeof CAMPOS_DO_PROVEDOR)[number];

export const ROTULO_CAMPO_DO_PROVEDOR: Record<CampoDoProvedor, string> = {
  habilitado: "Usar o login da empresa",
  tipo: "Tipo",
  tenantId: "Directory (tenant) ID",
  adfsHost: "Servidor ADFS",
  clientId: "Client ID",
  clientSecret: "Client Secret",
  urlBase: "Endereço público",
  claimGrupos: "Nome do claim de grupos",
};

export const AVISO_CAMPOS_DO_PROVEDOR =
  "Os campos do provedor (ligar ou desligar, tipo, diretório ou servidor, Client ID, " +
  "Client Secret, endereço público e claim de grupos) só podem ser alterados por um " +
  "administrador com todas as permissões do sistema: quem troca o provedor decide " +
  "quem entra como quem.";

/**
 * Quais campos do provedor o pedido muda em relação ao que está gravado.
 *
 * Compara sem os espaços das pontas, que o servidor também tira. O segredo
 * nunca volta para a tela: em branco é "manter", e qualquer valor digitado
 * conta como troca — comparar com o gravado daria a quem não pode trocar um
 * jeito de testar palpites do segredo.
 */
export function camposDoProvedorAlterados(
  atual: Omit<SsoConfig, "clientSecret" | "mapeamentos" | "rotuloBotao">,
  novo: Omit<SsoConfig, "mapeamentos" | "rotuloBotao">,
): CampoDoProvedor[] {
  return CAMPOS_DO_PROVEDOR.filter((campo) => {
    if (campo === "clientSecret") return novo.clientSecret.trim().length > 0;
    if (campo === "habilitado") return atual.habilitado !== novo.habilitado;
    return atual[campo].trim() !== novo[campo].trim();
  });
}

export function recusaCamposDoProvedor(campos: ReadonlyArray<CampoDoProvedor>): string {
  return (
    `Você não pode alterar: ${campos.map((campo) => ROTULO_CAMPO_DO_PROVEDOR[campo]).join(", ")}. ` +
    AVISO_CAMPOS_DO_PROVEDOR
  );
}

/**
 * Para onde mandar depois de entrar: só caminho DESTE site (1.4.33, S4).
 *
 * Aceitar endereço absoluto viraria um redirecionador aberto, útil para
 * phishing com o domínio do cliente. Vale na ida (`iniciarLoginSso`), na volta
 * (o destino vem de um cookie, e cookie não é entrada confiável: quem conseguir
 * plantá-lo escolheria o destino, `javascript:` inclusive) e na própria página
 * de retorno, antes de navegar.
 *
 *   • tem de começar com UMA barra: "//outro.com" e "/\outro.com" começam com
 *     "/" mas o navegador os lê como outro endereço (1.4.28);
 *   • sem barra invertida nem caractere de controle em lugar nenhum: o
 *     navegador descarta TAB e quebra de linha antes de interpretar, e
 *     "/<TAB>/outro.com" viraria "//outro.com";
 *   • por fim, a conta do próprio navegador: resolvido contra uma origem
 *     qualquer, tem de continuar nela.
 *
 * Qualquer coisa fora disso vira "/".
 */
export function destinoInterno(destino: unknown): string {
  if (typeof destino !== "string" || destino.length > 2000) return "/";
  if (!/^\/(?![/\\])/.test(destino)) return "/";
  // eslint-disable-next-line no-control-regex -- é exatamente o que se recusa
  if (/[\u0000-\u001f\u007f\\]/.test(destino)) return "/";
  try {
    const origem = "https://interno.invalid";
    const url = new URL(destino, origem);
    if (url.origin !== origem) return "/";
    // A normalização do navegador pode PRODUZIR "//outro.com" a partir de
    // "/.//outro.com" ou "/a/..//outro.com" (revisão da 1.4.33): o resultado
    // passa pela mesma regra da entrada.
    const normalizado = `${url.pathname}${url.search}${url.hash}`;
    return /^\/(?![/\\])/.test(normalizado) ? normalizado : "/";
  } catch {
    return "/";
  }
}

/**
 * Código de erro vindo do provedor, pronto para mostrar (1.4.33, S8).
 *
 * O código (`access_denied`, `invalid_client`, `AADSTS7000215`) é como o
 * administrador descobre o que está errado, e é curto e de formato conhecido.
 * O texto livre que o acompanha (`error_description`) não é mostrado: na URL
 * de retorno ele é escrito por quem montou o link, e uma página do sistema
 * exibindo a frase de um estranho é material de phishing. Aqui só passa o que
 * tem cara de código; o resto vira "erro_desconhecido".
 */
export function codigoDoProvedor(valor: unknown): string {
  if (typeof valor !== "string") return "erro_desconhecido";
  const limpo = valor.trim();
  // Só letras, dígitos e sublinhado, até 40 (revisão da 1.4.33): com ponto e
  // hífen, um link com `?error=conta-bloqueada.acesse.site-x.com` punha um
  // endereço de fora numa página do sistema.
  return /^[A-Za-z0-9_]{1,40}$/.test(limpo) ? limpo : "erro_desconhecido";
}

/** Os códigos do Entra ID (AADSTS…) e do ADFS (MSIS…) citados num texto. */
export function codigosMicrosoft(texto: unknown): string[] {
  if (typeof texto !== "string") return [];
  return [...new Set(texto.match(/\b(?:AADSTS|MSIS)\d{3,8}\b/g) ?? [])].slice(0, 3);
}

/** A frase da recusa do provedor: o código, e nada do texto livre. */
export function frasePelaRecusaDoProvedor(codigo: unknown, descricao?: unknown): string {
  const codigos = [codigoDoProvedor(codigo), ...codigosMicrosoft(descricao)].join(", ");
  return (
    `O provedor de login recusou o acesso (código: ${codigos}). ` +
    "Tente de novo; se continuar, informe este código ao administrador do sistema."
  );
}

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
