/**
 * A ponte dos avisos entre as máquinas, pelo banco (1.4.36). Só do servidor.
 *
 * O PRD roda em duas máquinas atrás de um balanceador. Cada navegador fica
 * com o canal de eventos (SSE) aberto em UMA delas, e o aviso publicado na
 * outra — permissão alterada, coluna criada, importação travada, presença na
 * grade — não chegava a ele. Agora quem publica grava o aviso em `eventos`
 * (ver `hub.ts`), e esta ponte, em cada máquina, lê a tabela a cada 2 s e
 * entrega aos conectados DELA o que veio da OUTRA.
 *
 * Custo: UMA consulta por máquina a cada 2 s, qualquer que seja o número de
 * pessoas conectadas — não é uma consulta por usuário. Com uma máquina só a
 * consulta não acha nada de outra origem e nada muda para a tela.
 *
 * O ponto de partida é o maior `id` no momento da subida: um processo que
 * reinicia não reentrega avisos antigos (a tela que reconecta já relê o que
 * precisa ao reconectar).
 *
 * Ids fora de ordem: o banco roda com READ_COMMITTED_SNAPSHOT (migração
 * 028), e a leitura não espera — nem vê — a gravação de id menor ainda não
 * confirmada. Ler 7 antes do 6 e só andar o ponto perderia o 6 para sempre, e
 * só o aviso de permissão tem a rede do `poll` de 60 s do cliente (coluna e
 * importação não têm). Por isso o 6 vira lacuna e é procurado de novo por até
 * 10 s, na mesma consulta: ver `ponte-leitor.ts`.
 */
import { avisar } from "@/lib/aviso";
import type { AlvoEvento } from "./hub";
import { criarLeitor, filtroDaLeitura, processarLidas } from "./ponte-leitor";

/** De quanto em quanto tempo cada máquina lê `eventos`. */
export const INTERVALO_PONTE_MS = 2_000;

/** De quanto em quanto tempo esta máquina tenta a faxina (uma máquina por vez). */
const INTERVALO_FAXINA_MS = 5 * 60_000;

/**
 * Teto de linhas por leitura. Normal são poucas (o sinal de vida da presença
 * dá ~1 por segundo com 10 pessoas); o teto só protege a memória se a ponte
 * ficar um tempo sem ler (banco fora do ar). A leitura seguinte pega o resto.
 */
const LOTE = 500;

interface Linha {
  id: string;
  origem: string;
  alvo: AlvoEvento;
  alvos: string | null;
  evento: string;
  dados: string | null;
}

/**
 * Uma ponte por processo, em `globalThis`: o empacotador gera mais de uma
 * cópia dos módulos, e duas pontes entregariam cada aviso duas vezes.
 */
const CHAVE = Symbol.for("sgconexos.eventos.ponte");
type ComPonte = typeof globalThis & { [CHAVE]?: true };

/**
 * Liga a ponte, uma vez por processo (chamadas seguintes não fazem nada).
 * Chamada pelo `server.ts` junto das outras rotinas da subida.
 */
export function iniciarPonte(): void {
  const global = globalThis as ComPonte;
  if (global[CHAVE]) return;
  global[CHAVE] = true;
  void comecar().catch((erro) => {
    // Sem o ponto de partida não há ponte; a próxima requisição tenta de novo.
    delete global[CHAVE];
    avisar("eventos.ponte_nao_iniciou", erro);
  });
}

async function comecar(): Promise<void> {
  const [{ query, queryOne }, { instancia }, hub] = await Promise.all([
    import("@/db/client"),
    import("@/lib/instancia"),
    import("./hub"),
  ]);
  const eu = instancia();
  const inicio = await queryOne<{ ultimo: string | null }>(
    `select cast(max(id) as nvarchar(30)) as ultimo from eventos`,
  );
  const leitor = criarLeitor(Number(inicio?.ultimo ?? 0));
  let lendo = false;
  let proximaFaxina = Date.now() + INTERVALO_FAXINA_MS;

  const ler = async () => {
    // Leitura anterior ainda em curso (banco lento): esta vez pula, para não
    // empilhar consultas nem entregar o mesmo aviso duas vezes.
    if (lendo) return;
    lendo = true;
    try {
      // As linhas desta máquina vêm sem `dados` (não serão entregues) só para
      // o ponto de partida avançar sobre elas: filtrar `origem <> @eu` na
      // consulta faria cada leitura reler todas as próprias, até a faxina.
      // Uma consulta só, com as lacunas pendentes junto (`filtroDaLeitura`).
      const linhas = await query<Linha>(
        `select top (${LOTE}) cast(id as nvarchar(30)) as id, origem, alvo,
                case when origem = @p0 then null else alvos end as alvos, evento,
                case when origem = @p0 then null else dados end as dados
           from eventos
          where ${filtroDaLeitura(leitor)}
          order by id`,
        [eu],
      );
      for (const linha of processarLidas(leitor, linhas, eu, Date.now()))
        await entregar(hub, linha);
    } catch (erro) {
      avisar("eventos.ponte_falhou", erro);
    } finally {
      lendo = false;
    }

    if (Date.now() >= proximaFaxina) {
      proximaFaxina = Date.now() + INTERVALO_FAXINA_MS;
      void faxinar().catch((erro) => avisar("eventos.faxina_falhou", erro));
    }
  };

  // `unref`: a ponte não segura o processo vivo sozinha.
  setInterval(() => void ler(), INTERVALO_PONTE_MS).unref();
}

/** Entrega uma linha de `eventos` aos conectados desta máquina, sem regravar. */
async function entregar(hub: typeof import("./hub"), linha: Linha): Promise<void> {
  const dados = linha.dados ?? undefined;
  try {
    if (linha.alvo === "todos") hub.entregarParaTodos(linha.evento, dados);
    else if (linha.alvo === "usuarios")
      hub.entregarParaUsuarios(JSON.parse(linha.alvos ?? "[]") as string[], linha.evento, dados);
    else if (linha.alvo === "perfil" && linha.alvos)
      await hub.entregarParaPerfil(linha.alvos, linha.evento, dados);
  } catch (erro) {
    // Um aviso ilegível não pode parar os seguintes.
    avisar("eventos.ponte_entrega_falhou", erro, { id: linha.id, evento: linha.evento });
  }
}

/**
 * Apaga os avisos com mais de 1 hora e as presenças paradas há mais de 10
 * minutos (vivo é quem foi visto há menos de 30 s; a linha velha só ocupa
 * espaço). Uma máquina por vez: a outra, se tentar ao mesmo tempo, pula.
 */
async function faxinar(): Promise<void> {
  const [{ execute }, { comTravaDoBanco }] = await Promise.all([
    import("@/db/client"),
    import("@/db/trava-do-banco"),
  ]);
  await comTravaDoBanco("sgconexos.faxina-eventos", async () => {
    await execute(`delete from eventos where criado_em < dateadd(hour, -1, sysdatetimeoffset())`);
    await execute(
      `delete from presenca where visto_em < dateadd(minute, -10, sysdatetimeoffset())`,
    );
  });
}
