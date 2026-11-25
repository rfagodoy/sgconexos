/**
 * Auditoria — as colunas de FK de `conexos` têm índice?
 *
 * Apagar um `elenco_items` (ou produto, pessoa, contrato) obriga o SQL Server a
 * provar que nenhum conexo aponta para a linha. Sem índice na coluna filha, essa
 * prova é uma varredura da tabela inteira POR LINHA APAGADA.
 */
import { query, getPool } from "../src/db/client";

async function main() {
  const fks = await query<{ tabela: string; coluna: string; referencia: string }>(
    `select t.name as tabela, c.name as coluna, rt.name as referencia
       from sys.foreign_keys fk
       join sys.foreign_key_columns fkc on fkc.constraint_object_id = fk.object_id
       join sys.tables t   on t.object_id = fk.parent_object_id
       join sys.columns c  on c.object_id = t.object_id and c.column_id = fkc.parent_column_id
       join sys.tables rt  on rt.object_id = fk.referenced_object_id
      order by t.name, c.name`,
  );

  const indices = await query<{ tabela: string; indice: string; coluna: string; ordem: number }>(
    `select t.name as tabela, i.name as indice, c.name as coluna, ic.key_ordinal as ordem
       from sys.indexes i
       join sys.tables t on t.object_id = i.object_id
       join sys.index_columns ic on ic.object_id = i.object_id and ic.index_id = i.index_id
       join sys.columns c on c.object_id = t.object_id and c.column_id = ic.column_id
      where ic.key_ordinal = 1 and i.type > 0`,
  );
  const temIndice = new Set(indices.map((i) => `${i.tabela}.${i.coluna}`));

  console.log("=== COLUNAS DE FOREIGN KEY SEM ÍNDICE ===");
  console.log("(cada uma vira varredura da tabela filha ao apagar o pai)\n");
  let semIndice = 0;
  for (const fk of fks) {
    if (!temIndice.has(`${fk.tabela}.${fk.coluna}`)) {
      semIndice++;
      console.log(`  ${fk.tabela.padEnd(22)}.${fk.coluna.padEnd(26)} → ${fk.referencia}`);
    }
  }
  console.log(`\n${semIndice} de ${fks.length} colunas de FK sem índice de apoio.`);

  console.log("\n=== índices existentes em `conexos` ===");
  const ix = await query<{ indice: string; coluna: string }>(
    `select i.name as indice, c.name as coluna
       from sys.indexes i
       join sys.index_columns ic on ic.object_id = i.object_id and ic.index_id = i.index_id
       join sys.columns c on c.object_id = i.object_id and c.column_id = ic.column_id
      where i.object_id = object_id('conexos') and ic.key_ordinal = 1 and i.type > 0
      order by i.name`,
  );
  ix.forEach((indice) => console.log(`  ${indice.indice.padEnd(30)} (${indice.coluna})`));

  await getPool().then((pool) => pool.close());
  process.exit(0);
}

main().catch((erro) => {
  console.error(erro);
  process.exit(1);
});
