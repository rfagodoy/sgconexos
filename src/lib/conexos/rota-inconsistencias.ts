/**
 * Download da planilha de inconsistências da importação (1.1.13).
 *
 * Fica FORA do roteador do framework, como o canal de eventos
 * (`src/lib/eventos/rota.ts`): um server function devolve um VALOR, que é
 * serializado inteiro num texto — foi esse texto que passou de 512 MB na carga
 * de 148.784 linhas do cliente. Aqui a resposta é o arquivo, lido do disco em
 * fluxo, e a pasta é gravada em lotes por `gravarPlanilhaInconsistencias`.
 *
 * A geração de uma carga grande leva minutos (a conferência roda de novo, com
 * as linhas); o `proxy_read_timeout 3600s` do kit do nginx cobre isso.
 */
import { pastaTemporaria } from "@/lib/pasta-temporaria";
import { createReadStream } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { COOKIE_SESSAO, RECUSA_TROCA_DE_SENHA, sessaoPorToken } from "@/lib/auth/sessao";
import { lerCookie } from "@/lib/eventos/rota";
import { CAMINHO_PLANILHA_INCONSISTENCIAS } from "./protocolo-inconsistencias";

const texto = (status: number, mensagem: string) =>
  new Response(mensagem, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

/** Atende o download, ou devolve `null` se a requisição não é para ele. */
export async function responderPlanilhaInconsistencias(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname !== CAMINHO_PLANILHA_INCONSISTENCIAS) return null;
  if (request.method !== "GET") return texto(405, "Método não permitido.");

  // A mesma guarda do server function que esta rota substitui.
  const sessao = await sessaoPorToken(lerCookie(request.headers.get("cookie"), COOKIE_SESSAO));
  if (!sessao) return texto(401, "Sessão expirada ou inexistente. Entre novamente.");
  // A mesma recusa de `exigirSessao` (1.4.21): senha inicial ainda não trocada.
  if (sessao.mustChangePassword) return texto(403, RECUSA_TROCA_DE_SENHA);
  if (!sessao.permissoes.has("conexos.importar"))
    return texto(403, "Sem permissão para esta operação (requer conexos.importar).");

  const importId = url.searchParams.get("id") ?? "";
  if (!importId) return texto(400, "Importação não informada.");

  const pasta = await mkdtemp(join(pastaTemporaria(), "sgconexos-inconsistencias-"));
  const apagar = () => rm(pasta, { recursive: true, force: true }).catch(() => {});
  try {
    const { gravarPlanilhaInconsistencias } = await import("./planilha-inconsistencias");
    const destino = join(pasta, "planilha.xlsx");
    const resultado = await gravarPlanilhaInconsistencias(
      importId,
      destino,
      join(pasta, "bruto.xlsx"),
    );
    const nome = `inconsistencias - ${resultado.arquivo.replace(/\.xlsx$/i, "")}.xlsx`;
    const leitura = createReadStream(destino);
    // Apaga a pasta quando o arquivo terminou de sair — ou quando o navegador
    // desistiu no meio.
    leitura.on("close", apagar);
    request.signal.addEventListener("abort", () => leitura.destroy());
    return new Response(Readable.toWeb(leitura) as ReadableStream<Uint8Array>, {
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-length": String((await stat(destino)).size),
        "content-disposition":
          `attachment; filename="inconsistencias.xlsx"; ` +
          `filename*=UTF-8''${encodeURIComponent(nome)}`,
        "x-linhas": String(resultado.linhas),
        "cache-control": "no-store",
      },
    });
  } catch (erro) {
    await apagar();
    // A resposta de falha padrão (1.4.28): frase genérica com o código da
    // ocorrência. Antes devolvia a mensagem crua do erro, com detalhes internos.
    const { respostaDeFalha } = await import("@/lib/log");
    return respostaDeFalha(
      "Planilha de inconsistências",
      erro,
      sessao.login,
      "Erro ao gerar a planilha.",
    );
  }
}
