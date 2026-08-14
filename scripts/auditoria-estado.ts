/**
 * Auditoria — fotografia rápida do estado da base.
 *   npx tsx --env-file=.env scripts/auditoria-estado.ts
 */
import { query, getPool } from "../src/db/client";

const TABELAS = [
  "conexos",
  "produtos",
  "elenco_items",
  "licenciamentos",
  "reexibicoes",
  "contratos",
  "contrato_partes",
  "pessoas",
  "conexos_import",
  "conexos_import_linhas",
  "conexos_import_mapa",
];

async function main() {
  console.log("=== VOLUME POR TABELA ===");
  for (const t of TABELAS) {
    const [r] = await query<{ n: number }>(`select count(*) as n from ${t}`);
    console.log(`  ${t.padEnd(24)} ${r.n.toLocaleString("pt-BR").padStart(12)}`);
  }

  console.log("\n=== CARGAS ===");
  const imps = await query<{ id: string; status: string; total: number; criado: Date }>(
    `select id, status, total_linhas as total, criado_em as criado
       from conexos_import order by criado_em desc`,
  );
  imps.forEach((i) =>
    console.log(`  ${i.id}  ${i.status.padEnd(11)} ${String(i.total).padStart(8)} linhas`),
  );

  console.log("\n=== SEQUENCE ===");
  const [s] = await query<{ atual: number | string | null }>(
    `select convert(bigint, current_value) as atual from sys.sequences where name = 'conexos_id_seq'`,
  );
  const [m] = await query<{ maior: number | string | null; menor: number | string | null }>(
    `select max(try_convert(bigint, id)) as maior, min(try_convert(bigint, id)) as menor from conexos`,
  );
  console.log(`  sequence: ${s.atual}   ids em conexos: ${m.menor} .. ${m.maior}`);

  await getPool().then((p) => p.close());
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
