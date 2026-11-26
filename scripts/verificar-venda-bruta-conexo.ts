/**
 * A Venda Bruta é de cada CONEXO (1.4.6), e a carga a grava mesmo sem
 * contrato de venda.
 *
 *   npx tsx --env-file=.env scripts/verificar-venda-bruta-conexo.ts
 *
 * Até a 1.4.5 ela morava no contrato de venda: uma reexibição sem Instrumento
 * de Licenciamento perdia a Venda Bruta da linha (Reis 194094 e 194095, na
 * conferência de 29/10/2026), e duas linhas do mesmo contrato com Venda Brutas
 * diferentes desdobravam o contrato. Monta uma planilha pequena, roda a carga
 * inteira (leitura → staging → etapas), confere e DESFAZ pela função de
 * produção, conferindo que o que a carga criou — pessoas inclusive — saiu.
 */
import ExcelJS from "exceljs";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execute, query, getPool } from "../src/db/client";
import { lerPlanilhaParaStaging } from "../src/lib/conexos/import-streaming";
import { aplicarPessoas, aplicarLookups } from "../src/lib/conexos/import-apply";
import { aplicarContratos } from "../src/lib/conexos/import-contratos";
import { aplicarProdutos } from "../src/lib/conexos/import-produtos";
import { aplicarConexos } from "../src/lib/conexos/import-conexos";
import { desfazerImportacaoCompleta } from "../src/lib/conexos/import-desfazer";
import { recalcularConexos } from "../src/lib/conexos/recalculo";
import { escreverWorkbook } from "../src/lib/conexos/export-xlsx";

const SUFIXO = Date.now().toString(36);
const importId = `imp-vb-${SUFIXO}`;
let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};
const perto = (valor: unknown, esperado: number) =>
  valor != null && Math.abs(Number(valor) - esperado) < 1e-9;

const COLS: [string, string][] = [
  ["id", "ID"],
  ["tipoObra", "Tipo de obra"],
  ["produto", "Obra"],
  ["participante", "Participante"],
  ["funcao", "Forma de Participação"],
  ["origemDespesa", "Origem da Despesa"],
  ["situacao", "Situação"],
  ["dataReexibicao", "Data da Reexibição"],
  ["contratante", "Cliente"],
  ["contratoVendaInstrumento", "Instrumento de licenciamento"],
  ["contratoVendaVendaBruta", "Venda bruta"],
  ["contratoVendaTaxaConversao", "Taxa de conversão"],
  ["contratoVendaPercVenda", "% sobre venda"],
];
const OBRA_REEX = `Reis VB E2E ${SUFIXO}`;
const OBRA_VENDA = `Venda VB E2E ${SUFIXO}`;
const LINHAS: Record<string, string>[] = [
  // O caso do 194094: reexibição, sem Instrumento, com Venda Bruta negativa.
  {
    tipoObra: "Novela",
    produto: OBRA_REEX,
    participante: `Ator Reex ${SUFIXO}`,
    funcao: "Ator",
    origemDespesa: "Reexibição",
    situacao: "Em aberto",
    dataReexibicao: "07/03/2025",
    contratoVendaVendaBruta: "-323,504347826126",
    contratoVendaTaxaConversao: "1",
  },
  // Duas linhas do MESMO contrato de venda, com Venda Brutas diferentes.
  {
    tipoObra: "Novela",
    produto: OBRA_VENDA,
    participante: `Ator Venda A ${SUFIXO}`,
    funcao: "Ator",
    origemDespesa: "Venda",
    situacao: "Em aberto",
    contratante: `Cliente VB ${SUFIXO}`,
    contratoVendaInstrumento: `INSTR-VB-${SUFIXO}`,
    contratoVendaVendaBruta: "1.000,00",
    contratoVendaTaxaConversao: "2",
    contratoVendaPercVenda: "10",
  },
  {
    tipoObra: "Novela",
    produto: OBRA_VENDA,
    participante: `Ator Venda B ${SUFIXO}`,
    funcao: "Ator",
    origemDespesa: "Venda",
    situacao: "Em aberto",
    contratante: `Cliente VB ${SUFIXO}`,
    contratoVendaInstrumento: `INSTR-VB-${SUFIXO}`,
    contratoVendaVendaBruta: "2.000,00",
    contratoVendaTaxaConversao: "2",
    contratoVendaPercVenda: "10",
  },
];

async function planilha(): Promise<string> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Conexos");
  ws.addRow(COLS.map(([id]) => id));
  ws.addRow(COLS.map(([, rotulo]) => rotulo));
  for (const linha of LINHAS) ws.addRow(COLS.map(([id]) => linha[id] ?? null));
  const arquivo = join(tmpdir(), `carga-venda-bruta-${SUFIXO}.xlsx`);
  await writeFile(arquivo, Buffer.from(await escreverWorkbook(wb)));
  return arquivo;
}

const contar = async (tabela: string) =>
  Number((await query<{ n: number }>(`select count(*) as n from ${tabela}`))[0].n);
const TABELAS = ["conexos", "pessoas", "produtos", "contratos"];

async function main() {
  const antes: Record<string, number> = {};
  for (const tabela of TABELAS) antes[tabela] = await contar(tabela);

  await execute(
    `insert into conexos_import (id, arquivo_nome, status) values (@p0, 'venda-bruta.xlsx', 'LENDO')`,
    [importId],
  );
  const leitura = await lerPlanilhaParaStaging(await planilha(), importId);
  if (leitura.erro) throw new Error(`leitura: ${leitura.erro}`);
  await aplicarLookups(importId);
  const rp = await aplicarPessoas(importId);
  await aplicarContratos(importId);
  await aplicarProdutos(importId);
  const rx = await aplicarConexos(importId);
  // O que `executarAplicacao` faz no fim: as `calc_*` dos conexos novos.
  const novos = await query<{ valor: string }>(
    `select valor from conexos_import_mapa where import_id = @p0 and tipo = 'conexoNovo'`,
    [importId],
  );
  await recalcularConexos({ tipo: "conexos", ids: novos.map((novo) => novo.valor) });
  // Pessoas criadas pela carga: participantes (etapa de pessoas) e o Cliente
  // (etapa de contratos). É o que o Desfazer tem de apagar.
  const [{ n: pessoasDaCarga }] = await query<{ n: number }>(
    `select count(*) as n from conexos_import_mapa where import_id = @p0 and tipo = 'pessoaNova'`,
    [importId],
  );
  console.log(`\n${rx.criados} conexo(s), ${pessoasDaCarga} pessoa(s) criada(s)\n`);
  diga(rx.criados === LINHAS.length, "um conexo por linha", `${rx.criados}`);

  const conexos = await query<{
    produto: string;
    vb: number | null;
    bruto: number | null;
    contrato: string | null;
  }>(
    `select p.titulo as produto, c.venda_bruta as vb, c.calc_valor_bruto as bruto,
            lic.contrato_id as contrato
       from conexos c
       join produtos p on p.id = c.produto_id
       left join licenciamentos lic on lic.id = c.licenciamento_id
      where c.id in (select valor from conexos_import_mapa
                      where import_id = @p0 and tipo = 'conexoNovo')
      order by c.venda_bruta`,
    [importId],
  );
  const reex = conexos.find((conexo) => conexo.produto === OBRA_REEX);
  const vendas = conexos.filter((conexo) => conexo.produto === OBRA_VENDA);

  console.log("Reexibição sem Instrumento de Licenciamento (o caso do 194094)");
  diga(!reex?.contrato, "não tem contrato de venda", String(reex?.contrato));
  diga(
    perto(reex?.vb, -323.504347826126),
    "a Venda Bruta da linha entrou no conexo",
    String(reex?.vb),
  );
  diga(
    perto(reex?.bruto, -323.504347826126),
    "o Valor Bruto - R$ é Venda Bruta × taxa",
    String(reex?.bruto),
  );

  console.log("\nDuas linhas do mesmo contrato de venda");
  diga(
    vendas.length === 2 && !!vendas[0].contrato && vendas[0].contrato === vendas[1].contrato,
    "Venda Brutas diferentes NÃO desdobram o contrato",
    vendas.map((venda) => venda.contrato).join(" x "),
  );
  diga(
    perto(vendas[0]?.vb, 1000) && perto(vendas[1]?.vb, 2000),
    "cada conexo ficou com a sua Venda Bruta",
    vendas.map((venda) => venda.vb).join(" / "),
  );
  diga(
    perto(vendas[0]?.bruto, 2000) && perto(vendas[1]?.bruto, 4000),
    "e com o seu Valor Bruto - R$",
    vendas.map((venda) => venda.bruto).join(" / "),
  );

  // `--manter` (1.4.21): deixa a carga na base. É como a CI dá ao teste de
  // paridade do RF007 conexos de verdade para comparar, num banco descartável.
  if (process.argv.includes("--manter")) {
    console.log("\nCarga mantida na base (--manter); o desfazer não foi exercitado.");
    return;
  }

  console.log("\nDesfazer da carga");
  const resultado = await desfazerImportacaoCompleta(importId);
  diga(
    rp.criadas > 0 && resultado.pessoas === Number(pessoasDaCarga),
    `apagou as ${pessoasDaCarga} pessoa(s) que a carga criou`,
    `${resultado.pessoas}`,
  );
  for (const tabela of TABELAS) {
    const contagem = await contar(tabela);
    diga(contagem === antes[tabela], `${tabela}: voltou a ${antes[tabela]}`, `${contagem}`);
  }
}

try {
  await main();
} catch (erro) {
  diga(
    false,
    "o teste quebrou",
    erro instanceof Error ? (erro.stack ?? erro.message) : String(erro),
  );
  await execute(`delete from conexos_import where id = @p0`, [importId]).catch(() => {});
} finally {
  await (await getPool()).close();
}
console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);
