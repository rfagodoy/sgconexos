/**
 * Log estruturado e registro de erros do servidor (1.2, issue #31).
 *
 * Duas saídas:
 *   • uma linha JSON por evento no console. O `start-server.mjs` já espelha o
 *     console em `logs/sgconexos-AAAA-MM-DD.log`, então o arquivo do cliente
 *     passa a ter nível, evento e contexto em vez de texto solto;
 *   • os ERROS inesperados também vão para a tabela `erros_sistema`, que o
 *     administrador consulta na tela (Administração › Erros), sem precisar
 *     entrar no servidor do cliente para abrir arquivo.
 *
 * Só servidor. A tela não importa este módulo.
 */
import { execute } from "@/db/client";
import { explicarErroDoBanco, explicarRecusaDoBanco } from "@/db/erros-banco";

export type Nivel = "info" | "aviso" | "erro";

/** Uma linha JSON no console — e, pelo `start-server.mjs`, no arquivo do dia. */
export function registrar(nivel: Nivel, evento: string, dados: Record<string, unknown> = {}) {
  const linha = JSON.stringify({ ts: new Date().toISOString(), nivel, evento, ...dados });
  if (nivel === "erro") console.error(linha);
  else if (nivel === "aviso") console.warn(linha);
  else console.log(linha);
}

/**
 * Falha que NÃO interrompe a operação (um aviso que não foi publicado, uma
 * limpeza que fica para depois): uma linha de aviso, com a mensagem e a pilha.
 * Não vai para Administração › Erros.
 */
export function registrarAviso(
  evento: string,
  erro?: unknown,
  dados: Record<string, unknown> = {},
) {
  if (erro === undefined) return registrar("aviso", evento, dados);
  const comoErro = erro instanceof Error ? erro : new Error(String(erro));
  registrar("aviso", evento, { mensagem: comoErro.message, ...dados, pilha: comoErro.stack });
}

/**
 * Erro que é RESPOSTA normal do sistema, não defeito: recusa de permissão,
 * sessão vencida, conflito de gravação, validação. Não vai para o registro —
 * encheria a tela do administrador de "erros" que não são.
 */
export function erroEsperado(erro: unknown): boolean {
  if (erro == null || typeof erro !== "object") return false;
  const objeto = erro as { statusCode?: unknown; name?: unknown; message?: unknown };
  if (typeof objeto.statusCode === "number" && objeto.statusCode < 500) return true;
  if (objeto.name === "ZodError" || objeto.name === "RecusaNumeracao") return true;
  return falhaDeValidacao(objeto.message);
}

/**
 * O `.validator()` dos server functions não lança o ZodError: lança um `Error`
 * comum com a lista de problemas em JSON na mensagem. É entrada errada de quem
 * chamou, resposta normal do servidor.
 */
function falhaDeValidacao(mensagem: unknown): boolean {
  if (typeof mensagem !== "string" || !mensagem.trimStart().startsWith("[")) return false;
  try {
    const lista: unknown = JSON.parse(mensagem);
    return (
      Array.isArray(lista) &&
      lista.length > 0 &&
      lista.every(
        (i) =>
          i != null &&
          typeof i === "object" &&
          "code" in i &&
          Array.isArray((i as { path?: unknown }).path),
      )
    );
  } catch {
    return false;
  }
}

/**
 * O que a TELA recebe quando o erro é inesperado (1.4.23).
 *
 * Antes ia o texto do próprio erro: a mensagem do SQL Server, o nome de uma
 * tabela, o caminho de um arquivo do servidor. Isso é informação para quem
 * administra, não para quem está usando — e ajuda quem procura um ponto fraco.
 * O texto completo continua no registro (Administração › Erros e arquivo de
 * log); a referência liga a mensagem da tela à linha do registro.
 */
export const ERRO_GENERICO = "Erro inesperado no servidor.";

export function mensagemGenerica(referencia: string): string {
  return `${ERRO_GENERICO} O administrador encontra os detalhes em Administração › Erros (referência ${referencia}).`;
}

/** Referência curta de um erro registrado: 6 caracteres sem os que se confundem. */
export function novaReferencia(): string {
  const alfabeto = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let referencia = "";
  for (let i = 0; i < 6; i++) referencia += alfabeto[Math.floor(Math.random() * alfabeto.length)];
  return referencia;
}

/**
 * Resposta de falha das rotas próprias (fora dos server functions, onde o
 * middleware de `src/start.ts` não alcança): o envio e os downloads de
 * planilha da 1.1.15. Recusa normal (`ErroHttp` 4xx) volta com o próprio
 * status e não entra no registro; o inesperado entra, com quem estava usando,
 * e volta como 500.
 */
export async function respostaDeFalha(
  origem: string,
  erro: unknown,
  usuario: string | null,
  padrao: string,
): Promise<Response> {
  const esperado = erroEsperado(erro);
  const referencia = novaReferencia();
  if (!esperado) await registrarErro(origem, erro, { usuario, contexto: { referencia } });
  const status = esperado ? Number((erro as { statusCode?: number }).statusCode) || 400 : 500;
  // Banco sem espaço vira a explicação em português (1.4.1); o resto do
  // inesperado, a frase da rota mais a referência do registro (1.4.23).
  const inesperado =
    explicarErroDoBanco(erro) ??
    explicarRecusaDoBanco(erro) ??
    `${padrao} O administrador encontra os detalhes em Administração › Erros (referência ${referencia}).`;
  return new Response((esperado ? (erro as Error)?.message : inesperado) || padrao, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

/** Quanto tempo um erro fica guardado. */
const DIAS_DE_RETENCAO = 90;
let gravacoes = 0;

/**
 * Registra um erro inesperado: no log e na tabela `erros_sistema`.
 *
 * NUNCA lança. Quem chama já está tratando uma falha; falhar ao registrá-la
 * (banco fora do ar, por exemplo) não pode virar uma segunda.
 */
export async function registrarErro(
  origem: string,
  erro: unknown,
  extra: { usuario?: string | null; contexto?: Record<string, unknown> } = {},
): Promise<void> {
  const comoErro = erro instanceof Error ? erro : new Error(String(erro));
  // Timeout do banco: qual instrução estourou (1.4.17, ver `comInstrucao`).
  const instrucao = (erro as { instrucao?: unknown } | null)?.instrucao;
  if (typeof instrucao === "string")
    extra = { ...extra, contexto: { ...extra.contexto, instrucao } };
  registrar("erro", origem, {
    mensagem: comoErro.message,
    usuario: extra.usuario ?? undefined,
    contexto: extra.contexto,
    pilha: comoErro.stack,
  });
  try {
    // (1.4.36) `servidor`: qual máquina registrou; sem a coluna (migração 059
    // ainda não rodou), grava como antes.
    const { nomeInstancia } = await import("@/lib/instancia");
    await execute(
      `if col_length('dbo.erros_sistema','servidor') is not null
         insert into erros_sistema (origem, mensagem, detalhe, usuario, contexto, servidor)
         values (@p0, @p1, @p2, @p3, @p4, @p5)
       else
         insert into erros_sistema (origem, mensagem, detalhe, usuario, contexto)
         values (@p0, @p1, @p2, @p3, @p4)`,
      [
        origem.slice(0, 200),
        (comoErro.message || comoErro.name || "Erro sem mensagem").slice(0, 2000),
        comoErro.stack ?? null,
        extra.usuario ?? null,
        extra.contexto ? JSON.stringify(extra.contexto) : null,
        nomeInstancia(),
      ],
    );
    // Limpeza de vez em quando, e não numa tarefa agendada: o volume é pequeno
    // e assim não há mais uma peça para instalar e esquecer.
    if (++gravacoes % 50 === 1)
      await execute(
        `delete from erros_sistema where quando < dateadd(day, -${DIAS_DE_RETENCAO}, sysdatetimeoffset())`,
      );
  } catch (falha) {
    registrar("aviso", "log.registro_indisponivel", {
      mensagem: falha instanceof Error ? falha.message : String(falha),
    });
  }
}
