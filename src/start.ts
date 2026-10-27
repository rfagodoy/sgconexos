import { createStart, createMiddleware } from "@tanstack/react-start";

import { renderErrorPage } from "./lib/error-page";

const errorMiddleware = createMiddleware().server(async ({ next }) => {
  try {
    return await next();
  } catch (error) {
    if (error != null && typeof error === "object" && "statusCode" in error) {
      throw error;
    }
    const { registrarErro } = await import("./lib/log");
    await registrarErro("Página", error);
    return new Response(renderErrorPage(), {
      status: 500,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
});

/**
 * Registro central de erros de server function (1.2, issue #31).
 *
 * Passa por TODAS as 135, então nenhuma precisa lembrar de registrar a própria
 * falha. Só registra o inesperado (ver `erroEsperado`) e devolve o erro intacto:
 * a tela continua recebendo a mesma mensagem de antes. Os imports são
 * dinâmicos porque este arquivo também vai para o navegador, e o registro
 * fala com o banco.
 */
const registroDeErros = createMiddleware({ type: "function" }).server(
  async ({ next, serverFnMeta }) => {
    try {
      return await next();
    } catch (error) {
      const { erroEsperado, registrarErro } = await import("./lib/log");
      if (!erroEsperado(error)) {
        const { sessaoAtual } = await import("./lib/auth/sessao");
        const sessao = await sessaoAtual().catch(() => null);
        const arquivo = serverFnMeta.filename.replace(/^src\//, "");
        await registrarErro(`${arquivo} › ${serverFnMeta.name}`, error, {
          usuario: sessao?.login ?? null,
        });
      }
      // Banco sem espaço (1.4.1): a tela recebe a explicação em português, e
      // não o texto do SQL Server. O registro acima ficou com o original.
      const { explicarErroDoBanco } = await import("./db/erros-banco");
      const explicacao = explicarErroDoBanco(error);
      if (explicacao) throw new Error(explicacao, { cause: error });
      throw error;
    }
  },
);

export const startInstance = createStart(() => ({
  requestMiddleware: [errorMiddleware],
  functionMiddleware: [registroDeErros],
}));
