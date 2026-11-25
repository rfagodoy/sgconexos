/**
 * Estatísticas das tabelas de trabalho da importação (1.4.17).
 *
 * `conexos_import_linhas` e `conexos_import_mapa` recebem centenas de milhares
 * de linhas por bulk copy em poucos minutos. O SQL Server só atualiza as
 * estatísticas sozinho quando a consulta seguinte as acha velhas, e até lá o
 * otimizador planeja como se as tabelas tivessem o tamanho de antes da carga.
 * Um plano feito para "poucas linhas" sobre 168 mil é o tipo de coisa que
 * transforma segundos em mais de 300 s, como na carga de 10/11/2026.
 *
 * Nunca lança: se o login do sistema não tiver permissão para isso (exige
 * ALTER na tabela), a importação segue como antes e o aviso fica no log.
 */
import { execute } from "@/db/client";
import { registrar } from "@/lib/log";

export async function atualizarEstatisticasDaCarga(momento: string): Promise<void> {
  const inicio = Date.now();
  try {
    await execute(`update statistics conexos_import_linhas`);
    await execute(`update statistics conexos_import_mapa`);
    registrar("info", "importacao.estatisticas", { momento, ms: Date.now() - inicio });
  } catch (erro) {
    registrar("aviso", "importacao.estatisticas_indisponivel", {
      momento,
      mensagem: erro instanceof Error ? erro.message : String(erro),
    });
  }
}
