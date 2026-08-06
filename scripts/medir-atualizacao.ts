/**
 * Mede a etapa de ATUALIZAÇÃO em volume — o ponto cego do item 5, que até aqui
 * só tinha sido exercitado com uma linha.
 *
 *   npx tsx --env-file=.env scripts/medir-atualizacao.ts [linhas]
 *
 * Monta as linhas de atualização DIRETO no staging (não gera .xlsx: o que se
 * quer medir é a aplicação, não a leitura) sobre conexos que já existem, aplica,
 * cronometra e DESFAZ pelo rastro — conferindo que a base voltou.
 *
 * Cada linha toca cinco entidades (conexo, produto, contrato SA, licenciamento e
 * reexibição), então o custo por linha aqui é próximo do pior caso.
 */
import { bulkInsertRows, execute, query, getPool, type BulkColumn } from "../src/db/client";
import { aplicarAtualizacoes, desfazerAtualizacoes } from "../src/lib/conexos/import-atualizacao";

const N = Number(process.argv[2] ?? 5000);

const COLS_LINHA: BulkColumn[] = [
  { name: "import_id", type: "nvarchar", nullable: false },
  { name: "linha", type: "int", nullable: false },
  { name: "conexo_id", type: "nvarchar" },
  { name: "produto", type: "nvarchar" },
  { name: "participante", type: "nvarchar" },
  { name: "origem_despesa", type: "nvarchar" },
  { name: "funcao", type: "nvarchar" },
  { name: "empresa_contratada", type: "nvarchar" },
  { name: "participante_chave", type: "nvarchar" },
  { name: "empresa_chave", type: "nvarchar" },
  { name: "celulas", type: "nvarcharmax", nullable: false },
];

const alvos = await query<{ id: string }>(
  `select top ${N} c.id
     from conexos c
     join licenciamentos lic on lic.id = c.licenciamento_id
    where c.contrato_id is not null and c.reexibicao_id is not null
      and lic.contrato_id is not null
    order by len(c.id), c.id`,
);
if (!alvos.length) {
  console.error("Sem conexos com vínculos suficientes para medir.");
  process.exit(1);
}
console.log(`medindo ${alvos.length.toLocaleString("pt-BR")} linha(s) de atualização\n`);

const importId = `imp-med-${Date.now().toString(36)}`;
await execute(
  `insert into conexos_import (id, arquivo_nome, status) values (@p0,'medicao','PRONTA')`,
  [importId],
);

// Só campos escalares: nada de lookup, para a medida não depender de cadastro.
const linhas = alvos.map((a, i) => [
  importId,
  i + 3,
  a.id,
  null,
  null,
  null,
  null,
  null,
  null,
  null,
  JSON.stringify({
    id: a.id,
    papel: `MEDICAO-${i}`,
    mediaUltimas12: "1000,50",
    numeroCapitulos: String(100 + (i % 50)),
    numeroContrato: `MED-${i % 500}`,
    licenciamentoOrdem: `OL-${i % 300}`,
    reexibicaoOrdem: `OR-${i % 300}`,
  }),
]);
const t0 = Date.now();
for (let i = 0; i < linhas.length; i += 10_000)
  await bulkInsertRows("conexos_import_linhas", COLS_LINHA, linhas.slice(i, i + 10_000));
console.log(`  staging .......... ${((Date.now() - t0) / 1000).toFixed(1)}s`);

let pico = 0;
const amostra = setInterval(() => {
  const m = process.memoryUsage();
  pico = Math.max(pico, m.heapUsed + m.external);
}, 250);

const t1 = Date.now();
const r = await aplicarAtualizacoes(importId);
const msAplicar = Date.now() - t1;
clearInterval(amostra);

console.log(
  `  APLICAR .......... ${(msAplicar / 1000).toFixed(1)}s   ` +
    `pico ${(pico / 1024 / 1024).toFixed(0)} MB`,
);
console.log(
  `    ${r.linhas.toLocaleString("pt-BR")} linha(s), ${r.camposAplicados.toLocaleString("pt-BR")} campo(s)  ` +
    `→ ${(msAplicar / Math.max(r.linhas, 1)).toFixed(1)} ms/linha`,
);
console.log(`    por entidade: ${JSON.stringify(r.porEntidade)}`);

const [{ nRastro }] = await query<{ nRastro: number }>(
  `select count(*) as nRastro from conexos_import_alteracoes where import_id = @p0`,
  [importId],
);
console.log(`    rastro ......... ${Number(nRastro).toLocaleString("pt-BR")} registro(s)`);

const t2 = Date.now();
const rev = await desfazerAtualizacoes(importId);
const msDesfazer = Date.now() - t2;
console.log(
  `  DESFAZER ......... ${(msDesfazer / 1000).toFixed(1)}s   ` +
    `${rev.campos.toLocaleString("pt-BR")} campo(s) em ${rev.registros.toLocaleString("pt-BR")} registro(s)`,
);

// O desfazer agrupa por REGISTRO: N linhas que batem no mesmo produto viram um
// UPDATE só. É por isso que ele é muito mais barato que aplicar.
const [{ sobrou }] = await query<{ sobrou: number }>(
  `select count(*) as sobrou from conexos where papel like 'MEDICAO-%'`,
);
console.log(`\nconexos ainda com papel de teste: ${sobrou} ${Number(sobrou) === 0 ? "✓" : "✗"}`);

await execute(`delete from conexos_import where id = @p0`, [importId]);
await (await getPool()).close();
process.exit(Number(sobrou) === 0 ? 0 : 1);
