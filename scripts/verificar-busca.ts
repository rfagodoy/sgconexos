/**
 * Confere que a BUSCA pela coluna materializada (`calc_busca`) devolve
 * exatamente as mesmas linhas que o OR de oito colunas que ela substituiu — e
 * mede as duas.
 *
 *   npx tsx --env-file=.env scripts/verificar-busca.ts
 *
 * O OR custava 19s em 200 mil linhas. Trocar por um LIKE sobre uma coluna da
 * tabela base é uma reescrita, então o que precisa ser garantido é
 * EQUIVALÊNCIA: mesmo conjunto de ids, para termos de vários formatos.
 */
import { query, getPool } from "../src/db/client";
import { CONEXO_COLUMNS, COLUNA_BUSCA, COLUNAS_DE_BUSCA } from "../src/lib/conexos/columns-sql";

let ok = true;
const diga = (passou: boolean, texto: string, detalhe = "") => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}${passou ? "" : "  → " + detalhe}`);
  if (!passou) ok = false;
};

// Mesmos JOINs que o caminho antigo precisava para avaliar as 8 colunas.
const FROM_ANTIGO = `
  from conexos c
  join produtos p on p.id = c.produto_id
  left join tipos_obra tob on tob.id = p.tipo_obra_id
  left join contratos csa on csa.id = c.contrato_id
  left join pessoas pe on pe.id = c.pessoa_id
  left join funcoes fn on fn.id = c.funcao_id
  left join origem_despesa od on od.id = c.origem_despesa_id`;

const condAntiga = COLUNAS_DE_BUSCA.map(
  (id) => `lower(coalesce(${CONEXO_COLUMNS[id].expr}, '')) like @p0 escape '\\'`,
).join(" or ");

const antigo = (limite: number) =>
  `select top (${limite}) c.id ${FROM_ANTIGO} where (${condAntiga}) order by c.id_ordem, c.id`;
const novo = (limite: number) =>
  `select top (${limite}) c.id from conexos c ` +
  `where c.${COLUNA_BUSCA} like @p0 escape '\\' order by c.id_ordem, c.id`;

const medir = async (sql: string, termo: string) => {
  await query(sql, [termo]);
  const inicio = Date.now();
  for (let i = 0; i < 3; i++) await query(sql, [termo]);
  return (Date.now() - inicio) / 3 / 1000;
};

// Termos de formatos diferentes: nome de pessoa, título de obra, número de
// contrato, papel, id e um que não existe.
const TERMOS = ["maria", "novela", "sa-", "ator", "2508", "zzzznaoexiste"];
const LIMITE = 2_000;

console.log(`comparando a busca antiga (OR de ${COLUNAS_DE_BUSCA.length} colunas) com a nova\n`);

for (const termo of TERMOS) {
  const padrao = `%${termo.toLowerCase()}%`;
  const idsAntigo = (await query<{ id: string }>(antigo(LIMITE), [padrao])).map(
    (linha) => linha.id,
  );
  const idsNovo = (await query<{ id: string }>(novo(LIMITE), [padrao])).map((linha) => linha.id);
  diga(
    JSON.stringify(idsAntigo) === JSON.stringify(idsNovo),
    `"${termo}": ${idsAntigo.length} linha(s), mesmo conjunto`,
    `antigo=${idsAntigo.length} novo=${idsNovo.length}`,
  );
}

console.log("\nTEMPOS (contagem sobre a base inteira)");
for (const termo of ["maria", "novela"]) {
  const padrao = `%${termo}%`;
  const ta = await medir(`select count(*) as n ${FROM_ANTIGO} where (${condAntiga})`, padrao);
  const tn = await medir(
    `select count(*) as n from conexos c where c.${COLUNA_BUSCA} like @p0 escape '\\'`,
    padrao,
  );
  console.log(
    `  "${termo}".padEnd  antigo ${ta.toFixed(2)}s   novo ${tn.toFixed(3)}s   ${(ta / tn).toFixed(0)}x`,
  );
}

await (await getPool()).close();
process.exit(ok ? 0 : 1);
