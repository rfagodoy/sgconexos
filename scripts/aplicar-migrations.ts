/**
 * Aplica TODAS as migrations pendentes de `src/db/migrations`, em ordem, e
 * registra cada uma numa tabela de controle `schema_migrations`.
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
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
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
    ).recordset.map((r) => r.nome),
  );

  const arquivos = readdirSync(DIR)
    .filter((f) => f.endsWith(".sql"))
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
      .map((s) => s.trim())
      .filter(Boolean);

    const t0 = performance.now();
    for (let i = 0; i < lotes.length; i++) {
      try {
        await pool.request().batch(lotes[i]);
      } catch (e) {
        console.error(`\n✗ ${nome} falhou no lote ${i + 1}/${lotes.length}:`);
        console.error(lotes[i].slice(0, 300));
        throw e;
      }
    }
    await pool
      .request()
      .input("nome", nome)
      .query(`INSERT INTO schema_migrations (nome) VALUES (@nome)`);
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
  await pool.close();
  process.exit(0);
}

main().catch((e) => {
  console.error("falhou:", e);
  process.exit(1);
});
