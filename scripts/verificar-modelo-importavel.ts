/**
 * Prova que o MODELO gerado pelo "Exportar → Modelo em branco" realmente
 * importa — inclusive quando o usuário cola linhas ABAIXO da faixa formatada.
 *
 *   npx tsx --env-file=.env scripts/verificar-modelo-importavel.ts
 *
 * Por que este teste existe: o modelo traz 1.000 linhas formatadas, e a promessa
 * feita ao usuário é que isso é um ponto de partida, não um teto. A promessa se
 * apoia em dois fatos que precisam ser verificados, não assumidos:
 *
 *   1. a aba do modelo é protegida (só o cabeçalho e a linha técnica ficam
 *      BLOQUEADOS), e a abertura das linhas de dados é ESTILO DA COLUNA: o
 *      Excel o aplica a toda célula da coluna sem estilo próprio, então abaixo
 *      da linha 1.002 a coluna segue aberta. Desde a 1.1.8 as calculadas
 *      também ficam abertas, para colar a planilha de conferência do cliente
 *      (que as tem no meio) sem o Excel recusar; o que se cola nelas é
 *      ignorado na importação. Conferido lendo o arquivo gravado de volta;
 *   2. o importador mapeia colunas pela linha 2 técnica e lê o VALOR da célula,
 *      sem olhar formatação — então linha colada sem estilo entra igual.
 *
 * De quebra confere que as 1.000 linhas em branco não viram lixo no staging.
 *
 * Usa o banco (o staging é uma tabela) e limpa o que criou.
 */
import type ExcelJS from "exceljs";
import { writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  buildConexosWorkbook,
  colunasDoModelo,
  escreverWorkbook,
  type ExportCol,
} from "../src/lib/conexos/export-xlsx";
import { execute, query, getPool } from "../src/db/client";
import { lerPlanilhaParaStaging } from "../src/lib/conexos/import-streaming";
import { CAMPOS } from "../src/lib/conexos/import-atualizacao";

const IMPORT_ID = "ZZTEST-modelo";
const ARQUIVO = join(tmpdir(), "zztest-modelo.xlsx");
/** Bem além das 1.000 formatadas (que ocupam as linhas 3..1002). */
const LINHA_COLADA = 1500;

let falhas = 0;
const diga = (passou: boolean, texto: string, detalhe = "") => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}${passou ? "" : `  → ${detalhe}`}`);
  if (!passou) falhas++;
};

const visiveis: ExportCol[] = [
  { id: "produto", header: "Obra", getValue: () => "", type: "text", editable: true },
  { id: "participante", header: "Participante", getValue: () => "", type: "text", editable: true },
  {
    id: "origemDespesa",
    header: "Origem da Despesa",
    getValue: () => "",
    type: "enum",
    editable: true,
  },
  { id: "funcao", header: "Função", getValue: () => "", type: "enum", editable: true },
  // Uma calculada, para provar que ela NÃO chega ao modelo.
  { id: "dcOriginal", header: "D.C. Original", getValue: () => 0, type: "money", computed: true },
];
const todas: ExportCol[] = [
  ...visiveis,
  { id: "tipoObra", header: "Tipo de obra", getValue: () => "", type: "enum", editable: true },
];

async function limpar() {
  await execute(`delete from conexos_import_linhas where import_id = @p0`, [IMPORT_ID]);
  await execute(`delete from conexos_import where id = @p0`, [IMPORT_ID]);
}

async function main() {
  const cols = colunasDoModelo(visiveis, todas);
  const wb = await buildConexosWorkbook([], cols, "modelo");
  const ws = wb.getWorksheet("Conexos")!;
  // `buildConexosWorkbook` insere a coluna "id" na frente quando ela não vem na
  // lista — a posição real de cada coluna tem de sair da lista JÁ com ela.
  const efetivas = cols.some((col) => col.id === "id")
    ? cols
    : [{ id: "id" } as ExportCol, ...cols];
  const coluna = (id: string) => {
    const i = efetivas.findIndex((col) => col.id === id);
    if (i < 0) throw new Error(`coluna "${id}" não está no modelo`);
    return i + 1;
  };

  // Uma linha DENTRO da faixa formatada e outra MUITO além dela. A de baixo é
  // escrita sem estilo nenhum, que é exatamente o que um "colar" produz.
  const preencher = (linha: number, obra: string, origem: string) => {
    const linhaPlanilha = ws.getRow(linha);
    linhaPlanilha.getCell(coluna("produto")).value = obra;
    linhaPlanilha.getCell(coluna("participante")).value = "Fulano de Tal";
    linhaPlanilha.getCell(coluna("origemDespesa")).value = origem;
    linhaPlanilha.getCell(coluna("funcao")).value = "Roteirista";
    linhaPlanilha.getCell(coluna("tipoObra")).value = "Novela";
    linhaPlanilha.commit();
  };
  preencher(3, "Obra dentro da faixa", "Venda");
  preencher(LINHA_COLADA, "Obra colada abaixo", "Reexibição");

  writeFileSync(ARQUIVO, Buffer.from(await escreverWorkbook(wb)));

  // ── Bloqueio das calculadas, lido do ARQUIVO gravado ──────────────────────
  const ExcelJS = (await import("exceljs")).default;
  const lido = new ExcelJS.Workbook();
  await lido.xlsx.readFile(ARQUIVO);
  const wl = lido.getWorksheet("Conexos")!;
  const prot = (wl as unknown as { sheetProtection?: Record<string, unknown> }).sheetProtection;
  diga(!!prot?.sheet, "a aba do modelo é protegida", JSON.stringify(prot));
  diga(
    prot?.insertRows === true && prot?.formatCells === true,
    "…liberando inserir linhas e colar com formatação",
    JSON.stringify(prot),
  );
  const travada = (celula: { protection?: { locked?: boolean } }) =>
    celula.protection?.locked !== false;
  const colCalc = coluna("dcOriginal");
  const colEdit = coluna("produto");
  diga(
    !travada(wl.getRow(3).getCell(colCalc)),
    "célula da coluna calculada: liberada (1.1.8: colar não esbarra nela)",
  );
  diga(!travada(wl.getRow(3).getCell(colEdit)), "célula de coluna editável: liberada");
  diga(
    !travada(wl.getRow(3).getCell(coluna("id"))),
    "coluna ID do modelo: liberada (vazio = inclusão)",
  );
  // Abaixo da faixa formatada vale o estilo da COLUNA — é ele que o Excel usa.
  diga(
    !travada(wl.getColumn(colCalc).style) && !travada(wl.getColumn(colEdit).style),
    "abaixo das 1.000 linhas: calculada e editável seguem abertas",
    JSON.stringify([
      wl.getColumn(colCalc).style?.protection,
      wl.getColumn(colEdit).style?.protection,
    ]),
  );
  diga(
    travada(wl.getRow(1).getCell(colEdit)) && travada(wl.getRow(2).getCell(colEdit)),
    "cabeçalho e linha 2 técnica: bloqueados",
  );

  await limpar();
  await execute(`insert into conexos_import (id) values (@p0)`, [IMPORT_ID]);
  const res = await lerPlanilhaParaStaging(ARQUIVO, IMPORT_ID);

  diga(!res.erro, "o importador aceitou o modelo", res.erro ?? "");
  diga(res.campos.includes("id"), "linha 2 técnica presente (é por ela que o importador mapeia)");
  diga(res.campos.includes("dcOriginal"), "a coluna calculada viaja no modelo", res.campos.join());
  // O valor digitado numa calculada chega ao staging (é o texto cru da célula),
  // mas não tem para onde ir na aplicação: `CAMPOS` não a conhece. É essa
  // ausência que torna a coluna "não editável" — não a proteção do Excel.
  diga(
    !("dcOriginal" in CAMPOS),
    "e o que for digitado nela não tem campo de destino na importação",
  );

  const linhas = await query<{
    linha: number;
    produto: string | null;
    origem_despesa: string | null;
    conexo_id: string | null;
  }>(
    `select linha, produto, origem_despesa, conexo_id from conexos_import_linhas
      where import_id = @p0 order by linha`,
    [IMPORT_ID],
  );

  diga(
    linhas.length === 2,
    "só as 2 linhas preenchidas entraram — as 1.000 em branco foram ignoradas",
    `${linhas.length} linhas: ${linhas.map((linha) => linha.linha).join()}`,
  );
  diga(
    linhas[0]?.linha === 3 && linhas[0]?.produto === "Obra dentro da faixa",
    "linha dentro da faixa formatada foi lida",
    JSON.stringify(linhas[0]),
  );
  diga(
    linhas[1]?.linha === LINHA_COLADA && linhas[1]?.produto === "Obra colada abaixo",
    `linha ${LINHA_COLADA}, colada ABAIXO das 1.000 formatadas, foi lida`,
    JSON.stringify(linhas[1]),
  );
  diga(
    linhas[1]?.origem_despesa === "Reexibição",
    "a origem da linha colada chegou íntegra (decide Venda x Reexibição)",
    String(linhas[1]?.origem_despesa),
  );
  diga(
    linhas.every((linha) => linha.conexo_id === null),
    "as duas entraram como INCLUSÃO (sem id preenchido)",
  );

  // ── Ida e volta com DUAS abas ───────────────────────────────────────────────
  // Toda planilha com coluna calculada ganha a aba "Dicionário", e é aí que o
  // leitor em streaming do ExcelJS quebrava: ele monta a segunda aba antes de ter
  // lido `xl/workbook.xml`, que o ExcelJS grava por último, e estoura em
  // "Cannot read properties of undefined (reading 'sheets')". Ou seja: o arquivo
  // que o próprio sistema exporta não voltava para dentro dele.
  // `escreverWorkbook` passou a reordenar o zip; este teste é a trava.
  const wb2 = await buildConexosWorkbook([], cols, "dados");
  diga(wb2.worksheets.length === 2, "export de dados tem 2 abas (Conexos + Dicionário)");
  const ws2 = wb2.getWorksheet("Conexos")!;
  const l2 = ws2.getRow(3);
  l2.getCell(coluna("produto")).value = "Obra em arquivo de 2 abas";
  l2.getCell(coluna("origemDespesa")).value = "Venda";
  l2.commit();
  writeFileSync(ARQUIVO, Buffer.from(await escreverWorkbook(wb2)));

  const IMPORT_2 = `${IMPORT_ID}-2abas`;
  await execute(`delete from conexos_import_linhas where import_id = @p0`, [IMPORT_2]);
  await execute(`delete from conexos_import where id = @p0`, [IMPORT_2]);
  await execute(`insert into conexos_import (id) values (@p0)`, [IMPORT_2]);
  let erro2: string | undefined;
  try {
    erro2 = (await lerPlanilhaParaStaging(ARQUIVO, IMPORT_2)).erro;
  } catch (erro) {
    erro2 = (erro as Error).message;
  }
  diga(!erro2, "planilha de 2 abas é lida pelo importador", erro2 ?? "");
  const lidas = await query<{ produto: string | null }>(
    `select produto from conexos_import_linhas where import_id = @p0`,
    [IMPORT_2],
  );
  diga(
    lidas.length === 1 && lidas[0].produto === "Obra em arquivo de 2 abas",
    "e a linha da 1ª aba chegou ao staging",
    JSON.stringify(lidas),
  );
  await execute(`delete from conexos_import_linhas where import_id = @p0`, [IMPORT_2]);
  await execute(`delete from conexos_import where id = @p0`, [IMPORT_2]);

  // ── COMPATIBILIDADE: a planilha do FORMATO ANTIGO ainda entra ──────────────
  //
  // Esta é a conferência que protege o cliente. Até a 1.1.0 os ids técnicos
  // saíam na linha 2 e os rótulos na 1; da 1.1.1 em diante é o contrário, para
  // tirar os ids do alcance do filtro do Excel. Toda planilha que o cliente
  // exportou e guardou está no formato antigo — se o importador passasse a
  // exigir o novo, todas seriam recusadas no dia da atualização.
  //
  // Aqui o arquivo antigo é montado À MÃO, invertendo as duas primeiras linhas
  // de um export atual. Não dá para gerá-lo pelo exportador: ele só sabe
  // escrever o formato novo.
  const wbVelho = await buildConexosWorkbook([], cols, "dados");
  const wsVelho = wbVelho.getWorksheet("Conexos")!;
  const idsAgora = (wsVelho.getRow(1).values as ExcelJS.CellValue[]).slice(1);
  const rotulosAgora = (wsVelho.getRow(2).values as ExcelJS.CellValue[]).slice(1);
  // ⚠️ `row.values` LÊ com índice 1 (o 0 vem vazio) e ESCREVE com índice 0.
  // Passar o array do getter de volta ao setter desloca tudo uma coluna — e o
  // teste passava a medir um arquivo torto em vez do formato antigo.
  wsVelho.getRow(1).values = rotulosAgora;
  wsVelho.getRow(2).values = idsAgora;
  wsVelho.getRow(1).commit();
  wsVelho.getRow(2).commit();
  const lVelho = wsVelho.getRow(3);
  lVelho.getCell(coluna("produto")).value = "Obra em planilha do formato antigo";
  lVelho.getCell(coluna("origemDespesa")).value = "Venda";
  lVelho.commit();
  writeFileSync(ARQUIVO, Buffer.from(await escreverWorkbook(wbVelho)));

  const IMPORT_3 = `${IMPORT_ID}-formato-antigo`;
  await execute(`delete from conexos_import_linhas where import_id = @p0`, [IMPORT_3]);
  await execute(`delete from conexos_import where id = @p0`, [IMPORT_3]);
  await execute(`insert into conexos_import (id) values (@p0)`, [IMPORT_3]);
  let erro3: string | undefined;
  let campos3: string[] = [];
  try {
    const r3 = await lerPlanilhaParaStaging(ARQUIVO, IMPORT_3);
    erro3 = r3.erro;
    campos3 = r3.campos;
  } catch (erro) {
    erro3 = (erro as Error).message;
  }
  diga(!erro3, "planilha do FORMATO ANTIGO (ids na linha 2) continua sendo lida", erro3 ?? "");
  diga(campos3.includes("id"), "e o importador achou os ids onde eles estavam");
  const lidasVelho = await query<{ produto: string | null }>(
    `select produto from conexos_import_linhas where import_id = @p0`,
    [IMPORT_3],
  );
  diga(
    lidasVelho.length === 1 && lidasVelho[0].produto === "Obra em planilha do formato antigo",
    "e a linha dela chegou ao staging",
    JSON.stringify(lidasVelho),
  );
  await execute(`delete from conexos_import_linhas where import_id = @p0`, [IMPORT_3]);
  await execute(`delete from conexos_import where id = @p0`, [IMPORT_3]);
}

try {
  await main();
} finally {
  await limpar();
  try {
    unlinkSync(ARQUIVO);
  } catch {
    /* arquivo pode não ter chegado a existir */
  }
  await getPool().then((pool) => pool.close());
}

console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} verificação(ões) falharam.`);
process.exit(falhas === 0 ? 0 : 1);
