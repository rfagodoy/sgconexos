/**
 * Download da planilha de Conexos gerada no servidor (1.4.27).
 *
 * Fica FORA do roteador do framework, como a planilha de inconsistências
 * (`rota-inconsistencias.ts`): a resposta é o arquivo, lido do disco em fluxo,
 * e não um valor serializado inteiro na memória.
 */
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { COOKIE_SESSAO, RECUSA_TROCA_DE_SENHA, sessaoPorToken } from "@/lib/auth/sessao";
import { lerCookie } from "@/lib/eventos/rota";
import { CAMINHO_EXPORTACAO_CONEXOS } from "./protocolo-exportacao";

const texto = (status: number, mensagem: string) =>
  new Response(mensagem, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

/** Atende o download, ou devolve `null` se a requisição não é para ele. */
export async function responderExportacaoConexos(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname !== CAMINHO_EXPORTACAO_CONEXOS) return null;
  if (request.method !== "GET") return texto(405, "Método não permitido.");

  const sessao = await sessaoPorToken(lerCookie(request.headers.get("cookie"), COOKIE_SESSAO));
  if (!sessao) return texto(401, "Sessão expirada ou inexistente. Entre novamente.");
  if (sessao.mustChangePassword) return texto(403, RECUSA_TROCA_DE_SENHA);
  if (!sessao.permissoes.has("conexos.exportar"))
    return texto(403, "Sem permissão para esta operação (requer conexos.exportar).");

  const { arquivoDaExportacao } = await import("./exportacao-tarefas");
  const pronta = arquivoDaExportacao(sessao.userId, url.searchParams.get("id") ?? "");
  // A mesma resposta para "não existe", "é de outra pessoa" e "já venceu".
  const tamanho = pronta
    ? await stat(pronta.caminho).then(
        (estatisticas) => estatisticas.size,
        () => -1,
      )
    : -1;
  if (!pronta || tamanho < 0)
    return texto(404, "Esta planilha não está mais disponível. Exporte de novo.");

  const nome = `conexos-${new Date().toISOString().slice(0, 10)}.xlsx`;
  pronta.marcarBaixada();
  return new Response(
    Readable.toWeb(createReadStream(pronta.caminho)) as ReadableStream<Uint8Array>,
    {
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-length": String(tamanho),
        "content-disposition": `attachment; filename="${nome}"`,
        "cache-control": "no-store",
      },
    },
  );
}
