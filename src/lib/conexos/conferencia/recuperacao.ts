/**
 * Conferências e cargas corrigidas que um processo anterior deixou "em
 * andamento" (1.4.1). Só do servidor.
 *
 * O serviço caiu ou reiniciou no meio de uma delas, ou o banco recusou até a
 * gravação do erro. Na tela elas já aparecem como interrompidas
 * (`em-execucao.ts`); aqui o estado é GRAVADO e a área temporária da
 * conferência é apagada. Roda uma vez por processo, na primeira requisição,
 * em segundo plano, como o recálculo pendente.
 *
 * Só mexe no que tem mais de um minuto, pelo relógio do banco: a primeira
 * requisição pode ser justamente a que começa uma conferência nova.
 */
import { unlink } from "node:fs/promises";
import { execute, query } from "@/db/client";
import { estaRodando, MSG_REINICIO } from "./em-execucao";

let iniciado = false;

/** Dispara a recuperação uma vez por processo. Nunca lança. */
export function recuperarInterrompidas(): void {
  if (iniciado) return;
  iniciado = true;
  void recuperar().catch(async (erro) => {
    // O banco ainda recusa gravar, por exemplo. Fica para o próximo início;
    // até lá a tela já mostra as paradas como interrompidas.
    const { registrar } = await import("@/lib/log");
    registrar("aviso", "conferencia.recuperacao_falhou", {
      mensagem: erro instanceof Error ? erro.message : String(erro),
    });
  });
}

async function recuperar(): Promise<void> {
  const conferencias = (
    await query<{ id: string; arquivo_tmp: string | null }>(
      `select id, arquivo_tmp from conferencias
        where status in ('LENDO', 'COMPARANDO')
          and criado_em < dateadd(minute, -1, sysdatetimeoffset())`,
    )
  ).filter((conferencia) => !estaRodando(conferencia.id));
  for (const conferencia of conferencias) {
    await execute(
      `update conferencias
          set status = 'ERRO', mensagem = @p1, andamento = null, arquivo_tmp = null,
              concluida_em = sysdatetimeoffset()
        where id = @p0 and status in ('LENDO', 'COMPARANDO')`,
      [conferencia.id, MSG_REINICIO],
    );
    while (
      (await execute(`delete top (20000) from conferencias_sp where conferencia_id = @p0`, [
        conferencia.id,
      ])) > 0
    );
    if (conferencia.arquivo_tmp) await unlink(conferencia.arquivo_tmp).catch(() => {});
  }

  const cargas = (
    await query<{ id: string }>(
      `select id from conferencias_cargas
        where status = 'GERANDO' and criado_em < dateadd(minute, -1, sysdatetimeoffset())`,
    )
  ).filter((carga) => !estaRodando(carga.id));
  for (const carga of cargas)
    await execute(
      `update conferencias_cargas
          set status = 'ERRO', mensagem = @p1, andamento = null, concluida_em = sysdatetimeoffset()
        where id = @p0 and status = 'GERANDO'`,
      [carga.id, MSG_REINICIO.replace("Interrompida", "Interrompida a geração")],
    );

  if (conferencias.length || cargas.length) {
    const { registrar } = await import("@/lib/log");
    registrar("aviso", "conferencia.interrompidas_recuperadas", {
      conferencias: conferencias.map((conferencia) => conferencia.id),
      cargas: cargas.map((carga) => carga.id),
    });
  }
}
