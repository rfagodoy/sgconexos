/**
 * A numeração dos conexos (1.1.7). Só servidor.
 *
 * A REGRA, do Rafael (03/10/2026):
 *
 *   • a inclusão sem ID continua do último ID da tela + 1;
 *   • o ID de um conexo EXCLUÍDO nunca volta a ser usado;
 *   • o de um conexo cuja importação foi DESFEITA volta — desfazer não é excluir.
 *
 * A sequence do banco sozinha não cumpre isso: ela nunca recua, então todo
 * número que entregou fica gasto, mesmo sem conexo (carga desfeita, carga que
 * caiu no meio). A importação seguinte pulava esses números — foi o defeito
 * relatado. Por isso a importação ALINHA a sequence com o piso antes de numerar.
 *
 * ⚠️ Recuar a sequence só é seguro quando ninguém mais está com números
 * reservados e ainda não gravados. A importação roda com a trava (uma por vez)
 * e reserva a faixa toda de uma vez; as outras fontes são a cópia, o estorno,
 * o rateio e a geração (`reservarIds`, no servidor desde a 1.4.31), que gravam
 * em milissegundos depois de reservar.
 * Essa janela é o risco que sobra: se as duas coincidirem, o insert da carga
 * esbarra na chave primária e a carga para com erro — não grava por cima.
 */
import { queryOne, execute } from "@/db/client";

/**
 * Maior número que NÃO pode ser reaproveitado: o maior ID de conexo que existe
 * ou que já existiu e foi excluído, e o maior ID que a carga em curso traz
 * informado na planilha (sem isso, as linhas sem ID seriam numeradas por cima
 * de um ID informado mais adiante na mesma planilha).
 *
 * `TRY_CONVERT` porque `conexos.id` é texto: um id não numérico de carga antiga
 * vira NULL em vez de derrubar a consulta.
 */
export async function pisoDaNumeracao(importId?: string): Promise<number> {
  const row = await queryOne<{ piso: number | string | null }>(
    `select max(v) as piso from (
       select max(try_convert(bigint, id)) as v from conexos
       union all
       -- A inclusão DESFEITA pelo Ctrl+Z (1.1.11) não ocupa o número: desfazer
       -- não é excluir. Ver exclusao-conexos.ts.
       select max(id_numerico) from conexos_excluidos where motivo <> 'INCLUSAO_DESFEITA'
       ${
         importId
           ? `union all
              select max(try_convert(bigint, conexo_id)) from conexos_import_linhas
               where import_id = @p0`
           : ""
       }
     ) t`,
    importId ? [importId] : [],
  );
  return Number(row?.piso ?? 0);
}

/**
 * Faz a próxima reserva da sequence começar EXATAMENTE em `piso + 1` — para
 * frente ou para trás.
 *
 * Sempre emite o `RESTART`, mesmo quando a sequence parece já estar no lugar:
 * `current_value` não distingue "acabou de reiniciar em N, o próximo é N" de
 * "entregou N, o próximo é N+1", e adivinhar errado abriria um buraco de um.
 */
export async function alinharSequenceDeConexos(
  importId?: string,
): Promise<{ de: number; para: number }> {
  const piso = await pisoDaNumeracao(importId);
  const atual = await queryOne<{ v: number | string | null }>(
    `select convert(bigint, current_value) as v from sys.sequences where name = 'conexos_id_seq'`,
  );
  const para = piso + 1;
  // `ALTER SEQUENCE` não aceita parâmetro; `para` é inteiro vindo de
  // `TRY_CONVERT(bigint, …)` e passou por `Number`.
  if (!Number.isSafeInteger(para) || para < 1) throw new Error(`piso inválido: ${piso}`);
  await execute(`alter sequence conexos_id_seq restart with ${para}`);
  return { de: Number(atual?.v ?? 0), para };
}

/** Motivos registrados em `conexos_excluidos`. */
export type MotivoExclusao = "EXCLUSAO" | "REGERACAO" | "INCLUSAO_DESFEITA";

/**
 * Trecho `OUTPUT … INTO conexos_excluidos` para um `DELETE FROM conexos`: grava
 * os ids apagados no MESMO comando que os apaga, sem janela entre os dois.
 * `pUsuario` e `pMotivo` são placeholders de parâmetro já registrados.
 */
export function registrarExcluidos(pUsuario: string, pMotivo: string): string {
  return (
    `output deleted.id, try_convert(bigint, deleted.id), ${pUsuario}, ${pMotivo} ` +
    `into conexos_excluidos (id, id_numerico, usuario, motivo)`
  );
}
