/**
 * Carga que caiu no meio é desfeita sozinha (1.4.3). Só do servidor.
 *
 * Até a 1.4.2 uma carga interrompida (ERRO_APLICACAO, ou APLICANDO sem
 * processo) segurava a trava sem fim até alguém clicar em Desfazer na Auditoria
 * — e, se o banco estivesse fora do ar nessa hora, como na madrugada de
 * 29/10/2026, o Desfazer também falhava e o sistema ficava preso.
 *
 * Agora o sistema desfaz o que a carga gravou pela metade assim que o banco
 * responder, solta a trava (o desfazer apaga o cabeçalho da carga) e marca a
 * linha da Auditoria como "Desfeita … por SGConexos (automático)". A importação
 * volta a ficar livre para uma carga nova.
 *
 * Só entra aqui a carga que AINDA SEGURA a trava sem fim. A que um
 * administrador já liberou fica de fora de propósito: depois dela outras
 * cargas podem ter gravado, e restaurar valores antigos as atropelaria.
 *
 * Dois caminhos chegam aqui: o `catch` da própria aplicação, na hora da queda,
 * e a varredura que o servidor faz no máximo uma vez por minuto (cobre o
 * serviço reiniciado no meio, e a tentativa que falhou de novo).
 */
import { comPacienciaDeConexao, execute, query, queryOne } from "@/db/client";
import { mensagemDoErro } from "@/db/erros-banco";
import { registrar, registrarErro } from "@/lib/log";
// Quanto o desfazer automático espera o banco voltar a cada instrução. Mora em
// `trava-com-dono.ts` desde a 1.4.36, amarrada ao prazo da posse.
import { PACIENCIA_SEGUNDO_PLANO_MS, type Posse } from "@/lib/trava-com-dono";
import { comTravaDoBanco } from "@/db/trava-do-banco";

export { PACIENCIA_SEGUNDO_PLANO_MS };

/** Quem aparece na Auditoria como autor do desfazer automático. */
export const DESFEITA_POR = "sistema";
export const DESFEITA_POR_NOME = "SGConexos (automático)";

/**
 * Quantas vezes este processo já retomou o desfazer de cada carga.
 *
 * (1.4.36) Os dois registros abaixo continuam POR PROCESSO, de propósito: com
 * duas máquinas, o teto vira 5 tentativas em cada uma, o que é aceitável; e a
 * recusa do desfazer automático fica gravada na carga (na Auditoria), que é o
 * que evita repetir o aviso. Quem decide se a carga pode ser desfeita AGORA é
 * a posse no banco (`seNinguemDesfaz`), não estes registros.
 */
const retomadas = new Map<string, number>();
const MAXIMO_DE_RETOMADAS = 5;

/** Cargas cujo desfazer automático foi recusado: não insistir a cada minuto. */
const recusadas = new Set<string>();

/** O texto que a recusa do desfazer automático acrescenta à Auditoria. */
const NAO_FOI_FEITO = " O desfazer automático não foi feito: ";

/**
 * A posse se perdeu no meio (1.4.36): o desfazer parou de propósito, sem
 * gravar mais nada. Não é defeito — outra máquina assumiu a carga e a termina.
 */
async function paradoSemPosse(
  posse: Posse | null,
  erro: unknown,
  evento: string,
  importId: string,
): Promise<boolean> {
  const { parouSemPosse } = await import("./import-desfazer");
  if (!parouSemPosse(posse, erro)) return false;
  registrar("aviso", evento, { importId });
  return true;
}

/**
 * Desfaz uma carga interrompida que ainda segura a trava. Nunca lança: a falha
 * vai para Administração › Erros e a varredura tenta de novo.
 *
 * Só com a posse da carga no banco (1.4.36, `seNinguemDesfaz`): o `catch` da
 * aplicação que caiu e a varredura de QUALQUER máquina chegam aqui para a
 * mesma carga, e só quem toma a posse desfaz. O status continua ERRO_APLICACAO
 * na tela durante o desfazer, como antes.
 */
export async function desfazerCargaInterrompida(importId: string): Promise<void> {
  if (recusadas.has(importId)) return;
  const { seNinguemDesfaz, conflitoDesfazer, desfazerImportacaoCompleta } =
    await import("./import-desfazer");
  let posse: Posse | null = null;
  try {
    // A paciência com o banco vale também para tomar e devolver a posse: com
    // o banco fora, a varredura espera em vez de falhar a cada minuto.
    await comPacienciaDeConexao(PACIENCIA_SEGUNDO_PLANO_MS, () =>
      seNinguemDesfaz(importId, async (minha) => {
        posse = minha;
        // Relê com a posse na mão: entre a decisão e aqui, alguém pode ter
        // desfeito pelo botão (o cabeçalho some) ou liberado a trava.
        const cab = await queryOne<{ status: string; sem_fim: number }>(
          `select status,
                  case when trava_ate > dateadd(year, 1, sysdatetimeoffset()) then 1 else 0 end as sem_fim
             from conexos_import where id = @p0`,
          [importId],
        );
        if (!cab || cab.status !== "ERRO_APLICACAO" || !cab.sem_fim) return;

        const conflito = await conflitoDesfazer(importId);
        if (conflito) {
          recusadas.add(importId);
          // Uma vez só por carga (1.4.36): a outra máquina, ou este processo
          // depois de reiniciado, chega aqui de novo com o seu `recusadas`
          // vazio; o texto já gravado na Auditoria é o que evita repetir.
          const avisou = await execute(
            `update conexos_audit
                set detalhes = left(detalhes + @p2 + @p1, 4000)
              where import_id = @p0 and desfeito_em is null
                and charindex(@p2, coalesce(detalhes, '')) = 0`,
            [importId, conflito, NAO_FOI_FEITO],
          );
          if (avisou)
            await registrarErro("Importação › desfazer automático", new Error(conflito), {
              contexto: { importId },
            });
          return;
        }

        registrar("aviso", "importacao.desfazer_automatico.inicio", { importId });
        const inicio = Date.now();
        const resultado = await desfazerImportacaoCompleta(importId, null, minha.sinal);
        await execute(
          `update conexos_audit
              set desfeito_em = sysdatetimeoffset(), desfeito_por = @p1, desfeito_por_nome = @p2
            where import_id = @p0 and desfeito_em is null`,
          [importId, DESFEITA_POR, DESFEITA_POR_NOME],
        );
        registrar("aviso", "importacao.desfazer_automatico.fim", {
          importId,
          ms: Date.now() - inicio,
          ...resultado,
        });
        const { avisarImportacaoMudou } = await import("./import-servidor");
        await avisarImportacaoMudou();
      }),
    );
  } catch (erro) {
    if (await paradoSemPosse(posse, erro, "importacao.desfazer_automatico.sem_posse", importId))
      return;
    await registrarErro("Importação › desfazer automático", erro, {
      contexto: { importId, mensagem: mensagemDoErro(erro) },
    });
  }
}

/**
 * Termina o DESFAZER que caiu no meio (1.4.33). O desfazer pela Auditoria
 * segura a trava com o status DESFAZENDO; se o serviço reinicia ou o banco cai
 * antes do fim, a carga fica assim, travada. Cada passo do desfazer pode ser
 * repetido (o rastro e o cabeçalho só saem no fim), então a varredura
 * simplesmente o roda de novo. Nunca lança.
 *
 * Só com a posse da carga (1.4.36): o desfazer que outra máquina ainda faz
 * não é retomado; o que ela largou (morreu, e o prazo venceu) é.
 */
export async function retomarDesfazer(importId: string): Promise<void> {
  // Um desfazer que falha sempre no mesmo ponto não é repetido a cada minuto
  // para sempre: depois de `MAXIMO_DE_RETOMADAS` tentativas neste processo, a
  // carga fica DESFAZENDO, com o sistema só para consulta, até um
  // administrador olhar (Administração › Erros e › Importação).
  if ((retomadas.get(importId) ?? 0) >= MAXIMO_DE_RETOMADAS) return;
  const { seNinguemDesfaz, desfazerImportacaoCompleta } = await import("./import-desfazer");
  // Conta só a tentativa que tomou a posse (1.4.36): a varredura que encontra
  // o desfazer vivo de outra máquina não gasta as tentativas desta.
  let tentativa = 0;
  let posse: Posse | null = null;
  try {
    await comPacienciaDeConexao(PACIENCIA_SEGUNDO_PLANO_MS, () =>
      seNinguemDesfaz(importId, async (minha) => {
        posse = minha;
        const cab = await queryOne<{ status: string; sem_fim: number }>(
          `select status,
                  case when trava_ate > dateadd(year, 1, sysdatetimeoffset()) then 1 else 0 end as sem_fim
             from conexos_import where id = @p0`,
          [importId],
        );
        // Terminou por outro caminho, ou um administrador liberou a trava.
        if (!cab || cab.status !== "DESFAZENDO" || !cab.sem_fim) return;
        tentativa = (retomadas.get(importId) ?? 0) + 1;
        retomadas.set(importId, tentativa);
        registrar("aviso", "importacao.desfazer_retomado.inicio", { importId });
        const resultado = await desfazerImportacaoCompleta(importId, null, minha.sinal);
        // Quem pediu o desfazer não está mais na conversa: fica o sistema.
        await execute(
          `update conexos_audit
              set desfeito_em = sysdatetimeoffset(), desfeito_por = @p1, desfeito_por_nome = @p2
            where import_id = @p0 and desfeito_em is null`,
          [importId, DESFEITA_POR, DESFEITA_POR_NOME],
        );
        registrar("aviso", "importacao.desfazer_retomado.fim", { importId, ...resultado });
        const { avisarImportacaoMudou } = await import("./import-servidor");
        await avisarImportacaoMudou();
      }),
    );
  } catch (erro) {
    if (await paradoSemPosse(posse, erro, "importacao.desfazer_retomado.sem_posse", importId))
      return;
    const ultima = tentativa >= MAXIMO_DE_RETOMADAS;
    await registrarErro("Importação › retomar o desfazer", erro, {
      contexto: {
        importId,
        mensagem: mensagemDoErro(erro),
        ...(tentativa ? { tentativa } : {}),
        ...(ultima
          ? {
              aviso:
                "O sistema parou de tentar. A carga continua DESFAZENDO e o sistema só para " +
                "consulta: corrija a causa e clique em Desfazer de novo na Auditoria, ou " +
                "libere a trava em Administração › Importação.",
            }
          : {}),
      },
    });
  }
}

/** Intervalo mínimo entre duas varreduras. */
const INTERVALO_VARREDURA_MS = 60_000;
let ultimaVarredura = 0;
let varrendo = false;

/**
 * Procura carga presa e a desfaz. Chamada a cada requisição pelo
 * `server.ts`, mas roda no máximo uma vez por minuto e nunca duas juntas. A
 * requisição não espera. Nunca lança.
 *
 * Com duas máquinas (1.4.36) cada uma mantém o seu minuto, mas a varredura
 * roda dentro da trava do banco `sgconexos-varredura-importacao`: se a outra
 * já está varrendo, esta pula a vez. A trava só evita trabalho em dobro; quem
 * garante que uma carga não é desfeita, nem cancelada, por duas ao mesmo tempo
 * é a posse de cada carga.
 */
export function varrerCargasPresas(): void {
  const agora = Date.now();
  if (varrendo || agora - ultimaVarredura < INTERVALO_VARREDURA_MS) return;
  ultimaVarredura = agora;
  varrendo = true;
  void comTravaDoBanco("sgconexos-varredura-importacao", varrer)
    .catch((erro) => registrar("aviso", "importacao.varredura_falhou", { mensagem: String(erro) }))
    .finally(() => {
      varrendo = false;
    });
}

async function varrer(): Promise<void> {
  // Cancelamento que um processo anterior deixou pela metade (1.4.24). Só o
  // que ninguém vivo está terminando (1.4.36).
  const { terminarCancelamentosPendentes } = await import("./import-cancelar");
  const terminados = await terminarCancelamentosPendentes();
  if (terminados) registrar("info", "importacao.cancelamentos_terminados", { cargas: terminados });

  // Com a trava sem fim: a aplicação e o desfazer de um servidor. Com o prazo
  // VENCIDO e ainda APLICANDO (1.4.33): a carga do roteiro de linha de
  // comando, que parou de renovar — ver `reconhecerInterrompida`.
  const presas = await query<{ id: string; status: string }>(
    `select id, status from conexos_import
      where (status in ('APLICANDO', 'ERRO_APLICACAO', 'DESFAZENDO')
             and trava_ate > dateadd(year, 1, sysdatetimeoffset()))
         or (status = 'APLICANDO' and trava_ate <= sysdatetimeoffset())`,
  );
  if (!presas.length) return;
  const { reconhecerInterrompida } = await import("./import-servidor");
  const { estaSendoDesfeita } = await import("./import-desfazer");
  for (const presa of presas) {
    if (presa.status === "DESFAZENDO") {
      // O desfazer que ainda roda — nesta máquina ou na outra (1.4.36: pela
      // posse no banco) — fica; o que caiu, retoma.
      if (!(await estaSendoDesfeita(presa.id))) await retomarDesfazer(presa.id);
      continue;
    }
    // O desfazer automático que ficou travado em ERRO_APLICACAO segue abaixo.
    // APLICANDO que ainda roda (com dono vivo) continua APLICANDO e fica.
    if ((await reconhecerInterrompida(presa.id, presa.status)) !== "ERRO_APLICACAO") continue;
    // Uma de cada vez: cada desfazer termina com um recálculo. A carga que
    // outra máquina já está desfazendo é recusada pela posse, sem desfazer.
    await desfazerCargaInterrompida(presa.id);
  }
}
