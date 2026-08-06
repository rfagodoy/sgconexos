/**
 * Confere a etapa de LOOKUPS: casa por nome, cria os que faltam e recusa a
 * importação quando há função nova sem "Considerar função".
 *
 *   npx tsx --env-file=.env scripts/verificar-aplicar-lookups.ts <arquivo.xlsx>
 *
 * Desfaz tudo ao final (corte por criado_em), deixando a base como estava.
 */
import { execute, query, getPool } from "../src/db/client";
import { lerPlanilhaParaStaging } from "../src/lib/conexos/import-streaming";
import { aplicarLookups } from "../src/lib/conexos/import-apply";

const arquivo = process.argv[2];
if (!arquivo) {
  console.error("uso: npx tsx --env-file=.env scripts/verificar-aplicar-lookups.ts <arq.xlsx>");
  process.exit(1);
}

const TABELAS = [
  "funcoes",
  "tipos_obra",
  "orcamento",
  "tipos_solicitacao",
  "situacoes_pagamento",
  "origem_despesa",
  "moedas",
  "paises",
  "indices_reajuste",
];

const contar = async () => {
  const out: Record<string, number> = {};
  for (const t of TABELAS) {
    const [{ n }] = await query<{ n: number }>(`select count(*) as n from ${t}`);
    out[t] = Number(n);
  }
  return out;
};

const importId = `imp-lk-${Date.now().toString(36)}`;
const marcoTempo = new Date();
const antes = await contar();

await execute(`insert into conexos_import (id, arquivo_nome, status) values (@p0, @p1, 'LENDO')`, [
  importId,
  arquivo.split(/[\\/]/).pop() ?? "carga.xlsx",
]);
const leitura = await lerPlanilhaParaStaging(arquivo, importId);
console.log(`linhas lidas: ${leitura.totalLinhas.toLocaleString("pt-BR")}\n`);

const t0 = Date.now();
const r = await aplicarLookups(importId);
const seg = (Date.now() - t0) / 1000;

if (r.funcoesSemConsiderar.length) {
  console.log(`IMPORTAÇÃO RECUSADA — funções novas sem "Considerar função":`);
  for (const f of r.funcoesSemConsiderar.slice(0, 10)) console.log(`  · ${f}`);
} else {
  console.log(`aplicarLookups em ${seg.toFixed(1)}s`);
  for (const [tipo, n] of Object.entries(r.criados)) {
    if (n > 0) console.log(`  ${tipo.padEnd(18)} ${n} criado(s)`);
  }
}

const depois = await contar();
console.log("\ndelta por tabela:");
for (const t of TABELAS) {
  const d = depois[t] - antes[t];
  if (d !== 0) console.log(`  ${t.padEnd(22)} ${antes[t]} → ${depois[t]}  (+${d})`);
}

// ── Conferências ───────────────────────────────────────────────────────────
const checks: Array<[string, boolean, string]> = [];

const [{ semFuncao }] = await query<{ semFuncao: number }>(
  `select count(*) as semFuncao from conexos_import_linhas
    where import_id = @p0 and funcao is not null and ltrim(rtrim(funcao)) <> ''
      and r_funcao_id is null`,
  [importId],
);
checks.push([
  "toda linha com função ficou resolvida",
  r.funcoesSemConsiderar.length > 0 || Number(semFuncao) === 0,
  `${semFuncao} sem`,
]);

const [{ orfas }] = await query<{ orfas: number }>(
  `select count(*) as orfas from conexos_import_linhas l
    where l.import_id = @p0 and l.r_funcao_id is not null
      and not exists (select 1 from funcoes f where f.id = l.r_funcao_id)`,
  [importId],
);
checks.push(["todo id de função existe no cadastro", Number(orfas) === 0, `${orfas} órfãs`]);

const [{ semConsiderar }] = await query<{ semConsiderar: number }>(
  `select count(*) as semConsiderar from funcoes
    where criado_em >= @p0 and (extra is null or JSON_VALUE(extra, '$.considerar') is null)`,
  [marcoTempo],
);
checks.push([
  'nenhuma função criada sem "Considerar função"',
  Number(semConsiderar) === 0,
  `${semConsiderar} sem`,
]);

const [{ codigoVazio }] = await query<{ codigoVazio: number }>(
  `select count(*) as codigoVazio from funcoes where criado_em >= @p0 and ltrim(rtrim(codigo)) = ''`,
  [marcoTempo],
);
checks.push([
  "funções criadas receberam código sequencial",
  Number(codigoVazio) === 0,
  `${codigoVazio} em branco`,
]);

console.log("");
let ok = true;
for (const [nome, passou, detalhe] of checks) {
  console.log(`  ${passou ? "✓" : "✗"} ${nome}${passou ? "" : "  → " + detalhe}`);
  if (!passou) ok = false;
}

// ── Desfaz ─────────────────────────────────────────────────────────────────
for (const t of TABELAS) await execute(`delete from ${t} where criado_em >= @p0`, [marcoTempo]);
await execute(`delete from conexos_import where id = @p0`, [importId]);
const final = await contar();
const voltou = TABELAS.every((t) => final[t] === antes[t]);
console.log(`\nbase restaurada: ${voltou ? "sim" : "NÃO"}`);

await (await getPool()).close();
process.exit(ok && voltou ? 0 : 1);
