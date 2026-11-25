/**
 * Mede a leitura da planilha para o staging — o caminho novo, no servidor.
 *
 *   npx tsx --env-file=.env scripts/medir-leitura-staging.ts <arquivo.xlsx>
 *
 * Até a 1.1.14 havia `scripts/medir-importacao.ts`, que media o caminho antigo (modelo
 * de objetos do ExcelJS no navegador).
 */
import { execute, query, getPool } from "../src/db/client";
import { lerPlanilhaParaStaging } from "../src/lib/conexos/import-streaming";
import { montarResumo } from "../src/lib/conexos/import-servidor";

const arquivo = process.argv[2];
if (!arquivo) {
  console.error("uso: npx tsx --env-file=.env scripts/medir-leitura-staging.ts <arquivo.xlsx>");
  process.exit(1);
}

const importId = `imp-teste-${Date.now().toString(36)}`;

let pico = 0;
const amostra = setInterval(() => {
  const memoria = process.memoryUsage();
  pico = Math.max(pico, memoria.heapUsed + memoria.external);
}, 100);

await execute(`insert into conexos_import (id, arquivo_nome, status) values (@p0, @p1, 'LENDO')`, [
  importId,
  arquivo.split(/[\\/]/).pop() ?? "carga.xlsx",
]);

const t0 = Date.now();
const resultado = await lerPlanilhaParaStaging(arquivo, importId);
const seg = (Date.now() - t0) / 1000;
clearInterval(amostra);
const memoria = process.memoryUsage();
pico = Math.max(pico, memoria.heapUsed + memoria.external);

if (resultado.erro) {
  console.log(`ERRO: ${resultado.erro}`);
} else {
  const [{ n }] = await query<{ n: number }>(
    `select count(*) as n from conexos_import_linhas where import_id = @p0`,
    [importId],
  );
  const [{ mb }] = await query<{ mb: number }>(
    `select cast(sum(datalength(celulas)) / 1024.0 / 1024.0 as decimal(10,1)) as mb
     from conexos_import_linhas where import_id = @p0`,
    [importId],
  );
  console.log(
    [
      arquivo.split(/[\\/]/).pop(),
      `${resultado.totalLinhas.toLocaleString("pt-BR")} linhas lidas`,
      `${Number(n).toLocaleString("pt-BR")} gravadas`,
      `${seg.toFixed(1)}s`,
      `pico ${(pico / 1024 / 1024).toFixed(0)} MB`,
      `staging ${mb} MB`,
      `${resultado.campos.filter(Boolean).length} colunas`,
    ].join("\t"),
  );

  // Resumo — é o único payload que o navegador recebe.
  const tR = Date.now();
  const resumo = await montarResumo(importId);
  const bytes = JSON.stringify(resumo).length;
  console.log(
    `\nResumo em ${((Date.now() - tR) / 1000).toFixed(1)}s ` +
      `(payload ${(bytes / 1024).toFixed(1)} KB — contra ~${((2.29 * resultado.totalLinhas) / 1024).toFixed(0)} MB do caminho antigo):`,
  );
  console.log(`  inclusões ............ ${resumo.inclusoes.toLocaleString("pt-BR")}`);
  console.log(`  atualizações ......... ${resumo.atualizacoes.toLocaleString("pt-BR")}`);
  console.log(`  inclusões com ID ..... ${resumo.inclusoesComId.toLocaleString("pt-BR")}`);
  console.log(`  produtos novos ....... ${resumo.produtosNovos.toLocaleString("pt-BR")}`);
  console.log(`  pessoas novas ........ ${resumo.pessoasNovas.toLocaleString("pt-BR")}`);
  console.log(`  pendências ........... ${resumo.totalPendencias.toLocaleString("pt-BR")}`);
  console.log(`  prévia ............... ${resumo.previa.length} linhas`);
  if (resumo.previa[0])
    console.log(
      `    L${resumo.previa[0].linha}: ${resumo.previa[0].produto} | ` +
        `${resumo.previa[0].participante} | ${resumo.previa[0].origem}`,
    );
}

// Limpa o staging do teste (cascata leva linhas e pendências).
await execute(`delete from conexos_import where id = @p0`, [importId]);
await (await getPool()).close();
