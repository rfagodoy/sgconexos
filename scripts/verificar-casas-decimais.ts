/**
 * Números com 10 casas, exatos do começo ao fim — e sem multiplicar por 1.000.
 *
 *   npx tsx --env-file=.env scripts/verificar-casas-decimais.ts
 *
 * Três fatos, todos da 1.1.5:
 *
 *   1. O DEFEITO DO ×1.000. A leitura transformava a célula NUMÉRICA em texto
 *      com `String(v)` — "2.125" — e depois lia esse texto no formato
 *      brasileiro, em que ponto seguido de três dígitos é separador de milhar:
 *      2,125 virava 2.125 e 0,015 virava 15. Pegava todo número cuja parte
 *      decimal terminava em exatamente 3 casas.
 *   2. O LIMITE DE 10 CASAS. O que vier além é arredondado, e a conferência
 *      avisa quantas células foram arredondadas, com um exemplo. Ruído binário
 *      do Excel (0,1 + 0,2 = 0,30000000000000004) NÃO conta como arredondado.
 *   3. DECIMAL(28,10) EXATO (migração 019). 1.234.567,1234567891 tem 17
 *      dígitos, dois a mais que o `number` do JavaScript: ele tem de atravessar
 *      a gravação em massa, a gravação campo a campo e a leitura sem perder o
 *      último — e um número lido e devolvido sem mudar não pode arredondá-lo.
 *
 * Monta uma planilha com células numéricas, de fórmula e de texto, passa pelo
 * MESMO leitor da tela (`lerPlanilhaParaStaging`) e pela mesma conferência
 * (`verificarAntesDeAplicar`). Usa o banco (o staging é tabela) e limpa o que
 * criou.
 */
import ExcelJS from "exceljs";
import { writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { bulkInsertRows, execute, query, getPool } from "../src/db/client";
import { lerPlanilhaParaStaging } from "../src/lib/conexos/import-streaming";
import { verificarAntesDeAplicar } from "../src/lib/conexos/import-preflight";
import { escreverWorkbook } from "../src/lib/conexos/export-xlsx";
import {
  decimalDaPlanilha,
  parseNumberBR,
  numeroDaPlanilhaParaTexto,
  temMaisCasasQueOLimite,
  textoTemMaisCasasQueOLimite,
} from "../src/lib/conexos/import";
import { decimalDoBanco } from "../src/lib/decimal";
import { atribuirDecimal, lerDecimal, paramDecimal } from "../src/lib/decimal-sql";

const IMPORT_ID = "ZZTEST-casas-decimais";
const ARQUIVO = join(tmpdir(), "zztest-casas-decimais.xlsx");

let falhas = 0;
const diga = (passou: boolean, texto: string, detalhe = "") => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}${passou ? "" : `  → ${detalhe}`}`);
  if (!passou) falhas++;
};

/** Célula numérica → texto do staging → número, como a importação faz. */
const idaEVolta = (numero: number) => parseNumberBR(numeroDaPlanilhaParaTexto(numero));

async function limpar() {
  await execute(`delete from conexos_import_linhas where import_id = @p0`, [IMPORT_ID]);
  await execute(`delete from conexos_import_pendencias where import_id = @p0`, [IMPORT_ID]);
  await execute(`delete from conexos_import where id = @p0`, [IMPORT_ID]);
}

async function conversao() {
  console.log("=== conversão (sem banco) ===\n");
  const casos: Array<[number, number]> = [
    [2.125, 2.125],
    [0.015, 0.015],
    [0.001, 0.001],
    [1234.125, 1234.125],
    [0.1234567891, 0.1234567891],
    [12345.1234567891, 12345.1234567891],
    [0.12345678901, 0.123456789],
    [0.12345678906, 0.1234567891],
    [-0.015, -0.015],
    [-2.00000000005, -2.0000000001],
    [1500, 1500],
    [0.0000000001, 0.0000000001],
  ];
  for (const [entrada, esperado] of casos) {
    const obtido = idaEVolta(entrada);
    diga(obtido === esperado, `célula ${entrada} → ${esperado}`, String(obtido));
  }
  diga(
    idaEVolta(0.1 + 0.2) === 0.3 && !temMaisCasasQueOLimite(0.1 + 0.2),
    "0,1 + 0,2 (ruído binário) vira 0,3 e NÃO conta como arredondado",
  );
  diga(temMaisCasasQueOLimite(0.12345678901), "0,12345678901 conta como arredondado");
  diga(!temMaisCasasQueOLimite(0.1234567891), "0,1234567891 (10 casas) não conta");
  // Texto digitado no formato brasileiro continua sendo lido como sempre.
  diga(parseNumberBR("1.234,56") === 1234.56, 'texto "1.234,56" → 1234,56');
  diga(parseNumberBR("1.234") === 1234, 'texto "1.234" → 1234 (milhar, como sempre)');
  diga(parseNumberBR("0,015") === 0.015, 'texto "0,015" → 0,015');
  diga(parseNumberBR("0,12345678906") === 0.1234567891, 'texto "0,12345678906" → 0,1234567891');
  diga(
    decimalDaPlanilha("1.234.567,1234567891") === "1234567.1234567891",
    'texto "1.234.567,1234567891" → exato, com os 17 dígitos',
  );
  diga(
    decimalDaPlanilha("1234567890123456789") === null,
    "19 dígitos antes da vírgula não cabem no DECIMAL(28,10) → recusado",
  );
  diga(
    textoTemMaisCasasQueOLimite("0,12345678901"),
    'texto "0,12345678901" conta como arredondado',
  );
  diga(!textoTemMaisCasasQueOLimite("0,1234567891"), 'texto "0,1234567891" não conta');
  diga(
    !textoTemMaisCasasQueOLimite("12.345.678/0001-90"),
    "CNPJ em texto não é confundido com número",
  );
}

async function staging() {
  console.log("\n=== leitura da planilha para o staging ===\n");
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Conexos");
  ws.addRow([
    "id",
    "produto",
    "origemDespesa",
    "totalPagoElenco",
    "contratoVendaPercVenda",
    "observacoes",
  ]);
  ws.addRow(["ID", "Obra", "Origem", "Total pago", "% Venda", "Obs"]);
  ws.addRow(["", "Obra A", "Venda", 2.125, 0.015, "texto"]);
  ws.addRow(["", "Obra B", "Venda", 0.12345678901, { formula: "1/8", result: 0.125 }, "x"]);
  ws.addRow(["", "Obra C", "Venda", "0,12345678901", 0.1 + 0.2, "y"]);
  ws.addRow(["", "Obra D", "Venda", "1.234.567,1234567891", 1500, "1.5"]);
  writeFileSync(ARQUIVO, Buffer.from(await escreverWorkbook(wb)));

  await limpar();
  await execute(`insert into conexos_import (id) values (@p0)`, [IMPORT_ID]);
  const res = await lerPlanilhaParaStaging(ARQUIVO, IMPORT_ID);
  diga(!res.erro && res.totalLinhas === 4, "a planilha foi lida (4 linhas)", res.erro ?? "");

  const linhas = await query<{ linha: number; celulas: string }>(
    `select linha, celulas from conexos_import_linhas where import_id = @p0 order by linha`,
    [IMPORT_ID],
  );
  const cel = (linha: number, campo: string) => {
    const registro = linhas.find((item) => item.linha === linha);
    return registro ? (JSON.parse(registro.celulas) as Record<string, string>)[campo] : undefined;
  };
  const num = (linha: number, campo: string) => parseNumberBR(cel(linha, campo) ?? "");

  diga(num(3, "totalPagoElenco") === 2.125, "2,125 chega como 2,125 (era 2.125)");
  diga(num(3, "contratoVendaPercVenda") === 0.015, "0,015 chega como 0,015 (era 15)");
  diga(
    num(4, "totalPagoElenco") === 0.123456789,
    "0,12345678901 é arredondado para 0,123456789",
    cel(4, "totalPagoElenco"),
  );
  diga(num(4, "contratoVendaPercVenda") === 0.125, "fórmula =1/8 chega como 0,125 (era 125)");
  diga(
    num(5, "totalPagoElenco") === 0.123456789,
    'texto "0,12345678901" é arredondado',
    cel(5, "totalPagoElenco"),
  );
  diga(num(5, "contratoVendaPercVenda") === 0.3, "0,1 + 0,2 chega como 0,3");
  diga(
    decimalDaPlanilha(cel(6, "totalPagoElenco") ?? "") === "1234567.1234567891",
    "texto 1.234.567,1234567891 chega inteiro ao staging (17 dígitos)",
    cel(6, "totalPagoElenco"),
  );
  diga(num(6, "contratoVendaPercVenda") === 1500, "1500 chega como 1500");
  diga(cel(6, "observacoes") === "1.5", "texto de célula de texto fica como foi digitado");

  console.log("\n=== aviso na conferência ===\n");
  const [cab] = await query<{ n: number | null; exemplo: string | null }>(
    `select casas_arredondadas as n, casas_arredondadas_exemplo as exemplo
       from conexos_import where id = @p0`,
    [IMPORT_ID],
  );
  diga(cab?.n === 2, "2 células contadas como arredondadas (numérica e texto)", String(cab?.n));
  diga(
    !!cab?.exemplo?.includes("linha 4") && !!cab?.exemplo?.includes("0,123456789"),
    "o exemplo aponta a primeira: linha 4, com o valor arredondado",
    String(cab?.exemplo),
  );
  const pf = await verificarAntesDeAplicar(IMPORT_ID);
  const aviso = pf.avisos.find((texto) => texto.includes("casas decimais"));
  diga(!!aviso, "a conferência mostra o aviso", pf.avisos.join(" | "));
  if (aviso) console.log(`    “${aviso}”`);
  diga(pf.bloqueios.length === 0, "e o aviso não bloqueia a importação", pf.bloqueios.join(" | "));

  await limpar();
  unlinkSync(ARQUIVO);
}

async function banco() {
  console.log("\n=== DECIMAL(28,10) exato no banco ===\n");
  // Tabela de rascunho com o MESMO tipo das colunas reais: prova os três
  // blocos que o sistema usa — bulk, atribuição campo a campo e leitura.
  await execute(
    `if object_id('zz_teste_decimal') is not null drop table zz_teste_decimal;
     create table zz_teste_decimal (id int not null, v decimal(28,10) null)`,
  );
  try {
    const EXATO = "1234567.1234567891";
    const ler = async (id: number) =>
      (
        await query<{ v: string | null }>(
          `select ${lerDecimal("v")} as v from zz_teste_decimal where id = @p0`,
          [id],
        )
      )[0]?.v ?? null;
    const lerNorm = async (id: number) => {
      const valor = await ler(id);
      return valor == null ? valor : decimalDoBanco(valor);
    };
    const gravar = (id: number, valor: unknown) =>
      execute(`update zz_teste_decimal set ${atribuirDecimal("v", "@p1", valor)} where id = @p0`, [
        id,
        paramDecimal(valor),
      ]);

    await bulkInsertRows(
      "zz_teste_decimal",
      [
        { name: "id", type: "int", nullable: false },
        { name: "v", type: "float" },
      ],
      [
        [1, EXATO],
        [2, 0.1 + 0.2],
        [3, null],
        [4, "999999999999999999.9999999999"],
      ],
    );
    diga(
      (await lerNorm(1)) === EXATO,
      "bulk grava texto de 17 dígitos exato",
      String(await ler(1)),
    );
    diga((await lerNorm(2)) === "0.3", "bulk de número com ruído grava 0,3", String(await ler(2)));
    diga((await ler(3)) === null, "bulk de nulo grava nulo");
    diga(
      (await lerNorm(4)) === "999999999999999999.9999999999",
      "o maior valor do DECIMAL(28,10) cabe",
      String(await ler(4)),
    );

    // Lido como NÚMERO (como o driver entrega) e devolvido sem mudar.
    const [comoNumero] = await query<{ v: number }>(`select v from zz_teste_decimal where id = 1`);
    diga(
      String(comoNumero.v) !== EXATO,
      "o driver, lendo como número, perde o último dígito (é o problema)",
      String(comoNumero.v),
    );
    await gravar(1, comoNumero.v);
    diga((await lerNorm(1)) === EXATO, "número lido e devolvido sem mudar mantém o exato");

    await gravar(1, 1234567.5);
    diga((await lerNorm(1)) === "1234567.5", "número diferente grava", String(await ler(1)));

    await gravar(1, "7654321.9876543219");
    diga(
      (await lerNorm(1)) === "7654321.9876543219",
      "texto exato grava exato",
      String(await ler(1)),
    );
    // Difere só no 17º dígito: a guarda é só para NÚMERO, texto sempre grava.
    await gravar(1, "7654321.9876543218");
    diga(
      (await lerNorm(1)) === "7654321.9876543218",
      "texto que muda só o 17º dígito também grava",
      String(await ler(1)),
    );
    await gravar(1, null);
    diga((await ler(1)) === null, "nulo limpa o valor");
  } finally {
    await execute(`drop table zz_teste_decimal`);
  }
}

try {
  await conversao();
  await staging();
  await banco();
} finally {
  await (await getPool()).close();
}
console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
