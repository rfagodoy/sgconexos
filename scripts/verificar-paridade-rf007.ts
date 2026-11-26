/**
 * Paridade RF007: `calculados.ts` (TypeScript) x `columns-sql.ts` (T-SQL).
 *
 * A grade de Conexos é server-side: as 19 colunas calculadas são produzidas por
 * expressões T-SQL que ESPELHAM `computeCalculados()`. Este script lê os mesmos
 * insumos direto do banco, roda as duas implementações sobre TODAS as linhas e
 * compara valor a valor — é a rede de segurança para qualquer mexida na fórmula
 * ou no SQL da grade.
 *
 *   npm run check:rf007
 *
 * Saída: quantidade de divergências por coluna (exatas e acima da tolerância de
 * arredondamento) e as primeiras ocorrências, com o id do conexo.
 */
import { CASAS_DECIMAIS_MAX } from "../src/lib/decimal";
import { query, getPool } from "../src/db/client";
import { buildApplies } from "../src/lib/conexos/columns-sql";
import { computeCalculados } from "../src/lib/conexos/calculados";
// Os insumos e o FROM moram em `insumos-rf007.ts` desde a 1.1.15: a Conferência
// com o SharePoint recalcula conexos com os MESMOS insumos, e este script é
// quem prova que eles, passados por `computeCalculados()`, dão o mesmo que o SQL.
import {
  CALC_IDS,
  FROM_INSUMOS as FROM,
  SELECT_CALCULADAS,
  SELECT_INSUMOS,
  insumosDaLinha,
} from "../src/lib/conexos/insumos-rf007";

// Nenhuma das duas implementações arredonda as etapas (1.1.8): as duas fazem a
// MESMA conta em FLOAT, na MESMA ordem, e o banco grava o resultado em
// DECIMAL(28,10). Então o esperado é igualdade EXATA na 10ª casa — não "perto o
// suficiente".
//
// A tolerância continua aqui só para separar, no relatório, o que seria ruído
// de uma divergência de fórmula. Qualquer diferença, de qualquer tamanho,
// reprova.
const TOLERANCIA = 0.005;

/**
 * O valor como o banco o grava: o FLOAT convertido às 10 casas do
 * DECIMAL(28,10).
 *
 * `toFixed` arredonda o valor BINÁRIO exato, que é o que o SQL Server faz na
 * conversão. Arredondar o texto curto do número (`String(n)`) erra no empate
 * aparente: 44404.40366147955 é, em binário, 44404.4036614795499…, e o banco
 * grava …795 — o texto, lido como empate, subiria para …796. Enquanto as etapas
 * eram arredondadas a 2 casas isso nunca aparecia; com o valor cheio (1.1.8),
 * aparecia em 8 de 1.707 conexos, todos na 11ª casa.
 */
const em10Casas = (valor: number): number => Number(valor.toFixed(CASAS_DECIMAIS_MAX));
const LOTE = 20_000;

async function main() {
  const insumoSel = SELECT_INSUMOS;
  const calcSel = SELECT_CALCULADAS;
  // O FROM precisa dos APPLYs das colunas calculadas e do contratante (insumo
  // `cliente` e coluna `origemUnificada`).
  const applies = buildApplies([...CALC_IDS, "contratante"]);

  const totalRow = await query<{ n: number }>(`select count(*) as n from conexos`);
  const total = Number(totalRow[0]?.n ?? 0);
  console.log(
    `Conferindo ${total.toLocaleString("pt-BR")} conexos × ${CALC_IDS.length} colunas…\n`,
  );

  const divergencias: Record<string, number> = {};
  const foraTolerancia: Record<string, number> = {};
  const exemplos: string[] = [];
  let lidos = 0;

  for (let offset = 0; offset < total; offset += LOTE) {
    const rows = await query<Record<string, unknown>>(
      `select c.id as [_id], ${insumoSel}, ${calcSel} ${FROM}${applies}` +
        ` order by len(c.id), c.id offset ${offset} rows fetch next ${LOTE} rows only`,
    );
    if (!rows.length) break;

    for (const row of rows) {
      const ts = computeCalculados(insumosDaLinha(row));

      for (const id of CALC_IDS) {
        const valorTs = ts[id as keyof typeof ts];
        const valorSql = row[`sql_${id}`];
        let igual: boolean;
        if (typeof valorTs === "number") {
          const nb = valorSql == null ? 0 : Number(valorSql);
          // O banco GRAVA o resultado em DECIMAL(28,10) (migração 019): a conta
          // é em FLOAT dos dois lados, mas o gravado para na 10ª casa.
          igual = em10Casas(valorTs) === nb;
          if (!igual) {
            if (Math.abs(valorTs - nb) > TOLERANCIA)
              foraTolerancia[id] = (foraTolerancia[id] ?? 0) + 1;
            // Exemplo para QUALQUER diferença, inclusive sub-centavo: com a
            // mesma conta dos dois lados, ela não deveria acontecer, e é o
            // exemplo que mostra por onde começar a olhar.
            if (exemplos.length < 15)
              exemplos.push(
                `  id=${row._id} ${id}: ts=${valorTs} sql=${nb} (Δ ${(valorTs - nb).toFixed(6)})`,
              );
          }
        } else {
          igual = String(valorTs ?? "") === String(valorSql ?? "");
          if (!igual && exemplos.length < 15)
            exemplos.push(
              `  id=${row._id} ${id}: ts=${JSON.stringify(valorTs)} sql=${JSON.stringify(valorSql)}`,
            );
          if (!igual) foraTolerancia[id] = (foraTolerancia[id] ?? 0) + 1;
        }
        if (!igual) divergencias[id] = (divergencias[id] ?? 0) + 1;
      }
    }
    lidos += rows.length;
    process.stdout.write(`\r  ${lidos.toLocaleString("pt-BR")} / ${total.toLocaleString("pt-BR")}`);
  }
  process.stdout.write("\n\n");

  const somaExatas = Object.values(divergencias).reduce((soma, quantidade) => soma + quantidade, 0);
  const somaReais = Object.values(foraTolerancia).reduce(
    (soma, quantidade) => soma + quantidade,
    0,
  );

  if (somaExatas === 0) {
    console.log(
      `✓ PARIDADE EXATA — ${lidos.toLocaleString("pt-BR")} linhas, ` +
        `${(lidos * CALC_IDS.length).toLocaleString("pt-BR")} comparações, ZERO diferenças.`,
    );
  } else {
    console.log(
      `✗ ${somaExatas} DIVERGÊNCIA(S) — ${somaReais} acima de ${TOLERANCIA} ` +
        `(o resto é sub-centavo, mas também não deveria existir):\n`,
    );
    const porColuna: Record<string, number> = {};
    for (const [id, quantidade] of Object.entries(divergencias)) porColuna[id] = quantidade;
    for (const [id, quantidade] of Object.entries(porColuna).sort(
      (primeira, segunda) => segunda[1] - primeira[1],
    ))
      console.log(
        `  ${id.padEnd(30)} ${quantidade}${foraTolerancia[id] ? ` (${foraTolerancia[id]} > tol)` : ""}`,
      );
    console.log("\nPrimeiras ocorrências:");
    for (const exemplo of exemplos) console.log(exemplo);
  }

  // `--exigir-linhas` (1.4.21): na CI, um banco sem conexos aprovaria a
  // paridade sem comparar nada.
  const vazio = lidos === 0 && process.argv.includes("--exigir-linhas");
  if (vazio) console.log("✗ Nenhum conexo na base: nada foi comparado.");

  await (await getPool()).close();
  process.exit(somaExatas === 0 && !vazio ? 0 : 1);
}

main().catch((erro) => {
  console.error(erro);
  process.exit(1);
});
