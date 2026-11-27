/**
 * A frase da recusa do servidor, para a tela de contratos e produtos (1.4.31).
 *
 * Desde a 1.4.31 o servidor recusa com a regra que falhou ("Dados inválidos.
 * Término da vigência: …", "o contrato está em uso por 12 conexo(s)…"). Os
 * stores mostravam sempre uma frase genérica, e a pessoa não sabia o que
 * corrigir. Do server function só a `message` atravessa (ver
 * `conexos/conflito.ts`), e o erro inesperado já chega trocado por uma frase
 * genérica com a referência (1.4.23) — então a mensagem pode ir para a tela.
 * A exceção é a falha do `.validator()`, que chega como a lista do zod em JSON.
 *
 * Arquivo sem import de valor: a tela importa daqui.
 */
export function fraseDaRecusa(erro: unknown): string | null {
  const mensagem =
    typeof erro === "object" && erro !== null && "message" in erro
      ? String((erro as { message?: unknown }).message ?? "")
      : typeof erro === "string"
        ? erro
        : "";
  const texto = mensagem.trim();
  if (!texto || texto.startsWith("[") || texto.startsWith("{") || texto.startsWith("<"))
    return null;
  return texto;
}
