/**
 * As duas rotas da planilha da carga (1.1.15), fora do roteador do framework
 * como `rota-inconsistencias.ts`:
 *
 *  - ENVIO. Até a 1.1.14 a planilha subia por um server function, e o
 *    navegador não tinha como medir quanto já tinha subido — 35 MB eram um
 *    aviso "Enviando…" parado. Aqui o corpo é o arquivo cru, e a tela usa
 *    `XMLHttpRequest`, que informa o progresso do envio.
 *  - DOWNLOAD da Auditoria. O server function devolvia o arquivo em base64
 *    dentro de um JSON (35 MB viravam ~47 MB de texto, montados inteiros na
 *    memória dos dois lados). Aqui a resposta é o próprio arquivo.
 */
import { COOKIE_SESSAO, RECUSA_TROCA_DE_SENHA, sessaoPorToken } from "@/lib/auth/sessao";
import { lerCookie } from "@/lib/eventos/rota";
import {
  CABECALHO_NOME_ARQUIVO,
  CAMINHO_ENVIO_PLANILHA,
  CAMINHO_PLANILHA_AUDITORIA,
  naoEXlsx,
  pareceXlsx,
  recusaPorTamanho,
} from "./protocolo-planilha";

const texto = (status: number, mensagem: string) =>
  new Response(mensagem, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Atende uma das duas rotas, ou devolve `null` se a requisição não é para elas. */
export async function responderPlanilha(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname !== CAMINHO_ENVIO_PLANILHA && url.pathname !== CAMINHO_PLANILHA_AUDITORIA)
    return null;

  const sessao = await sessaoPorToken(lerCookie(request.headers.get("cookie"), COOKIE_SESSAO));
  if (!sessao) return texto(401, "Sessão expirada ou inexistente. Entre novamente.");
  // A mesma recusa de `exigirSessao` (1.4.21): senha inicial ainda não trocada.
  if (sessao.mustChangePassword) return texto(403, RECUSA_TROCA_DE_SENHA);

  if (url.pathname === CAMINHO_ENVIO_PLANILHA) {
    if (request.method !== "POST") return texto(405, "Método não permitido.");
    // A mesma guarda do server function `enviarPlanilhaImportacao`.
    if (!sessao.permissoes.has("conexos.importar"))
      return texto(403, "Sem permissão para esta operação (requer conexos.importar).");
    let nome = "carga.xlsx";
    try {
      nome = decodeURIComponent(request.headers.get(CABECALHO_NOME_ARQUIVO) ?? "") || nome;
    } catch {
      // Nome malformado não impede a carga: fica o padrão.
    }
    try {
      const bytes = Buffer.from(await request.arrayBuffer());
      if (!bytes.length) return texto(400, "Arquivo não recebido.");
      // Antes da trava: arquivo que nem é .xlsx não segura o sistema, e não é
      // defeito para Administração › Erros.
      if (!pareceXlsx(bytes)) return texto(400, naoEXlsx(nome));
      const { conferirZip } = await import("./zip-conferido");
      const grande = recusaPorTamanho(nome, bytes) ?? (await conferirZip(nome, bytes));
      if (grande) return texto(grande.status, grande.mensagem);
      const { receberPlanilha } = await import("./import-servidor");
      const resumo = await receberPlanilha(sessao, nome, bytes);
      return new Response(JSON.stringify(resumo), {
        headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
      });
    } catch (erro) {
      const { respostaDeFalha } = await import("@/lib/log");
      return respostaDeFalha(
        "Envio da planilha da importação",
        erro,
        sessao.login,
        "Erro ao ler a planilha.",
      );
    }
  }

  // Download da planilha ORIGINAL de uma carga: só quem importa (1.4.28). Até a
  // 1.4.27 bastava a sessão, e qualquer login baixava as planilhas de todas as
  // cargas, com colunas e dados que a grade nem mostra (auditoria de 24/11).
  if (request.method !== "GET") return texto(405, "Método não permitido.");
  if (!sessao.permissoes.has("conexos.importar"))
    return texto(403, "Sem permissão para esta operação (requer conexos.importar).");
  const auditId = url.searchParams.get("id") ?? "";
  if (!auditId) return texto(400, "Registro da auditoria não informado.");
  try {
    const { queryOne } = await import("@/db/client");
    const row = await queryOne<{ conteudo: Buffer; nome: string | null }>(
      `select af.conteudo, a.arquivo_nome as nome
         from conexos_audit_arquivo af
         join conexos_audit a on a.id = af.audit_id
        where af.audit_id = @p0`,
      [auditId],
    );
    if (!row) return texto(404, "Planilha não encontrada para este registro.");
    const nome = row.nome || "carga.xlsx";
    const conteudo = new Uint8Array(row.conteudo);
    return new Response(conteudo, {
      headers: {
        "content-type": XLSX,
        "content-length": String(conteudo.byteLength),
        "content-disposition": `attachment; filename="carga.xlsx"; filename*=UTF-8''${encodeURIComponent(nome)}`,
        "cache-control": "no-store",
      },
    });
  } catch (erro) {
    const { respostaDeFalha } = await import("@/lib/log");
    return respostaDeFalha("Planilha da Auditoria", erro, sessao.login, "Erro ao ler a planilha.");
  }
}
