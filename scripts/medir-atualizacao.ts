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
 * Cada linha toca o conexo, o produto, o contrato de serviços artísticos e a
 * reexibição ou o licenciamento que o conexo tiver. (Até a 1.4.23 a seleção
 * exigia reexibição E licenciamento no mesmo conexo, o que não existe.)
 *
 * Imprime duas IMPRESSÕES DIGITAIS (1.4.24), para comparar duas versões do
 * código sobre a mesma base: a do rastro gravado (qual campo de qual registro
 * mudou, de quanto para quanto) e a das tabelas antes de aplicar e depois de
 * desfazer, que têm de ser iguais.
 */
import { createHash } from "node:crypto";
import { bulkInsertRows, execute, query, getPool, type BulkColumn } from "../src/db/client";
import { aplicarAtualizacoes, desfazerAtualizacoes } from "../src/lib/conexos/import-atualizacao";

const QUANTIDADE = Number(process.argv[2] ?? 5000);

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
  `select top ${QUANTIDADE} c.id
     from conexos c
    where c.contrato_id is not null
    order by len(c.id), c.id`,
);
if (!alvos.length) {
  console.error("Sem conexos com vínculos suficientes para medir.");
  process.exit(1);
}
console.log(`medindo ${alvos.length.toLocaleString("pt-BR")} linha(s) de atualização\n`);

/**
 * Impressão digital das tabelas que a atualização toca: SHA-256 de todas as
 * linhas, em ordem. Fica de fora só `atualizado_em`, que o desfazer mantém de
 * propósito (o registro foi mexido mesmo). Não usa `checksum_agg`: ele é um
 * XOR, e a mesma mudança num número par de linhas se cancela.
 *
 * Lê as tabelas inteiras: acima de 50 mil conexos, é pulada.
 */
const TABELAS = ["conexos", "produtos", "contratos", "licenciamentos", "reexibicoes"];
const impressaoDasTabelas = async () => {
  const [{ n }] = await query<{ n: number }>(`select count(*) as n from conexos`);
  if (Number(n) > 50_000) return null;
  const hash = createHash("sha256");
  for (const tabela of TABELAS) {
    const linhasDaTabela = await query<Record<string, unknown>>(
      `select * from ${tabela} order by id`,
    );
    for (const registro of linhasDaTabela) {
      delete registro.atualizado_em;
      hash.update(JSON.stringify(registro));
    }
  }
  return hash.digest("hex").slice(0, 16);
};
const antesDeTudo = await impressaoDasTabelas();

const importId = `imp-med-${Date.now().toString(36)}`;
await execute(
  `insert into conexos_import (id, arquivo_nome, status) values (@p0,'medicao','PRONTA')`,
  [importId],
);

// Só campos escalares: nada de lookup, para a medida não depender de cadastro.
const linhas = alvos.map((alvo, i) => [
  importId,
  i + 3,
  alvo.id,
  null,
  null,
  null,
  null,
  null,
  null,
  null,
  JSON.stringify({
    id: alvo.id,
    papel: `MEDICAO-${i}`,
    mediaUltimas12: "1000,50",
    numeroCapitulos: String(100 + (i % 50)),
    numeroContrato: `MED-${i % 500}`,
    ordem: `OL-${i % 300}`,
  }),
]);
const t0 = Date.now();
for (let i = 0; i < linhas.length; i += 10_000)
  await bulkInsertRows("conexos_import_linhas", COLS_LINHA, linhas.slice(i, i + 10_000));
console.log(`  staging .......... ${((Date.now() - t0) / 1000).toFixed(1)}s`);

let pico = 0;
const amostra = setInterval(() => {
  const memoria = process.memoryUsage();
  pico = Math.max(pico, memoria.heapUsed + memoria.external);
}, 250);

const t1 = Date.now();
const resultado = await aplicarAtualizacoes(importId);
const msAplicar = Date.now() - t1;
clearInterval(amostra);

console.log(
  `  APLICAR .......... ${(msAplicar / 1000).toFixed(1)}s   ` +
    `pico ${(pico / 1024 / 1024).toFixed(0)} MB`,
);
console.log(
  `    ${resultado.linhas.toLocaleString("pt-BR")} linha(s), ${resultado.camposAplicados.toLocaleString("pt-BR")} campo(s)  ` +
    `→ ${(msAplicar / Math.max(resultado.linhas, 1)).toFixed(1)} ms/linha`,
);
console.log(`    por entidade: ${JSON.stringify(resultado.porEntidade)}`);

const [{ nRastro }] = await query<{ nRastro: number }>(
  `select count(*) as nRastro from conexos_import_alteracoes where import_id = @p0`,
  [importId],
);
console.log(`    rastro ......... ${Number(nRastro).toLocaleString("pt-BR")} registro(s)`);
const [{ digital }] = await query<{ digital: number }>(
  `select checksum_agg(binary_checksum(linha, entidade, tabela, registro_id, campo,
            valor_anterior, valor_novo)) as digital
     from conexos_import_alteracoes where import_id = @p0`,
  [importId],
);
console.log(
  `    impressão digital do rastro: ${digital} | resultado: ${JSON.stringify({
    linhas: resultado.linhas,
    alteradas: resultado.linhasAlteradas,
    campos: resultado.camposAplicados,
    semAlvo: resultado.camposSemAlvo,
    invalidos: resultado.camposInvalidos,
  })}`,
);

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
const depoisDeTudo = await impressaoDasTabelas();
const voltou = depoisDeTudo === antesDeTudo;
console.log(
  antesDeTudo === null
    ? "tabelas iguais ao que eram antes: NÃO COMPARADO (base com mais de 50 mil conexos)"
    : `tabelas iguais ao que eram antes (fora o carimbo): ${voltou ? "✓" : "✗"}`,
);
if (!voltou) console.log(`  antes:  ${antesDeTudo}\n  depois: ${depoisDeTudo}`);

await execute(`delete from conexos_import where id = @p0`, [importId]);
await (await getPool()).close();
process.exit(Number(sobrou) === 0 && voltou ? 0 : 1);
