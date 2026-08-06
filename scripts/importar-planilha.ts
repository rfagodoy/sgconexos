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
import { aplicarAtualizacoes, desfazerAtualizacoes } from "../src/lib/conexos/import-atualizacao";
import { recalcularPorImportacao, recalcularConexos } from "../src/lib/conexos/recalculo";

const args = process.argv.slice(2);

async function desfazer(importId: string) {
  const novos = (tipo: string) =>
    `select valor from conexos_import_mapa where import_id = '${importId}' and tipo = '${tipo}'`;
  console.log(`Desfazendo ${importId}…`);
  const n = (t: string, sql: string) =>
    execute(sql).then((r) => console.log(`  ${t.padEnd(16)} ${r} removido(s)`));

  // ANTES de apagar o que foi criado: uma atualização pode ter apontado um
  // conexo para um lookup novo, e restaurar primeiro libera a remoção dele.
  const rev = await desfazerAtualizacoes(importId);
  if (rev.campos)
    console.log(
      `  ${"atualizações".padEnd(16)} ${rev.campos} campo(s) em ${rev.registros} registro(s) restaurado(s)`,
    );

  await n("conexos", `delete from conexos where id in (${novos("conexoNovo")})`);
  for (const t of ["elenco_items", "licenciamentos", "reexibicoes"])
    await n(t, `delete from ${t} where produto_id in (${novos("produtoNovo")})`);
  await n("produtos", `delete from produtos where id in (${novos("produtoNovo")})`);
  await n(
    "contrato_partes",
    `delete from contrato_partes where contrato_id in (${novos("contratoNovo")})`,
  );
  await n("contratos", `delete from contratos where id in (${novos("contratoNovo")})`);
  await n("pessoas", `delete from pessoas where id in (${novos("pessoaNova")})`);
  for (const t of ["funcoes", "tipos_obra", "orcamento", "moedas", "paises", "indices_reajuste"])
    await n(
      t,
      `delete from ${t} where id in (select chave from conexos_import_mapa
         where import_id = '${importId}' and tipo = 'lookupNovo' and valor = '${t}')`,
    );
  await execute(`delete from conexos_import where id = @p0`, [importId]);
  // O desfazer restaurou VALORES de insumo; as colunas calc_* derivadas deles
  // continuariam com o resultado da carga desfeita.
  const rec = await recalcularConexos({ tipo: "todos" });
  console.log(`  ${"recálculo".padEnd(16)} ${rec} linha(s)`);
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
