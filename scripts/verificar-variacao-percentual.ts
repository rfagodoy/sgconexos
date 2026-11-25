/**
 * A Variação vem da planilha em PERCENTUAL? (1.1.12)
 *
 *   SQLSERVER_DATABASE=sgconexos_teste \
 *     npx tsx --env-file=.env scripts/verificar-variacao-percentual.ts
 *
 * Até a 1.1.11 a coluna Variação da planilha era a FRAÇÃO (0,0232 = 2,32%). O
 * cliente digitava o percentual que a grade mostra (2,32) e o valor entrava
 * 100 vezes maior. A partir da 1.1.12 a planilha traz o percentual, como a
 * grade e como os outros percentuais; o banco continua guardando a fração.
 *
 * Confere, de ponta a ponta no banco:
 *   1. inclusão: 2,32 (número), "8,06558" (texto) e -0,5 gravam 0,0232,
 *      0,0806558 e -0,005; célula vazia continua vazia;
 *   2. atualização: a mesma linha reimportada com o ID e 20,71 grava 0,2071;
 *   3. a grade (e a exportação, que escreve o valor da grade) devolve o
 *      percentual digitado;
 *   4. conferência: planilha com a MAIORIA das variações abaixo de 1% (a
 *      fração antiga) ganha o aviso "parece estar em fração", com as linhas;
 *      planilha em percentual não ganha.
 *
 * Desfaz tudo no fim pelos mapas de "novo" da carga.
 */
import ExcelJS from "exceljs";
import { writeFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execute, getPool, query } from "../src/db/client";
import { lerPlanilhaParaStaging } from "../src/lib/conexos/import-streaming";
import { verificarAntesDeAplicar } from "../src/lib/conexos/import-preflight";
import { aplicarPessoas, aplicarLookups } from "../src/lib/conexos/import-apply";
import { aplicarContratos } from "../src/lib/conexos/import-contratos";
import { aplicarProdutos } from "../src/lib/conexos/import-produtos";
import { aplicarConexos } from "../src/lib/conexos/import-conexos";
import { aplicarAtualizacoes, desfazerAtualizacoes } from "../src/lib/conexos/import-atualizacao";
import { CONEXO_COLUMNS } from "../src/lib/conexos/columns-sql";
import { recalcularPorImportacao } from "../src/lib/conexos/recalculo";
import { lerDecimal } from "../src/lib/decimal-sql";
import { escreverWorkbook } from "../src/lib/conexos/export-xlsx";

let falhas = 0;
const diga = (ok: boolean, texto: string, det = "") => {
  if (!ok) falhas++;
  console.log(`${ok ? "  ✓" : "  ✗"} ${texto}${det ? `  — ${det}` : ""}`);
};

const SUFIXO = Date.now().toString(36);
const OBRA = `Obra Variacao ${SUFIXO}`;

const COLUNAS: Array<[string, string]> = [
  ["id", "ID"],
  ["tipoObra", "Tipo de obra"],
  ["produto", "Obra"],
  ["participante", "Participante"],
  ["funcao", "Forma de Participação"],
  ["origemDespesa", "Origem da Despesa"],
  ["situacao", "Situação"],
  ["totalMediaAplicacaoPeriodo", "Total/Média"],
  ["contratoSaPercReexibicao", "% sobre reexibição"],
  ["variacao", "Variação"],
];

type Linha = Partial<Record<string, string | number | null>>;

async function montar(linhas: Linha[], nome: string): Promise<string> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Conexos");
  ws.addRow(COLUNAS.map(([id]) => id));
  ws.addRow(COLUNAS.map(([, rotulo]) => rotulo));
  for (const linha of linhas) ws.addRow(COLUNAS.map(([id]) => linha[id] ?? null));
  const caminho = join(tmpdir(), `${nome}-${SUFIXO}.xlsx`);
  await writeFile(caminho, Buffer.from(await escreverWorkbook(wb)));
  return caminho;
}

const cargas: string[] = [];
const arquivos: string[] = [];
async function staging(linhas: Linha[], nome: string): Promise<string> {
  const caminho = await montar(linhas, nome);
  arquivos.push(caminho);
  const id = `imp-var-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  await execute(
    `insert into conexos_import (id, arquivo_nome, status, usuario, usuario_nome)
     values (@p0, @p1, 'PRONTA', 'verificacao', 'verificar-variacao-percentual')`,
    [id, nome],
  );
  cargas.push(id);
  const leitura = await lerPlanilhaParaStaging(caminho, id);
  if (leitura.erro) throw new Error(leitura.erro);
  return id;
}

async function aplicar(id: string) {
  const rl = await aplicarLookups(id);
  if (rl.funcoesSemConsiderar.length) throw new Error("função sem Considerar");
  await aplicarPessoas(id);
  await aplicarContratos(id);
  await aplicarProdutos(id);
  const rx = await aplicarConexos(id);
  const ra = await aplicarAtualizacoes(id);
  return { rx, ra };
}

/** Variação gravada (fração) e a da grade (percentual), como texto exato. */
async function variacaoDe(conexoId: string) {
  const [variacao] = await query<{ banco: string | null; grade: string | null }>(
    `select ${lerDecimal("c.variacao")} as banco,
            ${lerDecimal(CONEXO_COLUMNS.variacao.expr)} as grade
       from conexos c where c.id = @p0`,
    [conexoId],
  );
  return variacao;
}
const num = (texto: string | null | undefined) => (texto == null ? null : Number(texto));

const base: Linha = {
  tipoObra: "Novela",
  produto: OBRA,
  funcao: "Ator",
  origemDespesa: "Reexibição",
  situacao: "Pago",
  totalMediaAplicacaoPeriodo: 1000,
  contratoSaPercReexibicao: 10,
};

try {
  // ── 1. Inclusão ────────────────────────────────────────────────────────
  console.log("\nInclusão (planilha em percentual):");
  const inclusao = await staging(
    [
      { ...base, participante: `Pessoa A ${SUFIXO}`, variacao: 2.32 },
      { ...base, participante: `Pessoa B ${SUFIXO}`, variacao: "8,06558" },
      { ...base, participante: `Pessoa C ${SUFIXO}`, variacao: -0.5 },
      { ...base, participante: `Pessoa D ${SUFIXO}`, variacao: null },
    ],
    "variacao-inclusao",
  );
  const pfIncl = await verificarAntesDeAplicar(inclusao);
  diga(
    !pfIncl.inconsistencias?.some((i) => i.id === "variacao"),
    "planilha em percentual não ganha aviso de fração",
  );
  const { rx } = await aplicar(inclusao);
  diga(rx.criados === 4, "4 conexos incluídos", String(rx.criados));

  const ids = await query<{ id: string; linha: string }>(
    `select valor as id, chave as linha from conexos_import_mapa
      where import_id = @p0 and tipo = 'conexoNovo' order by cast(chave as int)`,
    [inclusao],
  );
  const esperado: Array<[number | null, number | null, string]> = [
    [0.0232, 2.32, "2,32 (número)"],
    [0.0806558, 8.06558, '"8,06558" (texto)'],
    [-0.005, -0.5, "-0,5 (negativo)"],
    [null, null, "vazia"],
  ];
  for (let indice = 0; indice < esperado.length; indice++) {
    const variacao = await variacaoDe(ids[indice].id);
    const [fracao, pct, rotulo] = esperado[indice];
    diga(
      num(variacao.banco) === fracao,
      `${rotulo} grava a fração ${fracao}`,
      String(variacao.banco),
    );
    diga(
      num(variacao.grade) === pct,
      `${rotulo} volta à grade/exportação como ${pct}`,
      String(variacao.grade),
    );
  }

  // O RF007 usa a fração: Valor atualizado = Total × (1 + 0,0232), e não
  // Total × 3,32. A tela recalcula no fim da carga; aqui, à mão.
  await recalcularPorImportacao(inclusao);
  const [calc] = await query<{ atu: number; tot: number }>(
    `select calc_atu_reex as atu, calc_total_reex as tot from conexos where id = @p0`,
    [ids[0].id],
  );
  diga(
    Number(calc.tot) > 0 && Math.abs(Number(calc.atu) - Number(calc.tot) * 1.0232) < 1e-9,
    "Valor atualizado = Total × (1 + 2,32%)",
    `${calc.atu} x ${calc.tot}`,
  );

  // ── 2. Atualização ─────────────────────────────────────────────────────
  console.log("\nAtualização (mesma linha, com o ID):");
  const atualizacao = await staging(
    [{ ...base, id: ids[0].id, participante: `Pessoa A ${SUFIXO}`, variacao: "20,71" }],
    "variacao-atualizacao",
  );
  const { ra } = await aplicar(atualizacao);
  diga(ra.linhas === 1, "1 conexo atualizado", String(ra.linhas));
  const v2 = await variacaoDe(ids[0].id);
  diga(num(v2.banco) === 0.2071, "20,71 grava a fração 0,2071", String(v2.banco));
  diga(num(v2.grade) === 20.71, "e volta à grade como 20,71", String(v2.grade));
  const rev = await desfazerAtualizacoes(atualizacao);
  const v3 = await variacaoDe(ids[0].id);
  diga(
    rev.campos >= 1 && num(v3.banco) === 0.0232,
    "desfazer devolve 0,0232",
    `${rev.campos} campo(s), ${v3.banco}`,
  );

  // ── 3. Conferência: planilha na fração antiga ──────────────────────────
  console.log("\nConferência (planilha na fração antiga):");
  const antiga = await staging(
    [
      { ...base, participante: `Pessoa E ${SUFIXO}`, variacao: 0.0232 },
      { ...base, participante: `Pessoa F ${SUFIXO}`, variacao: 0.146345 },
      { ...base, participante: `Pessoa G ${SUFIXO}`, variacao: 19.0865 },
      { ...base, participante: `Pessoa H ${SUFIXO}`, variacao: null },
    ],
    "variacao-fracao",
  );
  const pf = await verificarAntesDeAplicar(antiga);
  const item = pf.inconsistencias?.find((i) => i.id === "variacao");
  diga(!!item, "aviso de fração aparece", item?.titulo ?? "sem item");
  diga(item?.gravidade === "confira", "como 'Confira' (não impede)", String(item?.gravidade));
  diga(item?.linhas === 2, "aponta as 2 linhas abaixo de 1%", String(item?.linhas));
  diga(
    JSON.stringify(item?.valores?.[0]?.exemplos) === JSON.stringify([3, 4]),
    "nas linhas 3 e 4 da planilha",
    JSON.stringify(item?.valores?.[0]?.exemplos),
  );

  // Minoria abaixo de 1% (variação pequena de verdade): sem aviso.
  const minoria = await staging(
    [
      { ...base, participante: `Pessoa I ${SUFIXO}`, variacao: 0.5 },
      { ...base, participante: `Pessoa J ${SUFIXO}`, variacao: 14.63 },
      { ...base, participante: `Pessoa K ${SUFIXO}`, variacao: 40.46 },
    ],
    "variacao-minoria",
  );
  const pfMin = await verificarAntesDeAplicar(minoria);
  diga(
    !pfMin.inconsistencias?.some((i) => i.id === "variacao"),
    "uma variação pequena entre percentuais não gera aviso",
  );
} finally {
  // Desfaz as inclusões pelos mapas de "novo" de cada carga.
  for (const id of cargas) {
    const novos = (tipo: string) =>
      `select valor from conexos_import_mapa where import_id = '${id}' and tipo = '${tipo}'`;
    await execute(`delete from conexos where id in (${novos("conexoNovo")})`);
    for (const tabela of ["elenco_items", "licenciamentos", "reexibicoes"])
      await execute(`delete from ${tabela} where produto_id in (${novos("produtoNovo")})`);
    await execute(`delete from produtos where id in (${novos("produtoNovo")})`);
    await execute(`delete from contrato_partes where contrato_id in (${novos("contratoNovo")})`);
    await execute(`delete from contratos where id in (${novos("contratoNovo")})`);
    await execute(`delete from pessoas where id in (${novos("pessoaNova")})`);
    for (const tabela of [
      "conexos_import_alteracoes",
      "conexos_import_pendencias",
      "conexos_import_mapa",
      "conexos_import_linhas",
    ])
      await execute(`delete from ${tabela} where import_id = @p0`, [id]);
    await execute(`delete from conexos_import where id = @p0`, [id]);
  }
  for (const arquivo of arquivos) await unlink(arquivo).catch(() => {});
  await (await getPool()).close();
}

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
