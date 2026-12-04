/**
 * Conferências e cargas corrigidas que ficaram "em andamento" sem ninguém
 * rodando (1.4.1; com dono, 1.4.36). Só do servidor.
 *
 * O serviço caiu ou reiniciou no meio de uma delas, ou o banco recusou até a
 * gravação do erro. Na tela elas já aparecem como interrompidas
 * (`em-execucao.ts`); aqui o estado é GRAVADO e a área temporária da
 * conferência (e a planilha guardada) é apagada. Roda em segundo plano,
 * disparada pelas requisições, como o recálculo pendente.
 *
 * Até a 1.4.35 "sem ninguém rodando" era "não está na memória deste
 * processo", e rodava só no início: com duas máquinas, a que subia marcava
 * como ERRO, e apagava a área temporária, da conferência que a outra ainda
 * fazia. Agora (1.4.36) é "sem dono vivo" no banco (`sqlDonoVivo`): o prazo
 * da posse venceu, ou o dono é o processo antigo desta máquina. A própria
 * gravação do ERRO repete a condição, numa instrução só: se a dona renovar a
 * posse entre a consulta e a gravação, nada muda. Como o prazo pode vencer a
 * qualquer hora (a outra máquina morreu), a recuperação roda de novo a cada
 * `INTERVALO_MS`, e não só uma vez por processo; `comTravaDoBanco` faz só
 * uma máquina rodá-la por vez.
 *
 * Só mexe no que tem mais de um minuto, pelo relógio do banco (desde a 1.4.1;
 * mantido por cautela com registros de antes da 1.4.36, que nascem sem dono).
 *
 * (1.4.36) A mesma passada expira a conferência parada em COLUNAS há mais de
 * 24 horas (`expirarColunas`): a planilha guardada no banco não fica lá para
 * sempre esperando alguém escolher as colunas.
 */
import { execute, query } from "@/db/client";
import { instancia, nomeInstancia } from "@/lib/instancia";
import { sqlDonoVivo } from "@/lib/trava-com-dono";
import { motivoDaParada, MSG_REINICIO } from "./em-execucao";

/** De quanto em quanto tempo, no máximo, um processo procura as paradas. */
const INTERVALO_MS = 5 * 60_000;

let ultima = 0;

/** Dispara a recuperação, no máximo uma vez a cada `INTERVALO_MS`. Nunca lança. */
export function recuperarInterrompidas(): void {
  const agora = Date.now();
  if (ultima && agora - ultima < INTERVALO_MS) return;
  ultima = agora;
  void (async () => {
    const { comTravaDoBanco } = await import("@/db/trava-do-banco");
    // A outra máquina já está recuperando: pula.
    await comTravaDoBanco("sgconexos-recuperar-conferencias", recuperar);
  })().catch(async (erro) => {
    // O banco ainda recusa gravar, por exemplo. Fica para a próxima vez;
    // até lá a tela já mostra as paradas como interrompidas.
    const { registrar } = await import("@/lib/log");
    registrar("aviso", "conferencia.recuperacao_falhou", {
      mensagem: erro instanceof Error ? erro.message : String(erro),
    });
  });
}

/** Uma passada da recuperação (exportada para os testes e o roteiro e2e). */
export async function recuperar(): Promise<void> {
  const eu = [instancia(), nomeInstancia()];
  const recuperadas: string[] = [];
  const conferencias = await query<{ id: string }>(
    `select id from conferencias
      where status in ('LENDO', 'COMPARANDO')
        and criado_em < dateadd(minute, -1, sysdatetimeoffset())
        and not ${sqlDonoVivo("@p0", "@p1")}`,
    eu,
  );
  for (const conferencia of conferencias) {
    const marcou = await execute(
      `update conferencias
          set status = 'ERRO', mensagem = @p1, andamento = null, concluida_em = sysdatetimeoffset(),
              dono = null, vivo_ate = null
        where id = @p0 and status in ('LENDO', 'COMPARANDO') and not ${sqlDonoVivo("@p2", "@p3")}`,
      [conferencia.id, motivoDaParada(conferencia.id) ?? MSG_REINICIO, ...eu],
    );
    // A dona renovou a posse entre a consulta e a gravação: é dela.
    if (!marcou) continue;
    recuperadas.push(conferencia.id);
    while (
      (await execute(`delete top (20000) from conferencias_sp where conferencia_id = @p0`, [
        conferencia.id,
      ])) > 0
    );
    await execute(`delete from conferencias_arquivo where conferencia_id = @p0`, [conferencia.id]);
  }

  const cargas = await query<{ id: string }>(
    `select id from conferencias_cargas
      where status = 'GERANDO' and criado_em < dateadd(minute, -1, sysdatetimeoffset())
        and not ${sqlDonoVivo("@p0", "@p1")}`,
    eu,
  );
  const cargasRecuperadas: string[] = [];
  for (const carga of cargas)
    if (
      await execute(
        `update conferencias_cargas
            set status = 'ERRO', mensagem = @p1, andamento = null, concluida_em = sysdatetimeoffset(),
                dono = null, vivo_ate = null
          where id = @p0 and status = 'GERANDO' and not ${sqlDonoVivo("@p2", "@p3")}`,
        [
          carga.id,
          motivoDaParada(carga.id) ??
            MSG_REINICIO.replace("Interrompida", "Interrompida a geração"),
          ...eu,
        ],
      )
    )
      cargasRecuperadas.push(carga.id);

  const expiradas = await expirarColunas(eu);

  if (recuperadas.length || cargasRecuperadas.length || expiradas.length) {
    const { registrar } = await import("@/lib/log");
    registrar("aviso", "conferencia.interrompidas_recuperadas", {
      conferencias: recuperadas,
      cargas: cargasRecuperadas,
      expiradas_em_colunas: expiradas,
    });
  }
}

/** Quanto uma conferência parada em COLUNAS espera alguém escolher as colunas. */
const HORAS_EM_COLUNAS = 24;

export const MSG_COLUNAS_EXPIRADA =
  "Expirou: ninguém escolheu as colunas em 24 horas. Envie a planilha de novo.";

/**
 * Conferências paradas em COLUNAS há mais de 24 h (1.4.36). Parada em COLUNAS
 * a conferência não tem dono (a posse é devolvida) e a planilha continua no
 * banco (`conferencias_arquivo`), esperando o usuário apontar a coluna. Se
 * ninguém responde, ela ficaria lá para sempre: aqui vira ERRO e a planilha
 * (e a área temporária, se houver) é apagada. A gravação repete a condição,
 * numa instrução só, como a recuperação acima: quem responder as colunas
 * entre a consulta e a gravação (status muda, ou toma a posse) ganha.
 */
async function expirarColunas(eu: string[]): Promise<string[]> {
  const velhas = await query<{ id: string }>(
    `select id from conferencias
      where status = 'COLUNAS'
        and criado_em < dateadd(hour, -${HORAS_EM_COLUNAS}, sysdatetimeoffset())
        and not ${sqlDonoVivo("@p0", "@p1")}`,
    eu,
  );
  const expiradas: string[] = [];
  for (const conferencia of velhas) {
    const marcou = await execute(
      `update conferencias
          set status = 'ERRO', mensagem = @p1, andamento = null, concluida_em = sysdatetimeoffset(),
              dono = null, vivo_ate = null
        where id = @p0 and status = 'COLUNAS'
          and criado_em < dateadd(hour, -${HORAS_EM_COLUNAS}, sysdatetimeoffset())
          and not ${sqlDonoVivo("@p2", "@p3")}`,
      [conferencia.id, MSG_COLUNAS_EXPIRADA, ...eu],
    );
    if (!marcou) continue;
    expiradas.push(conferencia.id);
    while (
      (await execute(`delete top (20000) from conferencias_sp where conferencia_id = @p0`, [
        conferencia.id,
      ])) > 0
    );
    await execute(`delete from conferencias_arquivo where conferencia_id = @p0`, [conferencia.id]);
  }
  return expiradas;
}
