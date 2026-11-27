import { createStart, createMiddleware } from "@tanstack/react-start";

import { renderErrorPage } from "./lib/error-page";

const errorMiddleware = createMiddleware().server(async ({ next }) => {
  try {
    return await next();
  } catch (error) {
    if (error != null && typeof error === "object" && "statusCode" in error) {
      throw error;
    }
    // Requisição que o navegador abandonou (1.4.26): não é defeito, não vai
    // para Administração › Erros.
    const { ehDesistencia, respostaDeDesistencia, sinalDaRequisicao } =
      await import("./lib/requisicao");
    if (ehDesistencia(error) || sinalDaRequisicao()?.aborted) return respostaDeDesistencia();
    const { registrarErro } = await import("./lib/log");
    await registrarErro("Página", error);
    return new Response(renderErrorPage(), {
      status: 500,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
});

/**
 * Gravação vinda de outro site é recusada antes de qualquer função (1.4.30).
 * Ver `src/lib/origem.ts`. O import é dinâmico pelo mesmo motivo dos outros:
 * este arquivo também vai para o navegador.
 */
const conferenciaDeOrigem = createMiddleware().server(async ({ next, request }) => {
  const { motivoDeRecusaDeOrigem, RECUSA_DE_ORIGEM } = await import("./lib/origem");
  const motivo = motivoDeRecusaDeOrigem(request.method, request.headers);
  if (motivo) {
    const { registrarAviso } = await import("./lib/log");
    registrarAviso("Requisição de outra origem recusada", undefined, {
      motivo,
      caminho: new URL(request.url).pathname,
    });
    return new Response(RECUSA_DE_ORIGEM, {
      status: 403,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }
  return next();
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
      const { erroEsperado, registrarErro, mensagemGenerica, novaReferencia } =
        await import("./lib/log");
      const inesperado = !erroEsperado(error);
      const referencia = novaReferencia();
      if (inesperado) {
        const { sessaoAtual } = await import("./lib/auth/sessao");
        const sessao = await sessaoAtual().catch(() => null);
        const arquivo = serverFnMeta.filename.replace(/^src\//, "");
        await registrarErro(`${arquivo} › ${serverFnMeta.name}`, error, {
          usuario: sessao?.login ?? null,
          contexto: { referencia },
        });
      }
      // Banco sem espaço (1.4.1): a tela recebe a explicação em português, e
      // não o texto do SQL Server. O registro acima ficou com o original.
      const { explicarErroDoBanco, explicarRecusaDoBanco } = await import("./db/erros-banco");
      const explicacao = explicarErroDoBanco(error) ?? explicarRecusaDoBanco(error);
      if (explicacao) throw new Error(explicacao, { cause: error });
      // O resto do inesperado (1.4.23): a tela recebe uma frase genérica com a
      // referência do registro, e não o texto do erro — ver `ERRO_GENERICO`.
      if (inesperado) throw new Error(mensagemGenerica(referencia));
      // Status HTTP de toda recusa esperada (1.4.31): `throw new ErroHttp(400…)`
      // sozinho saía com HTTP 200 — só `recusar` de `auth/sessao.ts` marcava o
      // status. Marcando aqui, as recusas de validação de todas as funções
      // ficam visíveis para proxy, log e para o roteiro de chamadas diretas.
      // Entrada recusada pelo `.validator()` (sem statusCode) é 400.
      const codigo = (error as { statusCode?: unknown } | null)?.statusCode;
      const status = typeof codigo === "number" ? codigo : 400;
      if (status >= 400 && status < 600) {
        const { setResponseStatus } = await import("@tanstack/react-start/server");
        setResponseStatus(status);
      }
      throw error;
    }
  },
);

export const startInstance = createStart(() => ({
  requestMiddleware: [conferenciaDeOrigem, errorMiddleware],
  functionMiddleware: [registroDeErros],
}));
