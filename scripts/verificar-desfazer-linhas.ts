/**
 * Confere o Ctrl+Z de LINHAS no banco (1.1.11): excluir com cópia e restaurar,
 * e desfazer uma inclusão devolvendo o número.
 *
 *   npx tsx --env-file=.env scripts/verificar-desfazer-linhas.ts
 *
 * Trabalha sobre um conexo de verdade da base (o primeiro), que é apagado e
 * restaurado — e sobre uma CÓPIA dele, criada e removida pelo próprio teste.
 * Ao final, confere que não sobrou nada em `conexos_excluidos` do teste.
 */
import { execute, getPool, query, queryOne } from "../src/db/client";
import { assinaturas, excluirComCopia, restaurarLote } from "../src/lib/conexos/exclusao-conexos";
import { alinharSequenceDeConexos, pisoDaNumeracao } from "../src/lib/conexos/sequencia-ids";

let ok = true;
const diga = (passou: boolean, texto: string, detalhe = "") => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}${passou ? "" : "  → " + detalhe}`);
  if (!passou) ok = false;
};
const lotes: string[] = [];

async function reservar(): Promise<string> {
  const resultado = await queryOne<{ v: number | string }>(
    `declare @first sql_variant;
     exec sys.sp_sequence_get_range @sequence_name = N'dbo.conexos_id_seq', @range_size = 1,
       @range_first_value = @first output;
     select convert(bigint, @first) as v;`,
  );
  return String(resultado?.v);
}

/** O conexo inteiro como o banco o vê — para comparar antes e depois, campo a campo. */
async function linhaCompleta(id: string): Promise<string | null> {
  const resultado = await queryOne<{ j: string }>(
    `select (select c.* from conexos c where c.id = @p0
              for json path, without_array_wrapper, include_null_values) as j`,
    [id],
  );
  if (!resultado?.j) return null;
  const conexo = JSON.parse(resultado.j) as Record<string, unknown>;
  delete conexo.atualizado_em;
  return JSON.stringify(conexo);
}

async function main() {
  const alvo = await queryOne<{ id: string }>(
    `select top 1 id from conexos where custom_fields is not null order by len(id), id`,
  );
  if (!alvo) {
    console.log("✗ a base não tem conexos — importe uma carga antes de rodar este teste.");
    process.exit(1);
  }
  const id = alvo.id;

  console.log(`\nExcluir e restaurar o conexo ${id}`);
  const antes = await linhaCompleta(id);
  const assAntes = (await assinaturas([id]))[id];
  const ex = await excluirComCopia([id], "teste", "EXCLUSAO");
  lotes.push(ex.lote);
  diga(ex.excluidos.length === 1, "excluiu 1 linha", JSON.stringify(ex));
  diga((await linhaCompleta(id)) === null, "a linha saiu de conexos");
  const reg = await queryOne<{ n: number }>(
    `select count(*) as n from conexos_excluidos where lote = @p0 and dados is not null`,
    [ex.lote],
  );
  diga(reg?.n === 1, "a cópia ficou em conexos_excluidos", String(reg?.n));
  diga((await pisoDaNumeracao()) >= Number(id), "o número continua ocupado (piso)");

  const rs = await restaurarLote(ex.lote);
  diga(
    rs.restaurados.length === 1 && !rs.jaExistiam.length,
    "restaurou 1 linha",
    JSON.stringify(rs),
  );
  const depois = await linhaCompleta(id);
  diga(
    depois === antes,
    "voltou IGUAL, campo a campo (decimais, datas, JSON)",
    `${antes}\n≠\n${depois}`,
  );
  diga((await assinaturas([id]))[id] === assAntes, "assinatura igual à de antes");
  const sobra = await queryOne<{ n: number }>(
    `select count(*) as n from conexos_excluidos where lote = @p0`,
    [ex.lote],
  );
  diga(sobra?.n === 0, "a linha de excluído saiu (o número é de um conexo vivo de novo)");
  const rs2 = await restaurarLote(ex.lote);
  diga(!rs2.restaurados.length, "restaurar o mesmo lote de novo não faz nada");

  console.log("\nDesfazer uma inclusão devolve o número");
  await alinharSequenceDeConexos();
  const novo = await reservar();
  // Cópia simples pelo SQL: mesmas colunas, id novo.
  const cols = (
    await query<{ name: string }>(
      `select name from sys.columns where object_id = object_id('dbo.conexos') and is_computed = 0 and name <> 'id'`,
    )
  ).map((coluna) => `[${coluna.name}]`);
  await execute(
    `insert into conexos (id, ${cols.join(", ")}) select @p1, ${cols.join(", ")} from conexos where id = @p0`,
    [id, novo],
  );
  const ass = (await assinaturas([novo]))[novo];
  diga(!!ass, `cópia ${novo} criada`);
  await execute(`update conexos set atualizado_em = sysdatetimeoffset() where id = @p0`, [novo]);
  diga((await assinaturas([novo]))[novo] === ass, "mudar só a versão NÃO muda a assinatura");
  await execute(`update conexos set papel = coalesce(papel, '') + 'x' where id = @p0`, [novo]);
  const assMudou = (await assinaturas([novo]))[novo];
  diga(assMudou !== ass, "mudar um campo muda a assinatura");
  await execute(`update conexos set papel = left(papel, len(papel) - 1) where id = @p0`, [novo]);
  await execute(`update conexos set papel = null where id = @p0 and papel = ''`, [novo]);

  const des = await excluirComCopia([novo], "teste", "INCLUSAO_DESFEITA");
  lotes.push(des.lote);
  diga(des.excluidos.length === 1, "inclusão desfeita");
  const piso = await pisoDaNumeracao();
  diga(piso < Number(novo), "o número NÃO conta no piso", `piso ${piso}, novo ${novo}`);
  await alinharSequenceDeConexos();
  const proximo = await reservar();
  diga(proximo === novo, "a próxima inclusão reaproveita o número", `${proximo} ≠ ${novo}`);

  // Ctrl+Y: com o número tomado por outra inclusão, o refazer PULA e avisa.
  await execute(
    `insert into conexos (id, ${cols.join(", ")}) select @p1, ${cols.join(", ")} from conexos where id = @p0`,
    [id, proximo],
  );
  const refaz = await restaurarLote(des.lote);
  diga(
    refaz.jaExistiam.length === 1 && !refaz.restaurados.length,
    "refazer com o número já usado pula a linha",
    JSON.stringify(refaz),
  );
  await execute(`delete from conexos where id = @p0`, [proximo]);
  const refaz2 = await restaurarLote(des.lote);
  diga(refaz2.restaurados.length === 1, "com o número livre, o refazer recria a linha");
  await execute(`delete from conexos where id = @p0`, [novo]);
}

main()
  .catch((erro) => {
    console.error(erro);
    ok = false;
  })
  .finally(async () => {
    for (const lote of lotes)
      await execute(`delete from conexos_excluidos where lote = @p0`, [lote]);
    await alinharSequenceDeConexos().catch(() => {});
    console.log(ok ? "\nTudo certo." : "\nHÁ FALHAS.");
    await (await getPool()).close();
    process.exit(ok ? 0 : 1);
  });
