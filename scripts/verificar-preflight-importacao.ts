/**
 * A carga ruim para ANTES de gravar cadastro?
 *
 *   npx tsx --env-file=.env scripts/verificar-preflight-importacao.ts
 *
 * F6.2 da auditoria: as fases commitam uma a uma, então um erro descoberto tarde
 * custa tudo o que já entrou. A fase de produtos (a mais cara) rodava inteira
 * antes de a de conexos descobrir que nenhuma linha podia virar conexo.
 *
 * O teste monta uma planilha a partir do Gabarito com a coluna Origem
 * inutilizada — nenhuma linha pode virar conexo — e confere que a importação
 * recusa sem ter criado pessoa, contrato ou produto nenhum.
 */
import ExcelJS from "exceljs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { query, execute, getPool } from "../src/db/client";
import { lerPlanilhaParaStaging } from "../src/lib/conexos/import-streaming";
import { verificarAntesDeAplicar } from "../src/lib/conexos/import-preflight";
import { escreverWorkbook } from "../src/lib/conexos/export-xlsx";

const ORIGEM = join(
  process.env.USERPROFILE ?? "",
  "OneDrive",
  "Área de Trabalho",
  "SGConexos",
  "Importação do Gabarito - Final.xlsx",
);
const DESTINO = join(process.cwd(), "teste-preflight.xlsx");

let ok = true;
const diga = (passou: boolean, texto: string, detalhe = "") => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}${passou ? "" : "  → " + detalhe}`);
  if (!passou) ok = false;
};

async function contagens() {
  const [r] = await query<{
    pessoas: number;
    contratos: number;
    produtos: number;
    conexos: number;
  }>(
    `select (select count(*) from pessoas) as pessoas,
            (select count(*) from contratos) as contratos,
            (select count(*) from produtos) as produtos,
            (select count(*) from conexos) as conexos`,
  );
  return r;
}

async function montar(quebrarOrigem: boolean) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(ORIGEM);
  const ws = wb.worksheets[0];
  const idx = new Map<string, number>();
  ws.getRow(1).eachCell((cell, col) => {
    const t = String(cell.value ?? "").trim();
    if (t) idx.set(t, col);
  });
  const colId = idx.get("ID");
  if (colId) ws.eachRow((row, n) => n > 2 && (row.getCell(colId).value = null));
  if (quebrarOrigem) {
    // O rótulo é "Origem da Despesa *" (o asterisco marca obrigatória), não
    // "Origem" — casar por prefixo evita depender da grafia exata.
    const entrada = [...idx.entries()].find(([nome]) => /^origem da despesa/i.test(nome));
    if (!entrada) throw new Error("coluna de Origem da Despesa não encontrada no Gabarito");
    ws.eachRow((row, n) => n > 2 && (row.getCell(entrada[1]).value = "Coisa Nenhuma"));
  }
  // ⚠️ `wb.xlsx.writeFile` grava `xl/workbook.xml` por ÚLTIMO, e o leitor em
  // streaming do sistema morre com isso ("Cannot read properties of undefined
  // (reading 'sheets')") quando o arquivo tem mais de uma aba. `escreverWorkbook`
  // reordena o zip — é o mesmo escritor que a exportação usa, justamente para a
  // planilha poder voltar para dentro do sistema.
  await writeFile(DESTINO, Buffer.from(await escreverWorkbook(wb)));
}

async function main() {
  console.log("=== carga com Origem inutilizada ===\n");
  await montar(true);

  const antes = await contagens();
  const importId = `imp-teste-${Date.now().toString(36)}`;
  await execute(
    `insert into conexos_import (id, arquivo_nome, status) values (@p0, 'teste-preflight.xlsx', 'LENDO')`,
    [importId],
  );

  const leitura = await lerPlanilhaParaStaging(DESTINO, importId);
  diga(!leitura.erro, "planilha foi lida para o staging", leitura.erro ?? "");

  const pf = await verificarAntesDeAplicar(importId);
  console.log(`  linhas: ${pf.linhas}   aptas a virar conexo: ${pf.aptas}`);
  pf.origensInvalidas.forEach((o) =>
    console.log(`    origem inválida: "${o.rotulo}" (${o.linhas})`),
  );

  diga(pf.bloqueios.length > 0, "conferência BLOQUEOU a carga", "nenhum bloqueio");
  if (pf.bloqueios.length) console.log(`    motivo: ${pf.bloqueios[0]}`);

  const depois = await contagens();
  diga(
    depois.pessoas === antes.pessoas &&
      depois.contratos === antes.contratos &&
      depois.produtos === antes.produtos &&
      depois.conexos === antes.conexos,
    "nenhum cadastro foi criado",
    `pessoas ${antes.pessoas}→${depois.pessoas}, contratos ${antes.contratos}→${depois.contratos}, produtos ${antes.produtos}→${depois.produtos}`,
  );

  await execute(`delete from conexos_import where id = @p0`, [importId]);

  console.log("\n=== a mesma carga, com Origem válida, NÃO é bloqueada ===\n");
  await montar(false);
  const id2 = `imp-teste-${Date.now().toString(36)}b`;
  await execute(
    `insert into conexos_import (id, arquivo_nome, status) values (@p0, 'teste-preflight.xlsx', 'LENDO')`,
    [id2],
  );
  await lerPlanilhaParaStaging(DESTINO, id2);
  const pf2 = await verificarAntesDeAplicar(id2);
  console.log(`  linhas: ${pf2.linhas}   aptas: ${pf2.aptas}`);
  diga(pf2.bloqueios.length === 0, "carga boa passa sem bloqueio", pf2.bloqueios.join(" "));
  await execute(`delete from conexos_import where id = @p0`, [id2]);

  console.log(ok ? "\n✓ TUDO CERTO" : "\n✗ FALHOU");
  await getPool().then((p) => p.close());
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
