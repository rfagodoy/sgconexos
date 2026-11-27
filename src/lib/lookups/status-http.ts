/**
 * Status HTTP das recusas (1.4.31). Só para código de servidor.
 *
 * `throw new ErroHttp(...)` sozinho já barra a gravação, mas a resposta sai
 * com HTTP 200 (ver `recusar` em `auth/sessao.ts`). As recusas de validação de
 * Pessoas e dos cadastros auxiliares passam por aqui para o 400/409 aparecer
 * também na camada de transporte — é por ele que o script de prova e o log do
 * proxy enxergam a recusa.
 */
import { setResponseStatus } from "@tanstack/react-start/server";
import { ErroHttp } from "@/lib/auth/sessao";

export async function comStatusHttp<R>(executar: () => Promise<R>): Promise<R> {
  try {
    return await executar();
  } catch (erro) {
    if (erro instanceof ErroHttp) setResponseStatus(erro.statusCode);
    throw erro;
  }
}
