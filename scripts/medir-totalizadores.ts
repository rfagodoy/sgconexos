/**
 * Quanto custa somar N colunas calculadas?
 *
 *   npx tsx --env-file=.env scripts/medir-totalizadores.ts [repeticoes]
 *
 * F6.5 da auditoria registrou que uma soma sobre 100 mil conexos custava 0,39s e
 * cinco custavam 5,54s — "14x para 5x de trabalho" — com a explicação de que
 * cinco colunas forçariam varredura mais larga.
 *
 * ⚠️ Aquele número saiu de UMA execução. Este script repete cada medição e
 * reporta o MÍNIMO e a MEDIANA, porque uma amostra só não distingue custo de
 * ruído — e num banco que acabou de receber carga há checkpoint, lazy write e
 * cache frio disputando a mesma janela.
 */
import { query, getPool } from "../src/db/client";

const REPS = Number(process.argv[2] ?? 7);

async function medir(rotulo: string, colunas: string[]) {
  const sel = colunas.map((coluna, i) => `sum(${coluna}) as s${i}`).join(", ");
  const tempos: number[] = [];
  for (let i = 0; i < REPS; i++) {
    const t0 = performance.now();
    await query(`select ${sel} from conexos`);
    tempos.push((performance.now() - t0) / 1000);
  }
  tempos.sort((tempoA, tempoB) => tempoA - tempoB);
  const min = tempos[0];
  const mediana = tempos[Math.floor(tempos.length / 2)];
  const max = tempos[tempos.length - 1];
  console.log(
    `  ${rotulo.padEnd(30)} min ${min.toFixed(2).padStart(6)}s   ` +
      `mediana ${mediana.toFixed(2).padStart(6)}s   máx ${max.toFixed(2).padStart(6)}s`,
  );
  return mediana;
}

async function main() {
  const [{ n }] = await query<{ n: number }>(`select count(*) as n from conexos`);
  console.log(`\nBase: ${n.toLocaleString("pt-BR")} conexos   ·   ${REPS} repetições por medida\n`);

  // Só as calculadas NUMÉRICAS: há `calc_*` de texto (a coluna de busca), e
  // `sum` sobre nvarchar não existe.
  const numericas = (
    await query<{ nome: string }>(
      `select c.name as nome
         from sys.columns c
         join sys.types t on t.user_type_id = c.user_type_id
        where c.object_id = object_id('dbo.conexos')
          and c.name like 'calc[_]%'
          and t.name in ('float', 'real', 'decimal', 'numeric', 'int', 'bigint')
        order by c.column_id`,
    )
  ).map((coluna) => coluna.nome);

  const indexadas = (
    await query<{ coluna: string }>(
      `select c.name as coluna
         from sys.indexes i
         join sys.index_columns ic on ic.object_id = i.object_id and ic.index_id = i.index_id
         join sys.columns c on c.object_id = i.object_id and c.column_id = ic.column_id
        where i.object_id = object_id('dbo.conexos') and c.name like 'calc[_]%'
          and ic.key_ordinal = 1`,
    )
  ).map((linha) => linha.coluna);
  const semIndice = numericas.filter((coluna) => !indexadas.includes(coluna));

  console.log(
    `calculadas numéricas: ${numericas.length}   com índice: ${indexadas.length}   sem: ${semIndice.length}\n`,
  );

  // Aquece o cache: a primeira leitura paga disco e distorceria a primeira medida.
  await query(`select ${numericas.map((coluna) => `sum(${coluna})`).join(", ")} from conexos`);

  console.log("=== quantidade de colunas (indexadas) ===");
  for (const quantidade of [1, 2, 3])
    await medir(`${quantidade} soma(s)`, indexadas.slice(0, quantidade));

  console.log("\n=== quantidade de colunas (sem índice) ===");
  for (const quantidade of [1, 2, 4, 8]) {
    if (semIndice.length >= quantidade)
      await medir(`${quantidade} soma(s)`, semIndice.slice(0, quantidade));
  }

  console.log("\n=== mistura e extremo ===");
  await medir("5 (3 indexadas + 2 sem)", [...indexadas.slice(0, 3), ...semIndice.slice(0, 2)]);
  await medir(`${numericas.length} (todas)`, numericas);

  // Com cache QUENTE o número de colunas some no ruído. Se a contagem importasse
  // em algum lugar, seria aqui: cada medida parte do disco.
  console.log("\n=== CACHE FRIO (buffer pool limpo antes de cada medida) ===");
  const frio = async (rotulo: string, colunas: string[]) => {
    const sel = colunas.map((coluna, i) => `sum(${coluna}) as s${i}`).join(", ");
    const tempos: number[] = [];
    for (let i = 0; i < 3; i++) {
      await query(`checkpoint; dbcc dropcleanbuffers with no_infomsgs;`);
      const t0 = performance.now();
      await query(`select ${sel} from conexos`);
      tempos.push((performance.now() - t0) / 1000);
    }
    tempos.sort((tempoA, tempoB) => tempoA - tempoB);
    console.log(
      `  ${rotulo.padEnd(30)} min ${tempos[0].toFixed(2).padStart(6)}s   ` +
        `mediana ${tempos[1].toFixed(2).padStart(6)}s   máx ${tempos[2].toFixed(2).padStart(6)}s`,
    );
  };
  await frio("1 soma (indexada)", indexadas.slice(0, 1));
  await frio("1 soma (sem índice)", semIndice.slice(0, 1));
  await frio("5 somas", [...indexadas.slice(0, 3), ...semIndice.slice(0, 2)]);
  await frio(`${numericas.length} somas (todas)`, numericas);

  await getPool().then((pool) => pool.close());
  process.exit(0);
}

main().catch((erro) => {
  console.error(erro);
  process.exit(1);
});
