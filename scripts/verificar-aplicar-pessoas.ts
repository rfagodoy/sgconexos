/**
 * Confere a etapa de PESSOAS da importação sobre uma planilha real: lê para o
 * staging, cria/atualiza as pessoas e valida o resultado contra o banco.
 *
 *   npx tsx --env-file=.env scripts/verificar-aplicar-pessoas.ts <arquivo.xlsx>
 *
 * Ao final desfaz TUDO (staging + pessoas criadas), deixando a base como estava.
 */
import { execute, query, getPool } from "../src/db/client";
import { lerPlanilhaParaStaging } from "../src/lib/conexos/import-streaming";
import { aplicarPessoas } from "../src/lib/conexos/import-apply";
import { sqlParticipantePJ } from "../src/lib/conexos/import-xlsx";

const arquivo = process.argv[2];
if (!arquivo) {
  console.error("uso: npx tsx --env-file=.env scripts/verificar-aplicar-pessoas.ts <arquivo.xlsx>");
  process.exit(1);
}

const importId = `imp-ap-${Date.now().toString(36)}`;
// Marco para a limpeza: só sai o que for criado a partir daqui.
const marcoTempo = new Date();
const [{ antes }] = await query<{ antes: number }>(`select count(*) as antes from pessoas`);

await execute(`insert into conexos_import (id, arquivo_nome, status) values (@p0, @p1, 'LENDO')`, [
  importId,
  arquivo.split(/[\\/]/).pop() ?? "carga.xlsx",
]);

const leitura = await lerPlanilhaParaStaging(arquivo, importId);
console.log(`linhas lidas: ${leitura.totalLinhas.toLocaleString("pt-BR")}`);
console.log(`pessoas no banco antes: ${Number(antes).toLocaleString("pt-BR")}\n`);

let pico = 0;
const amostra = setInterval(() => {
  const memoria = process.memoryUsage();
  pico = Math.max(pico, memoria.heapUsed + memoria.external);
}, 100);

const t0 = Date.now();
const resultado = await aplicarPessoas(importId);
const seg = (Date.now() - t0) / 1000;
clearInterval(amostra);

const [{ depois }] = await query<{ depois: number }>(`select count(*) as depois from pessoas`);

console.log(`aplicarPessoas em ${seg.toFixed(1)}s (pico ${(pico / 1024 / 1024).toFixed(0)} MB)`);
console.log(`  criadas ................... ${resultado.criadas.toLocaleString("pt-BR")}`);
console.log(`  atualizadas (merge) ....... ${resultado.atualizadas.toLocaleString("pt-BR")}`);
console.log(
  `  linhas c/ participante .... ${resultado.linhasComParticipante.toLocaleString("pt-BR")}`,
);
console.log(`  linhas c/ empresa ......... ${resultado.linhasComEmpresa.toLocaleString("pt-BR")}`);
console.log(
  `\npessoas no banco depois: ${Number(depois).toLocaleString("pt-BR")} ` +
    `(delta ${(Number(depois) - Number(antes)).toLocaleString("pt-BR")})`,
);

// ── Conferências ───────────────────────────────────────────────────────────
const checks: Array<[string, boolean, string]> = [];
checks.push([
  "o delta no banco bate com as criadas",
  Number(depois) - Number(antes) === resultado.criadas,
  `${Number(depois) - Number(antes)} x ${resultado.criadas}`,
]);

const [{ semPessoa }] = await query<{ semPessoa: number }>(
  `select count(*) as semPessoa from conexos_import_linhas
    where import_id = @p0 and participante_chave is not null and r_pessoa_id is null
      -- Participante PJ fica sem pessoa de propósito (1.4.16).
      and not ${sqlParticipantePJ("conexos_import_linhas")}`,
  [importId],
);
checks.push([
  "toda linha com participante PF ficou resolvida",
  Number(semPessoa) === 0,
  `${semPessoa} sem`,
]);

const [{ orfas }] = await query<{ orfas: number }>(
  `select count(*) as orfas from conexos_import_linhas l
    where l.import_id = @p0 and l.r_pessoa_id is not null
      and not exists (select 1 from pessoas pe where pe.id = l.r_pessoa_id)`,
  [importId],
);
checks.push(["todo id resolvido existe em pessoas", Number(orfas) === 0, `${orfas} órfãs`]);

const [{ dup }] = await query<{ dup: number }>(
  `select count(*) as dup from (
     select nome from pessoas group by nome having count(*) > 1
   ) x`,
);
console.log(`\n(nomes duplicados em pessoas: ${dup})`);

console.log("");
let ok = true;
for (const [nome, passou, detalhe] of checks) {
  console.log(`  ${passou ? "✓" : "✗"} ${nome}${passou ? "" : "  → " + detalhe}`);
  if (!passou) ok = false;
}

// ── Desfaz ─────────────────────────────────────────────────────────────────
// Apaga SÓ as pessoas criadas nesta execução. Não dá para usar o mapa: ele
// também contém os ids REAIS das pessoas que já existiam, e apagá-las
// destruiria cadastro bom. O corte por `criado_em` isola com segurança.
await execute(`delete from pessoas where criado_em >= @p0`, [marcoTempo]);
await execute(`delete from conexos_import where id = @p0`, [importId]);
const [{ final }] = await query<{ final: number }>(`select count(*) as final from pessoas`);
console.log(`\npessoas ao final: ${Number(final).toLocaleString("pt-BR")} (era ${Number(antes)})`);

await (await getPool()).close();
process.exit(ok && Number(final) === Number(antes) ? 0 : 1);
