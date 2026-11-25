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

/** Quanto o desfazer automático espera o banco voltar a cada instrução. */
export const PACIENCIA_SEGUNDO_PLANO_MS = 30 * 60_000;

/** Quem aparece na Auditoria como autor do desfazer automático. */
export const DESFEITA_POR = "sistema";
export const DESFEITA_POR_NOME = "SGConexos (automático)";

/** Cargas cujo desfazer automático foi recusado: não insistir a cada minuto. */
const recusadas = new Set<string>();

/**
 * Desfaz uma carga interrompida que ainda segura a trava. Nunca lança: a falha
 * vai para Administração › Erros e a varredura tenta de novo.
 */
export async function desfazerCargaInterrompida(importId: string): Promise<void> {
  if (recusadas.has(importId)) return;
  const { seNinguemDesfaz, conflitoDesfazer, desfazerImportacaoCompleta } =
    await import("./import-desfazer");
  try {
    await seNinguemDesfaz(importId, () =>
      comPacienciaDeConexao(PACIENCIA_SEGUNDO_PLANO_MS, async () => {
        // Relê com a guarda na mão: entre a decisão e aqui, alguém pode ter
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
          await execute(
            `update conexos_audit
                set detalhes = left(detalhes + ' O desfazer automático não foi feito: ' + @p1, 4000)
              where import_id = @p0 and desfeito_em is null`,
            [importId, conflito],
          );
          await registrarErro("Importação › desfazer automático", new Error(conflito), {
            contexto: { importId },
          });
          return;
        }

        registrar("aviso", "importacao.desfazer_automatico.inicio", { importId });
        const inicio = Date.now();
        const resultado = await desfazerImportacaoCompleta(importId);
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
    await registrarErro("Importação › desfazer automático", erro, {
      contexto: { importId, mensagem: mensagemDoErro(erro) },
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
 */
export function varrerCargasPresas(): void {
  const agora = Date.now();
  if (varrendo || agora - ultimaVarredura < INTERVALO_VARREDURA_MS) return;
  ultimaVarredura = agora;
  varrendo = true;
  void varrer()
    .catch((erro) => registrar("aviso", "importacao.varredura_falhou", { mensagem: String(erro) }))
    .finally(() => {
      varrendo = false;
    });
}

async function varrer(): Promise<void> {
  // Cancelamento que um processo anterior deixou pela metade (1.4.24).
  const { terminarCancelamentosPendentes } = await import("./import-cancelar");
  const terminados = await terminarCancelamentosPendentes();
  if (terminados) registrar("info", "importacao.cancelamentos_terminados", { cargas: terminados });

  const presas = await query<{ id: string; status: string }>(
    `select id, status from conexos_import
      where status in ('APLICANDO', 'ERRO_APLICACAO')
        and trava_ate > dateadd(year, 1, sysdatetimeoffset())`,
  );
  if (!presas.length) return;
  const { reconhecerInterrompida } = await import("./import-servidor");
  for (const presa of presas) {
    // APLICANDO que ainda roda neste processo continua APLICANDO e fica.
    if ((await reconhecerInterrompida(presa.id, presa.status)) !== "ERRO_APLICACAO") continue;
    // Uma de cada vez: cada desfazer termina com um recálculo da base inteira.
    await desfazerCargaInterrompida(presa.id);
  }
}
