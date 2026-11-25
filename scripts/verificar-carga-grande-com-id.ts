/**
 * Carga com ID informado em MAIS DE UM LOTE cria todas as linhas? (1.1.13)
 *
 *   SQLSERVER_DATABASE=sgconexos_teste \
 *     npx tsx --env-file=.env scripts/verificar-carga-grande-com-id.ts [--linhas 45000]
 *
 * Até a 1.1.12 `aplicarConexos` paginava com OFFSET um conjunto que encolhia a
 * cada lote (a linha com ID sai do "conexo ainda não existe" assim que é
 * gravada): cada lote gravado pulava o seguinte. 145 mil linhas com ID criaram
 * exatamente 80 mil conexos, e a carga terminou como sucesso. Nenhum teste
 * pegava porque as cargas com ID tinham menos de 20 mil linhas — um lote só.
 *
 * Aqui são 45 mil (três lotes de 20 mil), com IDs numa faixa reservada a teste,
 * e um ID REPETIDO entre o primeiro e o terceiro lote: ele tem de ser recusado
 * com motivo, e não sumir — com a paginação dinâmica ele saía do conjunto em
 * silêncio, porque o conexo com aquele número já existia.
 *
 * Cria dados com o prefixo ZZTEST-lote e os remove no fim.
 */
import { writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execute, getPool, queryOne } from "../src/db/client";
import { lerPlanilhaParaStaging } from "../src/lib/conexos/import-streaming";
import { aplicarPessoas, aplicarLookups } from "../src/lib/conexos/import-apply";
import { aplicarContratos } from "../src/lib/conexos/import-contratos";
import { aplicarProdutos } from "../src/lib/conexos/import-produtos";
import { aplicarConexos } from "../src/lib/conexos/import-conexos";
import { aplicarAtualizacoes } from "../src/lib/conexos/import-atualizacao";
import {
  buildConexosWorkbook,
  escreverWorkbook,
  type ExportCol,
} from "../src/lib/conexos/export-xlsx";

const IMPORT_ID = "ZZTEST-lote";
const PREFIXO = "ZZTEST-lote";
const ARQUIVO = join(tmpdir(), "zztest-carga-grande-com-id.xlsx");
const iN = process.argv.indexOf("--linhas");
const QUANTIDADE = iN > 0 ? Number(process.argv[iN + 1]) : 45_000;
/** Faixa reservada a teste — ver o aviso em `verificar-id-informado.ts`. */
const BASE_ID = 993_000_000;
/** A linha (índice) que repete o ID da primeira, no terceiro lote. */
const REPETIDA = 41_000;

let falhas = 0;
const diga = (passou: boolean, texto: string, detalhe = "") => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}${detalhe ? `  — ${detalhe}` : ""}`);
  if (!passou) falhas++;
};

const COLUNAS: ExportCol[] = [
  ["id", "ID"],
  ["produto", "Obra"],
  ["tipoObra", "Tipo de obra"],
  ["participante", "Participante"],
  ["funcao", "Função"],
  ["origemDespesa", "Origem da Despesa"],
].map(([id, header]) => ({ id, header, getValue: () => "", type: "text", editable: true }));

async function limpar() {
  await execute(
    `delete from conexos where try_convert(bigint, id) between @p0 and @p1
        or produto_id in (select id from produtos where titulo like '${PREFIXO}%')`,
    [BASE_ID, BASE_ID + QUANTIDADE + 10],
  );
  await execute(`delete from conexos_excluidos where id_numerico between @p0 and @p1`, [
    BASE_ID,
    BASE_ID + QUANTIDADE + 10,
  ]).catch(() => {});
  await execute(
    `delete from elenco_items where produto_id in (select id from produtos where titulo like '${PREFIXO}%')`,
  );
  await execute(
    `delete from licenciamentos where produto_id in (select id from produtos where titulo like '${PREFIXO}%')`,
  );
  await execute(
    `delete from reexibicoes where produto_id in (select id from produtos where titulo like '${PREFIXO}%')`,
  );
  await execute(`delete from produtos where titulo like '${PREFIXO}%'`);
  await execute(`delete from pessoas where nome like '${PREFIXO}%'`);
  for (const tabela of [
    "conexos_import_linhas",
    "conexos_import_mapa",
    "conexos_import_pendencias",
    "conexos_import_alteracoes",
  ]) {
    await execute(`delete from ${tabela} where import_id = @p0`, [IMPORT_ID]);
  }
  await execute(`delete from conexos_import where id = @p0`, [IMPORT_ID]);
}

async function main() {
  await limpar();
  const t0 = Date.now();
  const decorrido = () => `${((Date.now() - t0) / 1000).toFixed(0)} s`;

  console.log(`Montando planilha com ${QUANTIDADE.toLocaleString("pt-BR")} linhas, todas com ID…`);
  const wb = await buildConexosWorkbook([], COLUNAS, "modelo");
  const ws = wb.getWorksheet("Conexos")!;
  for (let i = 0; i < QUANTIDADE; i++) {
    const id = String(BASE_ID + (i === REPETIDA ? 0 : i));
    ws.getRow(3 + i).values = [
      id,
      `${PREFIXO} Obra ${i % 20}`,
      "Novela",
      `${PREFIXO} Pessoa ${i % 200}`,
      "Ator",
      i % 2 ? "Venda" : "Reexibição",
    ];
  }
  writeFileSync(ARQUIVO, Buffer.from(await escreverWorkbook(wb)));

  await execute(
    `insert into conexos_import (id, arquivo_nome, status, usuario, usuario_nome)
     values (@p0, 'zztest.xlsx', 'PRONTA', 'verificacao', 'verificar-carga-grande-com-id')`,
    [IMPORT_ID],
  );
  const lida = await lerPlanilhaParaStaging(ARQUIVO, IMPORT_ID);
  unlinkSync(ARQUIVO);
  if (lida.erro) throw new Error(lida.erro);
  console.log(`  staging: ${lida.totalLinhas} linhas (${decorrido()})`);

  await aplicarLookups(IMPORT_ID);
  await aplicarPessoas(IMPORT_ID);
  await aplicarContratos(IMPORT_ID);
  await aplicarProdutos(IMPORT_ID);
  const lotes: number[] = [];
  const conexos = await aplicarConexos(IMPORT_ID, async (feitas) => {
    lotes.push(feitas);
  });
  const atualizacao = await aplicarAtualizacoes(IMPORT_ID);
  console.log(`  aplicada (${decorrido()}); andamento por lote: ${lotes.join(", ")}`);

  console.log("\nResultado:");
  diga(
    conexos.criados === QUANTIDADE - 1,
    "cria TODAS as linhas menos a do ID repetido",
    `${conexos.criados}`,
  );
  diga(conexos.ignorados === 1, "recusa a linha do ID repetido", `${conexos.ignorados}`);
  const [{ n }] = [
    (await queryOne<{ n: number }>(
      `select count(*) as n from conexos where try_convert(bigint, id) between @p0 and @p1`,
      [BASE_ID, BASE_ID + QUANTIDADE],
    ))!,
  ];
  diga(n === QUANTIDADE - 1, "e os conexos estão no banco", `${n}`);
  const pend = await queryOne<{ mensagem: string }>(
    `select mensagem from conexos_import_pendencias where import_id = @p0 and linha = @p1`,
    [IMPORT_ID, 3 + REPETIDA],
  );
  diga(
    !!pend?.mensagem.includes("mais de uma linha"),
    "a linha repetida diz por quê (ID em mais de uma linha)",
    pend?.mensagem ?? "sem pendência",
  );
  diga(
    atualizacao.linhas === 0 && atualizacao.idsDesconhecidos === 0,
    "nada vira atualização nem 'ID inexistente'",
    `${atualizacao.linhas} atualizadas, ${atualizacao.idsDesconhecidos} desconhecidos`,
  );
  diga(lotes.at(-1) === QUANTIDADE, "o andamento chega ao total", `${lotes.at(-1)}`);
}

try {
  await main();
} catch (erro) {
  falhas++;
  console.error(erro);
} finally {
  await limpar();
  await (await getPool()).close();
}
console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
