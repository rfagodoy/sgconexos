/**
 * O contrato do conflito de edição: como o servidor avisa, e como a tela
 * reconhece.
 *
 * ── Por que existe uma MARCA, e não um código de status ──
 *
 * `updateConexoFields` recusa a gravação com `ErroHttp(409, …)`, e o `409` é o
 * que faz o `src/start.ts` repassar o erro em vez de trocá-lo pela página de
 * erro genérica. Sem ele a frase não chegaria ao navegador de jeito nenhum.
 *
 * Só que, do outro lado, o `statusCode` NÃO sobrevive: o server function
 * reconstrói o erro e o cliente recebe um `Error` cru — `name: "Error"`,
 * nenhuma propriedade própria, `JSON.stringify` devolve `{}`. A ÚNICA coisa que
 * atravessa é a `message`. (Medido; não é suposição.)
 *
 * Então a mensagem carrega uma marca no começo. A alternativa seria a tela
 * reconhecer o conflito pelo texto da frase — e aí bastaria alguém melhorar a
 * redação para o conflito virar, em silêncio, um "erro ao salvar" genérico.
 *
 * Fica num arquivo sem NENHUM import porque os dois lados dependem dele: o
 * handler puxa banco e sessão, a tela não pode encostar nisso.
 */

/**
 * Prefixo interno da mensagem. Nunca aparece para o usuário: quem monta tira
 * com `mensagemDeConflito`, quem lê tira com `lerConflito`.
 */
const MARCA = "CONFLITO_EDICAO::";

/** Monta a mensagem que o servidor lança. */
export function mensagemDeConflito(texto: string): string {
  return MARCA + texto;
}

/**
 * O erro é um conflito de edição? Devolve a frase para mostrar, ou `null`
 * quando é outra coisa (rede, permissão, defeito).
 */
export function lerConflito(erro: unknown): string | null {
  const msg =
    typeof erro === "object" && erro !== null && "message" in erro
      ? String((erro as { message?: unknown }).message ?? "")
      : typeof erro === "string"
        ? erro
        : "";
  return msg.startsWith(MARCA) ? msg.slice(MARCA.length) : null;
}
