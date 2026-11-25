/**
 * A numeração dos conexos (1.1.7), de ponta a ponta, pelo MESMO caminho da carga
 * (`importar-planilha.ts`):
 *
 *   SQLSERVER_DATABASE=sgconexos_teste npx tsx --env-file=.env scripts/verificar-numeracao-conexos.ts
 *
 * A regra, do Rafael:
 *   1. carga sem ID continua do último ID da tela + 1;
 *   2. carga DESFEITA devolve os números — a próxima os reaproveita;
 *   3. conexo EXCLUÍDO não devolve — o número dele não volta;
 *   4. nem trazido na planilha: ID informado de conexo excluído vira pendência.
 *
 * ⚠️ Recusa rodar na base `sgconexos` (a do dia a dia): mexe na sequence e cria
 * e desfaz cargas. No fim devolve tudo — cargas desfeitas, registros de teste
 * em `conexos_excluidos` apagados e a sequence de volta ao último ID + 1.
 */
import ExcelJS from "exceljs";
import { execFileSync } from "node:child_process";
import { writeFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execute, getPool, query } from "../src/db/client";
import { escreverWorkbook } from "../src/lib/conexos/export-xlsx";
import { alinharSequenceDeConexos, registrarExcluidos } from "../src/lib/conexos/sequencia-ids";

if ((process.env.SQLSERVER_DATABASE ?? "sgconexos") === "sgconexos") {
  console.error("Rode na base de teste: SQLSERVER_DATABASE=sgconexos_teste …");
  process.exit(1);
}

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : `  → ${det}`}`);
  if (!ok) falhas++;
};

const ARQ = join(tmpdir(), `numeracao-${Date.now().toString(36)}.xlsx`);
const cargas: string[] = [];
const excluidosDoTeste: string[] = [];

async function planilha(ids: (string | null)[]) {
  const [produto] = await query<{ titulo: string }>(
    `select top 1 titulo from produtos order by titulo`,
  );
  const [pe] = await query<{ nome: string }>(
    `select top 1 nome from pessoas where status = 'ATIVO' order by nome`,
  );
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Conexos");
  ws.addRow(["id", "produto", "participante", "origemDespesa"]);
  ws.addRow(["ID", "Obra", "Participante", "Origem da Despesa"]);
  for (const id of ids) ws.addRow([id, produto.titulo, pe.nome, "Venda"]);
  await writeFile(ARQ, Buffer.from(await escreverWorkbook(wb)));
}

const cli = (args: string[]) =>
  // `2>&1`: os avisos da conferência saem por `console.warn`, no stderr.
  execFileSync("npx", ["tsx", "--env-file=.env", "scripts/importar-planilha.ts", ...args, "2>&1"], {
    encoding: "utf8",
    shell: true,
    env: process.env,
  });

/** Importa e devolve os ids criados, na ordem da planilha. */
async function importar(
  ids: (string | null)[],
): Promise<{ importId: string; criados: string[]; saida: string }> {
  await planilha(ids);
  const saida = cli([ARQ]);
  const importId = /importId: (\S+)/.exec(saida)?.[1];
  if (!importId) throw new Error(`sem importId:\n${saida}`);
  cargas.push(importId);
  const criados = (
    await query<{ chave: string; valor: string }>(
      `select chave, valor from conexos_import_mapa where import_id = @p0 and tipo = 'conexoNovo'`,
      [importId],
    )
  )
    .sort((primeira, segunda) => Number(primeira.chave) - Number(segunda.chave))
    .map((linha) => linha.valor);
  return { importId, criados, saida };
}

function desfazer(importId: string) {
  cli(["--desfazer", importId]);
  cargas.splice(cargas.indexOf(importId), 1);
}

const maiorId = async () =>
  Number(
    (await query<{ m: string }>(`select max(try_convert(bigint, id)) as m from conexos`))[0].m,
  );

try {
  const base = await maiorId();
  console.log(`\nMaior ID antes: ${base}`);

  console.log("\n1. Carga sem ID continua do último + 1");
  const primeiraCarga = await importar([null, null, null]);
  diga(
    primeiraCarga.criados.join() === [base + 1, base + 2, base + 3].join(),
    `criou ${base + 1}–${base + 3}`,
    primeiraCarga.criados.join(),
  );

  console.log("\n2. Carga desfeita devolve os números");
  desfazer(primeiraCarga.importId);
  const segundaCarga = await importar([null, null, null]);
  diga(
    segundaCarga.criados.join() === primeiraCarga.criados.join(),
    "a carga seguinte reaproveitou os mesmos",
    segundaCarga.criados.join(),
  );

  console.log("\n3. Conexo excluído não devolve o número");
  // A exclusão pelo mesmo comando da tela (`deleteConexosByIds`).
  const ultimo = segundaCarga.criados[2];
  await execute(`delete from conexos ${registrarExcluidos("@p1", "@p2")} where id = @p0`, [
    ultimo,
    "verificacao",
    "EXCLUSAO",
  ]);
  excluidosDoTeste.push(ultimo);
  desfazer(segundaCarga.importId); // as outras duas saem pelo desfazer
  const terceiraCarga = await importar([null, null]);
  diga(
    terceiraCarga.criados.join() === [Number(ultimo) + 1, Number(ultimo) + 2].join(),
    `começou depois do excluído (${ultimo}), sem reusá-lo`,
    terceiraCarga.criados.join(),
  );

  console.log("\n4. ID de conexo excluído informado na planilha é recusado");
  const cargaComExcluido = await importar([ultimo, null]);
  const pend = await query<{ mensagem: string }>(
    `select mensagem from conexos_import_pendencias where import_id = @p0 and campo = 'id'`,
    [cargaComExcluido.importId],
  );
  diga(
    !cargaComExcluido.criados.includes(ultimo) &&
      pend.some((pendencia) => pendencia.mensagem.includes("excluído")),
    "virou pendência, e o conexo não foi criado com ele",
    JSON.stringify({ criados: cargaComExcluido.criados, pend }),
  );
  diga(
    cargaComExcluido.saida.includes("ID de um conexo excluído"),
    "a conferência avisou antes de aplicar",
    cargaComExcluido.saida.slice(0, 600),
  );
} finally {
  for (const id of [...cargas].reverse()) {
    try {
      desfazer(id);
    } catch (erro) {
      console.log("  ! falha ao desfazer", id, erro);
    }
  }
  for (const id of excluidosDoTeste)
    await execute(`delete from conexos_excluidos where id = @p0 and usuario = 'verificacao'`, [id]);
  const resultado = await alinharSequenceDeConexos();
  console.log(`\nSequence devolvida para ${resultado.para}.`);
  await unlink(ARQ).catch(() => {});
  await (await getPool()).close();
}

console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
