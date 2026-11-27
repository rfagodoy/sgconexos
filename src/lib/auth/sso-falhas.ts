/**
 * Falhas do login pela conta da empresa: o que é RESPOSTA e o que é DEFEITO
 * (1.4.33, revisão de 27/11/2026, S3 e S8). Sem dependência de servidor, para
 * o teste unitário cobrir a conta que decide.
 *
 * As funções de entrada pelo provedor são públicas: quem chama ainda não
 * entrou. Até a 1.4.32 toda falha delas gravava uma linha em Administração ›
 * Erros e devolvia o texto cru do erro. Dois problemas:
 *
 *   • qualquer um, sem login, enchia a tabela de erros chamando a função em
 *     laço — inclusive com o login pela empresa desligado;
 *   • o texto cru de uma falha de rede traz o nome do servidor interno
 *     ("getaddrinfo ENOTFOUND adfs.interno.empresa"), mostrado a quem não entrou.
 *
 * Agora há três casos:
 *
 *   1. recusa esperada (login desligado, tentativa expirada): sai de
 *      `sso-servidor.ts` já como recusa 4xx, com a frase, sem registro;
 *   2. o PROVEDOR recusou (segredo errado, consentimento negado): 4xx com o
 *      código dele, que é o diagnóstico do administrador, sem registro;
 *   3. o resto (rede, descoberta, token que não confere): é o inesperado.
 *      Continua indo para Administração › Erros, mas com teto por janela de
 *      tempo, e a tela recebe uma frase fixa com a referência do registro.
 */
import { frasePelaRecusaDoProvedor } from "./sso-config";

/**
 * O provedor respondeu com um erro do protocolo? Devolve a frase para a tela,
 * ou `null` quando a falha é outra.
 *
 * Reconhece pelo formato, sem importar a biblioteca: `ResponseBodyError` é a
 * resposta de erro do endereço de token (o caso do segredo errado),
 * `AuthorizationResponseError` é o `?error=` da URL de retorno. As duas trazem
 * o código em `error`.
 */
export function recusaDoProvedor(erro: unknown): string | null {
  if (erro == null || typeof erro !== "object") return null;
  const falha = erro as { name?: unknown; error?: unknown; error_description?: unknown };
  if (falha.name !== "ResponseBodyError" && falha.name !== "AuthorizationResponseError")
    return null;
  if (typeof falha.error !== "string" || !falha.error) return null;
  return frasePelaRecusaDoProvedor(falha.error, falha.error_description);
}

/**
 * O endereço de retorno não confere com a tentativa: falta o código, falta o
 * `state` ou ele é outro, o emissor não é o esperado. É o que a biblioteca
 * acusa ANTES de falar com o provedor, só com o que veio na URL — e a URL é
 * escrita por quem chama. Recusa esperada, sem registro.
 */
export function retornoInvalido(erro: unknown): boolean {
  if (erro == null || typeof erro !== "object") return false;
  const falha = erro as { name?: unknown; code?: unknown; message?: unknown };
  return (
    falha.name === "OperationProcessingError" &&
    falha.code === "OAUTH_INVALID_RESPONSE" &&
    typeof falha.message === "string" &&
    /response parameter|no authorization code/.test(falha.message)
  );
}

/**
 * A cadeia de causas de um erro, numa linha.
 *
 * A falha de rede do Node chega como "fetch failed", e o motivo de verdade
 * (servidor não encontrado, certificado de autoridade desconhecida) fica em
 * `cause`. Sem isto o registro e o "Testar provedor" diziam só "fetch failed".
 */
export function causaDaFalha(erro: unknown): string {
  const partes: string[] = [];
  let atual: unknown = erro;
  for (let nivel = 0; nivel < 5 && atual != null; nivel++) {
    if (typeof atual !== "object") {
      partes.push(String(atual));
      break;
    }
    const { message, code, cause } = atual as {
      message?: unknown;
      code?: unknown;
      cause?: unknown;
    };
    const texto = [
      typeof code === "string" || typeof code === "number" ? String(code) : "",
      typeof message === "string" ? message : "",
    ]
      .filter(Boolean)
      .join(": ");
    if (texto && !partes.includes(texto)) partes.push(texto);
    atual = cause;
  }
  return partes.join(" ← ").slice(0, 1000);
}

/** Códigos do Node para "não confio em quem assinou o certificado do servidor". */
const CERTIFICADO_NAO_CONFIAVEL =
  /UNABLE_TO_VERIFY_LEAF_SIGNATURE|UNABLE_TO_GET_ISSUER_CERT|SELF_SIGNED_CERT_IN_CHAIN|DEPTH_ZERO_SELF_SIGNED_CERT|CERT_UNTRUSTED/;

/** A falha foi o certificado do provedor, assinado por autoridade que o Node não conhece? */
export function falhaDeCertificado(erro: unknown): boolean {
  return CERTIFICADO_NAO_CONFIAVEL.test(causaDaFalha(erro));
}

// ─── Teto do registro ────────────────────────────────────────────────────────

/**
 * Quantas falhas inesperadas do login pela empresa vão para Administração ›
 * Erros por janela de tempo. Com o provedor fora do ar, as dez primeiras já
 * dizem tudo; as seguintes seriam a mesma linha repetida — ou alguém de fora
 * tentando encher a tabela.
 *
 * Um teto só, para todos os endereços: por IP, quem troca de endereço não
 * teria limite. Fica em memória, como `limite-por-ip.ts`: o serviço é um
 * processo só, e reiniciá-lo zerar a contagem é aceitável.
 */
export const JANELA_REGISTRO_MS = 10 * 60_000;
export const MAXIMO_REGISTROS_POR_JANELA = 10;

export interface CotaDeRegistro {
  /** Devolve quantas falhas ficaram sem registro desde o último, ou `null` se a cota acabou. */
  pedir: (agora?: number) => { omitidasAntes: number } | null;
}

export function criarCotaDeRegistro(
  janelaMs = JANELA_REGISTRO_MS,
  maximo = MAXIMO_REGISTROS_POR_JANELA,
): CotaDeRegistro {
  let desde = 0;
  let gravadas = 0;
  let omitidas = 0;
  return {
    pedir(agora = Date.now()) {
      if (agora - desde > janelaMs) {
        desde = agora;
        gravadas = 0;
      }
      if (gravadas >= maximo) {
        omitidas++;
        return null;
      }
      gravadas++;
      // O que ficou de fora aparece no próximo registro: o administrador vê
      // que houve mais falhas do que linhas.
      const omitidasAntes = omitidas;
      omitidas = 0;
      return { omitidasAntes };
    },
  };
}

/** A cota do processo. */
export const cotaDeRegistroSso = criarCotaDeRegistro();

/**
 * O que passou da cota acima ainda vai para o arquivo de log, com teto próprio
 * (revisão da 1.4.33): antes a falha fora da cota não ia para lugar nenhum, e
 * uma falha de verdade (assinatura do token que não confere, por exemplo)
 * podia sumir atrás de dez chamadas anônimas.
 */
export const cotaDeLogSso = criarCotaDeRegistro(JANELA_REGISTRO_MS, 200);

/**
 * A frase da falha inesperada para quem ainda não entrou: nada do texto do
 * erro, só a referência que liga a tela à linha de Administração › Erros.
 * Sem referência quando a falha ficou fora do registro (cota da janela).
 */
export function fraseDaFalhaInesperada(referencia: string | null): string {
  const base =
    "Não foi possível completar o login pela conta da empresa. " +
    "Tente de novo em alguns minutos; se continuar, avise o administrador do sistema";
  return referencia
    ? `${base}, que encontra os detalhes em Administração › Erros (referência ${referencia}).`
    : `${base}.`;
}
