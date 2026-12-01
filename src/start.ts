import { createStart, createMiddleware } from "@tanstack/react-start";

import { renderErrorPage } from "./lib/error-page";
import { FUNCOES_PUBLICAS } from "./lib/auth/funcoes-publicas";
import { criarFetchLimitado } from "./lib/fetch-limitado";

/**
 * Server function que não existe (1.4.31, teste de invasão de 27/11/2026).
 * `GET /_serverFn/<qualquer coisa>` caía aqui como erro inesperado e gravava em
 * Administração › Erros uma linha com o texto que o visitante escolheu, sem
 * precisar de sessão — dava para encher a tabela e o log. É endereço que não
 * existe: 404, sem registro. As frases são as do resolvedor do TanStack Start
 * (a do build e a do servidor de desenvolvimento).
 */
const FUNCAO_INEXISTENTE =
  /^(?:Server function (?:info not found|not accessible from client|module not resolved|module export not resolved)|Invalid server (?:action param|function ID))/;

const errorMiddleware = createMiddleware().server(async ({ next, handlerType }) => {
  try {
    return await next();
  } catch (error) {
    if (error != null && typeof error === "object" && "statusCode" in error) {
      throw error;
    }
    if (
      handlerType === "serverFn" &&
      error instanceof Error &&
      FUNCAO_INEXISTENTE.test(error.message)
    ) {
      return new Response("Não encontrado.", {
        status: 404,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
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
 * Sessão exigida antes da validação da entrada (1.4.31, teste de invasão).
 *
 * O TanStack roda o `.validator()` antes do corpo da função, e a guarda
 * (`exigirPermissao`…) mora no corpo. Então quem chamava sem sessão, com
 * entrada errada, recebia o 400 com a lista de campos que a função espera —
 * um mapa da API para quem nem entrou. O middleware global roda antes do
 * validador: aqui a chamada anônima é recusada com o mesmo 401 da guarda.
 *
 * Só confere que a sessão existe; permissão, troca de senha pendente etc.
 * continuam na guarda de cada função. Custo: uma consulta por chave primária a
 * mais por chamada.
 */
async function exigirSessaoAntesDaEntrada(meta: { name: string; filename: string }) {
  if (FUNCOES_PUBLICAS.has(`${meta.filename}#${meta.name}`)) return;
  const { sessaoAtual, ErroHttp } = await import("./lib/auth/sessao");
  if (await sessaoAtual()) return;
  throw new ErroHttp(401, "Sessão expirada ou inexistente. Entre novamente.");
}

/**
 * Registro central de erros de server function (1.2, issue #31).
 *
 * Passa por TODAS elas, então nenhuma precisa lembrar de registrar a própria
 * falha. Só registra o inesperado (ver `erroEsperado`) e devolve o erro intacto:
 * a tela continua recebendo a mesma mensagem de antes. Os imports são
 * dinâmicos porque este arquivo também vai para o navegador, e o registro
 * fala com o banco.
 */
const registroDeErros = createMiddleware({ type: "function" }).server(
  async ({ next, serverFnMeta }) => {
    try {
      await exigirSessaoAntesDaEntrada(serverFnMeta);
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
      const { setResponseStatus } = await import("@tanstack/react-start/server");
      // Inesperado sai com HTTP 500 (1.4.31): saía 200, e proxy, log e
      // monitoração viam sucesso. A tela lê o erro do corpo serializado, que
      // vale com qualquer status (como já vale com os 4xx abaixo).
      if (explicacao || inesperado) setResponseStatus(500);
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
      if (status >= 400 && status < 600) setResponseStatus(status);
      throw error;
    }
  },
);

export const startInstance = createStart(() => ({
  // A conferência de origem das gravações (1.4.30) mudou para o começo de
  // `src/server.ts` (1.4.31): as rotas de envio de planilha são atendidas lá,
  // antes deste roteador, e escapavam dela.
  requestMiddleware: [errorMiddleware],
  functionMiddleware: [registroDeErros],
  // Teto de ritmo e nova tentativa no 429 do WAF (01/12/2026) — ver
  // `fetch-limitado.ts`. Só vale no navegador; no SSR a chamada é direta.
  serverFns: { fetch: criarFetchLimitado((entrada, init) => fetch(entrada, init)) },
}));
