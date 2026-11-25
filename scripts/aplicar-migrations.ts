/**
 * Aplica TODAS as migrations pendentes de `src/db/migrations`, em ordem,
 * registra cada uma numa tabela de controle `schema_migrations` e, ao final,
 * aplica os cadastros básicos (`seed-config.sql`) — espelhando o que o
 * `db-setup.mjs` da instalação faz, para que os dois caminhos produzam
 * exatamente a mesma base.
 *
 *   npx tsx --env-file=.env scripts/aplicar-migrations.ts
 *   npm run db:migrate
 *
 * Por que existe: `aplicar-migration.ts` (singular) aplica UM arquivo por nome
 * digitado, sem registrar nada — ninguém sabe consultar "o que este banco já
 * tem". Aqui a ordem é a numérica dos arquivos, cada migration roda no máximo
 * uma vez, e a tabela de controle é a fonte da verdade. As migrations são
 * idempotentes por contrato, então rodar de novo é seguro mesmo assim.
 *
 * `GO` é separador de LOTE do cliente (sqlcmd/SSMS), não comando T-SQL: o
 * arquivo é dividido aqui e cada pedaço vai em `batch()` separado.
 *
 * ⚠️ Faça BACKUP do banco antes de rodar em produção (BACKUP DATABASE ...).
 * ⚠️ As migrations 005 e 006 materializam colunas calculadas; depois delas rode
 *    `npx tsx --env-file=.env scripts/recalcular-conexos.ts` se já houver dados.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import sql from "mssql";
import { getPool } from "../src/db/client";

const DIR = join(process.cwd(), "src", "db", "migrations");

async function main() {
  const pool = await getPool();

  // Tabela de controle. Idempotente: só cria se faltar.
  await pool.request().batch(`
    IF OBJECT_ID('dbo.schema_migrations', 'U') IS NULL
      CREATE TABLE schema_migrations (
        nome        NVARCHAR(200) NOT NULL CONSTRAINT pk_schema_migrations PRIMARY KEY,
        aplicado_em DATETIMEOFFSET NOT NULL CONSTRAINT df_schema_migrations_data DEFAULT SYSDATETIMEOFFSET()
      );`);

  const aplicadas = new Set(
    (
      await pool.request().query<{ nome: string }>(`SELECT nome FROM schema_migrations`)
    ).recordset.map((linha) => linha.nome),
  );

  const arquivos = readdirSync(DIR)
    .filter((arquivo) => arquivo.endsWith(".sql"))
    .sort(); // 001, 002, ... — ordem numérica dos prefixos

  let aplicou = 0;
  for (const nome of arquivos) {
    if (aplicadas.has(nome)) {
      console.log(`· ${nome} — já aplicada, pulando`);
      continue;
    }
    const sqlText = readFileSync(join(DIR, nome), "utf8");
    const lotes = sqlText
      .split(/^\s*GO\s*$/gim)
      .map((trecho) => trecho.trim())
      .filter(Boolean);

    const t0 = performance.now();
    // Igual ao db-setup.mjs (1.4.22): a migration inteira numa transação, a
    // menos que traga o marcador `-- SEM-TRANSACAO`.
    const tx = /^\s*--\s*SEM-TRANSACAO\b/im.test(sqlText) ? null : new sql.Transaction(pool);
    const pedido = () => (tx ? new sql.Request(tx) : pool.request());
    if (tx) {
      await tx.begin();
      await pedido().batch("set xact_abort on");
    }
    try {
      for (let i = 0; i < lotes.length; i++) {
        try {
          const req = pedido();
          // Igual ao db-setup.mjs: o PRINT da migration vai para o log.
          req.on("info", (mensagem: { message: string }) => console.log(`  ${mensagem.message}`));
          await req.batch(lotes[i]);
        } catch (erro) {
          console.error(`\n✗ ${nome} falhou no lote ${i + 1}/${lotes.length}:`);
          console.error(lotes[i].slice(0, 300));
          throw erro;
        }
      }
      await pedido()
        .input("nome", nome)
        .query(`INSERT INTO schema_migrations (nome) VALUES (@nome)`);
      if (tx) {
        await pedido().batch("set xact_abort off");
        await tx.commit();
      }
    } catch (erro) {
      if (tx) {
        await tx.rollback().catch(() => {});
        console.error(`✗ ${nome} foi desfeita por inteiro: nada dela ficou no banco.`);
      }
      throw erro;
    }
    console.log(
      `✓ ${nome} aplicada em ${((performance.now() - t0) / 1000).toFixed(2)}s (${lotes.length} lote(s))`,
    );
    aplicou++;
  }

  console.log(
    aplicou === 0
      ? "\nNada pendente — o banco já está na última versão."
      : `\n${aplicou} migration(s) aplicada(s). Se as 005/006 entraram agora e já há dados, rode recalcular-conexos.ts.`,
  );

  // Cadastros básicos, no mesmo lugar em que o `db-setup.mjs` da instalacao os
  // aplica. É o que torna `db:init && db:migrate` equivalente ao que o cliente
  // recebe — sem isto, instalar a partir do repositório produzia uma base com
  // as oito listas de Cadastros VAZIAS, e o `considerar` das funções (que o
  // RF007 usa) simplesmente não existia.
  const seedConfig = join(process.cwd(), "src", "db", "seed-config.sql");
  if (existsSync(seedConfig)) {
    const lotes = readFileSync(seedConfig, "utf8")
      .split(/^\s*GO\s*$/gim)
      .map((trecho) => trecho.trim())
      .filter(Boolean);
    for (const lote of lotes) await pool.request().batch(lote);
    const resultado = await pool
      .request()
      .query<{ n: number }>(`SELECT COUNT(*) AS n FROM funcoes`);
    console.log(`✓ cadastros básicos aplicados (${resultado.recordset[0].n} funções)`);
  } else {
    console.log("· seed-config.sql ausente — rode `npm run gen:seed-config`");
  }

  await pool.close();
  process.exit(0);
}

main().catch((erro) => {
  console.error("falhou:", erro);
  process.exit(1);
});
