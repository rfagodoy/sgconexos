/**
 * Importa uma planilha de carga pelo caminho do SERVIDOR, mantendo os dados.
 *
 *   npx tsx --env-file=.env scripts/importar-planilha.ts <arquivo.xlsx>
 *   npx tsx --env-file=.env scripts/importar-planilha.ts --desfazer <importId>
 *
 * Este é o jeito de carregar volumes que o navegador não aguenta. O desfazer usa
 * os mapas de "novo" (pessoaNova, lookupNovo, contratoNovo, produtoNovo,
 * conexoNovo) — nunca os mapas de resolução, que apontam também para registros
 * que já existiam.
 *
 * Processa INCLUSÕES e ATUALIZAÇÕES (linhas com ID de conexo preenchido). As
 * atualizações são revertidas pelo rastro em `conexos_import_alteracoes`, que
 * guarda o valor anterior de cada campo.
 */
import { execute, query, getPool } from "../src/db/client";
import { lerPlanilhaParaStaging } from "../src/lib/conexos/import-streaming";
import { aplicarPessoas, aplicarLookups } from "../src/lib/conexos/import-apply";
import { aplicarContratos } from "../src/lib/conexos/import-contratos";
import { aplicarProdutos } from "../src/lib/conexos/import-produtos";
import { aplicarConexos } from "../src/lib/conexos/import-conexos";
import { aplicarAtualizacoes } from "../src/lib/conexos/import-atualizacao";
import { desfazerImportacaoCompleta } from "../src/lib/conexos/import-desfazer";
import { verificarAntesDeAplicar } from "../src/lib/conexos/import-preflight";
import { recalcularPorImportacao, recalcularConexos } from "../src/lib/conexos/recalculo";

const args = process.argv.slice(2);

async function desfazer(importId: string) {
  // A implementação vive em `import-desfazer.ts`, compartilhada com o botão da
  // tela de Auditoria. Duas cópias de uma operação destrutiva e sem volta
  // divergiriam na primeira correção feita só de um lado.
  console.log(`Desfazendo ${importId}…`);
  const r = await desfazerImportacaoCompleta(importId);
  const linha = (rotulo: string, n: number) => console.log(`  ${rotulo.padEnd(16)} ${n}`);
  if (r.camposRestaurados)
    console.log(
      `  ${"atualizacoes".padEnd(16)} ${r.camposRestaurados} campo(s) em ${r.registrosRestaurados} registro(s) restaurado(s)`,
    );
  linha("conexos", r.conexos);
  linha("produtos", r.produtos);
  linha("contratos", r.contratos);
  linha("pessoas", r.pessoas);
  linha("lookups", r.lookups);
  linha("recalculo", r.recalculados);
  console.log("Desfeito.");
}

if (args[0] === "--desfazer") {
  if (!args[1]) {
    console.error("informe o importId");
    process.exit(1);
  }
  await desfazer(args[1]);
  await (await getPool()).close();
  process.exit(0);
}

const arquivo = args[0];
if (!arquivo) {
  console.error("uso: npx tsx --env-file=.env scripts/importar-planilha.ts <arquivo.xlsx>");
  process.exit(1);
}

const importId = `imp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
console.log(`importId: ${importId}   (desfazer: --desfazer ${importId})\n`);

await execute(`insert into conexos_import (id, arquivo_nome, status) values (@p0, @p1, 'LENDO')`, [
  importId,
  arquivo.split(/[\\/]/).pop() ?? "carga.xlsx",
]);

let pico = 0;
const amostra = setInterval(() => {
  const m = process.memoryUsage();
  pico = Math.max(pico, m.heapUsed + m.external);
}, 250);

const etapa = async <T>(nome: string, fn: () => Promise<T>): Promise<T> => {
  const t = Date.now();
  const r = await fn();
  console.log(
    `  ${nome.padEnd(20)} ${((Date.now() - t) / 1000).toFixed(1).padStart(7)}s   ` +
      `pico ${(pico / 1024 / 1024).toFixed(0)} MB`,
  );
  return r;
};

const t0 = Date.now();
const leitura = await etapa("leitura → staging", () => lerPlanilhaParaStaging(arquivo, importId));
if (leitura.erro) {
  console.error(`\nERRO: ${leitura.erro}`);
  await execute(`update conexos_import set status='ERRO', mensagem=@p1 where id=@p0`, [
    importId,
    leitura.erro.slice(0, 400),
  ]);
  process.exit(1);
}

// Conferência antes de gastar as fases caras. Ver `import-preflight.ts` e F6.2.
const pf = await etapa("conferência", () => verificarAntesDeAplicar(importId));
for (const a of pf.avisos) console.warn(`    ⚠ ${a}`);
if (pf.bloqueios.length) {
  console.error(`\nIMPORTAÇÃO RECUSADA antes de gravar qualquer cadastro:`);
  for (const b of pf.bloqueios) console.error(`  • ${b}`);
  await execute(`update conexos_import set status='ERRO', mensagem=@p1 where id=@p0`, [
    importId,
    pf.bloqueios.join(" ").slice(0, 400),
  ]);
  process.exit(1);
}

const rl = await etapa("lookups", () => aplicarLookups(importId));
if (rl.funcoesSemConsiderar.length) {
  console.error(
    `\nIMPORTAÇÃO RECUSADA — função(ões) nova(s) sem "Considerar função": ` +
      rl.funcoesSemConsiderar.slice(0, 10).join(", "),
  );
  await desfazer(importId);
  process.exit(1);
}
const rp = await etapa("pessoas", () => aplicarPessoas(importId));
const rc = await etapa("contratos", () => aplicarContratos(importId));
const rpr = await etapa("produtos", () => aplicarProdutos(importId));
const rx = await etapa("conexos", () => aplicarConexos(importId));
// Atualizações por último, como no fluxo antigo da tela: as inclusões já
// criaram produtos/contratos/lookups que uma linha de atualização pode citar.
const ra = await etapa("atualizações", () => aplicarAtualizacoes(importId));
// As colunas calc_* são materializadas: sem isto a grade e o dashboard ficariam
// com o valor de antes da carga.
await etapa("recálculo (calc_*)", () => recalcularPorImportacao(importId));
clearInterval(amostra);

await execute(`update conexos_import set status = 'APLICADA' where id = @p0`, [importId]);

console.log(
  `\n${leitura.totalLinhas.toLocaleString("pt-BR")} linhas em ${((Date.now() - t0) / 1000 / 60).toFixed(1)} min   pico ${(pico / 1024 / 1024).toFixed(0)} MB\n`,
);
console.log(
  `  pessoas .......... ${rp.criadas.toLocaleString("pt-BR")} criadas, ${rp.atualizadas} mescladas`,
);
console.log(
  `  contratos ........ ${rc.criados.toLocaleString("pt-BR")} (${rc.partes.toLocaleString("pt-BR")} partes)`,
);
console.log(`  produtos ......... ${rpr.criados.toLocaleString("pt-BR")}`);
console.log(`  elenco ........... ${rpr.elenco.toLocaleString("pt-BR")}`);
console.log(`  licenciamentos ... ${rpr.licenciamentos.toLocaleString("pt-BR")}`);
console.log(`  reexibições ...... ${rpr.reexibicoes.toLocaleString("pt-BR")}`);
console.log(`  CONEXOS .......... ${rx.criados.toLocaleString("pt-BR")}`);
if (rx.ignorados) console.log(`  ignorados ........ ${rx.ignorados}`);
if (rx.problemas) console.log(`  pendências ....... ${rx.problemas}`);

if (ra.linhas || ra.idsDesconhecidos) {
  console.log(
    `\n  ATUALIZADOS ...... ${ra.linhas.toLocaleString("pt-BR")} conexo(s), ` +
      `${ra.camposAplicados.toLocaleString("pt-BR")} campo(s)`,
  );
  const ent = Object.entries(ra.porEntidade)
    .map(([e, n]) => `${e} ${n}`)
    .join(", ");
  if (ent) console.log(`    por entidade ... ${ent}`);
  const cc = ra.cadastrosCompartilhados;
  if (cc.produtos || cc.pessoas || cc.funcoes)
    console.log(
      `    ATENÇÃO: cadastro compartilhado alterado — ` +
        `${cc.produtos} produto(s), ${cc.pessoas} pessoa(s), ${cc.funcoes} função(ões). ` +
        `Isso vale para TODOS os conexos que os usam.`,
    );
  if (ra.camposSemAlvo) console.log(`    sem alvo ....... ${ra.camposSemAlvo} (viraram pendência)`);
  if (ra.camposInvalidos) console.log(`    inválidos ...... ${ra.camposInvalidos}`);
  if (ra.idsDesconhecidos)
    console.log(`    ID inexistente . ${ra.idsDesconhecidos} linha(s) não aplicada(s)`);
}

const [{ total }] = await query<{ total: number }>(`select count(*) as total from conexos`);
console.log(`\ntotal de conexos no banco: ${Number(total).toLocaleString("pt-BR")}`);
console.log(
  `para desfazer: npx tsx --env-file=.env scripts/importar-planilha.ts --desfazer ${importId}`,
);

await (await getPool()).close();
