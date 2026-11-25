/**
 * Contrato de venda AVULSO (1.4.9) e a Taxa de Conversão com 16 casas.
 *
 *   npx tsx --env-file=.env scripts/verificar-contrato-avulso.ts
 *
 * Linha de VENDA sem Instrumento de Licenciamento perdia o Cliente: sem
 * instrumento não havia contrato de venda, e o Cliente é parte dele (62
 * conexos de "13044 - YSU TV CANAL CUATRO" na carga de 21/10/2026). Agora a
 * carga cria um contrato de venda sem instrumento, um por obra + Cliente, só
 * para guardá-lo. A reexibição continua sem Cliente. E a taxa de 14 casas do
 * SharePoint entra inteira (R$ 0,89 de diferença na mesma carga).
 *
 * Monta uma planilha pequena, roda a carga inteira (leitura → staging →
 * etapas), confere e DESFAZ pela função de produção.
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
const importId = `imp-av-${SUFIXO}`;
let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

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
const OBRA = `Venda AV E2E ${SUFIXO}`;
const OBRA_REEX = `Reex AV E2E ${SUFIXO}`;
const CLIENTE_A = `Cliente AV A ${SUFIXO}`;
const CLIENTE_B = `Cliente AV B ${SUFIXO}`;
/** A taxa do conexo 109584, como o SharePoint a guarda (NÚMERO do Excel). */
const TAXA = 4.17961224375275;

type Linha = Record<string, string | number>;
const venda = (participante: string, contratante?: string): Linha => ({
  tipoObra: "Novela",
  produto: OBRA,
  participante,
  funcao: "Ator",
  origemDespesa: "Venda",
  situacao: "Em aberto",
  ...(contratante ? { contratante } : {}),
  contratoVendaVendaBruta: "1.000,00",
  contratoVendaPercVenda: "10",
});
const LINHAS: Linha[] = [
  // Duas linhas da mesma venda (obra + Cliente): UM contrato avulso.
  { ...venda(`Ator A1 ${SUFIXO}`, CLIENTE_A), contratoVendaTaxaConversao: TAXA },
  venda(`Ator A2 ${SUFIXO}`, CLIENTE_A),
  // Outro Cliente na mesma obra: outro contrato.
  venda(`Ator B ${SUFIXO}`, CLIENTE_B),
  // Venda sem Cliente: nada a guardar, nenhum contrato.
  venda(`Ator Sem ${SUFIXO}`),
  // Reexibição com Cliente: continua sem contrato de venda.
  {
    tipoObra: "Novela",
    produto: OBRA_REEX,
    participante: `Ator Reex ${SUFIXO}`,
    funcao: "Ator",
    origemDespesa: "Reexibição",
    situacao: "Em aberto",
    dataReexibicao: "07/03/2025",
    contratante: `Cliente AV Reex ${SUFIXO}`,
  },
];

async function planilha(): Promise<string> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Conexos");
  ws.addRow(COLS.map(([id]) => id));
  ws.addRow(COLS.map(([, rotulo]) => rotulo));
  for (const linha of LINHAS) ws.addRow(COLS.map(([id]) => linha[id] ?? null));
  const arquivo = join(tmpdir(), `carga-contrato-avulso-${SUFIXO}.xlsx`);
  await writeFile(arquivo, Buffer.from(await escreverWorkbook(wb)));
  return arquivo;
}

const contar = async (tabela: string) =>
  Number((await query<{ n: number }>(`select count(*) as n from ${tabela}`))[0].n);
const TABELAS = [
  "conexos",
  "pessoas",
  "produtos",
  "contratos",
  "contrato_partes",
  "licenciamentos",
];

async function main() {
  const antes: Record<string, number> = {};
  for (const tabela of TABELAS) antes[tabela] = await contar(tabela);

  await execute(
    `insert into conexos_import (id, arquivo_nome, status) values (@p0, 'contrato-avulso.xlsx', 'LENDO')`,
    [importId],
  );
  const leitura = await lerPlanilhaParaStaging(await planilha(), importId);
  if (leitura.erro) throw new Error(`leitura: ${leitura.erro}`);
  await aplicarLookups(importId);
  await aplicarPessoas(importId);
  await aplicarContratos(importId);
  await aplicarProdutos(importId);
  const rx = await aplicarConexos(importId);
  const novos = await query<{ valor: string }>(
    `select valor from conexos_import_mapa where import_id = @p0 and tipo = 'conexoNovo'`,
    [importId],
  );
  await recalcularConexos({ tipo: "conexos", ids: novos.map((novo) => novo.valor) });
  diga(rx.criados === LINHAS.length, "um conexo por linha", `${rx.criados}`);

  const conexos = await query<{
    participante: string;
    contrato: string | null;
    numero: string | null;
    instrumento: string | null;
    cliente: string | null;
    taxa: string | null;
    bruto: number | null;
  }>(
    `select pe.nome as participante, cv.id as contrato, cv.numero_contrato as numero,
            cv.instrumento_licenciamento as instrumento,
            (select cp.nome from contrato_partes p join pessoas cp on cp.id = p.pessoa_id
              where p.contrato_id = cv.id and p.papel = 'CONTRATANTE') as cliente,
            convert(varchar(50), c.taxa_conversao) as taxa, c.calc_valor_bruto as bruto
       from conexos c
       join pessoas pe on pe.id = c.pessoa_id
       left join licenciamentos lic on lic.id = c.licenciamento_id
       left join contratos cv on cv.id = lic.contrato_id
      where c.id in (select valor from conexos_import_mapa
                      where import_id = @p0 and tipo = 'conexoNovo')`,
    [importId],
  );
  const de = (prefixo: string) => conexos.find((conexo) => conexo.participante.startsWith(prefixo));
  const a1 = de("Ator A1");
  const a2 = de("Ator A2");
  const atorB = de("Ator B");
  const sem = de("Ator Sem");
  const reex = de("Ator Reex");

  console.log("\nVenda sem Instrumento, com Cliente");
  diga(
    !!a1?.contrato && a1.contrato === a2?.contrato,
    "a mesma venda vira UM contrato avulso",
    `${a1?.contrato} x ${a2?.contrato}`,
  );
  diga(
    a1?.cliente === CLIENTE_A && a2?.cliente === CLIENTE_A,
    "o Cliente ficou no contrato",
    `${a1?.cliente} / ${a2?.cliente}`,
  );
  diga(
    a1?.instrumento == null && a1?.numero === "",
    "sem instrumento e sem número",
    `${a1?.instrumento} / ${a1?.numero}`,
  );
  diga(
    !!atorB?.contrato && atorB.contrato !== a1?.contrato && atorB.cliente === CLIENTE_B,
    "outro Cliente, outro contrato",
    `${atorB?.contrato} ${atorB?.cliente}`,
  );
  const [{ n: partes }] = await query<{ n: number }>(
    `select count(*) as n from contrato_partes where contrato_id = @p0`,
    [a1?.contrato ?? ""],
  );
  diga(Number(partes) === 1, "o contrato avulso só tem o Cliente como parte", `${partes}`);

  console.log("\nSem Cliente, e reexibição");
  diga(!!sem && !sem.contrato, "venda sem Cliente não cria contrato", `${sem?.contrato}`);
  diga(
    !!reex && !reex.contrato,
    "reexibição com Cliente não cria contrato de venda",
    `${reex?.contrato}`,
  );

  console.log("\nTaxa de Conversão com 16 casas");
  diga(a1?.taxa === "4.1796122437527500", "a taxa de 14 casas entrou inteira", `${a1?.taxa}`);
  diga(
    a1?.bruto != null && Math.abs(Number(a1.bruto) - 4179.61224375275) < 1e-6,
    "o Valor Bruto - R$ é Venda Bruta × taxa cheia",
    `${a1?.bruto}`,
  );

  console.log("\nDesfazer da carga");
  await desfazerImportacaoCompleta(importId);
  for (const tabela of TABELAS) {
    const quantidade = await contar(tabela);
    diga(quantidade === antes[tabela], `${tabela}: voltou a ${antes[tabela]}`, `${quantidade}`);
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
