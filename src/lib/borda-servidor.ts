/**
 * Bordas do servidor (1.4.32, varredura de segurança de 27/11/2026 com o
 * OWASP ZAP). Regras puras, usadas por `src/server.ts`, com teste.
 */

/**
 * `/_serverFn/` sem o id da função. O resolvedor do TanStack não trata esse
 * caso como "função que não existe" (que a 1.4.31 já responde 404): a
 * requisição cai no roteador das páginas, quebra lá dentro e virava um 500
 * gravado em Administração › Erros — sem precisar de sessão. Dava para encher
 * a tabela de erros de fora. É endereço que não existe: 404, sem registro.
 */
export function ehServerFnSemId(caminho: string): boolean {
  return /^\/_serverFn\/+$/.test(caminho);
}

/**
 * Corpo de server function que o framework não conseguiu ler (formato
 * serializado corrompido). O TanStack responde 500 antes de qualquer código
 * da aplicação, e o scanner lê isso como "erro do servidor". É entrada
 * inválida: 400. A resposta de erro serializada traz a frase da biblioteca
 * de serialização (seroval).
 */
export function ehCorpoIlegivel(status: number, corpo: string): boolean {
  return status === 500 && corpo.includes("Seroval Error");
}

export const RESPOSTA_CORPO_ILEGIVEL = "Requisição inválida.";

/**
 * Uma linha curta no lugar da pilha inteira que o TanStack escreve a cada erro
 * de server function ("Server Fn Error!" + pilha de ~30 linhas). Numa varredura
 * automática eram 1.356 pilhas, ~1,9 MB de log em uma hora. Devolve `null`
 * quando a chamada do console não é essa, e o console segue como sempre.
 */
export function resumirErroDoFramework(argumentos: unknown[]): string | null {
  if (argumentos[0] !== "Server Fn Error!") return null;
  const erro = argumentos[1];
  const nome = erro instanceof Error ? erro.name : typeof erro;
  const mensagem = erro instanceof Error ? erro.message : String(erro);
  return JSON.stringify({
    ts: new Date().toISOString(),
    nivel: "aviso",
    evento: "serverfn.erro",
    tipo: nome,
    mensagem: mensagem.slice(0, 200),
  });
}
