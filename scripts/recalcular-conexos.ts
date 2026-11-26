/**
 * Recalcula as colunas `calc_*` (RF007) de todos os conexos.
 *
 *   npx tsx --env-file=.env scripts/recalcular-conexos.ts
 *
 * É a carga inicial depois da migration 005, e o conserto de mão quando algo
 * escapou do recálculo automático — `npm run check:rf007` é quem denuncia isso.
 */
import { query, getPool } from "../src/db/client";
import { recalcularConexos } from "../src/lib/conexos/recalculo";

const [{ n }] = await query<{ n: number }>(`select count(*) as n from conexos`);
console.log(`recalculando ${Number(n).toLocaleString("pt-BR")} conexos…`);

const inicio = Date.now();
const escritas = await recalcularConexos({ tipo: "todos" });
const seg = (Date.now() - inicio) / 1000;
console.log(
  `  ${escritas.toLocaleString("pt-BR")} linha(s) em ${seg.toFixed(1)}s ` +
    `(${((escritas / seg) | 0).toLocaleString("pt-BR")} linhas/s)`,
);

const [situacao] = await query<{ pendentes: number }>(
  `select count(*) as pendentes from conexos where calc_dc_original is null`,
);
console.log(`  sem valor gravado: ${Number(situacao.pendentes).toLocaleString("pt-BR")}`);

await (await getPool()).close();
process.exit(0);
