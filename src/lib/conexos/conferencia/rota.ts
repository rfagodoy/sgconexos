/**
 * As rotas da Conferência com o SharePoint (1.1.15), fora do roteador do
 * framework como `rota-planilha.ts` e `rota-inconsistencias.ts`:
 *
 *   - ENVIO: o corpo é a planilha crua (a tela mede o envio pelo
 *     `XMLHttpRequest`). O arquivo vai para um temporário, a conferência nasce
 *     e roda em segundo plano; a resposta é só o id.
 *   - PLANILHA: a de ajustes (inteira ou de um motivo) ou a já corrigida.
 *
 * A planilha do SharePoint NÃO é guardada no banco (decisão de 15/10): fica no
 * temporário só enquanto a conferência roda.
 */
import { pastaTemporaria } from "@/lib/pasta-temporaria";
import { createReadStream } from "node:fs";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { createHash } from "node:crypto";
import { COOKIE_SESSAO, RECUSA_TROCA_DE_SENHA, sessaoPorToken } from "@/lib/auth/sessao";
import { lerCookie } from "@/lib/eventos/rota";
import {
  CAB_IMPORT,
  CAB_NOME,
  CAMINHO_ENVIO_CONFERENCIA,
  CAMINHO_PLANILHA_CONFERENCIA,
} from "./protocolo";
import { naoEXlsx, pareceXlsx, recusaPorTamanho } from "../protocolo-planilha";

const texto = (status: number, mensagem: string) =>
  new Response(mensagem, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

const PERMISSAO = "conexos.conferir_sharepoint";

export async function responderConferencia(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname !== CAMINHO_ENVIO_CONFERENCIA && url.pathname !== CAMINHO_PLANILHA_CONFERENCIA)
    return null;
  const sessao = await sessaoPorToken(lerCookie(request.headers.get("cookie"), COOKIE_SESSAO));
  if (!sessao) return texto(401, "Sessão expirada ou inexistente. Entre novamente.");
  // A mesma recusa de `exigirSessao` (1.4.21): senha inicial ainda não trocada.
  if (sessao.mustChangePassword) return texto(403, RECUSA_TROCA_DE_SENHA);
  if (!sessao.permissoes.has(PERMISSAO))
    return texto(403, "Sem permissão para esta operação (requer conferir com o SharePoint).");
  const { execute, query, queryOne } = await import("@/db/client");

  if (url.pathname === CAMINHO_ENVIO_CONFERENCIA) {
    if (request.method !== "POST") return texto(405, "Método não permitido.");
    // Uma por vez: são 165 mil linhas lidas e milhares de conexos recalculados.
    // Só conta a que roda de fato neste processo (1.4.1): a que parou sem
    // gravar o fim (serviço reiniciou, banco sem espaço) não segura as outras.
    const { estaRodando } = await import("./em-execucao");
    const rodando = (
      await query<{ id: string; usuario_nome: string | null }>(
        `select id, coalesce(usuario_nome, usuario) as usuario_nome from conferencias
          where status in ('LENDO', 'COMPARANDO')`,
      )
    ).find((conferencia) => estaRodando(conferencia.id));
    if (rodando)
      return texto(
        409,
        `Já há uma conferência em andamento (${rodando.usuario_nome ?? "outro usuário"}). Aguarde ela terminar.`,
      );
    let nome = "sharepoint.xlsx";
    try {
      nome = decodeURIComponent(request.headers.get(CAB_NOME) ?? "") || nome;
    } catch {
      // nome malformado: fica o padrão
    }
    if (!/\.xlsx$/i.test(nome))
      return texto(
        400,
        `"${nome}" não é um arquivo .xlsx. Abra a planilha no Excel e use Salvar como → Pasta de Trabalho do Excel (.xlsx).`,
      );
    const importId = request.headers.get(CAB_IMPORT) || null;
    if (importId) {
      const ok = await queryOne<{ n: number }>(
        `select count(*) as n from conexos_audit where import_id = @p0 and desfeito_em is null`,
        [importId],
      );
      if (!Number(ok?.n))
        return texto(400, "A importação escolhida não existe mais ou foi desfeita.");
    }
    try {
      const bytes = Buffer.from(await request.arrayBuffer());
      if (!bytes.length) return texto(400, "Arquivo não recebido.");
      if (!pareceXlsx(bytes)) return texto(400, naoEXlsx(nome));
      const { conferirZip } = await import("../zip-conferido");
      const grande = recusaPorTamanho(nome, bytes) ?? (await conferirZip(nome, bytes));
      if (grande) return texto(grande.status, grande.mensagem);
      const pasta = await mkdtemp(join(pastaTemporaria(), "sgconexos-conferencia-"));
      const caminho = join(pasta, "sharepoint.xlsx");
      await writeFile(caminho, bytes);
      const id = `conf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      await execute(
        `insert into conferencias
           (id, usuario, usuario_nome, arquivo_nome, arquivo_tamanho, arquivo_hash, alcance, import_id, status, arquivo_tmp)
         values (@p0, @p1, @p2, @p3, @p4, @p5, @p6, @p7, 'LENDO', @p8)`,
        [
          id,
          sessao.login,
          sessao.nome || sessao.login,
          nome.slice(0, 400),
          bytes.length,
          createHash("sha256").update(bytes).digest("hex"),
          importId ? "CARGA" : "BASE",
          importId,
          caminho,
        ],
      );
      const { executarConferencia } = await import("./execucao");
      void executarConferencia(id);
      return new Response(JSON.stringify({ id }), {
        headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
      });
    } catch (erro) {
      const { respostaDeFalha } = await import("@/lib/log");
      return respostaDeFalha(
        "Envio da conferência",
        erro,
        sessao.login,
        "Erro ao receber a planilha.",
      );
    }
  }

  // ── Planilha ──────────────────────────────────────────────────────────────
  // A de CORREÇÃO (1.2.2) vem por POST: o corpo leva o layout do modelo de
  // importação, que só a tela conhece (os títulos das colunas). "corrigida" é
  // o nome da 1.1.15 e cai na mesma planilha.
  if (request.method !== "GET" && request.method !== "POST")
    return texto(405, "Método não permitido.");
  // A carga corrigida (1.4.0): já gerada e guardada; o download só a devolve.
  const geracao = url.searchParams.get("geracao");
  if (geracao) {
    try {
      const { arquivoDaGeracao } = await import("./carga-corrigida");
      const arquivo = await arquivoDaGeracao(geracao);
      if (!arquivo) return texto(404, "Planilha não encontrada, ou o teste dela não passou.");
      return new Response(new Uint8Array(arquivo.conteudo), {
        headers: {
          "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "content-length": String(arquivo.conteudo.byteLength),
          "content-disposition": `attachment; filename="carga-corrigida.xlsx"; filename*=UTF-8''${encodeURIComponent(arquivo.nome)}`,
          "cache-control": "no-store",
        },
      });
    } catch (erro) {
      const { respostaDeFalha } = await import("@/lib/log");
      return respostaDeFalha("Carga corrigida", erro, sessao.login, "Erro ao baixar a planilha.");
    }
  }
  const id = url.searchParams.get("id") ?? "";
  const motivo = url.searchParams.get("motivo") || undefined;
  const modo = url.searchParams.get("modo");
  const correcao = modo === "correcao" || modo === "corrigida";
  if (!id) return texto(400, "Conferência não informada.");
  const pasta = await mkdtemp(join(pastaTemporaria(), "sgconexos-conferencia-xlsx-"));
  const apagar = () => rm(pasta, { recursive: true, force: true }).catch(() => {});
  try {
    const destino = join(pasta, "planilha.xlsx");
    let gerada: { nome: string; linhas: number };
    if (correcao) {
      const { gravarPlanilhaCorrecao, layoutValido } = await import("./planilha-correcao");
      let corpo: { colunas?: unknown } = {};
      if (request.method === "POST") corpo = await request.json().catch(() => ({}));
      gerada = await gravarPlanilhaCorrecao(
        id,
        motivo,
        destino,
        join(pasta, "bruta.xlsx"),
        layoutValido(corpo.colunas),
      );
    } else {
      const { gravarPlanilhaAjustes } = await import("./planilha");
      gerada = await gravarPlanilhaAjustes(id, destino, motivo);
    }
    const leitura = createReadStream(destino);
    leitura.on("close", apagar);
    request.signal.addEventListener("abort", () => leitura.destroy());
    return new Response(Readable.toWeb(leitura) as ReadableStream<Uint8Array>, {
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-length": String((await stat(destino)).size),
        "content-disposition": `attachment; filename="conferencia.xlsx"; filename*=UTF-8''${encodeURIComponent(gerada.nome)}`,
        "x-linhas": String(gerada.linhas),
        "cache-control": "no-store",
      },
    });
  } catch (erro) {
    await apagar();
    const { respostaDeFalha } = await import("@/lib/log");
    return respostaDeFalha(
      "Planilha da conferência",
      erro,
      sessao.login,
      "Erro ao gerar a planilha.",
    );
  }
}
