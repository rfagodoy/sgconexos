/**
 * Vale a pena um índice de cobertura sobre TODAS as colunas calculadas?
 *
 *   npx tsx --env-file=.env scripts/medir-indice-calc.ts
 *
 * Somar uma `calc_*` SEM índice de apoio custa ~7x mais em cache frio que somar
 * uma indexada, porque obriga a ler o índice clusterizado (78 colunas) em vez de
 * uma estrutura estreita. Um índice cobrindo todas as calculadas resolveria
 * qualquer combinação de totalizadores.
 *
 * Mas índice não é de graça, e neste sistema o lado CARO é a escrita:
 * `recalcularConexos` reescreve as 19 calculadas de todos os conexos a cada
 * carga. Este script mede os dois lados antes de decidir — e desfaz o que criou.
 */
import { query, execute, getPool } from "../src/db/client";
import { recalcularConexos } from "../src/lib/conexos/recalculo";

const NOME = "ix_conexos_calc_cobertura";

async function calcNumericas(): Promise<string[]> {
  return (
    await query<{ nome: string }>(
      `select c.name as nome
         from sys.columns c
         join sys.types t on t.user_type_id = c.user_type_id
        where c.object_id = object_id('dbo.conexos')
          and c.name like 'calc[_]%'
          and t.name in ('float','real','decimal','numeric','int','bigint')
        order by c.column_id`,
    )
  ).map((coluna) => coluna.nome);
}

async function somaFria(colunas: string[]): Promise<number> {
  const sel = colunas.map((coluna, i) => `sum(${coluna}) as s${i}`).join(", ");
  const tempos: number[] = [];
  for (let i = 0; i < 3; i++) {
    await query(`checkpoint; dbcc dropcleanbuffers with no_infomsgs;`);
    const t0 = performance.now();
    await query(`select ${sel} from conexos`);
    tempos.push((performance.now() - t0) / 1000);
  }
  return tempos.sort((tempoA, tempoB) => tempoA - tempoB)[1];
}

async function recalcular(): Promise<number> {
  const t0 = performance.now();
  await recalcularConexos({ tipo: "todos" });
  return (performance.now() - t0) / 1000;
}

async function main() {
  const [{ n }] = await query<{ n: number }>(`select count(*) as n from conexos`);
  const cols = await calcNumericas();
  console.log(`\nBase: ${n.toLocaleString("pt-BR")} conexos · ${cols.length} colunas calculadas\n`);

  await execute(`if exists (select 1 from sys.indexes where name = '${NOME}')
                   drop index ${NOME} on conexos`);

  console.log("=== SEM o índice de cobertura ===");
  const leituraSem = await somaFria(cols);
  console.log(`  somar as ${cols.length} (cache frio) ....... ${leituraSem.toFixed(2)}s`);
  const escritaSem = await recalcular();
  console.log(`  recalcularConexos({todos}) ......... ${escritaSem.toFixed(1)}s`);

  console.log("\n=== criando o índice ===");
  const t0 = performance.now();
  await execute(`create index ${NOME} on conexos (id) include (${cols.join(", ")})`);
  console.log(`  criado em ${((performance.now() - t0) / 1000).toFixed(1)}s`);
  const [tam] = await query<{ mb: number }>(
    `select cast(sum(used_page_count) * 8.0 / 1024 as decimal(10,1)) as mb
       from sys.dm_db_partition_stats ps
       join sys.indexes i on i.object_id = ps.object_id and i.index_id = ps.index_id
      where i.name = '${NOME}'`,
  );
  console.log(`  ocupa ${tam?.mb ?? "?"} MB`);

  console.log("\n=== COM o índice ===");
  const leituraCom = await somaFria(cols);
  console.log(`  somar as ${cols.length} (cache frio) ....... ${leituraCom.toFixed(2)}s`);
  const escritaCom = await recalcular();
  console.log(`  recalcularConexos({todos}) ......... ${escritaCom.toFixed(1)}s`);

  console.log("\n=== BALANÇO ===");
  console.log(
    `  leitura: ${leituraSem.toFixed(2)}s → ${leituraCom.toFixed(2)}s  ` +
      `(${(leituraSem - leituraCom).toFixed(2)}s por consulta de totalizador)`,
  );
  console.log(
    `  escrita: ${escritaSem.toFixed(1)}s → ${escritaCom.toFixed(1)}s  ` +
      `(+${(escritaCom - escritaSem).toFixed(1)}s por recálculo completo)`,
  );

  console.log("\nremovendo o índice (este script não deixa rastro)…");
  await execute(`drop index ${NOME} on conexos`);

  await getPool().then((pool) => pool.close());
  process.exit(0);
}

main().catch(async (erro) => {
  console.error(erro);
  try {
    await execute(`if exists (select 1 from sys.indexes where name = '${NOME}')
                     drop index ${NOME} on conexos`);
  } catch {
    /* já fechado */
  }
  process.exit(1);
});
