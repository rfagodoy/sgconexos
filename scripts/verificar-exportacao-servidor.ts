/**
 * Prova a exportação gerada no SERVIDOR (1.4.27).
 *
 *   npx tsx --env-file=.env scripts/verificar-exportacao-servidor.ts [--base-inteira]
 *
 * 1. Num recorte de algumas centenas de linhas (mais do que a amostra), compara
 *    o arquivo do servidor, célula a célula, com o que a exportação do
 *    navegador monta (`buildConexosWorkbook` + `escreverWorkbook`): valores,
 *    estilos, notas, filtro, proteção e a aba "Dicionário".
 * 2. Passa os dois arquivos pelo leitor da IMPORTAÇÃO e compara o que ele leu.
 * 3. Com `--base-inteira`, gera a planilha da base toda, mede tempo e memória e
 *    confere, pelo leitor em fluxo, que todas as linhas estão lá.
 *
 * Só lê a base; o que grava (linhas de leitura da importação) apaga no fim.
 */
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { readFile, rm, stat, writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execute, query, getPool } from "../src/db/client";
import { TIPO_DA_COLUNA } from "../src/lib/conexos/colunas-tipos";
import { FORMULAS } from "../src/lib/conexos/formulas-didaticas";
import { buildConexosWorkbook, escreverWorkbook } from "../src/lib/conexos/export-xlsx";
import {
  gravarPlanilhaConexos,
  sqlDaExportacao,
  LINHAS_DA_AMOSTRA,
  type ColunaPedida,
  type ConsultaDaGrade,
} from "../src/lib/conexos/exportacao-planilha";
import { codificarLinha, decodificarLinha, ordemDaLinha } from "../src/lib/conexos/pagina";
import { lerPlanilhaParaStaging } from "../src/lib/conexos/import-streaming";

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};
const pasta = await mkdtemp(join(tmpdir(), "sg-verificar-exportacao-"));
const SUFIXO = Date.now().toString(36);
const importacoes: string[] = [];

// Todas as colunas do catálogo, mais uma de usuário se houver.
const tipoPlanilha = (tipo: string): ColunaPedida["type"] =>
  tipo === "number" || tipo === "money" || tipo === "percent" || tipo === "date" || tipo === "enum"
    ? tipo
    : "text";
const colunas: ColunaPedida[] = Object.entries(TIPO_DA_COLUNA).map(([id, tipo], i) => ({
  id,
  header: `Coluna ${id}`,
  type: tipoPlanilha(tipo),
  computed: id in FORMULAS,
  editable: !(id in FORMULAS) && id !== "id" && i % 2 === 0,
}));
const [cf] = await query<{ chave: string }>(
  `select top 1 j.[key] as chave from conexos c cross apply openjson(c.custom_fields) j
    where c.custom_fields is not null and len(c.custom_fields) > 2`,
).catch(() => []);
if (cf)
  colunas.push({
    id: `cf:${cf.chave}`,
    header: `Usuário ${cf.chave}`,
    type: "text",
    editable: true,
  });

const [obra] = await query<{ nome: string; n: number }>(
  `select top 1 p.titulo as nome, count(*) as n from conexos c join produtos p on p.id = c.produto_id
    group by p.titulo having count(*) between ${LINHAS_DA_AMOSTRA + 100} and 3000 order by count(*)`,
).catch(() => []);

async function celulas(arquivo: Buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(arquivo as unknown as ArrayBuffer);
  return wb;
}
const vazio = (valor: unknown) => (valor == null || valor === "" ? null : valor);
const semLargura = (estilo: unknown) => JSON.stringify(estilo ?? {});

async function compararNoRecorte() {
  if (!obra) {
    diga(false, "achar uma obra com algumas centenas de conexos para o recorte");
    return;
  }
  const consulta: ConsultaDaGrade = {
    search: "",
    sort: { id: "participante", dir: "asc" },
    filters: { produto: { kind: "text", op: "equals", value: obra.nome } },
    customColTypes: {},
  };
  console.log(`\nRecorte: obra "${obra.nome}"`);
  const doServidor = join(pasta, "servidor.xlsx");
  let progresso = 0;
  const resultado = await gravarPlanilhaConexos({
    destino: doServidor,
    colunas,
    consulta,
    aoProgredir: (linhasGravadas) => (progresso = linhasGravadas),
  });

  // O mesmo que o navegador faz: todas as linhas, montadas pelo ExcelJS.
  const sql = await sqlDaExportacao(colunas, consulta);
  const brutas = await query<Record<string, unknown>>(sql.linhas, sql.params);
  const ordem = ordemDaLinha(sql.colIds);
  const linhas = brutas.map((bruta) => decodificarLinha(codificarLinha(bruta, ordem), sql.colIds));
  const cols = colunas.map((coluna) => ({
    ...coluna,
    getValue: coluna.id.startsWith("cf:")
      ? (linha: (typeof linhas)[number]) => linha._raw.customFields?.[coluna.id.slice(3)]
      : (linha: (typeof linhas)[number]) =>
          (linha as unknown as Record<string, unknown>)[coluna.id],
  }));
  const doNavegador = join(pasta, "navegador.xlsx");
  await writeFile(
    doNavegador,
    Buffer.from(await escreverWorkbook(await buildConexosWorkbook(linhas, cols, "dados"))),
  );
  diga(
    resultado.linhas === linhas.length &&
      progresso === resultado.linhas &&
      linhas.length > LINHAS_DA_AMOSTRA,
    `${resultado.linhas} linhas, mais do que a amostra de ${LINHAS_DA_AMOSTRA}`,
    `servidor ${resultado.linhas}, navegador ${linhas.length}, progresso ${progresso}`,
  );
  const datas = brutas.some((bruta) => Object.values(bruta).some((valor) => valor instanceof Date));
  diga(!datas, "nenhuma coluna chega do banco como objeto de data");

  const doServidorLido = await celulas(await readFile(doServidor));
  const doNavegadorLido = await celulas(await readFile(doNavegador));
  const wa = doServidorLido.getWorksheet("Conexos")!;
  const wb = doNavegadorLido.getWorksheet("Conexos")!;
  diga(
    wa.rowCount === wb.rowCount,
    "mesmo número de linhas na aba",
    `${wa.rowCount} x ${wb.rowCount}`,
  );
  let difValor = 0;
  let difEstilo = 0;
  let exemplo = "";
  for (let numLinha = 1; numLinha <= wb.rowCount; numLinha++) {
    for (let numColuna = 1; numColuna <= colunas.length; numColuna++) {
      const ca = wa.getRow(numLinha).getCell(numColuna);
      const cb = wb.getRow(numLinha).getCell(numColuna);
      if (JSON.stringify(vazio(ca.value)) !== JSON.stringify(vazio(cb.value))) {
        difValor++;
        exemplo ||= `${ca.address}: ${JSON.stringify(ca.value)} x ${JSON.stringify(cb.value)}`;
      }
      if (semLargura(ca.style) !== semLargura(cb.style)) {
        difEstilo++;
        exemplo ||= `${ca.address}: ${semLargura(ca.style)} x ${semLargura(cb.style)}`;
      }
    }
  }
  diga(difValor === 0, "todas as células com o mesmo valor", `${difValor} diferentes; ${exemplo}`);
  diga(
    difEstilo === 0,
    "todas as células com o mesmo estilo",
    `${difEstilo} diferentes; ${exemplo}`,
  );
  const notas = (aba: ExcelJS.Worksheet) =>
    JSON.stringify(colunas.map((_c, i) => aba.getRow(2).getCell(i + 1).note ?? null));
  diga(notas(wa) === notas(wb), "mesmas notas no cabeçalho");
  diga(
    wa.getRow(1).hidden === true && wa.getRow(3).height === wb.getRow(3).height,
    "linha 1 oculta e altura das linhas igual",
  );
  const ultima = `${wa.rowCount}`;
  diga(
    JSON.stringify(wa.autoFilter) === JSON.stringify(wb.autoFilter),
    `filtro do cabeçalho até a linha ${ultima}`,
    `${JSON.stringify(wa.autoFilter)} x ${JSON.stringify(wb.autoFilter)}`,
  );
  const semSal = (aba: ExcelJS.Worksheet) =>
    JSON.stringify({ ...(aba as unknown as { sheetProtection: object }).sheetProtection });
  diga(semSal(wa) === semSal(wb), "mesma proteção da aba", `${semSal(wa)} x ${semSal(wb)}`);
  diga(JSON.stringify(wa.views) === JSON.stringify(wb.views), "mesmo congelamento do cabeçalho");
  const dic = (livro: ExcelJS.Workbook) => {
    const dicionario = livro.getWorksheet("Dicionário");
    const out: unknown[] = [];
    dicionario?.eachRow((row) => out.push(row.values));
    return JSON.stringify(out);
  };
  diga(
    dic(doServidorLido) === dic(doNavegadorLido) && dic(doServidorLido).length > 10,
    'mesma aba "Dicionário"',
  );

  const zip = await JSZip.loadAsync(await readFile(doServidor));
  const nomes = Object.keys(zip.files);
  diga(
    nomes.indexOf("xl/workbook.xml") < nomes.indexOf("xl/worksheets/sheet1.xml") &&
      nomes.indexOf("xl/sharedStrings.xml") < nomes.indexOf("xl/worksheets/sheet1.xml"),
    "workbook.xml e a tabela de textos vêm antes das abas (a importação depende disso)",
  );

  console.log("\nO leitor da importação lê os dois arquivos do mesmo jeito");
  const lido: string[] = [];
  for (const [rotulo, arquivo] of [
    ["servidor", doServidor],
    ["navegador", doNavegador],
  ] as const) {
    const id = `imp-exp-${rotulo}-${SUFIXO}`;
    importacoes.push(id);
    await execute(
      `insert into conexos_import (id, arquivo_nome, status) values (@p0, @p1, 'LENDO')`,
      [id, `${rotulo}.xlsx`],
    );
    const leitura = await lerPlanilhaParaStaging(arquivo, id);
    if (leitura.erro) diga(false, `leitura do arquivo do ${rotulo}`, leitura.erro);
    const staging = await query<Record<string, unknown>>(
      `select * from conexos_import_linhas where import_id = @p0 order by linha`,
      [id],
    );
    lido.push(JSON.stringify(staging.map(({ import_id: _i, ...resto }) => resto)));
    if (rotulo === "servidor")
      diga(
        staging.length === resultado.linhas,
        `${staging.length} linhas lidas`,
        `eram ${resultado.linhas}`,
      );
  }
  diga(lido[0] === lido[1] && lido[0].length > 100, "o que foi lido é idêntico");
}

async function baseInteira() {
  const [{ n }] = await query<{ n: number }>(`select count(*) as n from conexos`);
  console.log(
    `\nBase inteira: ${Number(n).toLocaleString("pt-BR")} conexos, ${colunas.length} colunas`,
  );
  const destino = join(pasta, "inteira.xlsx");
  let pico = 0;
  let maiorPausa = 0;
  let ultimo = performance.now();
  const relogio = setInterval(() => {
    const agora = performance.now();
    maiorPausa = Math.max(maiorPausa, agora - ultimo - 100);
    ultimo = agora;
    pico = Math.max(pico, process.memoryUsage().rss);
  }, 100);
  const inicioGeracao = performance.now();
  const resultado = await gravarPlanilhaConexos({
    destino,
    colunas,
    consulta: { search: "", sort: null, filters: {}, customColTypes: {} },
  });
  clearInterval(relogio);
  const seg = (performance.now() - inicioGeracao) / 1000;
  const mb = (await stat(destino)).size / 1048576;
  console.log(
    `  ${seg.toFixed(1)} s, arquivo de ${mb.toFixed(1)} MB, pico de memória ${(pico / 1048576).toFixed(0)} MB, ` +
      `maior pausa do servidor ${maiorPausa.toFixed(0)} ms`,
  );
  diga(resultado.linhas === Number(n), "todas as linhas gravadas", `${resultado.linhas} de ${n}`);
  diga(pico < 1500 * 1048576, "memória abaixo de 1,5 GB");

  const leitor = new ExcelJS.stream.xlsx.WorkbookReader(destino, {
    entries: "emit",
    sharedStrings: "cache",
    styles: "ignore",
    worksheets: "emit",
  });
  let lidas = 0;
  let ultimoId: unknown = null;
  for await (const aba of leitor) {
    if ((aba as unknown as { name: string }).name !== "Conexos") continue;
    for await (const linha of aba) {
      lidas++;
      ultimoId = linha.getCell(1).value;
    }
  }
  diga(
    lidas === resultado.linhas + 2,
    "o leitor em fluxo lê todas as linhas",
    `${lidas} de ${resultado.linhas + 2}`,
  );
  diga(
    typeof ultimoId === "string" && ultimoId.length > 5,
    "a última linha tem ID",
    String(ultimoId),
  );
  console.log(`  arquivo: ${destino}`);

  console.log("");
  console.log("Cancelar no meio");
  const cancelar = new AbortController();
  const outro = join(pasta, "cancelada.xlsx");
  const inicio = performance.now();
  setTimeout(() => cancelar.abort(), 4000);
  const fim = await gravarPlanilhaConexos({
    destino: outro,
    colunas,
    consulta: { search: "", sort: null, filters: {}, customColTypes: {} },
    sinal: cancelar.signal,
  }).then(
    () => "terminou",
    (erro: unknown) => (erro instanceof Error ? erro.message : String(erro)),
  );
  const levou = (performance.now() - inicio) / 1000;
  diga(fim !== "terminou" && levou < 10, `a geração para (${levou.toFixed(1)} s)`, fim);
  await new Promise((resolver) => setTimeout(resolver, 1500));
  const rodando = await query<{ n: number }>(
    `select count(*) as n from sys.dm_exec_requests r cross apply sys.dm_exec_sql_text(r.sql_handle) t
      where r.session_id <> @@spid and t.text like '%from conexos c%' and t.text not like '%dm_exec_requests%'`,
  );
  diga(
    Number(rodando[0].n) === 0,
    "e a consulta deixa de rodar no banco",
    `${rodando[0].n} rodando`,
  );
  diga(
    await rm(outro).then(
      () => true,
      () => false,
    ),
    "o arquivo incompleto pode ser apagado",
  );
}

try {
  await compararNoRecorte();
  if (process.argv.includes("--base-inteira")) await baseInteira();
} catch (erro) {
  diga(
    false,
    "o roteiro quebrou",
    erro instanceof Error ? (erro.stack ?? erro.message) : String(erro),
  );
} finally {
  for (const id of importacoes) {
    await execute(`delete from conexos_import_pendencias where import_id = @p0`, [id]).catch(
      () => {},
    );
    await execute(`delete from conexos_import_linhas where import_id = @p0`, [id]).catch(() => {});
    await execute(`delete from conexos_import where id = @p0`, [id]).catch(() => {});
  }
  if (!process.argv.includes("--manter"))
    await rm(pasta, { recursive: true, force: true }).catch(() => {});
  await (await getPool()).close();
}
console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);
