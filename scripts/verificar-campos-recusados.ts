/**
 * Prova que campo calculado vindo da planilha vira PENDÊNCIA, e não é gravado.
 *
 *   npx tsx --env-file=.env scripts/verificar-campos-recusados.ts
 *
 * F4.4 da auditoria: a importação aceitava 17 campos financeiros que nada no
 * sistema lê — a grade mostra o RF007 materializado (`calc_*`). O número entrava
 * no banco e sumia. Agora é recusado com aviso por linha.
 *
 * O teste monta uma planilha a partir do Gabarito (que tem o cabeçalho certo),
 * TIRA a coluna ID para forçar o caminho de INCLUSÃO — o de atualização nunca
 * escreveu esses campos — e preenche uma coluna calculada. Depois importa,
 * confere e desfaz.
 */
import ExcelJS from "exceljs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { query, getPool } from "../src/db/client";
import { escreverWorkbook } from "../src/lib/conexos/export-xlsx";

const ORIGEM = join(
  process.env.USERPROFILE ?? "",
  "OneDrive",
  "Área de Trabalho",
  "SGConexos",
  "Importação do Gabarito - Final.xlsx",
);
const DESTINO = join(process.cwd(), "teste-campos-recusados.xlsx");

/** Rótulos das colunas que o teste preenche, e a coluna física correspondente. */
const ALVOS: Array<[string, string]> = [
  ["Total a Pagar - Reexibição", "total_pagar_reexibicao"],
  ["Total a Pagar - Venda", "total_pagar_venda"],
];

let ok = true;
const diga = (passou: boolean, texto: string, detalhe = "") => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}${passou ? "" : "  → " + detalhe}`);
  if (!passou) ok = false;
};

async function montarPlanilha(): Promise<string[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(ORIGEM);
  const ws = wb.worksheets[0];

  const cabecalho = ws.getRow(1);
  const idx = new Map<string, number>();
  cabecalho.eachCell((cell, col) => {
    const t = String(cell.value ?? "").trim();
    if (t) idx.set(t, col);
  });

  const preenchidas: string[] = [];

  // Sem ID → caminho de INCLUSÃO.
  const colId = idx.get("ID") ?? idx.get("Id") ?? idx.get("id");
  if (colId) {
    ws.eachRow((row, n) => {
      if (n > 2) row.getCell(colId).value = null;
    });
  }

  for (const [rotulo, coluna] of ALVOS) {
    const col = idx.get(rotulo);
    if (!col) continue;
    ws.eachRow((row, n) => {
      if (n > 2) row.getCell(col).value = 12345.67;
    });
    preenchidas.push(`${rotulo} → ${coluna}`);
  }

  // Ver a nota em `verificar-preflight-importacao.ts`: `wb.xlsx.writeFile` grava
  // o workbook.xml por último e o leitor em streaming não sobrevive a isso em
  // arquivo com mais de uma aba. `escreverWorkbook` reordena o zip.
  await writeFile(DESTINO, Buffer.from(await escreverWorkbook(wb)));
  return preenchidas;
}

async function main() {
  console.log("montando planilha de teste…");
  const preenchidas = await montarPlanilha();
  if (!preenchidas.length) {
    console.error("nenhuma das colunas alvo existe no Gabarito — teste inconclusivo");
    process.exit(1);
  }
  preenchidas.forEach((p) => console.log(`  preenchida: ${p}`));
  console.log(`\nplanilha: ${DESTINO}`);
  console.log(`\nAgora rode:\n  npx tsx --env-file=.env scripts/importar-planilha.ts "${DESTINO}"`);
  console.log(
    `e depois:\n  npx tsx --env-file=.env scripts/verificar-campos-recusados.ts --conferir <importId>\n`,
  );

  await getPool().then((p) => p.close());
  process.exit(0);
}

async function conferir(importId: string) {
  console.log(`=== conferindo ${importId} ===\n`);

  const pend = await query<{ campo: string; mensagem: string; n: number }>(
    `select campo, min(mensagem) as mensagem, count(*) as n
       from conexos_import_pendencias
      where import_id = @p0 and mensagem like '%ignorado%'
      group by campo`,
    [importId],
  );
  console.log("pendências de campo ignorado:");
  pend.forEach((p) => console.log(`  ${p.campo.padEnd(28)} ${p.n}x  ${p.mensagem.slice(0, 78)}`));
  diga(pend.length > 0, "campo calculado gerou pendência visível", "nenhuma pendência registrada");

  // E o valor NÃO pode ter sido gravado.
  const ids = await query<{ valor: string }>(
    `select valor from conexos_import_mapa where import_id = @p0 and tipo = 'conexoNovo'`,
    [importId],
  );
  console.log(`\nconexos criados por esta carga: ${ids.length}`);
  if (ids.length) {
    const lista = ids.map((i) => `'${i.valor}'`).join(",");
    for (const [, coluna] of ALVOS) {
      const [r] = await query<{ n: number }>(
        `select count(*) as n from conexos where id in (${lista}) and ${coluna} is not null`,
      );
      diga(r.n === 0, `${coluna} NÃO foi gravado`, `${r.n} conexo(s) com valor`);
    }
    // E `ordem`/`observacoes` também pararam de ser gravados no conexo.
    for (const coluna of ["ordem", "observacoes"]) {
      const [r] = await query<{ n: number }>(
        `select count(*) as n from conexos where id in (${lista}) and ${coluna} is not null`,
      );
      diga(
        r.n === 0,
        `conexos.${coluna} NÃO é mais gravado (a grade lê do lado)`,
        `${r.n} com valor`,
      );
    }
  }

  console.log(ok ? "\n✓ TUDO CERTO" : "\n✗ FALHOU");
  await getPool().then((p) => p.close());
  process.exit(ok ? 0 : 1);
}

if (process.argv[2] === "--conferir") void conferir(process.argv[3] ?? "");
else void main();
