/**
 * Importação COMPLETA a partir de uma planilha real: lê para o staging e roda
 * todas as etapas até os conexos, conferindo o resultado no banco.
 *
 *   npx tsx --env-file=.env scripts/verificar-importacao-completa.ts <arq.xlsx>
 *
 * Desfaz tudo ao final pelos mapas de "novo" — nunca pelos mapas de resolução,
 * que apontam também para registros que já existiam.
 */
import { execute, query, getPool } from "../src/db/client";
import { lerPlanilhaParaStaging } from "../src/lib/conexos/import-streaming";
import { aplicarPessoas, aplicarLookups } from "../src/lib/conexos/import-apply";
import { aplicarContratos } from "../src/lib/conexos/import-contratos";
import { aplicarProdutos } from "../src/lib/conexos/import-produtos";
import { aplicarConexos } from "../src/lib/conexos/import-conexos";
import { aplicarAtualizacoes, desfazerAtualizacoes } from "../src/lib/conexos/import-atualizacao";

const arquivo = process.argv[2];
if (!arquivo) {
  console.error("uso: npx tsx --env-file=.env scripts/verificar-importacao-completa.ts <arq.xlsx>");
  process.exit(1);
}

const importId = `imp-full-${Date.now().toString(36)}`;
let ok = true;
const diga = (passou: boolean, texto: string, detalhe = "") => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}${passou ? "" : "  → " + detalhe}`);
  if (!passou) ok = false;
};
const contar = async (tabela: string) =>
  Number((await query<{ n: number }>(`select count(*) as n from ${tabela}`))[0].n);

const TABELAS = [
  "conexos",
  "pessoas",
  "produtos",
  "contratos",
  "elenco_items",
  "licenciamentos",
  "reexibicoes",
];
const antes: Record<string, number> = {};
for (const tabela of TABELAS) antes[tabela] = await contar(tabela);

await execute(`insert into conexos_import (id, arquivo_nome, status) values (@p0, @p1, 'LENDO')`, [
  importId,
  arquivo.split(/[\\/]/).pop() ?? "carga.xlsx",
]);

let pico = 0;
const amostra = setInterval(() => {
  const memoria = process.memoryUsage();
  pico = Math.max(pico, memoria.heapUsed + memoria.external);
}, 100);

const t0 = Date.now();
const leitura = await lerPlanilhaParaStaging(arquivo, importId);
const tLeitura = Date.now() - t0;
if (leitura.erro) {
  console.error("ERRO na leitura:", leitura.erro);
  process.exit(1);
}

const cron: Array<[string, number]> = [];
const marcar = async <T>(nome: string, fn: () => Promise<T>): Promise<T> => {
  const inicio = Date.now();
  const resultado = await fn();
  cron.push([nome, Date.now() - inicio]);
  return resultado;
};

const rl = await marcar("lookups", () => aplicarLookups(importId));
if (rl.funcoesSemConsiderar.length) {
  console.error(
    "Importação recusada — funções sem Considerar:",
    rl.funcoesSemConsiderar.slice(0, 5),
  );
  process.exit(1);
}
const rp = await marcar("pessoas", () => aplicarPessoas(importId));
const rc = await marcar("contratos", () => aplicarContratos(importId));
const rpr = await marcar("produtos", () => aplicarProdutos(importId));
const rx = await marcar("conexos", () => aplicarConexos(importId));
// Atualizações por último: as inclusões já criaram o que uma linha de
// atualização pode citar. Numa planilha só de inclusões roda a vazio.
const ra = await marcar("atualizações", () => aplicarAtualizacoes(importId));
clearInterval(amostra);
const memoria = process.memoryUsage();
pico = Math.max(pico, memoria.heapUsed + memoria.external);

console.log(`\n${leitura.totalLinhas.toLocaleString("pt-BR")} linhas`);
console.log(`  leitura → staging ... ${(tLeitura / 1000).toFixed(1)}s`);
for (const [nome, ms] of cron) console.log(`  ${nome.padEnd(18)} ... ${(ms / 1000).toFixed(1)}s`);
const totalSeg = (tLeitura + cron.reduce((soma, [, ms]) => soma + ms, 0)) / 1000;
console.log(
  `  TOTAL .............. ${totalSeg.toFixed(1)}s   pico ${(pico / 1024 / 1024).toFixed(0)} MB`,
);

console.log(`\ncriados: ${rp.criadas} pessoas, ${rc.criados} contratos, ${rpr.criados} produtos,`);
console.log(
  `         ${rpr.elenco} elenco, ${rpr.licenciamentos} licenciamentos, ${rpr.reexibicoes} reexibições,`,
);
console.log(
  `         ${rx.criados} conexos (${rx.ignorados} ignorados, ${rx.problemas} pendências)`,
);
if (ra.linhas || ra.idsDesconhecidos)
  console.log(
    `atualizados: ${ra.linhas} conexos, ${ra.camposAplicados} campos ` +
      `(${ra.idsDesconhecidos} ID(s) inexistente(s))`,
  );

// ── Conferências ───────────────────────────────────────────────────────────
console.log("");
const depois: Record<string, number> = {};
for (const tabela of TABELAS) depois[tabela] = await contar(tabela);

diga(
  depois.conexos - antes.conexos === rx.criados,
  "conexos no banco batem com o relatado",
  `${depois.conexos - antes.conexos} x ${rx.criados}`,
);
diga(
  rx.criados === leitura.totalLinhas,
  "um conexo por linha da planilha",
  `${rx.criados} x ${leitura.totalLinhas}`,
);

const [{ semProduto }] = await query<{ semProduto: number }>(
  `select count(*) as semProduto from conexos c
     where c.id in (select valor from conexos_import_mapa where import_id = @p0 and tipo = 'conexoNovo')
       and not exists (select 1 from produtos p where p.id = c.produto_id)`,
  [importId],
);
diga(
  Number(semProduto) === 0,
  "todo conexo aponta para produto existente",
  `${semProduto} órfão(s)`,
);

const [{ semPessoa }] = await query<{ semPessoa: number }>(
  `select count(*) as semPessoa from conexos c
     where c.id in (select valor from conexos_import_mapa where import_id = @p0 and tipo = 'conexoNovo')
       and c.pessoa_id is not null
       and not exists (select 1 from pessoas pe where pe.id = c.pessoa_id)`,
  [importId],
);
diga(Number(semPessoa) === 0, "todo participante existe em pessoas", `${semPessoa} órfão(s)`);

// Escalares: compara com a ORIGEM, não com "tem que estar preenchido em tudo".
// A planilha legitimamente traz células vazias, e exigir valor em todas as
// linhas testaria o dado, não o código.
const [{ naPlanilha }] = await query<{ naPlanilha: number }>(
  // Linhas que VIRARAM conexo novo — com ou sem ID informado. Contar só as de
  // `conexo_id is null` deixava de fora a inclusão com ID (carga histórica),
  // e numa planilha com ID em toda linha o lado da planilha dava zero.
  `select count(*) as naPlanilha from conexos_import_linhas
    where import_id = @p0
      and cast(linha as nvarchar(350)) in (
            select chave from conexos_import_mapa where import_id = @p0 and tipo = 'conexoNovo')
      and JSON_VALUE(celulas, '$.totalMediaAplicacaoPeriodo') is not null`,
  [importId],
);
const [{ noBanco }] = await query<{ noBanco: number }>(
  `select count(*) as noBanco from conexos c
     where c.id in (select valor from conexos_import_mapa where import_id = @p0 and tipo = 'conexoNovo')
       and c.total_media_aplicacao_periodo is not null`,
  [importId],
);
diga(
  Number(naPlanilha) === Number(noBanco),
  `escalares gravados batem com a planilha (${naPlanilha} preenchidos)`,
  `planilha ${naPlanilha} x banco ${noBanco}`,
);

const origens = await query<{ origem: string; n: number }>(
  `select origem, count(*) as n from conexos
    where id in (select valor from conexos_import_mapa where import_id = @p0 and tipo = 'conexoNovo')
    group by origem`,
  [importId],
);
console.log(`  (origens: ${origens.map((origem) => `${origem.origem}=${origem.n}`).join(", ")})`);
diga(origens.length > 0, "origem derivada do rótulo da planilha");

// Contagem de tabela não pega atualização (não muda nº de linhas): confere que
// o rastro tem um registro por campo gravado, que é o que o desfazer consome.
const [{ nRastro }] = await query<{ nRastro: number }>(
  `select count(*) as nRastro from conexos_import_alteracoes where import_id = @p0`,
  [importId],
);
diga(
  Number(nRastro) === ra.camposAplicados,
  `rastro cobre os ${ra.camposAplicados} campo(s) atualizado(s)`,
  `${nRastro} x ${ra.camposAplicados}`,
);

// ── Desfaz ─────────────────────────────────────────────────────────────────
// Atualizações primeiro: uma delas pode apontar para lookup criado nesta carga.
const rev = await desfazerAtualizacoes(importId);
if (rev.campos) console.log(`\ndesfazer: ${rev.campos} campo(s) restaurado(s)`);

const novos = (tipo: string) =>
  `select valor from conexos_import_mapa where import_id = '${importId}' and tipo = '${tipo}'`;
await execute(`delete from conexos where id in (${novos("conexoNovo")})`);
for (const tabela of ["elenco_items", "licenciamentos", "reexibicoes"])
  await execute(`delete from ${tabela} where produto_id in (${novos("produtoNovo")})`);
await execute(`delete from produtos where id in (${novos("produtoNovo")})`);
await execute(`delete from contrato_partes where contrato_id in (${novos("contratoNovo")})`);
await execute(`delete from contratos where id in (${novos("contratoNovo")})`);
await execute(`delete from pessoas where id in (${novos("pessoaNova")})`);
for (const tabela of ["funcoes", "tipos_obra", "orcamento", "moedas", "paises", "indices_reajuste"])
  await execute(
    `delete from ${tabela} where id in (
       select chave from conexos_import_mapa
        where import_id = '${importId}' and tipo = 'lookupNovo' and valor = '${tabela}')`,
  );
await execute(`delete from conexos_import where id = @p0`, [importId]);

const final: Record<string, number> = {};
for (const tabela of TABELAS) final[tabela] = await contar(tabela);
const voltou = TABELAS.every((tabela) => final[tabela] === antes[tabela]);
console.log(`\nbase restaurada: ${voltou ? "sim" : "NÃO"}`);
if (!voltou)
  for (const tabela of TABELAS)
    if (final[tabela] !== antes[tabela])
      console.log(`  ${tabela}: ${antes[tabela]} → ${final[tabela]}`);

await (await getPool()).close();
process.exit(ok && voltou ? 0 : 1);
