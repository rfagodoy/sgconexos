/**
 * Recusas dos server functions da Administração (1.4.31) — PURO, sem import de
 * servidor.
 *
 * O `.validator()` vai também para o pacote da tela; por isso este arquivo não
 * pode importar `@/lib/auth/sessao` (que arrasta `node:crypto` e quebra o
 * `npm run build`). A recusa é um erro com `statusCode`, o mesmo contrato do
 * `ErroHttp`: `src/start.ts` põe o status HTTP de qualquer erro com
 * `statusCode`, e `erroEsperado` (`@/lib/log`) não o registra como defeito.
 *
 * `.validator(validar(schema))` troca a lista de problemas do Zod em JSON (que
 * a tela mostraria crua) por um 400 com a frase da regra, como
 * `exigirAlteradosValidos` em `@/lib/validacao/servidor`, e mantém o tipo.
 */
import type { z } from "zod";

/** Mesmo formato de `ErroHttp` (status + frase), sem depender do servidor. */
export class RecusaHttp extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = "ErroHttp";
  }
}

export function recusar(status: number, mensagem: string): never {
  throw new RecusaHttp(status, mensagem);
}

export function validar<S extends z.ZodType>(
  schema: S,
  rotulos: Record<string, string> = {},
): (entrada: z.input<S>) => z.output<S> {
  // O tipo de entrada é o do schema para a TELA continuar checada pelo
  // TypeScript; em tempo de execução chega qualquer coisa, e o `safeParse`
  // é quem decide.
  return (entrada) => {
    const resultado = schema.safeParse(entrada);
    if (resultado.success) return resultado.data;
    const frases = resultado.error.issues.slice(0, 5).map((problema) => {
      const campo = problema.path.map(String).join(".");
      const rotulo = rotulos[String(problema.path[0] ?? "")] ?? campo;
      return rotulo ? `${rotulo}: ${problema.message}` : problema.message;
    });
    return recusar(400, `Dados inválidos. ${frases.join("; ")}`);
  };
}
