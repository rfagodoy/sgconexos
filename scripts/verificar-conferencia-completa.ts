/**
 * A conferência aponta TUDO de uma vez? (1.1.7)
 *
 *   SQLSERVER_DATABASE=sgconexos_teste \
 *     npx tsx --env-file=.env scripts/verificar-conferencia-completa.ts [--volume 50000]
 *
 * O cliente reclamou que a tela de validação mostrava UMA inconsistência por
 * importação: a função sem "Considerar" só aparecia no Aplicar (e com até 10
 * nomes), valor ilegível e coluna calculada só depois de aplicar, como
 * pendência, e a lista de inconsistências sumia quando havia bloqueio.
 *
 * O teste monta uma planilha com TODOS esses problemas juntos — duas funções
 * novas sem "Considerar", valor que não é número, data inválida, coluna
 * calculada preenchida e um ID repetido — roda a conferência UMA vez e confere
 * que cada um aparece, nas linhas certas, e na planilha de inconsistências.
 *
 * Confere também o filtro barato em T-SQL (`SQL_FILTROS_CERTOS`) contra as
 * funções de conversão da aplicação: célula que o SQL dá como certa tem de
 * converter no JS. Com `--volume N`, mede a conferência numa planilha de N
 * linhas (só o tempo; não regrida os ~25 s das 50 mil linhas da 1.1.6).
 *
 * Só usa o STAGING: nada é aplicado, e o staging criado é apagado no fim.
 */
import ExcelJS from "exceljs";
import { writeFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execute, getPool, query } from "../src/db/client";
import { lerPlanilhaParaStaging } from "../src/lib/conexos/import-streaming";
import { verificarAntesDeAplicar } from "../src/lib/conexos/import-preflight";
import { montarDadosInconsistencias } from "../src/lib/conexos/planilha-inconsistencias";
import { SQL_FILTROS_CERTOS } from "../src/lib/conexos/import-inconsistencias";
import { decimalDaPlanilha, parseDateISO } from "../src/lib/conexos/import";
import { escreverWorkbook } from "../src/lib/conexos/export-xlsx";

let falhas = 0;
const diga = (ok: boolean, descricao: string, det = "") => {
  if (!ok) falhas++;
  console.log(`${ok ? "  ✓" : "  ✗"} ${descricao}${det ? `  — ${det}` : ""}`);
};

const SUFIXO = Date.now().toString(36);
const FUNCAO_A = `Função Nova Verif A ${SUFIXO}`;
const FUNCAO_B = `Função Nova Verif B ${SUFIXO}`;
const FUNCAO_OK = `Função Nova Verif Ok ${SUFIXO}`;

const COLUNAS: Array<[string, string]> = [
  ["id", "ID"],
  ["produto", "Obra"],
  ["participante", "Participante"],
  ["origemDespesa", "Origem da Despesa"],
  ["funcao", "Função"],
  ["considerarFuncao", "Considerar função"],
  ["totalMediaAplicacaoPeriodo", "Total média aplicação período"],
  ["dataBaseAtualizacao", "Data base atualização"],
  ["totalPagarVenda", "Total a Pagar - Venda"],
];

type Linha = Partial<Record<string, string | number | null>>;

async function montar(linhas: Linha[], destino: string) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Conexos");
  ws.addRow(COLUNAS.map(([id]) => id));
  ws.addRow(COLUNAS.map(([, rotulo]) => rotulo));
  for (const linha of linhas) ws.addRow(COLUNAS.map(([id]) => linha[id] ?? null));
  await writeFile(destino, Buffer.from(await escreverWorkbook(wb)));
}

const criados: string[] = [];
async function lerParaStaging(caminho: string, nome: string) {
  const id = `imp-verif-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  await execute(
    `insert into conexos_import (id, arquivo_nome, status, usuario, usuario_nome)
     values (@p0, @p1, 'PRONTA', 'verificacao', 'verificar-conferencia-completa')`,
    [id, nome],
  );
  criados.push(id);
  const resultado = await lerPlanilhaParaStaging(caminho, id);
  if (resultado.erro) throw new Error(resultado.erro);
  return { id, total: resultado.totalLinhas };
}

try {
  // ── 1. O filtro barato nunca dá como certa uma célula que não converte ──
  console.log("\nFiltro T-SQL × conversão da aplicação:");
  const amostras = [
    "0",
    "1",
    "-5",
    "007",
    "12,5",
    "-12,5",
    "1,",
    ",5",
    "-,5",
    "-",
    ",",
    "1,2,3",
    "1-2",
    "--1",
    "1.234,56",
    "1²",
    "½",
    "１",
    "123456789012345678",
    "1234567890123456789",
    "-123456789012345678",
    "abc",
    "12a",
    " 12",
    "12 ",
    "1e5",
    "0,12345678901",
    "42290",
    "41938,95833",
    "2958465",
    "2958466",
    "999999",
    "1000000",
    "0",
    "00",
    "2020-02-28",
    "2020-02-31",
    "2020-13-01",
    "2020-00-10",
    "2020-01-00",
    "1999-12-28",
    "31/12/2020",
    "99/99/2020",
    "2020/01/01",
    "1.5",
    "1,5,",
    "٣",
  ];
  const classificados = await query<{ v: string; n: number; d: number }>(
    `select x.v,
            case when ${SQL_FILTROS_CERTOS.numero("x.v")} then 1 else 0 end as n,
            case when ${SQL_FILTROS_CERTOS.data("x.v")} then 1 else 0 end as d
       from (select ltrim(rtrim(value)) collate Latin1_General_BIN2 as v
               from openjson(@p0)) x`,
    [JSON.stringify(amostras)],
  );
  const errosN = classificados
    .filter((amostra) => amostra.n && decimalDaPlanilha(amostra.v.trim()) === null)
    .map((amostra) => amostra.v);
  const errosD = classificados
    .filter((amostra) => amostra.d && parseDateISO(amostra.v.trim()) === null)
    .map((amostra) => amostra.v);
  diga(errosN.length === 0, "todo número que o SQL dá como certo converte", errosN.join(" | "));
  diga(errosD.length === 0, "toda data que o SQL dá como certa converte", errosD.join(" | "));
  diga(
    classificados.filter((amostra) => amostra.n).length >= 6 &&
      classificados.filter((amostra) => amostra.d).length >= 4,
    "o filtro poupa o JS no caso comum",
    `${classificados.filter((amostra) => amostra.n).length} números, ${classificados.filter((amostra) => amostra.d).length} datas`,
  );

  // ── 2. Planilha com todos os problemas juntos ────────────────────────────
  const idRepetido = String(900_000_000 + Math.floor(Math.random() * 1_000_000));
  const [existe] = await query<{ n: number }>(`select count(*) as n from conexos where id = @p0`, [
    idRepetido,
  ]);
  if (existe.n) throw new Error(`id ${idRepetido} já existe; rode de novo`);

  const base = { produto: `Obra Verif ${SUFIXO}`, participante: `Pessoa Verif ${SUFIXO}` };
  const linhas: Linha[] = [
    // 3: função A nova sem considerar; número ilegível
    { ...base, origemDespesa: "Venda", funcao: FUNCAO_A, totalMediaAplicacaoPeriodo: "abc" },
    // 4: função B nova sem considerar; data inválida; calculada (número)
    {
      ...base,
      origemDespesa: "Venda",
      funcao: FUNCAO_B,
      dataBaseAtualizacao: "99/99/2020",
      totalPagarVenda: 123.45,
    },
    // 5 e 6: o mesmo ID duas vezes; a 6 traz a calculada como TEXTO (caminho JS)
    { ...base, id: idRepetido, origemDespesa: "Reexibição", funcao: FUNCAO_A },
    {
      ...base,
      id: idRepetido,
      origemDespesa: "Venda",
      funcao: FUNCAO_OK,
      considerarFuncao: "Elenco artístico",
      totalPagarVenda: "1.234,56",
      totalMediaAplicacaoPeriodo: "12x",
    },
    // 7: tudo certo, inclusive número e data em formato do Excel
    {
      ...base,
      origemDespesa: "Venda",
      funcao: FUNCAO_OK,
      totalMediaAplicacaoPeriodo: 1500.25,
      dataBaseAtualizacao: 42290,
    },
  ];
  const arq = join(tmpdir(), `conferencia-completa-${SUFIXO}.xlsx`);
  await montar(linhas, arq);
  const { id } = await lerParaStaging(arq, "conferencia-completa.xlsx");
  await unlink(arq).catch(() => {});

  console.log("\nConferência (uma passada só):");
  const pf = await verificarAntesDeAplicar(id);
  for (const textoBloqueio of pf.bloqueios) console.log(`  [BLOQUEIO] ${textoBloqueio}`);
  for (const it of pf.inconsistencias) {
    console.log(`  [${it.gravidade}] ${it.titulo}  (${it.linhas} linhas)`);
    for (const ocorrencia of it.valores ?? [])
      console.log(
        `       · ${ocorrencia.valor || "—"} | ${ocorrencia.linhas} | ${ocorrencia.exemplos.join(", ")}`,
      );
  }
  const item = (id: string) => pf.inconsistencias.find((i) => i.id === id);

  const bloqueio = pf.bloqueios.find((texto) => texto.includes("Considerar função"));
  diga(
    !!bloqueio && bloqueio.includes(FUNCAO_A) && bloqueio.includes(FUNCAO_B),
    "as DUAS funções novas sem Considerar viram bloqueio",
  );
  diga(!bloqueio?.includes(FUNCAO_OK), "a função nova COM Considerar não bloqueia");

  const fn = item("funcao-sem-considerar");
  diga(fn?.gravidade === "impede", "e aparecem na lista, como 'impede'", fn?.gravidade);
  diga(
    fn?.valores?.length === 2 &&
      fn.valores.find((ocorrencia) => ocorrencia.valor === FUNCAO_A)?.exemplos.join() === "3,5" &&
      fn.valores.find((ocorrencia) => ocorrencia.valor === FUNCAO_B)?.exemplos.join() === "4",
    "com as linhas de cada função (A: 3 e 5; B: 4)",
    JSON.stringify(fn?.valores),
  );
  diga(pf.inconsistencias[0]?.id === "funcao-sem-considerar", "o que impede vem primeiro");

  const num = item("ilegivel:totalMediaAplicacaoPeriodo");
  diga(
    !!num &&
      num.linhas === 2 &&
      num.valores
        ?.map((ocorrencia) => ocorrencia.valor)
        .sort()
        .join() === "12x,abc",
    "valor não numérico: linhas 3 e 6, com os valores",
    JSON.stringify(num?.valores),
  );
  const dt = item("ilegivel:dataBaseAtualizacao");
  diga(
    !!dt && dt.linhas === 1 && dt.valores?.[0]?.exemplos.join() === "4",
    "data inválida: linha 4",
    JSON.stringify(dt?.valores),
  );
  const calc = item("calculadas");
  diga(
    !!calc && calc.linhas === 2 && calc.valores?.[0]?.exemplos.join() === "4,6",
    "coluna calculada preenchida: linhas 4 (número) e 6 (texto)",
    JSON.stringify(calc?.valores),
  );
  const rep = item("id-repetido");
  diga(!!rep && rep.valores?.[0]?.exemplos.join() === "6", "ID repetido: linha 6");
  diga(
    !pf.inconsistencias.some((i) =>
      i.valores?.some((ocorrencia) => ocorrencia.exemplos.includes(7)),
    ),
    "a linha certa (7) não aparece em item nenhum",
  );

  console.log("\nPlanilha de inconsistências:");
  const dados = await montarDadosInconsistencias(id);
  const porLinha = new Map(dados.linhas.map((linha) => [linha.linha, linha]));
  diga(
    [3, 4, 5, 6].every((numero) => porLinha.has(numero)) && !porLinha.has(7),
    "traz as linhas 3 a 6, e não a 7",
    dados.linhas.map((linha) => linha.linha).join(","),
  );
  diga(
    !!porLinha.get(3)?.destacar.includes("funcao") &&
      !!porLinha.get(3)?.destacar.includes("totalMediaAplicacaoPeriodo") &&
      !!porLinha.get(4)?.destacar.includes("dataBaseAtualizacao"),
    "destaca as células de cada problema",
  );
  // 1.1.13: coluna calculada preenchida é "Nada a fazer" — fica só no Resumo.
  diga(
    !porLinha.get(4)?.destacar.includes("totalPagarVenda") &&
      !porLinha.get(6)?.destacar.includes("totalPagarVenda"),
    "não destaca a coluna calculada (nada a corrigir)",
  );
  diga(
    porLinha.get(3)?.problemas.every((problema) => / \(item \d+ do Resumo\)$/.test(problema)) ===
      true,
    "cada problema diz o item do Resumo",
    porLinha.get(3)?.problemas.join(" | "),
  );
  diga(
    dados.itens.some((i) => i.id === "funcao-sem-considerar") &&
      dados.itens.some((i) => i.id === "calculadas"),
    "o resumo da planilha traz os itens novos",
  );

  // ── 3. Volume (opcional) ──────────────────────────────────────────────────
  const iv = process.argv.indexOf("--volume");
  if (iv > 0) {
    const quantidade = Number(process.argv[iv + 1] ?? 50_000);
    console.log(`\nVolume: ${quantidade.toLocaleString("pt-BR")} linhas`);
    const muitas: Linha[] = Array.from({ length: quantidade }, (_, i) => ({
      produto: `Obra Vol ${SUFIXO} ${i % 300}`,
      participante: `Pessoa Vol ${SUFIXO} ${i % 5000}`,
      origemDespesa: i % 2 ? "Venda" : "Reexibição",
      funcao: FUNCAO_OK,
      considerarFuncao: "Elenco artístico",
      totalMediaAplicacaoPeriodo: i % 1000 === 0 ? "n/d" : i * 1.37,
      dataBaseAtualizacao: 42000 + (i % 900),
      totalPagarVenda: i % 10 === 0 ? i * 2.5 : null,
    }));
    const arqV = join(tmpdir(), `conferencia-volume-${SUFIXO}.xlsx`);
    await montar(muitas, arqV);
    const importacao = await lerParaStaging(arqV, "conferencia-volume.xlsx");
    await unlink(arqV).catch(() => {});
    const t0 = Date.now();
    const pv = await verificarAntesDeAplicar(importacao.id);
    const segundos = (Date.now() - t0) / 1000;
    console.log(`  conferência: ${segundos.toFixed(1)} s, ${pv.inconsistencias.length} item(ns)`);
    const t1 = Date.now();
    const dv = await montarDadosInconsistencias(importacao.id);
    console.log(
      `  planilha de inconsistências: ${((Date.now() - t1) / 1000).toFixed(1)} s, ` +
        `${dv.linhas.length.toLocaleString("pt-BR")} linha(s)`,
    );
    diga(
      pv.inconsistencias.find((i) => i.id === "ilegivel:totalMediaAplicacaoPeriodo")?.linhas ===
        Math.ceil(quantidade / 1000),
      "conta os valores ilegíveis no volume",
    );
    diga(
      pv.inconsistencias.find((i) => i.id === "calculadas")?.linhas === Math.ceil(quantidade / 10),
      "conta as calculadas no volume (sem a planilha, pela contagem do banco)",
      String(pv.inconsistencias.find((i) => i.id === "calculadas")?.linhas),
    );
  }
} finally {
  for (const id of criados) {
    await execute(`delete from conexos_import_pendencias where import_id = @p0`, [id]);
    await execute(`delete from conexos_import_linhas where import_id = @p0`, [id]);
    await execute(`delete from conexos_import where id = @p0`, [id]);
  }
  await (await getPool()).close();
}

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
