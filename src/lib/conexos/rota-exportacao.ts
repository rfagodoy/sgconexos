/**
 * Download da planilha de Conexos gerada no servidor (1.4.27).
 *
 * Fica FORA do roteador do framework, como a planilha de inconsistências
 * (`rota-inconsistencias.ts`): a resposta é o arquivo, em fluxo, e não um
 * valor serializado inteiro na memória.
 *
 * Desde a 1.4.36 o arquivo está no banco (`exportacoes_arquivo`, migração 057),
 * em partes de 4 MB: qualquer máquina atende, e cada parte só é lida quando o
 * navegador pede a seguinte.
 */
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
  // A mesma resposta para "não existe", "é de outra pessoa" e "já venceu".
  const pronta = await arquivoDaExportacao(sessao.userId, url.searchParams.get("id") ?? "");
  if (!pronta) return texto(404, "Esta planilha não está mais disponível. Exporte de novo.");

  // Puxado: a próxima parte só sai do banco quando a anterior foi entregue.
  const partes = pronta.partes[Symbol.asyncIterator]();
  const corpo = new ReadableStream<Uint8Array>(
    {
      async pull(controle) {
        const proxima = await partes.next();
        if (proxima.done) controle.close();
        else controle.enqueue(proxima.value);
      },
      async cancel() {
        await partes.return?.(undefined);
      },
    },
    { highWaterMark: 0 },
  );
  return new Response(corpo, {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-length": String(pronta.bytes),
      "content-disposition": `attachment; filename="${pronta.nome}"`,
      "cache-control": "no-store",
    },
  });
}
